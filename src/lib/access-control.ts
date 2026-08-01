import type { SystemRoleCode } from "./authorization.ts";

export type LoginIdentifier =
  | { kind: "email"; value: string }
  | { kind: "phone"; value: string };

export type AccessStatus = "active" | "pending" | "disabled";

export function parseLoginIdentifier(rawValue: string): LoginIdentifier | null {
  const value = rawValue.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { kind: "email", value: value.toLowerCase() };
  }

  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const compact = value.replace(/[\s().-]/g, "");
  if (/^0\d{9}$/.test(compact)) {
    return { kind: "phone", value: `+261${compact.slice(1)}` };
  }
  if (/^261\d{9}$/.test(compact)) {
    return { kind: "phone", value: `+${compact}` };
  }
  if (/^\+261\d{9}$/.test(compact)) {
    return { kind: "phone", value: compact };
  }
  return null;
}

export function defaultRouteForRoles(roles: readonly SystemRoleCode[]): string {
  if (roles.includes("functional_admin")) return "/admin";
  if (roles.includes("census_agent")) return "/fanisana/hikaroka";
  if (roles.includes("genealogy_validator")) return "/fanamarinana";
  if (roles.includes("member")) return "/razambe-taranaka-sampana";
  if (roles.includes("fundraising_manager") || roles.includes("finance_validator")) {
    return "/razambe-taranaka-sampana";
  }
  return "/decouvrir";
}

export function passwordRuleErrors(password: string): string[] {
  const errors: string[] = [];
  if (password.length < 10) errors.push("length");
  if (!/[a-z]/.test(password)) errors.push("lowercase");
  if (!/[A-Z]/.test(password)) errors.push("uppercase");
  if (!/\d/.test(password)) errors.push("number");
  return errors;
}

export function maskContact(value: string | null | undefined): string {
  if (!value) return "Non renseigné";
  const at = value.indexOf("@");
  if (at > 0) {
    const local = value.slice(0, at);
    const domain = value.slice(at + 1);
    return `${local.slice(0, 2)}${"•".repeat(Math.max(2, local.length - 2))}@${domain}`;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `${value.startsWith("+") ? "+" : ""}${"•".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}
