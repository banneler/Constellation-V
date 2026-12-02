// Server-controlled manager/admin checks.
// user_metadata is writable by the signed-in user via auth.updateUser({ data })
// and must never be treated as an authorization source.

export function isTruthyRoleFlag(value) {
    if (value === true) return true;
    if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
    if (typeof value === 'string') {
        return ['true', 't', '1', 'yes'].includes(value.trim().toLowerCase());
    }
    return false;
}

/** True when user_quotas or app_metadata says this user is a manager. */
export function isServerManager(user, quota) {
    return quota?.is_manager === true || isTruthyRoleFlag(user?.app_metadata?.is_manager);
}

/** True when app_metadata says this user is an admin. */
export function isServerAdmin(user) {
    return isTruthyRoleFlag(user?.app_metadata?.is_admin);
}
