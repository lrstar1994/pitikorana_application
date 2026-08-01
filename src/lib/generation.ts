export type ParentLink = { parentId: string; childId: string; validated: boolean };

export function calculateGeneration(
  referencePersonId: string,
  targetPersonId: string,
  links: ParentLink[],
): number | null {
  if (referencePersonId === targetPersonId) return 1;
  const queue: Array<{ id: string; generation: number }> = [{ id: referencePersonId, generation: 1 }];
  const visited = new Set([referencePersonId]);
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    for (const link of links) {
      if (!link.validated || link.parentId !== current.id || visited.has(link.childId)) continue;
      const generation = current.generation + 1;
      if (link.childId === targetPersonId) return generation;
      visited.add(link.childId);
      queue.push({ id: link.childId, generation });
    }
  }
  return null;
}
