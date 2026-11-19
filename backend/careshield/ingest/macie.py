"""Normalise Amazon Macie findings (GetFindings or EventBridge "Macie Finding" detail).

The provider severity is preserved verbatim; local triage priority is separate.
Raw sensitive values are never present in Macie findings (only types, counts
and locations), and none are added here.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ..models import (
    Detection,
    FindingProvider,
    PageOccurrence,
    Provenance,
    ResourceRef,
    SecurityFinding,
    Severity,
)


class InvalidFinding(ValueError):
    pass


_SEVERITY = {"Low": Severity.LOW, "Medium": Severity.MEDIUM, "High": Severity.HIGH}
_CATEGORY = {
    "PERSONAL_INFORMATION": "PERSONAL_INFORMATION",
    "FINANCIAL_INFORMATION": "FINANCIAL",
    "CREDENTIALS": "CREDENTIALS",
    "CUSTOM_IDENTIFIER": "CUSTOM",
}


def _pages(occ: dict[str, Any] | None) -> list[PageOccurrence]:
    out: list[PageOccurrence] = []
    for p in (occ or {}).get("pages") or []:
        lr = p.get("lineRange") or {}
        out.append(PageOccurrence(page_number=int(p["pageNumber"]), line_start=lr.get("start"), line_end=lr.get("end")))
    for lr in (occ or {}).get("lineRanges") or []:  # plain text: treat as page 1
        out.append(PageOccurrence(page_number=1, line_start=lr.get("start"), line_end=lr.get("end")))
    return out


def _ts(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError as exc:
        raise InvalidFinding(f"invalid timestamp: {value!r}") from exc


def normalise_macie_finding(raw: dict[str, Any], org_id: str, provenance: Provenance) -> SecurityFinding:
    try:
        fid = str(raw["id"])
        ftype = str(raw["type"])
        sev = _SEVERITY.get(str(raw["severity"]["description"]))
        obj = raw["resourcesAffected"]["s3Object"]
        bucket = raw["resourcesAffected"]["s3Bucket"]["name"]
        key = str(obj["key"])
        result = raw["classificationDetails"]["result"]
        job_id = raw["classificationDetails"].get("jobId")
    except (KeyError, TypeError) as exc:
        raise InvalidFinding(f"missing required field: {exc}") from exc
    if not fid or sev is None:
        raise InvalidFinding("missing id or unrecognised severity")
    if provenance == Provenance.LIVE_AWS and raw.get("sample") is True:
        provenance = Provenance.AWS_SAMPLE

    detections: list[Detection] = []
    for group in result.get("sensitiveData") or []:
        cat = _CATEGORY.get(group.get("category", ""), "PERSONAL_INFORMATION")
        for d in group.get("detections") or []:
            detections.append(
                Detection(
                    type=str(d["type"]),
                    category=cat,
                    count=int(d.get("count", 0)),
                    occurrences=_pages(d.get("occurrences")),
                )
            )
    for d in (result.get("customDataIdentifiers") or {}).get("detections") or []:
        detections.append(
            Detection(
                type=f"CUSTOM:{d['name']}",
                category="CUSTOM",
                count=int(d.get("count", 0)),
                occurrences=_pages(d.get("occurrences")),
            )
        )

    created = _ts(raw.get("createdAt") or raw.get("updatedAt"))
    updated = _ts(raw.get("updatedAt") or raw.get("createdAt"))
    # Specimen IDs are encoded in the private key layout: intake/<org>/<specimen>/<file>
    parts = key.split("/")
    specimen_id = parts[2] if len(parts) >= 4 and parts[0] == "intake" else None

    return SecurityFinding(
        id=f"fnd-macie-{fid[:24]}",
        org_id=org_id,
        provider=FindingProvider.MACIE,
        provider_finding_id=fid,
        type=ftype,
        title=str(raw.get("title") or ftype),
        description=str(raw.get("description") or ""),
        provider_severity=sev,
        resource=ResourceRef(type="AWS::S3::Object", identifier=f"{bucket}/{key}", region=str(raw.get("region", ""))),
        specimen_id=specimen_id,
        job_id=job_id,
        detections=detections,
        first_observed_at=created,
        last_observed_at=updated,
        provenance=provenance,
    )
