"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "./client";
import {
  AppMapping,
  AuditPage,
  ReferralDetail,
  ReferralSummary,
  AnalysisRecord,
  LabCatalogue,
  LabRun,
  ToolsInfo,
  Posture,
  ThreatDetail,
  AccessEvidence,
  ConsentEvidence,
  DocumentPreview,
  EncryptionEvidence,
  ReviewDecision,
  Annotation,
  ClassificationJob,
  CustomIdentifier,
  UploadPolicy,
  EnvironmentStatus,
  Graph,
  InvestigationDetail,
  InvestigationSummary,
  Me,
  SecurityEvent,
  SecurityFinding,
  SpecimenSummary,
  Timeline,
  pageOf,
} from "./schemas";

export const queryKeys = {
  me: ["me"] as const,
  environment: ["environment"] as const,
  documents: ["documents"] as const,
  document: (id: string) => ["documents", id] as const,
  documentFindings: (id: string) => ["documents", id, "findings"] as const,
  documentAnnotations: (id: string) => ["documents", id, "annotations"] as const,
  investigations: ["investigations"] as const,
  investigation: (id: string) => ["investigations", id] as const,
  timeline: (id: string) => ["investigations", id, "timeline"] as const,
  events: ["events"] as const,
  overviewGraph: ["graph", "overview"] as const,
};

export const useMe = () => useQuery({ queryKey: queryKeys.me, queryFn: ({ signal }) => apiRequest("/api/me", Me, { signal }) });

export const useEnvironment = () =>
  useQuery({
    queryKey: queryKeys.environment,
    queryFn: ({ signal }) => apiRequest("/api/environment", EnvironmentStatus, { signal }),
  });

export const useDocuments = () =>
  useQuery({
    queryKey: queryKeys.documents,
    queryFn: ({ signal }) => apiRequest("/api/documents?limit=100", pageOf(SpecimenSummary), { signal }),
  });

export const useDocumentFindings = (id: string | null | undefined) =>
  useQuery({
    queryKey: queryKeys.documentFindings(id ?? ""),
    enabled: Boolean(id),
    queryFn: ({ signal }) => apiRequest(`/api/documents/${encodeURIComponent(id!)}/findings`, z.array(SecurityFinding), { signal }),
  });

export const useDocumentAnnotations = (id: string | null | undefined) =>
  useQuery({
    queryKey: queryKeys.documentAnnotations(id ?? ""),
    enabled: Boolean(id),
    queryFn: ({ signal }) => apiRequest(`/api/documents/${encodeURIComponent(id!)}/annotations`, z.array(Annotation), { signal }),
  });

export const useInvestigations = () =>
  useQuery({
    queryKey: queryKeys.investigations,
    queryFn: ({ signal }) => apiRequest("/api/investigations?limit=100", pageOf(InvestigationSummary), { signal }),
  });

export const useInvestigation = (id: string) =>
  useQuery({
    queryKey: queryKeys.investigation(id),
    queryFn: ({ signal }) => apiRequest(`/api/investigations/${encodeURIComponent(id)}`, InvestigationDetail, { signal }),
  });

export const useTimeline = (id: string) =>
  useQuery({
    queryKey: queryKeys.timeline(id),
    queryFn: ({ signal }) => apiRequest(`/api/investigations/${encodeURIComponent(id)}/timeline`, Timeline, { signal }),
  });

export const useRecentEvents = () =>
  useQuery({
    queryKey: queryKeys.events,
    queryFn: ({ signal }) => apiRequest("/api/events?limit=8", pageOf(SecurityEvent), { signal }),
  });

export const useOverviewGraph = () =>
  useQuery({
    queryKey: queryKeys.overviewGraph,
    queryFn: ({ signal }) => apiRequest("/api/graph/overview", Graph, { signal }),
  });

export type FindingFilters = { provider?: string; severity?: string; specimen_id?: string; detection_type?: string };

export const useFindings = (filters: FindingFilters) => {
  const qs = new URLSearchParams({ limit: "100" });
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  return useQuery({
    queryKey: ["findings", filters],
    queryFn: ({ signal }) => apiRequest(`/api/findings?${qs.toString()}`, pageOf(SecurityFinding), { signal }),
  });
};

export const useJobs = () =>
  useQuery({
    queryKey: ["jobs"],
    queryFn: ({ signal }) => apiRequest("/api/classification-jobs?limit=50", pageOf(ClassificationJob), { signal }),
  });

export const useCustomIdentifiers = () =>
  useQuery({
    queryKey: ["custom-identifiers"],
    queryFn: ({ signal }) => apiRequest("/api/custom-identifiers", z.array(CustomIdentifier), { signal }),
  });

