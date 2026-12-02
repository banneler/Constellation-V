import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { AI_PROMPT_FIELDS, buildCognitoBasePrompt, formatSenderLine, layerUserPromptOverrides, NEUTRAL_EXPORT_BRAND, normalizeGlobalSettings, productContextLabel, resolveExportBrand, resolveSystemPrompt, salesforceAccountUrl, salesforceTaskUrl, shouldShowFiberToolkit, signaturePlaceholder } from '../../js/org-global-settings-core.mjs';

const require = createRequire(import.meta.url);
process.env.SUPABASE_URL = 'https://supabase.test';
process.env.SUPABASE_ANON_KEY = 'anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.GEMINI_API_KEY = 'test-gemini-key';

const { withDynamicPrompts } = require('../../api/_lib/gemini.js');
const {
    loadOrgGlobalSettings,
    resetOrgGlobalSettingsCacheForTests,
    resolveRouteSystemPrompt,
} = require('../../api/_lib/org-global-settings.js');

const BANNED = /rightfiber|great plains|gpcom|stinkham/i;

test('missing settings row uses a neutral prompt and does not show fiber tools', () => {
    const settings = normalizeGlobalSettings(null);
    const prompt = resolveSystemPrompt('contacts-email', settings);
    assert.equal(settings.availability, 'missing');
    assert.equal(settings.fiberProposalsEnabled, false);
    assert.equal(shouldShowFiberToolkit(settings), false);
    assert.match(prompt, /sales emails/i);
    assert.doesNotMatch(prompt, BANNED);
    assert.equal(settings.salesforceBaseUrl, '');
    assert.equal(salesforceAccountUrl(settings, '001xx'), '');
});

test('a failed settings read keeps fiber tools available and still resolves a prompt', async () => {
    resetOrgGlobalSettingsCacheForTests();
    const originalFetch = global.fetch;
    global.fetch = async () => {
        throw new Error('relation public.org_global_settings does not exist');
    };
    try {
        const settings = await loadOrgGlobalSettings({ force: true });
        const resolved = await resolveRouteSystemPrompt('agenda-generation');
        assert.equal(settings.availability, 'unavailable');
        assert.equal(shouldShowFiberToolkit(settings), true);
        assert.match(resolved.systemPrompt, /account executive/i);
        assert.doesNotMatch(resolved.systemPrompt, BANNED);
    } finally {
        global.fetch = originalFetch;
        resetOrgGlobalSettingsCacheForTests();
    }
});

test('admin default wins over the neutral prompt and user overrides layer after it', () => {
    const settings = normalizeGlobalSettings({
        company_name: 'Northwind',
        fiber_proposals_enabled: true,
        ai_prompts: {
            'contacts-email': 'Write emails for Northwind. Be brief.',
        },
    });
    const base = resolveSystemPrompt('contacts-email', settings);
    const layered = withDynamicPrompts(base, {
        globalPrompt: 'User global: shorter sentences.',
        functionPrompt: 'User function: mention timing.',
    });
    const helperLayer = layerUserPromptOverrides(base, {
        globalPrompt: 'User global: shorter sentences.',
        functionPrompt: 'User function: mention timing.',
    });

    assert.equal(base, 'Write emails for Northwind. Be brief.');
    assert.equal(shouldShowFiberToolkit(settings), true);
    assert.ok(layered.indexOf('Write emails for Northwind') < layered.indexOf('shorter sentences'));
    assert.ok(layered.indexOf('shorter sentences') < layered.indexOf('mention timing'));
    assert.match(helperLayer, /mention timing/);
    assert.doesNotMatch(layered, BANNED);
});

test('company identity is prepended only when the prompt does not already name the company', () => {
    const settings = normalizeGlobalSettings({ company_name: 'Northwind' });
    const prompt = resolveSystemPrompt('agenda-generation', settings);
    assert.match(prompt, /^You represent Northwind\./);
    assert.match(prompt, /Senior Account Executive/);
    assert.equal(prompt.indexOf('You represent Northwind'), prompt.lastIndexOf('You represent Northwind'));
});

test('every neutral AI fallback is free of customer branding', () => {
    const settings = normalizeGlobalSettings(null);
    for (const field of AI_PROMPT_FIELDS) {
        const prompt = field.id === 'cognito-client-base'
            ? buildCognitoBasePrompt(settings)
            : resolveSystemPrompt(field.id, settings);
        assert.ok(prompt.length > 40, field.id);
        assert.doesNotMatch(prompt, BANNED, field.id);
    }
});

