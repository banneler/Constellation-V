import {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    formatDate,
    setupModalListeners,
    showModal,
    hideModal,
    loadSVGs,
    initializeAppState,
    hideGlobalLoader,
    injectGlobalNavigation,
    setupUserMenuAndAuth,
    setupGlobalSearch,
    checkAndSetNotifications,
    updateActiveNavLink,
    showToast
} from './shared_constants.js';
import { applyPathfinderNavigation } from './pathfinder-feature.mjs';
import { AI_PROMPT_FIELDS } from './org-global-settings-core.mjs';
import { applyFiberToolkitNavigation, loadOrgGlobalSettings } from './org-global-settings.js';

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let state = {
    currentUser: null,
    allUsers: [],
    allTemplates: [],
    allSequences: [],
    activityLog: [],
    dealStages: [],
    activityTypes: [],
    orgSettings: { email_calendar_enabled: false, pathfinder_enabled: false },
    scriptLogs: [],
    reassignmentAccounts: [],
    reassignmentAccountsLoading: false,
    currentView: 'user-management',
    contentView: 'templates',
};

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const loadAllDataForView = async () => {
    document.body.classList.add('loading');
    switch (state.currentView) {
        case 'user-management': await loadUserData(); break;
        case 'content-management': await loadContentData(); break;
        case 'script-logs': await loadScriptLogs(); break;
        case 'settings': await loadSettingsData(); break;
    }
    document.body.classList.remove('loading');
};

async function loadSettingsData() {
    const [
        { data: stages, error: stagesError },
        { data: types, error: typesError },
        { data: orgSettings, error: orgError },
    ] = await Promise.all([
        supabase.from('deal_stages').select('*').order('sort_order'),
        supabase.from('activity_types').select('*').order('type_name'),
        supabase.from('org_settings').select('*').eq('id', 1).maybeSingle(),
    ]);

    if (stagesError || typesError) {
        alert('Error loading settings: ' + (stagesError?.message || typesError?.message));
        return;
    }
    if (orgError) {
        console.warn('org_settings load failed (migration may be pending):', orgError.message);
    }

    state.dealStages = stages || [];
    state.activityTypes = types || [];
    state.orgSettings = orgSettings || { id: 1, email_calendar_enabled: false, pathfinder_enabled: false };
    state.globalSettings = await loadOrgGlobalSettings(supabase, { force: true });
    renderSettingsPage();
    renderGlobalSettings();
}

function renderSettingsPage() {
    const dealStagesList = document.getElementById('deal-stages-list');
    const activityTypesList = document.getElementById('activity-types-list');

    if (!dealStagesList || !activityTypesList) return;

    dealStagesList.innerHTML = state.dealStages.map(stage => `
        <li data-id="${stage.id}" class="settings-list-item">
            <span>${stage.stage_name}</span>
            <button class="btn-danger btn-sm delete-setting-btn" data-type="deal_stage">&times;</button>
        </li>
    `).join('');

    activityTypesList.innerHTML = state.activityTypes.map(type => `
        <li data-id="${type.id}" class="settings-list-item">
            <span>${type.type_name}</span>
            <button class="btn-danger btn-sm delete-setting-btn" data-type="activity_type">&times;</button>
        </li>
    `).join('');

    const toggle = document.getElementById('email-calendar-enabled-toggle');
    const hint = document.getElementById('email-calendar-enabled-hint');
    const enabled = Boolean(state.orgSettings?.email_calendar_enabled);
    if (toggle) toggle.checked = enabled;
    if (hint) {
        hint.textContent = enabled
            ? 'On — users can connect Google/Outlook; send & calendar use connected accounts.'
            : 'Currently off — mailto only.';
    }

    const pathfinderToggle = document.getElementById('pathfinder-enabled-toggle');
    const pathfinderHint = document.getElementById('pathfinder-enabled-hint');
    const pathfinderEnabled = Boolean(state.orgSettings?.pathfinder_enabled);
    if (pathfinderToggle) pathfinderToggle.checked = pathfinderEnabled;
    if (pathfinderHint) {
        pathfinderHint.textContent = pathfinderEnabled
            ? 'On — Pathfinder queue and account discovery controls are available.'
            : 'Currently off — discovery is hidden.';
    }
}

