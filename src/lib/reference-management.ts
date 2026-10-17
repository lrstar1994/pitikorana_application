import type { ReferenceNode } from "./domain-types";

export type ReferenceRole = "agent" | "validator" | "admin";
export type ReferenceHistoryAction =
  | "created"
  | "modified"
  | "alias_added"
  | "parent_changed"
  | "status_changed"
  | "correction_requested";

export type ReferenceHistoryEntry = {
  id: string;
  nodeId: string;
  nodeName: string;
  action: ReferenceHistoryAction;
  oldValue: string;
  newValue: string;
  actor: string;
  createdAt: string;
};

export type ReferenceCorrectionRequest = {
  id: string;
  nodeId: string;
  currentValue: string;
  proposedValue: string;
  actor: string;
  status: "pending";
  createdAt: string;
};

export type ReferenceState = {
  nodes: ReferenceNode[];
  history: ReferenceHistoryEntry[];
  corrections: ReferenceCorrectionRequest[];
};

export type NewReferenceInput = {
  type: ReferenceNode["type"];
  name: string;
  alias?: string;
  parentId?: string;
  source?: string;
  confirmingPerson?: string;
  note?: string;
  sex?: "" | "male" | "female";
  spouseName?: string;
  spousePersonId?: string;
  spouseOriginVillage?: string;
};

export type ReferenceEditInput = {
  name: string;
  aliases: string;
  parentId?: string;
  source?: string;
  confirmingPerson?: string;
  note?: string;
};