export const useUploadPolicy = () =>
  useQuery({ queryKey: ["upload-policy"], queryFn: ({ signal }) => apiRequest("/api/upload-policy", UploadPolicy, { signal }) });

const caseQuery = <T extends z.ZodType>(caseId: string, path: string, schema: T) =>
  ({
    queryKey: ["investigations", caseId, path],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      apiRequest(`/api/investigations/${encodeURIComponent(caseId)}/${path}`, schema, { signal }),
  }) as const;

export const useCaseAccess = (caseId: string) => useQuery(caseQuery(caseId, "access", AccessEvidence));
export const useCaseEncryption = (caseId: string) => useQuery(caseQuery(caseId, "encryption", EncryptionEvidence));
export const useCaseConsent = (caseId: string) => useQuery(caseQuery(caseId, "consent", ConsentEvidence));
export const useCaseGraph = (caseId: string) => useQuery(caseQuery(caseId, "graph", Graph));
export const useCaseReviews = (caseId: string) => useQuery(caseQuery(caseId, "reviews", z.array(ReviewDecision)));

export const usePreview = (specimenId: string | null | undefined) =>
  useQuery({
    queryKey: ["documents", specimenId ?? "", "preview"],
    enabled: Boolean(specimenId),
    queryFn: ({ signal }) => apiRequest(`/api/documents/${encodeURIComponent(specimenId!)}/preview`, DocumentPreview, { signal }),
  });

export type ThreatFilters = { q?: string; provider?: string; severity?: string; status?: string; sort?: string };

export const useThreats = (filters: ThreatFilters) => {
  const qs = new URLSearchParams({ limit: "100" });
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  return useQuery({
    queryKey: ["threats", filters],
    queryFn: ({ signal }) => apiRequest(`/api/threats/findings?${qs.toString()}`, pageOf(SecurityFinding), { signal }),
  });
};

export const useThreatDetail = (id: string | null) =>
  useQuery({
    queryKey: ["threats", "detail", id ?? ""],
    enabled: Boolean(id),
    queryFn: ({ signal }) => apiRequest(`/api/threats/findings/${encodeURIComponent(id!)}`, ThreatDetail, { signal }),
  });

export const useAttackPath = (id: string | null) =>
  useQuery({
    queryKey: ["threats", "graph", id ?? ""],
    enabled: Boolean(id),
    queryFn: ({ signal }) => apiRequest(`/api/threats/findings/${encodeURIComponent(id!)}/graph`, Graph, { signal }),
  });

export const usePosture = () =>
  useQuery({ queryKey: ["posture"], queryFn: ({ signal }) => apiRequest("/api/posture", Posture, { signal }) });

export const useAnalyses = (caseId: string | null) =>
  useQuery({
    queryKey: ["ai", "analyses", caseId ?? ""],
    enabled: Boolean(caseId),
    queryFn: ({ signal }) => apiRequest(`/api/ai/analyses?case_id=${encodeURIComponent(caseId!)}`, z.array(AnalysisRecord), { signal }),
  });

export const useAITools = () => useQuery({ queryKey: ["ai", "tools"], queryFn: ({ signal }) => apiRequest("/api/ai/tools", ToolsInfo, { signal }) });

export const useLabCatalogue = () =>
  useQuery({ queryKey: ["ai", "lab", "catalogue"], queryFn: ({ signal }) => apiRequest("/api/ai/security-lab/catalogue", LabCatalogue, { signal }) });

export const useLabRuns = () =>
  useQuery({ queryKey: ["ai", "lab", "runs"], queryFn: ({ signal }) => apiRequest("/api/ai/security-lab/runs", z.array(LabRun), { signal }) });

export type AuditFilters = { action?: string; result?: string; actor?: string; case_id?: string };
export const useAudit = (f: AuditFilters) => {
  const qs = new URLSearchParams({ limit: "100" });
  for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
  return useQuery({ queryKey: ["audit", f], queryFn: ({ signal }) => apiRequest(`/api/audit?${qs.toString()}`, AuditPage, { signal }) });
};
export const useReferrals = () => useQuery({ queryKey: ["referrals"], queryFn: ({ signal }) => apiRequest("/api/referrals", z.array(ReferralSummary), { signal }) });
export const useReferral = (id: string | null) =>
  useQuery({ queryKey: ["referrals", id ?? ""], enabled: Boolean(id), queryFn: ({ signal }) => apiRequest(`/api/referrals/${encodeURIComponent(id!)}`, ReferralDetail, { signal }) });
export const useAppMapping = () => useQuery({ queryKey: ["app-mapping"], queryFn: ({ signal }) => apiRequest("/api/compliance/app-mapping", AppMapping, { signal }) });