async function handleIntegrationsToggle(e) {
    const enabled = Boolean(e.target.checked);
    const previous = Boolean(state.orgSettings?.email_calendar_enabled);
    const hint = document.getElementById('email-calendar-enabled-hint');
    if (hint) hint.textContent = 'Saving…';

    const { data, error } = await supabase
        .from('org_settings')
        .upsert(
            {
                id: 1,
                email_calendar_enabled: enabled,
                updated_by: state.currentUser?.id || null,
            },
            { onConflict: 'id' }
        )
        .select('*')
        .maybeSingle();

    if (error) {
        e.target.checked = previous;
        alert('Could not update integrations setting: ' + error.message);
        if (hint) {
            hint.textContent = previous
                ? 'On — users can connect Google/Outlook; send & calendar use connected accounts.'
                : 'Currently off — mailto only.';
        }
        return;
    }

    state.orgSettings = data || { id: 1, email_calendar_enabled: enabled };
    if (hint) {
        hint.textContent = enabled
            ? 'On — users can connect Google/Outlook; send & calendar use connected accounts.'
            : 'Currently off — mailto only.';
    }
}

async function handlePathfinderToggle(e) {
    const enabled = Boolean(e.target.checked);
    const previous = Boolean(state.orgSettings?.pathfinder_enabled);
    const hint = document.getElementById('pathfinder-enabled-hint');
    if (hint) hint.textContent = 'Saving…';

    const { data, error } = await supabase
        .from('org_settings')
        .upsert(
            {
                id: 1,
                pathfinder_enabled: enabled,
                updated_by: state.currentUser?.id || null,
            },
            { onConflict: 'id' }
        )
        .select('*')
        .single();

    if (error) {
        e.target.checked = previous;
        if (hint) hint.textContent = previous
            ? 'On — Pathfinder queue and account discovery controls are available.'
            : 'Currently off — discovery is hidden.';
        showToast(`Unable to update Pathfinder: ${error.message}`, 'error');
        return;
    }

    state.orgSettings = data || { ...state.orgSettings, pathfinder_enabled: enabled };
    applyPathfinderNavigation(document, enabled);
    if (hint) hint.textContent = enabled
        ? 'On — Pathfinder queue and account discovery controls are available.'
        : 'Currently off — discovery is hidden.';
    showToast(`Pathfinder ${enabled ? 'enabled' : 'disabled'}.`, 'success');
}

function fieldValue(id) {
    return document.getElementById(id)?.value?.trim() || '';
}

function setFieldValue(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value ?? '';
}

function compactObject(source) {
    return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== '' && value != null && !Number.isNaN(value)));
}

function renderGlobalSettings() {
    const settings = state.globalSettings;
    const status = document.getElementById('org-global-settings-status');
    const save = document.getElementById('org-global-settings-save');
    if (!settings || settings.availability === 'unavailable') {
        if (status) {
            status.textContent = 'Global settings are not available yet. Apply the org_global_settings migration, then reload. Until then, AI and exports use neutral defaults and fiber tools stay available.';
        }
        if (save) save.disabled = true;
        return;
    }
    if (save) save.disabled = false;
    if (status) {
        status.textContent = settings.availability === 'missing'
            ? 'No settings row yet. Saving creates the CRM-wide defaults.'
            : 'Per-user AI guidance in User Settings is unchanged by this form.';
    }

    setFieldValue('org-company-name', settings.companyName);
    setFieldValue('org-company-short-name', settings.companyShortName);
    setFieldValue('org-salesforce-base-url', settings.salesforceBaseUrl);
    setFieldValue('org-salesforce-report-url', settings.salesforceQuoteReportUrl);
    setFieldValue('org-sharepoint-url', settings.sharepointGraphicsUrl);
    setFieldValue('org-proofing-email', settings.proofingEmail);
    setFieldValue('org-signature-placeholder', settings.signaturePlaceholder);
    const brand = settings.brand || {};
    setFieldValue('org-brand-navy-dark', brand.navyDark || '');
    setFieldValue('org-brand-navy-deep', brand.navyDeep || '');
    setFieldValue('org-brand-teal', brand.teal || '');
    setFieldValue('org-brand-lime', brand.lime || '');
    setFieldValue('org-brand-gray', brand.gray || '');
    setFieldValue('org-brand-text', brand.textDark || '');
    setFieldValue('org-brand-font-heading', brand.fontHeading || '');
    setFieldValue('org-brand-font-body', brand.fontBody || '');
    setFieldValue('org-brand-logo-white', brand.logoWhite || '');
    setFieldValue('org-brand-logo-navy', brand.logoNavy || '');
    setFieldValue('org-brand-logo-width', brand.logoNaturalWidth || '');
    setFieldValue('org-brand-logo-height', brand.logoNaturalHeight || '');
    const proposal = settings.proposalBrand || {};
    setFieldValue('org-proposal-name', proposal.name || '');
    setFieldValue('org-proposal-logo', proposal.logoFile || proposal.logo_file || '');
    setFieldValue('org-proposal-title-stem', proposal.titleStem || proposal.title_stem || '');
    setFieldValue('org-proposal-interior-stem', proposal.interiorStem || proposal.interior_stem || '');
    setFieldValue('org-proposal-why-label', proposal.whyLabel || proposal.why_label || '');
    setFieldValue('org-proposal-about-label', proposal.aboutLabel || proposal.about_label || '');

    const fiberToggle = document.getElementById('fiber-proposals-enabled-toggle');
    const fiberHint = document.getElementById('fiber-proposals-enabled-hint');
    if (fiberToggle) fiberToggle.checked = settings.fiberProposalsEnabled === true;
    if (fiberHint) {
        fiberHint.textContent = settings.fiberProposalsEnabled
            ? 'On — Proposals and IRR stay in the navigation.'
            : 'Off — Proposals and IRR stay hidden.';
    }

    const prompts = document.getElementById('org-ai-prompts');
    if (prompts && prompts.dataset.built !== '1') {
        prompts.dataset.built = '1';
        prompts.innerHTML = AI_PROMPT_FIELDS.map((field) => `
            <label class="org-ai-prompt">
                <span>${escapeHtml(field.label)}</span>
                <textarea data-ai-prompt="${escapeHtml(field.id)}" rows="6"></textarea>
            </label>
        `).join('');
    }
    prompts?.querySelectorAll('[data-ai-prompt]').forEach((el) => {
        el.value = settings.aiPrompts?.[el.dataset.aiPrompt] || '';
    });
}