const stamp = (now: Date) => now.toISOString();
const makeId = (prefix: string, now: Date) => `${prefix}-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;

export function withParentIds(nodes: ReferenceNode[], parentId?: string): ReferenceNode[] {
  return nodes.map((node) => ({
    ...node,
    parentId,
    children: withParentIds(node.children, node.id),
  }));
}

export function createReferenceState(nodes: ReferenceNode[]): ReferenceState {
  return { nodes: withParentIds(nodes), history: [], corrections: [] };
}

export function flattenReferences(nodes: ReferenceNode[]): ReferenceNode[] {
  return nodes.flatMap((node) => [node, ...flattenReferences(node.children)]);
}

export function referenceParentOptions(
  nodes: ReferenceNode[],
  type: ReferenceNode["type"],
  razambeId = "",
): ReferenceNode[] {
  const references = flattenReferences(nodes);
  if (type === "Taranaka") return references.filter((node) => node.type === "Razambe");
  if (type === "Sampana") {
    return references.filter((node) => node.type === "Taranaka" && (!razambeId || node.parentId === razambeId));
  }
  return [];
}

function updateNode(nodes: ReferenceNode[], nodeId: string, updater: (node: ReferenceNode) => ReferenceNode): ReferenceNode[] {
  return nodes.map((node) => node.id === nodeId
    ? updater(node)
    : { ...node, children: updateNode(node.children, nodeId, updater) });
}

function removeNode(nodes: ReferenceNode[], nodeId: string): { nodes: ReferenceNode[]; removed?: ReferenceNode } {
  let removed: ReferenceNode | undefined;
  const next = nodes.flatMap((node): ReferenceNode[] => {
    if (node.id === nodeId) {
      removed = node;
      return [];
    }
    const childResult = removeNode(node.children, nodeId);
    if (childResult.removed) removed = childResult.removed;
    return [{ ...node, children: childResult.nodes }];
  });
  return { nodes: next, removed };
}

function appendToParent(nodes: ReferenceNode[], parentId: string | undefined, child: ReferenceNode): ReferenceNode[] {
  if (!parentId) return [...nodes, { ...child, parentId: undefined }];
  return updateNode(nodes, parentId, (parent) => ({
    ...parent,
    children: [...parent.children, { ...child, parentId }],
  }));
}

function historyEntry(
  node: ReferenceNode,
  action: ReferenceHistoryAction,
  oldValue: string,
  newValue: string,
  actor: string,
  now: Date,
): ReferenceHistoryEntry {
  return {
    id: makeId("ref-history", now),
    nodeId: node.id,
    nodeName: node.name,
    action,
    oldValue,
    newValue,
    actor,
    createdAt: stamp(now),
  };
}

export function addReference(
  state: ReferenceState,
  input: NewReferenceInput,
  actor: string,
  now = new Date(),
): { state: ReferenceState; node: ReferenceNode } {
  const node: ReferenceNode = {
    id: makeId("reference", now),
    name: input.name.trim(),
    type: input.type,
    aliases: input.alias?.trim() || "—",
    parentId: input.parentId || undefined,
    source: input.source?.trim(),
    confirmingPerson: input.confirmingPerson?.trim(),
    note: input.note?.trim(),
    sex: input.sex === "male" || input.sex === "female" ? input.sex : "",
    spouseName: input.spouseName?.trim(),
    spousePersonId: input.spousePersonId,
    spouseOriginVillage: input.spouseOriginVillage?.trim(),
    status: "Mbola hohamarinina",
    count: 0,
    children: [],
  };
  return {
    node,
    state: {
      ...state,
      nodes: appendToParent(state.nodes, input.parentId, node),
      history: [
        historyEntry(node, "created", "—", node.name, actor, now),
        ...state.history,
      ],
    },
  };
}

export function addReferenceAlias(
  state: ReferenceState,
  nodeId: string,
  alias: string,
  actor: string,
  now = new Date(),
): ReferenceState {
  const node = flattenReferences(state.nodes).find((item) => item.id === nodeId);
  if (!node || !alias.trim()) return state;
  const current = node.aliases === "—" ? "" : node.aliases;
  const aliases = [current, alias.trim()].filter(Boolean).join(" / ");
  return {
    ...state,
    nodes: updateNode(state.nodes, nodeId, (item) => ({ ...item, aliases })),
    history: [historyEntry(node, "alias_added", node.aliases, aliases, actor, now), ...state.history],
  };
}

export function markReferencePending(
  state: ReferenceState,
  nodeId: string,
  actor: string,
  role: ReferenceRole,
  now = new Date(),
): ReferenceState {
  if (role === "agent") throw new Error("unauthorized");
  const node = flattenReferences(state.nodes).find((item) => item.id === nodeId);
  if (!node || node.status === "Mbola hohamarinina") return state;
  return {
    ...state,
    nodes: updateNode(state.nodes, nodeId, (item) => ({ ...item, status: "Mbola hohamarinina" })),
    history: [historyEntry(node, "status_changed", node.status, "Mbola hohamarinina", actor, now), ...state.history],
  };
}

export function editReference(
  state: ReferenceState,
  nodeId: string,
  input: ReferenceEditInput,
  actor: string,
  role: ReferenceRole,
  now = new Date(),
): ReferenceState {
  const node = flattenReferences(state.nodes).find((item) => item.id === nodeId);
  if (!node) return state;
  if (role === "agent") throw new Error("unauthorized");
  const proposed = JSON.stringify(input);
  const current = JSON.stringify({
    name: node.name,
    aliases: node.aliases,
    parentId: node.parentId,
    source: node.source,
    confirmingPerson: node.confirmingPerson,
    note: node.note,
  });
  if (node.status === "Voamarina") {
    const correction: ReferenceCorrectionRequest = {
      id: makeId("reference-correction", now),
      nodeId,
      currentValue: current,
      proposedValue: proposed,
      actor,
      status: "pending",
      createdAt: stamp(now),
    };
    return {
      ...state,
      corrections: [correction, ...state.corrections],
      history: [historyEntry(node, "correction_requested", current, proposed, actor, now), ...state.history],
    };
  }
  const moved = node.parentId !== (input.parentId || undefined);
  let nextNodes = state.nodes;
  if (moved) {
    const removed = removeNode(nextNodes, nodeId);
    nextNodes = appendToParent(removed.nodes, input.parentId, {
      ...(removed.removed ?? node),
      ...input,
      parentId: input.parentId || undefined,
    });
  } else {
    nextNodes = updateNode(nextNodes, nodeId, (item) => ({ ...item, ...input, parentId: input.parentId || undefined }));
  }
  const entries = [historyEntry(node, "modified", current, proposed, actor, now)];
  if (moved) entries.unshift(historyEntry(node, "parent_changed", node.parentId ?? "—", input.parentId ?? "—", actor, now));
  return { ...state, nodes: nextNodes, history: [...entries, ...state.history] };
}