test('sender line, product label, and signature placeholder stay neutral until configured', () => {
    const empty = normalizeGlobalSettings(null);
    assert.equal(formatSenderLine({}, empty), '');
    assert.equal(formatSenderLine({ title: 'Account Executive' }, empty), 'Sender: representative, Account Executive');
    assert.equal(productContextLabel(empty), 'Product context');
    assert.match(signaturePlaceholder(empty), /Alex Rivera/);
    assert.doesNotMatch(signaturePlaceholder(empty), BANNED);

    const named = normalizeGlobalSettings({
        company_name: 'Northwind',
        company_short_name: 'NW',
        signature_placeholder: 'Pat Lee\nNorthwind',
    });
    assert.equal(formatSenderLine({ title: 'AE' }, named), 'Sender: Northwind representative, AE');
    assert.equal(productContextLabel(named), 'NW context');
    assert.equal(signaturePlaceholder(named), 'Pat Lee\nNorthwind');
});

test('export brand and Salesforce URLs use settings or safe empty fallbacks', () => {
    const neutral = resolveExportBrand(normalizeGlobalSettings(null));
    assert.equal(neutral.companyName, '');
    assert.equal(neutral.logoWhite, '');
    assert.equal(neutral.navyDark, NEUTRAL_EXPORT_BRAND.navyDark);
    assert.notEqual(neutral.navyDark.toLowerCase(), '#051b2d');

    const branded = resolveExportBrand(normalizeGlobalSettings({
        company_name: 'Northwind',
        brand: {
            teal: '#112233',
            navyDark: 'red',
            logoWhite: 'assets/logo-white.png',
            logoNavy: 'javascript:alert(1)',
        },
        salesforce_base_url: 'https://example.lightning.force.com/',
        salesforce_quote_report_url: 'http://insecure.example/report',
    }));
    assert.equal(branded.companyName, 'Northwind');
    assert.equal(branded.teal, '#112233');
    assert.equal(branded.navyDark, NEUTRAL_EXPORT_BRAND.navyDark);
    assert.equal(branded.logoWhite, 'assets/logo-white.png');
    assert.equal(branded.logoNavy, '');

    const settings = normalizeGlobalSettings({
        salesforce_base_url: 'https://example.lightning.force.com/',
        salesforce_quote_report_url: 'http://insecure.example/report',
    });
    assert.equal(
        salesforceAccountUrl(settings, '001xx'),
        'https://example.lightning.force.com/lightning/r/Account/001xx/view'
    );
    assert.equal(settings.salesforceQuoteReportUrl, '');
    assert.match(salesforceTaskUrl(settings, { subject: 'Intro', type: 'Email', sf_account_locator: '001xx' }), /lightning\/o\/Task\/new/);
});

test('migration grants authenticated read and manager-limited writes', async () => {
    const sql = await readFile(new URL('../../supabase/migrations/20261202180000_org_global_settings.sql', import.meta.url), 'utf8');
    assert.match(sql, /grant select, insert, update, delete on table public\.org_global_settings to authenticated/i);
    assert.match(sql, /grant select, insert, update, delete on table public\.org_global_settings to service_role/i);
    assert.match(sql, /enable row level security/i);
    assert.match(sql, /for select\s+to authenticated\s+using \(true\)/i);
    assert.match(sql, /user_quotas/);
    assert.doesNotMatch(sql, /user_metadata' ->> 'is_manager'/);
    assert.doesNotMatch(sql, /rightfiber|great plains|gpcom/i);
});

test('runtime AI and brand files do not hardcode the previous customer', async () => {
    const files = [
        'api/ai/generate-agenda.js',
        'api/ai/generate-custom-suggestion.js',
        'api/ai/generate-presentation-highlight.js',
        'api/ai/generate-prospect-email.js',
        'api/ai/generate-sequence-steps.js',
        'api/ai/generate-social-post.js',
        'api/ai/get-account-briefing.js',
        'api/ai/get-activity-insight.js',
        'api/ai/get-daily-briefing.js',
        'api/ai/get-gemini-suggestion.js',
        'api/ai/refine-social-post.js',
        'js/cognito.js',
        'js/shared_constants.js',
        'js/accounts.js',
        'js/account-plan-export-brand.js',
        'js/org-global-settings-core.mjs',
        'social_hub.html',
        'ai-admin.html',
        'supabase/functions/generate-agenda/index.ts',
        'supabase/functions/generate-presentation-highlight/index.ts',
    ];
    for (const relativePath of files) {
        const source = await readFile(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
        assert.doesNotMatch(source, BANNED, relativePath);
    }
});