async function saveGlobalSettings() {
    const save = document.getElementById('org-global-settings-save');
    if (save) save.disabled = true;
    const aiPrompts = {};
    document.querySelectorAll('[data-ai-prompt]').forEach((el) => {
        const value = el.value.trim();
        if (value) aiPrompts[el.dataset.aiPrompt] = value;
    });
    const width = Number(fieldValue('org-brand-logo-width'));
    const height = Number(fieldValue('org-brand-logo-height'));
    const row = {
        id: 1,
        company_name: fieldValue('org-company-name'),
        company_short_name: fieldValue('org-company-short-name'),
        salesforce_base_url: fieldValue('org-salesforce-base-url'),
        salesforce_quote_report_url: fieldValue('org-salesforce-report-url'),
        sharepoint_graphics_url: fieldValue('org-sharepoint-url'),
        proofing_email: fieldValue('org-proofing-email'),
        fiber_proposals_enabled: Boolean(document.getElementById('fiber-proposals-enabled-toggle')?.checked),
        signature_placeholder: fieldValue('org-signature-placeholder'),
        brand: compactObject({
            navyDark: fieldValue('org-brand-navy-dark'),
            navyDeep: fieldValue('org-brand-navy-deep'),
            teal: fieldValue('org-brand-teal'),
            lime: fieldValue('org-brand-lime'),
            gray: fieldValue('org-brand-gray'),
            textDark: fieldValue('org-brand-text'),
            fontHeading: fieldValue('org-brand-font-heading'),
            fontBody: fieldValue('org-brand-font-body'),
            logoWhite: fieldValue('org-brand-logo-white'),
            logoNavy: fieldValue('org-brand-logo-navy'),
            logoNaturalWidth: width > 0 ? width : '',
            logoNaturalHeight: height > 0 ? height : '',
        }),
        proposal_brand: compactObject({
            name: fieldValue('org-proposal-name'),
            logoFile: fieldValue('org-proposal-logo'),
            titleStem: fieldValue('org-proposal-title-stem'),
            interiorStem: fieldValue('org-proposal-interior-stem'),
            whyLabel: fieldValue('org-proposal-why-label'),
            aboutLabel: fieldValue('org-proposal-about-label'),
        }),
        ai_prompts: aiPrompts,
        updated_by: state.currentUser?.id || null,
    };

    const { error } = await supabase
        .from('org_global_settings')
        .upsert(row, { onConflict: 'id' });
    if (save) save.disabled = false;
    if (error) {
        showToast(`Could not save company defaults: ${error.message}`, 'error');
        return;
    }
    state.globalSettings = await loadOrgGlobalSettings(supabase, { force: true });
    applyFiberToolkitNavigation(document, state.globalSettings);
    renderGlobalSettings();
    showToast('Company and AI defaults saved.', 'success');
}


async function handleAddSetting(type) {
    if (type === 'deal_stage') {
        const input = document.getElementById('new-deal-stage-name');
        const name = input.value.trim();
        if (!name) return;

        const maxOrder = Math.max(0, ...state.dealStages.map(s => s.sort_order));
        const { error } = await supabase.from('deal_stages').insert({
            stage_name: name,
            sort_order: maxOrder + 1,
            user_id: state.currentUser.id
        });

        if (error) {
            alert('Error adding deal stage: ' + error.message);
        } else {
            input.value = '';
            await loadSettingsData();
        }
    } else if (type === 'activity_type') {
        const input = document.getElementById('new-activity-type-name');
        const name = input.value.trim();
        if (!name) return;

        const { error } = await supabase.from('activity_types').insert({
            type_name: name,
            user_id: state.currentUser.id
        });

        if (error) {
            alert('Error adding activity type: ' + error.message);
        } else {
            input.value = '';
            await loadSettingsData();
        }
    }
}

