export type ErrorCode =
  | "validation"
  | "authentication"
  | "hostKeyChanged"
  | "timeout"
  | "notFound"
  | "permissionDenied"
  | "processFailure"
  | "storage"
  | "internal";

export interface AppError {
  code: ErrorCode;
  message: string;
}

export function errorMessage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  )
    return error.message;
  return String(error);
}
