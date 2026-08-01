import type { CensusRecordStatus } from "./census-person-repository.ts";

export type RemoteSaveState = "idle" | "dirty" | "loading" | "saving" | "saved" | "error" | "unavailable";
export type SubmissionState = "idle" | "submitting" | "submitted" | "error";

export type PersistenceVisualState =
  | "unsaved"
  | "saving"
  | "saved"
  | "submitting"
  | "submitted"
  | "validated"
  | "save_error"
  | "submission_error"
  | "unavailable";

export function persistenceVisualState(input: {
  remoteSaveState: RemoteSaveState;
  submissionState: SubmissionState;
  recordStatus: CensusRecordStatus;
}): PersistenceVisualState {
  if (input.submissionState === "submitting") return "submitting";
  if (input.submissionState === "error") return "submission_error";
  if (input.remoteSaveState === "unavailable") return "unavailable";
  if (input.remoteSaveState === "error") return "save_error";
  if (input.remoteSaveState === "saving" || input.remoteSaveState === "loading") return "saving";
  if (input.remoteSaveState === "dirty" || input.remoteSaveState === "idle") return "unsaved";
  if (input.recordStatus === "validated") return "validated";
  if (input.submissionState === "submitted" || input.recordStatus === "submitted") return "submitted";
  if (input.remoteSaveState === "saved") return "saved";
  return "unsaved";
}

export function statusAfterReload(
  personStatus: CensusRecordStatus,
  validationStatus: string | null,
): CensusRecordStatus {
  if (personStatus === "validated" || validationStatus === "approved") return "validated";
  if (validationStatus && ["pending", "needs_information", "conflict"].includes(validationStatus)) return "submitted";
  return personStatus;
}