async function handleDeleteSetting(e) {
    const item = e.target.closest('.settings-list-item');
    const id = item.dataset.id;
    const type = e.target.dataset.type;
    const tableName = type === 'deal_stage' ? 'deal_stages' : 'activity_types';
    const itemName = item.querySelector('span').textContent;

    showModal('Confirm Deletion', `Are you sure you want to delete "${itemName}"? This cannot be undone.`, async () => {
        const { error } = await supabase.from(tableName).delete().eq('id', id);
        if (error) {
            alert('Error deleting item: ' + error.message);
        } else {
            await loadSettingsData();
        }
        hideModal();
    });
}


async function loadUserData() {
    const { data, error } = await supabase.rpc('get_admin_users');
    if (error) { alert(`Could not load user data: ${error.message}`); return; }
    state.allUsers = data || [];
    renderUserTable();
    renderReassignmentTool();
}

function renderReassignmentTool() {
    const reassignmentSection = document.getElementById('reassignment-section');
    const fromUserSelect = document.getElementById('reassign-from-user');
    const toUserSelect = document.getElementById('reassign-to-user');

    if (!reassignmentSection || !fromUserSelect || !toUserSelect) return;

    const sourceUserOptions = state.allUsers
        .sort((a, b) => (a.full_name || 'Z').localeCompare(b.full_name || 'Z'))
        .map(user => `<option value="${user.user_id}">${user.full_name || user.email}</option>`)
        .join('');
    const targetUserOptions = state.allUsers
        .filter(user => !isUserDeactivated(user))
        .sort((a, b) => (a.full_name || 'Z').localeCompare(b.full_name || 'Z'))
        .map(user => `<option value="${user.user_id}">${user.full_name || user.email}</option>`)
        .join('');

    fromUserSelect.innerHTML = `<option value="">-- Select User --</option>${sourceUserOptions}`;
    toUserSelect.innerHTML = `<option value="">-- Select User --</option>${targetUserOptions}`;

    reassignmentSection.classList.remove('hidden');
    renderReassignmentAccountList();
}

