export const systemRoleCodes = [
  "member",
  "census_agent",
  "genealogy_validator",
  "functional_admin",
  "technical_admin",
  "fundraising_manager",
  "finance_validator",
] as const;

export type SystemRoleCode = typeof systemRoleCodes[number];
export type RoleScopeType = "global" | "razambe" | "taranaka" | "sampana";

export type RoleAssignment = {
  roleCode: SystemRoleCode;
  scopeType: RoleScopeType;
  scopeNodeId: string | null;
  startsAt: string;
  endsAt: string | null;
  active: boolean;
};

export type ProtectedArea =
  | "census"
  | "person"
  | "reference"
  | "validation"
  | "functional_admin"
  | "project_management"
  | "export";

const accessMatrix: Record<ProtectedArea, readonly SystemRoleCode[]> = {
  census: ["census_agent", "functional_admin"],
  person: ["member", "census_agent", "genealogy_validator", "functional_admin"],
  reference: ["member", "census_agent", "genealogy_validator", "functional_admin"],
  validation: ["genealogy_validator", "functional_admin"],
  functional_admin: ["functional_admin"],
  project_management: ["fundraising_manager"],
  export: ["functional_admin"],
};

export function activeRoleCodes(assignments: RoleAssignment[], at = new Date()): SystemRoleCode[] {
  const time = at.getTime();
  return [...new Set(assignments
    .filter((assignment) => {
      if (!assignment.active) return false;
      if (new Date(assignment.startsAt).getTime() > time) return false;
      return !assignment.endsAt || new Date(assignment.endsAt).getTime() > time;
    })
    .map((assignment) => assignment.roleCode))];
}

export function canAccessArea(roles: readonly SystemRoleCode[], area: ProtectedArea): boolean {
  return accessMatrix[area].some((role) => roles.includes(role));
}

export function canManageFinance(roles: readonly SystemRoleCode[]): boolean {
  return roles.includes("fundraising_manager") || roles.includes("finance_validator");
}

export function canConfirmContribution(roles: readonly SystemRoleCode[]): boolean {
  return roles.includes("finance_validator");
}

export function canManageRoles(roles: readonly SystemRoleCode[]): boolean {
  return roles.includes("functional_admin");
}

export function roleAppliesToNode(
  assignment: RoleAssignment,
  nodeId: string,
  ancestorNodeIds: readonly string[],
): boolean {
  if (!assignment.active) return false;
  if (assignment.scopeType === "global") return true;
  if (!assignment.scopeNodeId) return false;
  return assignment.scopeNodeId === nodeId || ancestorNodeIds.includes(assignment.scopeNodeId);
}

export const authorizationMatrix = accessMatrix;
