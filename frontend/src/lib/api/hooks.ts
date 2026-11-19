"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "./client";
import {
  Annotation,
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
