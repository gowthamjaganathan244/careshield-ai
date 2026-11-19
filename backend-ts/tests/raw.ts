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
