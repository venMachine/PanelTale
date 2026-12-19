import { AITunnelError } from "../aitunnel";

export const MODEL_CANDIDATES = ["gpt-image-2.6-sunburst", "flux-3-image", "flux-3-1-image"] as const;
export type CandidateModelId = (typeof MODEL_CANDIDATES)[number];
export type AvailabilityStatus = "available" | "unavailable" | "unknown";

export type AvailabilityResult = {
  status: AvailabilityStatus;
  reason?: string;
  requestId?: string;
};

export interface AvailabilityChecker {
  check(modelId: CandidateModelId): Promise<AvailabilityResult>;
}

export const AVAILABILITY_PROBE_MODE = "planned_generation" as const;

export function availabilityFromError(error: unknown): AvailabilityResult {
  if (error instanceof AITunnelError) {
    if (["model_unavailable", "model_not_found", "provider_unavailable", "service_unavailable"].includes(error.code ?? "")) {
      return { status: "unavailable", reason: error.message, requestId: error.requestId };
    }
    return { status: "unknown", reason: error.message, requestId: error.requestId };
  }
  if (error instanceof Error && error.name === "AbortError") {
    return { status: "unknown", reason: "Availability check timed out" };
  }
  return { status: "unknown", reason: error instanceof Error ? error.message : "Unknown availability error" };
}
