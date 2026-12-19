import { AITunnelError } from "../aitunnel";
import { GenerationProfileError } from "./profile";

export type GenerationErrorCode =
  | "MODEL_UNAVAILABLE"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "PROVIDER_ERROR"
  | "INVALID_RESPONSE"
  | "CORRUPT_IMAGE"
  | "UNSUPPORTED_PARAMETERS"
  | "PARTIAL_RESULT";

export function classifyGenerationError(error: unknown, partial = false): GenerationErrorCode {
  if (partial) return "PARTIAL_RESULT";
  if (error instanceof GenerationProfileError) return "UNSUPPORTED_PARAMETERS";
  if (error instanceof AITunnelError) {
    if (["model_unavailable", "model_not_found"].includes(error.code ?? "")) return "MODEL_UNAVAILABLE";
    if (["unsupported_parameter", "unsupported_parameters", "invalid_parameters"].includes(error.code ?? "")) return "UNSUPPORTED_PARAMETERS";
    if (["no_image", "invalid_json"].includes(error.code ?? "")) return "INVALID_RESPONSE";
    if (error.code === "invalid_image") return "CORRUPT_IMAGE";
    if (error.code === "provider_error") return "PROVIDER_ERROR";
    if (error.status >= 400) return "HTTP_ERROR";
  }
  if (error instanceof Error && error.name === "AbortError") return "TIMEOUT";
  return "PROVIDER_ERROR";
}
