import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SpecimenSummary } from "@/lib/api/schemas";
import { SpecimenCard } from "./SpecimenTheatre";

const base: SpecimenSummary = {
  specimen: {
    id: "spc-referral-letter",
    org_id: "org-riverside",
    filename: "Referral_Letter.pdf",
    content_type: "application/pdf",
    size_bytes: 96512,
    pages: 1,
    sha256: "x",
    bucket: "b",
    object_key: "k",
    kind: "referral_letter",
    uploaded_by: "u-gp",
    uploaded_at: "2026-11-17T22:14:03Z",
    classification_status: "classified",
    encryption: { algorithm: "aws:kms", kms_key_ref: "alias/x", bucket_key_enabled: true, verified: false, provenance: "synthetic_fixture" },
    owner_id: "u-gp",
    provenance: "synthetic_fixture",
  },
  finding_count: 1,
  highest_severity: "high",
  investigation_id: "CS-2026-0142",
};

describe("SpecimenCard", () => {
  it("links to the investigation and shows status, severity and provenance", () => {
    render(<SpecimenCard item={base} index={0} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/investigations/CS-2026-0142");
    expect(link).toHaveAccessibleName(/Referral_Letter\.pdf: Classified, investigation CS-2026-0142/);
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText("1 finding")).toBeInTheDocument();
    expect(screen.getByText("Synthetic fixture")).toBeInTheDocument();
  });

  it("routes to discovery when no case exists and hides restricted finding info", () => {
    render(<SpecimenCard item={{ ...base, investigation_id: null, finding_count: null, highest_severity: null }} index={0} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/discovery?specimen=spc-referral-letter");
    expect(screen.getByText("Findings restricted")).toBeInTheDocument();
    expect(screen.queryByText("High")).not.toBeInTheDocument();
  });
});
