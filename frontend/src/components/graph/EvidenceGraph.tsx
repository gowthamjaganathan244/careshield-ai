"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Database,
  FileLock2,
  FileText,
  Fingerprint,
  KeyRound,
  Microscope,
  Radar,
  ScanSearch,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { memo, useMemo } from "react";
import type { Graph, GraphNode, GraphNodeKind } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";

const KIND: Record<GraphNodeKind, { label: string; Icon: LucideIcon; column: number; tone: string }> = {
  principal: { label: "Principal", Icon: UserRound, column: 0, tone: "text-clinical-strong bg-surface-blue" },
  referral_grant: { label: "Referral grant", Icon: FileLock2, column: 1, tone: "text-violet-strong bg-surface-lavender" },
  authorisation_decision: { label: "Authorisation", Icon: ShieldCheck, column: 1, tone: "text-success-strong bg-success-soft" },
  kms_key: { label: "KMS key", Icon: KeyRound, column: 2, tone: "text-slate-strong bg-porcelain" },
  s3_bucket: { label: "S3 bucket", Icon: Database, column: 2, tone: "text-clinical-strong bg-surface-blue" },
  s3_object: { label: "S3 object", Icon: FileText, column: 3, tone: "text-ink bg-white" },
  macie_finding: { label: "Macie finding", Icon: ScanSearch, column: 4, tone: "text-critical-strong bg-critical-soft" },
  guardduty_finding: { label: "GuardDuty", Icon: Radar, column: 4, tone: "text-warning-strong bg-warning-soft" },
  securityhub_finding: { label: "Security Hub", Icon: Fingerprint, column: 4, tone: "text-warning-strong bg-warning-soft" },
  investigation: { label: "Investigation", Icon: Microscope, column: 5, tone: "text-violet-strong bg-surface-lavender" },
};

type EvidenceNodeData = { node: GraphNode; selected: boolean };
type EvidenceFlowNode = Node<EvidenceNodeData, "evidence">;

const EvidenceNode = memo(function EvidenceNode({ data }: NodeProps<EvidenceFlowNode>) {
  const k = KIND[data.node.kind];
  return (
    <div
      className={cn(
        "w-[188px] rounded-2xl border bg-white px-3 py-2.5 shadow-[var(--shadow-panel)] transition-shadow duration-150",
        data.selected ? "border-violet ring-2 ring-lavender/50" : "border-line",
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-line-strong" />
      <div className="flex items-center gap-2">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-xl", k.tone)}>
          <k.Icon className="size-3.5" strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-strong">{k.label}</p>
          <p className="truncate text-[12px] font-medium text-ink" title={data.node.label}>
            {data.node.label}
          </p>
        </div>
      </div>
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-line-strong" />
    </div>
  );
});

const nodeTypes = { evidence: EvidenceNode };

/** Deterministic layered layout: columns by entity kind, rows by order of appearance. */
export function layoutGraph(graph: Graph, selectedId: string | null): { nodes: EvidenceFlowNode[]; edges: Edge[] } {
  const rows = new Map<number, number>();
  const nodes: EvidenceFlowNode[] = graph.nodes.map((n) => {
    const col = KIND[n.kind].column;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    return {
      id: n.id,
      type: "evidence",
      position: { x: col * 236, y: row * 92 },
      data: { node: n, selected: n.id === selectedId },
      draggable: false,
      ariaLabel: `${KIND[n.kind].label}: ${n.label}`,
    };
  });
  // Vertically centre short columns.
  const max = Math.max(...rows.values(), 1);
  for (const node of nodes) {
    const count = rows.get(KIND[node.data.node.kind].column) ?? 1;
    node.position.y += ((max - count) * 92) / 2;
  }
  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.meaning,
    labelStyle: { fontSize: 10, fill: "#4a5872" },
    labelBgStyle: { fill: "#ffffff" },
    labelBgPadding: [4, 2],
    style: {
      stroke: e.basis === "recorded" ? "#9aa6c4" : "#E9AC57",
      strokeWidth: 1.25,
      strokeDasharray: e.basis === "inferred" ? "5 4" : undefined,
    },
    markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#9aa6c4" },
  }));
  return { nodes, edges };
}

export function EvidenceGraph({
  graph,
  selectedId,
  onSelect,
  className,
  label,
}: {
  graph: Graph;
  selectedId: string | null;
  onSelect: (node: GraphNode | null) => void;
  className?: string;
  label: string;
}) {
  const { nodes, edges } = useMemo(() => layoutGraph(graph, selectedId), [graph, selectedId]);
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  return (
    <div className={cn("h-[340px] w-full overflow-hidden rounded-2xl bg-porcelain/60", className)} role="group" aria-label={label}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => onSelect(byId.get(n.id) ?? null)}
        onPaneClick={() => onSelect(null)}
      >
        <Background gap={20} size={1} color="#dfe5f1" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}

export { KIND as GRAPH_KIND };
