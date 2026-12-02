import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const database = 'constellation_manager_priv_test';

function psql(args) {
    return execFileSync('sudo', ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
}

test('SQL rejects user_metadata manager escalation and keeps existing managers', () => {
    psql(['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${database}`]);
    psql(['-d', 'postgres', '-c', `CREATE DATABASE ${database}`]);
    try {
        const script = path.join(repoRoot, 'scripts/verify-manager-privilege.sql');
        const output = psql(['-d', database, '-f', script]);
        assert.match(output, /Local manager privilege checks passed/);
    } catch (error) {
        const stdout = error.stdout || '';
        const stderr = error.stderr || '';
        assert.fail(`${stdout}\n${stderr}\n${error.message}`);
    } finally {
        psql(['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${database}`]);
    }
});
