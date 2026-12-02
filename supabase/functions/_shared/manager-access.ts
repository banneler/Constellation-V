// Keep in sync with js/manager-access.mjs.
// Editable profile claims are not an authorization source. Read app_metadata only.

export function isTruthyRoleFlag(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return Number.isFinite(value) && value !== 0;
  if (typeof value === "string") {
    return ["true", "t", "1", "yes"].includes(value.trim().toLowerCase());
  }
  return false;
}

export function isServerAdmin(user: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  return isTruthyRoleFlag(user?.app_metadata?.is_admin);
}
