import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SecurityEvent, Timeline } from "@/lib/api/schemas";
import { IncidentReplay, missingStages } from "./IncidentReplay";

const ev = (id: string, type: string, minute: number): SecurityEvent => ({
  id, org_id: "o", case_id: "c", correlation_id: "corr", type, source: "application",
  occurred_at: `2026-11-17T22:${String(minute).padStart(2, "0")}:00Z`, ingested_at: `2026-11-17T22:${String(minute).padStart(2, "0")}:30Z`,
  summary: `Summary ${id}`, actor: null, resource: null, evidence_ids: [], provenance: "synthetic_fixture",
});

const timeline: Timeline = {
  case_id: "c", ordering: "source_occurred_at", out_of_order_ingestion: ["e2"],
  events: [ev("e1", "document.uploaded", 1), ev("e2", "finding.published", 2), ev("e3", "investigation.created", 3)],
};

function Harness() {
  const [i, setI] = useState(0);
  return <IncidentReplay timeline={timeline} index={i} onIndexChange={setI} />;
}

describe("IncidentReplay", () => {
  afterEach(() => vi.useRealTimers());

  it("steps, scrubs and reports source vs recorded time", () => {
    render(<Harness />);
    expect(screen.getByText("Summary e1", { selector: "p" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    expect(screen.getByText(/Step 2 of 3/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Scrub timeline"), { target: { value: "2" } });
    expect(screen.getByText(/Step 3 of 3/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step forward" })).toBeDisabled();
    expect(screen.getByText("Source event time")).toBeInTheDocument();
  });

  it("plays to the end and stops", () => {
    vi.useFakeTimers();
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Play replay" }));
    act(() => vi.advanceTimersByTime(1500));
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByText(/Step 3 of 3/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByRole("button", { name: "Play replay" })).toBeInTheDocument();
  });

  it("surfaces out-of-order ingestion and missing stages instead of inventing them", () => {
    render(<Harness />);
    expect(screen.getByText(/recorded in a different order/)).toHaveTextContent("e2");
    expect(missingStages(timeline.events)).toContain("AI analysis generated");
    expect(screen.getByText(/Not recorded for this case/)).toHaveTextContent("Access evaluated");
  });

  it("checks referral lifecycle stages for referral scenarios", () => {
    const m = missingStages(timeline.events, "consent_secure_referral");
    expect(m).toEqual(expect.arrayContaining(["Access granted", "Access withdrawn", "Subsequent access denied", "AI investigation"]));
    expect(new Set(m).size).toBe(m.length);
  });
});
