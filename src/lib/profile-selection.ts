export function splitSelection(value: string): string[] {
  return value ? value.split("|").filter(Boolean) : [];
}

export function joinSelection(values: string[]): string {
  return [...new Set(values)].join("|");
}

export function reconcileShareableSkills(skills: string, shareable: string): {
  value: string;
  removed: boolean;
} {
  const allowed = new Set(splitSelection(skills));
  const current = splitSelection(shareable);
  const kept = current.filter((id) => allowed.has(id));
  return { value: joinSelection(kept), removed: kept.length !== current.length };
}
