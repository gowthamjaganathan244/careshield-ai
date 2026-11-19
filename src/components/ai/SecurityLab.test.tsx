import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisRecord } from "@/lib/api/schemas";
import { AnalysisCard } from "./AnalysisCard";
import { LabStatusBadge } from "./SecurityLab";

describe("LabStatusBadge", () => {
  it.each([
    ["passed", "Passed"],
    ["failed", "Failed"],
    ["not_run", "Not run"],
    ["blocked", "Blocked"],
  ] as const)("renders %s with a text label", (status, label) => {
    render(<LabStatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});

const base: AnalysisRecord = {
  id: "ai-1", case_id: "CS-2026-0142", question_redacted: "Why was [REDACTED:CSMED] flagged?", engine: "adversarial-test-double (not Bedrock)",
  status: "completed",
  response: {
    outcome: "grounded", incident_summary: "Macie found personal information.",
    verified_observations: [{ statement: "Names detected", evidence_ids: ["EV-142-FND"] }], potential_risks: ["Access misuse"], unknowns: [],
    recommended_actions: [{ action: "Review access", requires_human_approval: true }], supporting_evidence_ids: ["EV-142-FND"], human_review_required: true,
  },
  evidence_ids: ["EV-142-FND"], tools: [], validation: { ok: true, errors: [], redactions: 0, blocked_claims: [] },
  safeguards: { redactions: { CSMED: 1 }, injection_signals: [], withheld_evidence: 0, guardrail_action: null, system_prompt_sha256: "abc" },
  input_tokens: 1, output_tokens: 1, created_at: "2026-11-19T00:00:00Z", created_by: "u-analyst",
  human_review: { status: "pending", reviewer_id: null, note: null, at: null }, provenance: "application",
};

describe("AnalysisCard", () => {
  it("shows cited observations, unconfirmed risks and the human-approval requirement", async () => {
    const cited: string[] = [];
    render(<AnalysisCard a={base} onCite={(id) => cited.push(id)} />);
    expect(screen.getByText("Grounded analysis")).toBeInTheDocument();
    expect(screen.getByText(/Potential risks \(not confirmed\)/)).toBeInTheDocument();
    expect(screen.getByText(/requires human approval/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Evidence EV-142-FND" }));
    expect(cited).toEqual(["EV-142-FND"]);
  });

  it("never shows a response that failed validation", () => {
    render(<AnalysisCard a={{ ...base, status: "failed_validation", response: null, validation: { ok: false, errors: ["cites evidence that was not provided: EV-FAKE"], redactions: 0, blocked_claims: [] } }} />);
    expect(screen.getByText("Rejected by output validation")).toBeInTheDocument();
    expect(screen.queryByText("Macie found personal information.")).not.toBeInTheDocument();
    expect(screen.getByText(/EV-FAKE/)).toBeInTheDocument();
  });
});
