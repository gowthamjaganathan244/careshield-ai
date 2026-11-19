/** Raw provider payload builders for tests (synthetic). */
export function macieRaw(o: { fid?: string; key?: string; job?: string; sample?: boolean; updated?: string } = {}) {
  return {
    id: o.fid ?? "abc123", type: "SensitiveData:S3Object/Personal", title: "Personal info", description: "d",
    severity: { description: "Medium", score: 2 }, region: "ap-southeast-2", sample: o.sample ?? false,
    createdAt: "2026-11-19T00:59:00Z", updatedAt: o.updated ?? "2026-11-19T01:00:00Z",
    resourcesAffected: { s3Bucket: { name: "cs-intake" }, s3Object: { key: o.key ?? "intake/org-riverside/spc-consent-form/Consent_Form.pdf" } },
    classificationDetails: {
      jobId: o.job ?? "macie-job-1",
      result: {
        sensitiveData: [{ category: "PERSONAL_INFORMATION", detections: [{ type: "NAME", count: 2, occurrences: { pages: [{ pageNumber: 1, lineRange: { start: 3, end: 3 } }] } }] }],
        customDataIdentifiers: { detections: [{ name: "CSMED_IDENTIFIER", count: 1, arn: "arn:x" }] },
      },
    },
  };
}

export function gdRaw(o: { fid?: string; sample?: boolean; score?: number } = {}) {
  return {
    id: o.fid ?? "gd123", type: "Policy:S3/BucketBlockPublicAccessDisabled", severity: o.score ?? 5, region: "ap-southeast-2",
    title: "Block Public Access disabled", description: "d", createdAt: "2026-11-19T00:00:00Z", updatedAt: "2026-11-19T00:10:00Z",
    resource: { resourceType: "S3Bucket", s3BucketDetails: [{ name: "cs-intake" }] },
    service: { additionalInfo: { sample: o.sample ?? true }, eventFirstSeen: "2026-11-19T00:00:00Z", eventLastSeen: "2026-11-19T00:10:00Z", archived: false },
  };
}

export function shRaw(arn: string, product = "Security Hub") {
  return {
    Id: arn, Title: "S3.5 should require SSL", Severity: { Label: "MEDIUM" }, Types: ["Software and Configuration Checks"],
    Resources: [{ Type: "AwsS3Bucket", Id: "arn:aws:s3:::cs-intake", Region: "ap-southeast-2" }],
    CreatedAt: "2026-11-19T00:00:00Z", UpdatedAt: "2026-11-19T00:05:00Z", Workflow: { Status: "NOTIFIED" },
    ProductFields: { "aws/securityhub/ProductName": product },
  };
}
