export type PersonEntryMode = "guided" | "grouped";
export type PersonEntryValues = Record<string, string>;

export type PersonEntryDraft = {
  values: PersonEntryValues;
  situation: string;
  mode: PersonEntryMode;
  guidedStep: number;
  openSections: Record<string, boolean>;
  lastSaved: string;
  status: "draft" | "pending_validation";
};

export function switchPersonEntryMode(draft: PersonEntryDraft, mode: PersonEntryMode): PersonEntryDraft {
  return { ...draft, mode, values: { ...draft.values }, openSections: { ...draft.openSections } };
}

export function updateReferenceCascade(
  values: PersonEntryValues,
  type: "Razambe" | "Taranaka" | "Sampana",
  value: string,
): PersonEntryValues {
  if (type === "Razambe") return { ...values, razambe: value, taranaka: "", sampana: "" };
  if (type === "Taranaka") return { ...values, taranaka: value, sampana: "" };
  return { ...values, sampana: value };
}

export function restorePersonEntryDraft(
  draft: Partial<PersonEntryDraft> | null,
  preferredMode: PersonEntryMode = "guided",
): PersonEntryDraft {
  return {
    values: { ...(draft?.values ?? {}) },
    situation: draft?.situation ?? "choice-0",
    mode: draft?.mode ?? preferredMode,
    guidedStep: Math.max(0, Math.min(2, draft?.guidedStep ?? 0)),
    openSections: { ...(draft?.openSections ?? {}) },
    lastSaved: draft?.lastSaved ?? "--:--",
    status: draft?.status ?? "draft",
  };
}
