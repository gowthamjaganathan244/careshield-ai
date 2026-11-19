import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { Annotation, DocumentPreview } from "@/lib/api/schemas";
import { annotationsUnderLens, PrivacyMicroscope, type LensPoint } from "./PrivacyMicroscope";

const ann = (id: string, x: number, y: number, basis: Annotation["basis"] = "demo_fixture_coordinates"): Annotation => ({
  id, specimen_id: "s", detection_type: "NAME", label: `Field ${id}`, page: 1, basis, x, y, w: 0.2, h: 0.03, masked_preview: "A••• E••••",
});

const preview: DocumentPreview = {
  specimen_id: "s", available: true, pages: 1, note: "",
  lines: [{ y: 0.2, x: 0.08, text: "Patient", kind: "label" }],
};

describe("annotationsUnderLens", () => {
  it("returns only demo-coordinate annotations intersecting the lens", () => {
    const list = [ann("a", 0.27, 0.215), ann("b", 0.27, 0.7), ann("c", 0.27, 0.215, "macie_page_level")];
    expect(annotationsUnderLens(list, { x: 0.35, y: 0.23 }, 1).map((a) => a.id)).toEqual(["a"]);
    expect(annotationsUnderLens(list, { x: 0.35, y: 0.71 }, 1).map((a) => a.id)).toEqual(["b"]);
    expect(annotationsUnderLens(list, { x: 0.9, y: 0.95 }, 1)).toEqual([]);
  });
  it("ignores other pages", () => {
    expect(annotationsUnderLens([ann("a", 0.27, 0.215)], { x: 0.35, y: 0.23 }, 2)).toEqual([]);
  });
});

function Harness({ start }: { start: LensPoint }) {
  const [p, setP] = useState(start);
  return <PrivacyMicroscope preview={preview} annotations={[ann("a", 0.27, 0.215)]} lens={p} onLensChange={setP} />;
}

describe("PrivacyMicroscope", () => {
  it("announces masked fields under the lens and labels demo coordinates", () => {
    render(<Harness start={{ x: 0.35, y: 0.23 }} />);
    expect(screen.getByText(/Demonstration coordinates — not Macie-derived/)).toBeInTheDocument();
    expect(screen.getByText(/Under the lens: Field a \(NAME\) A••• E••••/)).toBeInTheDocument();
  });

  it("moves with the keyboard", () => {
    render(<Harness start={{ x: 0.35, y: 0.23 }} />);
    const lens = screen.getByRole("button", { name: /Examination lens/ });
    for (let i = 0; i < 5; i++) fireEvent.keyDown(lens, { key: "ArrowDown", shiftKey: true });
    expect(screen.getByText(/No sensitive field under the lens/)).toBeInTheDocument();
  });

  it("supports zoom bounds", () => {
    render(<Harness start={{ x: 0.5, y: 0.5 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("150%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
  });
});
