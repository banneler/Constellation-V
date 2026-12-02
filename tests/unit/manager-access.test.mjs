import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isServerAdmin, isServerManager, isTruthyRoleFlag } from '../../js/manager-access.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(relativePath) {
    return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

test('role flags accept the same truthy forms as the SQL helper', () => {
    for (const value of [true, 1, 2, 'true', ' TRUE ', 't', '1', 'yes']) {
        assert.equal(isTruthyRoleFlag(value), true, String(value));
    }
    for (const value of [false, 0, 'false', 'no', '', null, undefined, {}, []]) {
        assert.equal(isTruthyRoleFlag(value), false, String(value));
    }
});

test('user_metadata cannot grant manager or admin on the client', () => {
    const escalated = {
        id: 'rep',
        user_metadata: { is_manager: true, is_admin: true },
        app_metadata: {},
    };

    assert.equal(isServerManager(escalated, { is_manager: false }), false);
    assert.equal(isServerManager(escalated, null), false);
    assert.equal(isServerAdmin(escalated), false);
    assert.equal(isServerManager({ user_metadata: { is_manager: 'yes' } }, { is_manager: false }), false);
    assert.equal(isServerAdmin({ user_metadata: { is_admin: 'true' }, app_metadata: { is_admin: false } }), false);
});

test('existing managers and app_metadata admins keep access', () => {
    const manager = {
        id: 'john',
        user_metadata: { is_manager: false },
        app_metadata: {},
    };
    assert.equal(isServerManager(manager, { is_manager: true }), true);
    assert.equal(isServerManager({ app_metadata: { is_manager: 'yes' } }, { is_manager: false }), true);
    assert.equal(isServerAdmin({ app_metadata: { is_admin: true }, user_metadata: {} }), true);
    assert.equal(isServerManager({ app_metadata: { is_manager: false } }, { is_manager: false }), false);
});

test('client, edge, and SQL helpers do not authorize from user_metadata', () => {
    const shared = read('js/shared_constants.js');
    const deals = read('js/deals.js');
    const admin = read('js/admin.js');
    const insights = read('js/insights.js');
    const edge = read('supabase/functions/admin-user-deactivation/index.ts');
    const edgeHelper = read('supabase/functions/_shared/manager-access.ts');
    const helpers = read('sql/manager_helpers.sql');
    const reassign = read('sql/reassign_account_to_user.sql');
    const migration = read('supabase/migrations/20261202180000_lock_manager_authorization.sql');

    assert.equal(shared.includes('user_metadata?.is_manager'), false);
    assert.equal(shared.includes('user_metadata.is_manager'), false);
    assert.match(shared, /isServerManager\(user, currentUserProfile\)/);
    const upsertStart = shared.indexOf('.upsert({', shared.indexOf('modal-monthly-quota'));
    const upsertBody = shared.slice(upsertStart, shared.indexOf('}, { onConflict:', upsertStart));
    assert.equal(upsertBody.includes('is_manager'), false);
    assert.match(upsertBody, /full_name: fullName/);
    assert.match(upsertBody, /monthly_quota: Number\(monthlyQuota\)/);

    assert.equal(deals.includes('user_metadata?.is_manager'), false);
    assert.equal(deals.includes('user_metadata.is_manager'), false);
    assert.match(deals, /state\.isManager = appState\.isManager === true/);

    assert.equal(admin.includes('user_metadata?.is_admin'), false);
    assert.match(admin, /isServerAdmin\(state\.currentUser\)/);
    assert.match(admin, /set_user_manager_flag/);

    assert.equal(insights.includes('user_metadata?.is_admin'), false);
    assert.match(insights, /isServerAdmin\(state\.currentUser\)/);

    assert.equal(edge.includes('user_metadata'), false);
    assert.match(edge, /isServerAdmin\(user\)/);
    assert.equal(edgeHelper.includes('user_metadata'), false);
    assert.match(edgeHelper, /app_metadata\?\.is_admin/);

    assert.equal(helpers.includes("-> 'user_metadata'"), false);
    assert.equal(reassign.includes("-> 'user_metadata'"), false);

    const isManagerFn = migration.slice(
        migration.indexOf('create or replace function public.is_manager()'),
        migration.indexOf('revoke all on function public.is_manager()')
    );
    assert.equal(isManagerFn.includes('user_metadata'), false);
    assert.match(isManagerFn, /app_metadata/);

    const syncFn = migration.slice(
        migration.indexOf('create or replace function public.sync_user_manager_status()'),
        migration.indexOf('revoke all on function public.sync_user_manager_status()')
    );
    assert.equal(syncFn.includes('is_manager_from_jwt_meta(new.raw_user_meta_data)'), false);
    assert.match(syncFn, /is_manager_from_jwt_meta\(new\.raw_app_meta_data\)/);

    const backfillAt = migration.indexOf('one-time backfill from legacy metadata');
    assert.ok(backfillAt > migration.indexOf('create or replace function public.is_manager()'));
    assert.match(migration.slice(backfillAt), /raw_user_meta_data/);
    assert.match(migration, /user_quotas_manager_flag_no_self_escalation/);
    assert.match(migration, /grant execute on function public\.is_manager\(\) to authenticated, anon, service_role/);
    assert.match(migration, /grant execute on function public\.set_user_manager_flag\(uuid, boolean\) to authenticated, service_role/);
});