function renderReassignmentAccountList() {
    const accountList = document.getElementById('reassign-account-list');
    const status = document.getElementById('reassign-accounts-status');
    if (!accountList || !status) return;

    if (state.reassignmentAccountsLoading) {
        status.textContent = 'Loading source accounts...';
        accountList.innerHTML = '';
        return;
    }

    const fromUserId = document.getElementById('reassign-from-user')?.value || '';
    if (!fromUserId) {
        status.textContent = 'Select a source user to load accounts.';
        accountList.innerHTML = '';
        return;
    }

    if (state.reassignmentAccounts.length === 0) {
        status.textContent = 'No accounts found for this source user.';
        accountList.innerHTML = '';
        return;
    }

    const selectedCount = state.reassignmentAccounts.filter(account => account.selected).length;
    status.textContent = `${selectedCount} of ${state.reassignmentAccounts.length} accounts selected.`;
    accountList.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th style="width: 48px;">Move</th>
                    <th>Account</th>
                    <th>Website</th>
                    <th>Address</th>
                </tr>
            </thead>
            <tbody>
                ${state.reassignmentAccounts.map(account => `
                    <tr>
                        <td><input type="checkbox" class="reassign-account-checkbox" data-account-id="${account.id}" ${account.selected ? 'checked' : ''}></td>
                        <td>${escapeHtml(account.name || `Account #${account.id}`)}</td>
                        <td>${escapeHtml(account.website || '')}</td>
                        <td>${escapeHtml(account.address || '')}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

async function loadReassignmentAccountsForUser(userId) {
    state.reassignmentAccounts = [];
    if (!userId) {
        renderReassignmentAccountList();
        return;
    }

    state.reassignmentAccountsLoading = true;
    renderReassignmentAccountList();

    const { data, error } = await supabase
        .from('accounts')
        .select('id, name, website, address')
        .eq('user_id', userId)
        .order('name', { ascending: true });

    state.reassignmentAccountsLoading = false;

    if (error) {
        state.reassignmentAccounts = [];
        renderReassignmentAccountList();
        alert(`Could not load source accounts: ${error.message}`);
        return;
    }

    state.reassignmentAccounts = (data || []).map(account => ({ ...account, selected: true }));
    renderReassignmentAccountList();
}

function getReassignmentIncludes() {
    return {
        contacts: document.getElementById('reassign-include-contacts')?.checked === true,
        contactSequences: document.getElementById('reassign-include-contact-sequences')?.checked === true,
        activities: document.getElementById('reassign-include-activities')?.checked === true,
        deals: document.getElementById('reassign-include-deals')?.checked === true,
        tasks: document.getElementById('reassign-include-tasks')?.checked === true
    };
}

async function handleReassignment() {
    const fromUserId = document.getElementById('reassign-from-user').value;
    const toUserId = document.getElementById('reassign-to-user').value;

    if (!fromUserId || !toUserId) {
        alert('Please select both a "from" and a "to" user.');
        return;
    }

    if (fromUserId === toUserId) {
        alert('Cannot reassign records to the same user.');
        return;
    }

    const fromUser = state.allUsers.find(u => u.user_id === fromUserId);
    const toUser = state.allUsers.find(u => u.user_id === toUserId);
    const selectedAccounts = state.reassignmentAccounts.filter(account => account.selected);
    const includes = getReassignmentIncludes();

    if (selectedAccounts.length === 0) {
        alert('Please select at least one source account to reassign.');
        return;
    }

    const includedTypes = [
        includes.contacts ? 'contacts' : null,
        includes.contactSequences ? 'contact sequences' : null,
        includes.activities ? 'activities' : null,
        includes.deals ? 'deals' : null,
        includes.tasks ? 'tasks' : null
    ].filter(Boolean);
    const includedTypesText = includedTypes.length > 0 ? includedTypes.join(', ') : 'no related records';

    showModal(
        'Confirm Reassignment',
        `Are you sure you want to reassign <strong>${selectedAccounts.length}</strong> selected account${selectedAccounts.length === 1 ? '' : 's'} from <strong>${escapeHtml(fromUser.full_name || fromUser.email)}</strong> to <strong>${escapeHtml(toUser.full_name || toUser.email)}</strong>?<br><br>Related records to move: <strong>${escapeHtml(includedTypesText)}</strong>.<br><br>This action cannot be undone.`,
        async () => {
            try {
                const reassignBtn = document.getElementById('reassign-btn');
                if (reassignBtn) {
                    reassignBtn.disabled = true;
                    reassignBtn.textContent = 'Reassigning...';
                }

                const results = [];
                for (const account of selectedAccounts) {
                    const { error } = await supabase.rpc('reassign_account_to_user', {
                        p_account_id: account.id,
                        p_to_user_id: toUserId,
                        p_include_contacts: includes.contacts,
                        p_include_contact_sequences: includes.contactSequences,
                        p_include_activities: includes.activities,
                        p_include_deals: includes.deals,
                        p_include_tasks: includes.tasks
                    });
                    if (error) throw new Error(`${account.name || `Account #${account.id}`}: ${error.message}`);
                    results.push(account.id);
                }

                alert(`Reassigned ${results.length} account${results.length === 1 ? '' : 's'} successfully.`);
                await loadReassignmentAccountsForUser(fromUserId);
                await loadUserData();
            } catch (error) {
                alert('Error during reassignment: ' + error.message);
            } finally {
                const reassignBtn = document.getElementById('reassign-btn');
                if (reassignBtn) {
                    reassignBtn.disabled = false;
                    reassignBtn.textContent = 'Reassign';
                }
            }
            hideModal();
        }
    );
}


async function loadContentData() {
    const [ { data: t, error: tE }, { data: s, error: sE } ] = await Promise.all([
        supabase.from('email_templates').select('*, user_quotas(full_name)'),
        supabase.from('marketing_sequences').select('*, user_quotas(full_name)')
    ]);
    if (tE || sE) { alert('Error loading content.'); console.error(tE || sE); }
    state.allTemplates = t || [];
    state.allSequences = s || [];
    renderContentTable();
}

async function loadScriptLogs() {
    const [{ data: scriptLogs, error: scriptError }, { data: activityLog, error: logError }] = await Promise.all([
        supabase.rpc('get_admin_script_logs'),
        supabase.rpc('get_admin_activity_log', { _limit: 200 }),
    ]);

    if (scriptError) {
        alert(`Could not load script logs: ${scriptError.message}`);
        state.scriptLogs = [];
    } else {
        state.scriptLogs = scriptLogs || [];
    }

    if (logError) {
        alert('Could not load system activity log: ' + logError.message);
        state.activityLog = [];
    } else {
        state.activityLog = activityLog || [];
    }

    renderScriptLogsTable();
    renderActivityLogTable();
}

function renderScriptLogsTable() {
    const tableBody = document.querySelector("#script-logs-table tbody");
    if (!tableBody) return;
    tableBody.innerHTML = state.scriptLogs.map(log => {
        // The user's name is now a top-level property.
        const userName = log.full_name || 'Team Script';
        return `
            <tr>
                <td>${log.script_name}</td>
                <td>${formatDate(log.last_completed_at)}</td>
                <td>${log.outcome}</td>
                <td>${userName}</td>
            </tr>`;
    }).join('');
}

function isUserDeactivated(user) {
    return Boolean(user?.deactivated_at);
}

function renderUserTable() {
    const tableBody = document.querySelector("#user-management-table tbody");
    if (!tableBody) return;
    tableBody.innerHTML = state.allUsers
        .sort((a, b) => (a.full_name || "z").localeCompare(b.full_name || "z"))
        .map(user => {
            const isSelf = user.user_id === state.currentUser.id;
            const isDeactivated = isUserDeactivated(user);
            const statusLabel = isDeactivated ? `Deactivated${user.deactivated_at ? ` ${formatDate(user.deactivated_at)}` : ''}` : 'Active';
            const statusClass = isDeactivated ? 'admin-user-status admin-user-status--inactive' : 'admin-user-status admin-user-status--active';
            const statusBtn = isSelf ? '' : `
                <button
                    class="${isDeactivated ? 'btn-secondary' : 'btn-danger'} btn-sm user-status-btn"
                    data-action="${isDeactivated ? 'reactivate' : 'deactivate'}"
                    data-user-id="${user.user_id}"
                    data-user-name="${escapeHtml(user.full_name || user.email || 'this user')}"
                >${isDeactivated ? 'Reactivate' : 'Deactivate'}</button>`;
            return `
            <tr data-user-id="${user.user_id}">
                <td><input type="text" class="form-control user-name-input" value="${user.full_name || ''}"></td>
                <td>${user.email || 'N/A'}</td>
                <td><span class="${statusClass}" title="${escapeHtml(user.deactivation_reason || '')}">${statusLabel}</span></td>
                <td>${user.last_login ? formatDate(user.last_login) : 'Never'}</td>
                <td><input type="number" class="form-control user-quota-input" value="${user.monthly_quota || 0}"></td>
                <td><input type="checkbox" class="is-manager-checkbox" ${user.is_manager ? 'checked' : ''} ${isSelf ? 'disabled' : ''}></td>
                <td><input type="checkbox" class="exclude-reporting-checkbox" ${user.exclude_from_reporting ? 'checked' : ''}></td>
                <td class="action-buttons">${statusBtn}<button class="btn-primary btn-sm save-user-btn">Save</button></td>
            </tr>`;
        }).join('');
}

function renderContentTable() {
    const table = document.getElementById('content-management-table');
    const thead = table.querySelector('thead');
    const tbody = table.querySelector('tbody');

    if (state.contentView === 'templates') {
        thead.innerHTML = `<tr><th>Template Name</th><th>Creator</th><th>Shared</th><th>Actions</th></tr>`;
        tbody.innerHTML = state.allTemplates.map(t => `
            <tr data-id="${t.id}" data-type="template">
                <td>${t.name}</td>
                <td>${t.user_quotas?.full_name || 'N/A'}</td>
                <td><input type="checkbox" class="share-toggle" ${t.is_shared ? 'checked' : ''}></td>
                <td><button class="btn-danger btn-sm delete-content-btn">Delete</button></td>
            </tr>`).join('');
    } else if (state.contentView === 'sequences') {
        thead.innerHTML = `<tr><th>Sequence Name</th><th>Creator</th><th>Shared</th><th>Actions</th></tr>`;
        tbody.innerHTML = state.allSequences.map(s => `
            <tr data-id="${s.id}" data-type="sequence">
                <td>${s.name}</td>
                <td>${s.user_quotas?.full_name || 'N/A'}</td>
                <td><input type="checkbox" class="share-toggle" ${s.is_shared ? 'checked' : ''}></td>
                <td><button class="btn-danger btn-sm delete-content-btn">Delete</button></td>
            </tr>`).join('');
    }
}

function renderActivityLogTable() {
    const tableBody = document.querySelector("#activity-log-table tbody");
    if (!tableBody) return;
    tableBody.innerHTML = state.activityLog.map(log => `
        <tr>
            <td>${formatDate(log.activity_date)}</td>
            <td>${log.user_name}</td>
            <td>${log.activity_type}</td>
            <td>${log.description}</td>
            <td>${log.contact_name || 'N/A'}</td>
            <td>${log.account_name || 'N/A'}</td>
        </tr>`).join('');
}

async function handleSaveUser(e) {
    // This is the key: 'row' now refers to the specific table row being edited.
    const row = e.target.closest('tr');
    const userId = row.dataset.userId;
    const isSelf = userId === state.currentUser.id;
    
    // --- FIX IS HERE ---
    // We now use row.querySelector to find the checkboxes *inside this specific row*.
    const isManagerStatus = isSelf ? true : row.querySelector('.is-manager-checkbox').checked;
    const excludeReportingStatus = row.querySelector('.exclude-reporting-checkbox').checked;
    // --- END FIX ---

    const fullName = row.querySelector('.user-name-input').value.trim();
    const monthlyQuota = parseInt(row.querySelector('.user-quota-input').value, 10) || 0;

    e.target.disabled = true;
    e.target.textContent = 'Saving...';

    try {
        const { data, error } = await supabase.functions.invoke('update-user-admin', {
            body: {
                target_user_id: userId,
                full_name: fullName,
                monthly_quota: monthlyQuota,
                is_manager: isManagerStatus,
                exclude_from_reporting: excludeReportingStatus
            }
        });

        if (error) throw error;

        console.log('Function response:', data);
        alert(`User updated successfully!`);

    } catch (error) {
        alert(`Failed to save user: ${error.message}`);
    } finally {
        e.target.disabled = false;
        e.target.textContent = 'Save';
        loadUserData(); // Refresh the user list
    }
}

async function callUserActivationApi({ targetUserId, action, reason }) {
    const { data, error } = await supabase.functions.invoke('admin-user-deactivation', {
        body: { targetUserId, action, reason }
    });

    if (error) throw new Error(data?.error || error.message || 'User status update failed.');
    return data;
}

function handleDeactivateUser(e) {
    const button = e.target.closest('.user-status-btn');
    if (!button) return;

    const action = button.dataset.action === 'reactivate' ? 'reactivate' : 'deactivate';
    const userId = button.dataset.userId;
    const userName = button.dataset.userName || 'this user';
    const isDeactivate = action === 'deactivate';

    showModal(
        isDeactivate ? 'Deactivate User' : 'Reactivate User',
        isDeactivate
            ? `
                <p>Deactivate <strong>${escapeHtml(userName)}</strong>?</p>
                <p class="placeholder-text">This prevents future login, removes manager access, excludes the user from reporting and pipeline selectors, and keeps existing CRM records for history.</p>
                <label for="deactivation-reason">Optional reason</label>
                <textarea id="deactivation-reason" class="form-control" rows="3" placeholder="Offboarding, territory change, duplicate user, etc."></textarea>
            `
            : `
                <p>Reactivate <strong>${escapeHtml(userName)}</strong>?</p>
                <p class="placeholder-text">This clears the CRM deactivation flag and removes the Supabase Auth login ban. Manager access is not automatically restored.</p>
            `,
        async (modalBody) => {
            const confirmBtn = document.getElementById('modal-confirm-btn');
            const reason = modalBody.querySelector('#deactivation-reason')?.value || '';
            if (confirmBtn) {
                confirmBtn.disabled = true;
                confirmBtn.textContent = isDeactivate ? 'Deactivating...' : 'Reactivating...';
            }
            try {
                await callUserActivationApi({ targetUserId: userId, action, reason });
                alert(`${userName} ${isDeactivate ? 'deactivated' : 'reactivated'} successfully.`);
                await loadUserData();
            } catch (error) {
                alert(`Failed to ${action} user: ${error.message}`);
                if (confirmBtn) {
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = 'Confirm';
                }
                return false;
            }
            return true;
        },
        true,
        null,
        null,
        { closeOnBackdropClick: false, closeOnEscape: false }
    );
}

async function handleContentToggle(e) {
    const row = e.target.closest('tr');
    const id = row.dataset.id;
    const type = row.dataset.type;
    const isShared = e.target.checked;
    const tableName = type === 'template' ? 'email_templates' : 'marketing_sequences';

    const { error } = await supabase.from(tableName).update({ is_shared: isShared }).eq('id', id);
    if (error) {
        alert(`Error updating status: ${error.message}`);
        e.target.checked = !isShared;
    } else {
        console.log(`${type} ${id} shared status set to ${isShared}`);
    }
}

async function handleDeleteContent(e) {
    const row = e.target.closest('tr');
    const id = row.dataset.id;
    const type = row.dataset.type;
    const tableName = type === 'template' ? 'email_templates' : 'marketing_sequences';
    const itemName = row.querySelector('td:first-child').textContent;
    
    showModal(`Confirm Deletion`, `Are you sure you want to delete "${itemName}"? This cannot be undone.`, async () => {
        const { error } = await supabase.from(tableName).delete().eq('id', id);
        if (error) {
            alert(`Error deleting ${type}: ${error.message}`);
        } else {
            alert(`${type} deleted successfully.`);
            loadContentData();
        }
        hideModal();
    });
}

function handleNavigation() {
    let hash = window.location.hash || '#user-management';
    if (hash === '#analytics') {
        hash = '#script-logs';
        window.location.hash = hash;
        return;
    }
    state.currentView = hash.substring(1);
    document.querySelectorAll('.admin-nav').forEach(link => link.classList.remove('active'));
    document.querySelector(`.admin-nav[href="${hash}"]`)?.classList.add('active');
    document.querySelectorAll('.content-view').forEach(view => view.classList.add('hidden'));
    document.getElementById(`${state.currentView}-view`)?.classList.remove('hidden');
    loadAllDataForView();
}

function setupPageEventListeners() {
    window.addEventListener('hashchange', handleNavigation);
    
    document.getElementById('user-management-table')?.addEventListener('click', e => {
        if (e.target.matches('.save-user-btn')) {
            e.preventDefault();
            handleSaveUser(e);
        }
        if (e.target.matches('.user-status-btn')) {
            e.preventDefault();
            handleDeactivateUser(e);
        }
    });

    document.getElementById('reassign-btn')?.addEventListener('click', handleReassignment);
    document.getElementById('reassign-from-user')?.addEventListener('change', e => {
        loadReassignmentAccountsForUser(e.target.value);
    });
    document.getElementById('reassign-account-list')?.addEventListener('change', e => {
        if (!e.target.matches('.reassign-account-checkbox')) return;
        const accountId = Number(e.target.dataset.accountId);
        const account = state.reassignmentAccounts.find(item => item.id === accountId);
        if (account) {
            account.selected = e.target.checked;
            renderReassignmentAccountList();
        }
    });
    document.getElementById('reassign-select-all-accounts')?.addEventListener('click', e => {
        e.preventDefault();
        state.reassignmentAccounts.forEach(account => { account.selected = true; });
        renderReassignmentAccountList();
    });
    document.getElementById('reassign-clear-all-accounts')?.addEventListener('click', e => {
        e.preventDefault();
        state.reassignmentAccounts.forEach(account => { account.selected = false; });
        renderReassignmentAccountList();
    });

    document.getElementById('content-management-table')?.addEventListener('change', e => {
        e.preventDefault();
        if (e.target.matches('.share-toggle')) handleContentToggle(e);
    });
    document.getElementById('content-management-table')?.addEventListener('click', e => {
        if (e.target.matches('.delete-content-btn')) {
            e.preventDefault();
            handleDeleteContent(e);
        }
    });
    document.querySelectorAll('.content-view-btn').forEach(btn => btn.addEventListener('click', e => { e.preventDefault();
        document.querySelectorAll('.content-view-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        state.contentView = e.target.id === 'view-templates-btn' ? 'templates' : 'sequences';
        renderContentTable();
    }));

    document.getElementById('add-deal-stage-btn')?.addEventListener('click', (e) => { e.preventDefault(); handleAddSetting('deal_stage'); });
    document.getElementById('add-activity-type-btn')?.addEventListener('click', (e) => { e.preventDefault(); handleAddSetting('activity_type'); });
    document.getElementById('settings-view')?.addEventListener('click', e => {
        if (e.target.matches('.delete-setting-btn')) {
            handleDeleteSetting(e); 
        }
    });
    document.getElementById('email-calendar-enabled-toggle')?.addEventListener('change', handleIntegrationsToggle);
    document.getElementById('pathfinder-enabled-toggle')?.addEventListener('change', handlePathfinderToggle);
    document.getElementById('org-global-settings-save')?.addEventListener('click', (event) => {
        event.preventDefault();
        saveGlobalSettings().catch((error) => {
            console.error(error);
            showToast('Could not save company defaults.', 'error');
        });
    });
}

async function initializePage() {
    injectGlobalNavigation();
    setupModalListeners();
    await loadSVGs();
    const appState = await initializeAppState(supabase);
    if (!appState.currentUser) { hideGlobalLoader(); window.location.href = "index.html"; return; }
    state.currentUser = appState.currentUser;
    if (appState.isManager !== true && state.currentUser.user_metadata?.is_admin !== true) {
        hideGlobalLoader();
        alert("Access Denied: You must be a manager or admin to view this page.");
        window.location.href = "command-center.html";
        return;
    }
    await setupUserMenuAndAuth(supabase, appState);
    await setupGlobalSearch(supabase, state.currentUser);
    await checkAndSetNotifications(supabase);
    updateActiveNavLink();
    setupPageEventListeners();
    handleNavigation();
    hideGlobalLoader();
}

initializePage();
