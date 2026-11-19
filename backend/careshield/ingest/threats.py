"""Normalise GuardDuty findings and Security Hub (ASFF) findings.

Security Hub re-publishes GuardDuty findings. Those copies are resolved to the
underlying GuardDuty finding ID so that one provider finding never yields two
investigations.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from ..models import FindingProvider, Provenance, ResourceRef, SecurityFinding, Severity, WorkflowStatus
from .macie import InvalidFinding

_GD_ARN = re.compile(r"^arn:aws[\w-]*:guardduty:[\w-]+:\d{12}:detector/[\w-]+/finding/([\w-]+)$")


def _ts(value: Any) -> datetime:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError as exc:
        raise InvalidFinding(f"invalid timestamp: {value!r}") from exc


def gd_severity(score: float) -> Severity:
    # GuardDuty bands: 1.0-3.9 Low, 4.0-6.9 Medium, 7.0-8.9 High, 9.0-10.0 Critical.
    if score >= 9.0:
        return Severity.CRITICAL
    if score >= 7.0:
        return Severity.HIGH
    if score >= 4.0:
        return Severity.MEDIUM
    return Severity.LOW


def _gd_resource(resource: dict[str, Any], region: str) -> ResourceRef:
    rtype = str(resource.get("resourceType", "Unknown"))
    buckets = resource.get("s3BucketDetails") or []
    if buckets:
        return ResourceRef(type="AWS::S3::Bucket", identifier=str(buckets[0].get("name", "unknown")), region=region)
    key = resource.get("accessKeyDetails") or {}
    if key.get("userName"):
        return ResourceRef(type="AWS::IAM::Principal", identifier=str(key["userName"]), region=region)
    return ResourceRef(type=f"AWS::{rtype}", identifier=rtype, region=region)


def normalise_guardduty_finding(raw: dict[str, Any], org_id: str, provenance: Provenance) -> SecurityFinding:
    try:
        fid = str(raw["id"])
        ftype = str(raw["type"])
        score = float(raw["severity"])
        region = str(raw.get("region", ""))
        service = raw.get("service") or {}
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidFinding(f"missing required field: {exc}") from exc
    if (service.get("additionalInfo") or {}).get("sample") is True and provenance == Provenance.LIVE_AWS:
        provenance = Provenance.AWS_SAMPLE
    title = str(raw.get("title") or ftype)
    if provenance == Provenance.AWS_SAMPLE and not title.startswith("[SAMPLE]"):
        title = f"[SAMPLE] {title}"
    return SecurityFinding(
        id=f"fnd-gd-{fid[:24]}",
        org_id=org_id,
        provider=FindingProvider.GUARDDUTY,
        provider_finding_id=fid,
        type=ftype,
        title=title,
        description=str(raw.get("description") or ""),
        provider_severity=gd_severity(score),
        workflow_status=WorkflowStatus.RESOLVED if service.get("archived") else WorkflowStatus.NEW,
        resource=_gd_resource(raw.get("resource") or {}, region),
        first_observed_at=_ts(service.get("eventFirstSeen") or raw.get("createdAt")),
        last_observed_at=_ts(service.get("eventLastSeen") or raw.get("updatedAt")),
        recommended_steps=[
            "Review the affected resource configuration",
            "Check CloudTrail for related API activity by the involved principal",
            "Confirm whether the activity was expected before taking any remediation",
        ],
        provenance=provenance,
    )


_SH_SEV = {
    "INFORMATIONAL": Severity.INFORMATIONAL,
    "LOW": Severity.LOW,
    "MEDIUM": Severity.MEDIUM,
    "HIGH": Severity.HIGH,
    "CRITICAL": Severity.CRITICAL,
}
_SH_WORKFLOW = {
    "NEW": WorkflowStatus.NEW,
    "NOTIFIED": WorkflowStatus.NOTIFIED,
    "SUPPRESSED": WorkflowStatus.SUPPRESSED,
    "RESOLVED": WorkflowStatus.RESOLVED,
}


def normalise_securityhub_finding(raw: dict[str, Any], org_id: str, provenance: Provenance) -> SecurityFinding:
    try:
        arn = str(raw["Id"])
        title = str(raw["Title"])
        sev = _SH_SEV[str(raw["Severity"]["Label"]).upper()]
        res = (raw.get("Resources") or [{}])[0]
        first = _ts(raw.get("FirstObservedAt") or raw["CreatedAt"])
        last = _ts(raw.get("LastObservedAt") or raw["UpdatedAt"])
    except (KeyError, TypeError, IndexError) as exc:
        raise InvalidFinding(f"missing required field: {exc}") from exc
    product = str((raw.get("ProductFields") or {}).get("aws/securityhub/ProductName", ""))
    gd = _GD_ARN.match(arn)
    if product == "GuardDuty" and gd:
        # Same underlying GuardDuty finding: keep the GuardDuty identity to stay idempotent.
        provider, provider_id, local_id = FindingProvider.GUARDDUTY, gd.group(1), f"fnd-gd-{gd.group(1)[:24]}"
    else:
        provider, provider_id = FindingProvider.SECURITY_HUB, arn
        local_id = f"fnd-sh-{re.sub(r'[^A-Za-z0-9]', '', arn)[-24:]}"
    if raw.get("Sample") is True and provenance == Provenance.LIVE_AWS:
        provenance = Provenance.AWS_SAMPLE
    types = raw.get("Types") or ["Unknown"]
    return SecurityFinding(
        id=local_id,
        org_id=org_id,
        provider=provider,
        provider_finding_id=provider_id,
        type=str(types[0]),
        title=title,
        description=str(raw.get("Description") or ""),
        provider_severity=sev,
        workflow_status=_SH_WORKFLOW.get(str((raw.get("Workflow") or {}).get("Status", "NEW")), WorkflowStatus.NEW),
        resource=ResourceRef(
            type=str(res.get("Type", "Unknown")),
            identifier=str(res.get("Id", "unknown")),
            region=str(res.get("Region", raw.get("Region", ""))),
        ),
        first_observed_at=first,
        last_observed_at=last,
        recommended_steps=[str((raw.get("Remediation") or {}).get("Recommendation", {}).get("Text", ""))]
        if raw.get("Remediation")
        else [],
        provenance=provenance,
    )
