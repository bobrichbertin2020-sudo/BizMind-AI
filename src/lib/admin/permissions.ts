import type { UserRole } from "@/types/database";

/**
 * Admin portal permission matrix.
 * Mirrors the RLS helpers in supabase/migrations/010_admin_portal.sql:
 *   is_platform_admin()  -> PLATFORM_ADMIN
 *   is_research_staff()  -> PLATFORM_ADMIN, RESEARCH_ADMIN
 *   is_support_staff()   -> PLATFORM_ADMIN, SUPPORT_AGENT
 * The UI hides what a role can't do; the database enforces it.
 */
export const STAFF_ROLES = ["PLATFORM_ADMIN", "RESEARCH_ADMIN", "SUPPORT_AGENT"] as const satisfies readonly UserRole[];

const PLATFORM: UserRole[] = ["PLATFORM_ADMIN"];
const RESEARCH: UserRole[] = ["PLATFORM_ADMIN", "RESEARCH_ADMIN"];
const SUPPORT: UserRole[] = ["PLATFORM_ADMIN", "SUPPORT_AGENT"];
const STAFF: UserRole[] = [...STAFF_ROLES];

export const PERMISSIONS = {
  "overview.view": STAFF,

  "users.view": SUPPORT,
  "users.manage": PLATFORM,

  "businesses.view": SUPPORT,
  "businesses.manage": PLATFORM,

  "billing.view": SUPPORT,
  "billing.manage": PLATFORM,

  "research.view": RESEARCH,
  "research.manage": RESEARCH,

  "ai.view": RESEARCH,
  "ai.manage": PLATFORM,

  "reference.view": PLATFORM,
  "reference.manage": PLATFORM,

  "audit.view": PLATFORM,

  "notifications.send": PLATFORM,
} as const satisfies Record<string, UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function isStaffRole(role: UserRole | null | undefined): boolean {
  return !!role && (STAFF_ROLES as readonly UserRole[]).includes(role);
}

export function can(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly UserRole[]).includes(role);
}

export const ALL_ROLES: UserRole[] = [
  "INDIVIDUAL_USER",
  "BUSINESS_STAFF",
  "BUSINESS_MANAGER",
  "ORGANIZATION_OWNER",
  "SUPPORT_AGENT",
  "RESEARCH_ADMIN",
  "PLATFORM_ADMIN",
];

export function roleLabel(role: string): string {
  return role.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
