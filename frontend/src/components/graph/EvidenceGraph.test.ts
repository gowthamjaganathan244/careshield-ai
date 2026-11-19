import { describe, expect, it } from "vitest";
import type { Graph } from "@/lib/api/schemas";
import { layoutGraph } from "./EvidenceGraph";

const graph: Graph = {
  nodes: [
    { id: "b", kind: "s3_bucket", label: "bucket", detail: "", provenance: "synthetic_fixture", href: null },
    { id: "o", kind: "s3_object", label: "obj", detail: "", provenance: "synthetic_fixture", href: null },
    { id: "f", kind: "macie_finding", label: "f", detail: "", provenance: "synthetic_fixture", href: null },
  ],
  edges: [
    { id: "e1", source: "b", target: "o", meaning: "stores object", basis: "recorded" },
    { id: "e2", source: "o", target: "f", meaning: "possible path", basis: "inferred" },
  ],
  notes: [],
};

describe("layoutGraph", () => {
  it("places entity kinds in ordered columns", () => {
    const { nodes } = layoutGraph(graph, null);
    const x = Object.fromEntries(nodes.map((n) => [n.id, n.position.x]));
    expect(x.b!).toBeLessThan(x.o!);
    expect(x.o!).toBeLessThan(x.f!);
  });

  it("draws inferred edges dashed and recorded edges solid", () => {
    const { edges } = layoutGraph(graph, null);
    expect(edges.find((e) => e.id === "e1")!.style?.strokeDasharray).toBeUndefined();
    expect(edges.find((e) => e.id === "e2")!.style?.strokeDasharray).toBe("5 4");
  });

  it("marks the selected node", () => {
    const { nodes } = layoutGraph(graph, "o");
    expect(nodes.find((n) => n.id === "o")!.data.selected).toBe(true);
  });
});
