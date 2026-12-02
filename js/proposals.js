// proposals.js – nav + SVG bootstrap only; Enterprise logic in enterprise-proposals-embed.js

import {
    injectGlobalNavigation,
    loadSVGs,
    hideGlobalLoader,
    showModal,
    hideModal,
    setupModalListeners,
    getState,
    initializeAppState,
    setupUserMenuAndAuth,
    checkAndSetNotifications,
    SUPABASE_URL,
    SUPABASE_ANON_KEY
} from './shared_constants.js';
import { loadOrgGlobalSettings } from './org-global-settings.js';
import { resolveProposalBrand, shouldShowFiberToolkit } from './org-global-settings-core.mjs';

const proposalSettingsClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.resolveProposalBrand = resolveProposalBrand;
window.constellationOrgSettingsReady = loadOrgGlobalSettings(proposalSettingsClient);

document.addEventListener('DOMContentLoaded', async () => {
    injectGlobalNavigation();
    await loadSVGs();
    const orgSettings = await window.constellationOrgSettingsReady;
    if (!shouldShowFiberToolkit(orgSettings)) {
        const view = document.getElementById('proposals-view');
        if (view) {
            view.innerHTML = `
                <div class="section-card">
                    <div class="section-card-header"><h2 class="page-title">Proposals</h2></div>
                    <div class="px-5 pb-5">
                        <p class="placeholder-text">Fiber proposals are turned off for this CRM. An administrator can enable them under Admin → System Settings.</p>
                    </div>
                </div>`;
        }
        const supabase = proposalSettingsClient;
        const appState = await initializeAppState(supabase);
        if (!appState?.currentUser) {
            hideGlobalLoader();
            return;
        }
        await setupUserMenuAndAuth(supabase, appState);
        await checkAndSetNotifications(supabase);
        hideGlobalLoader();
        return;
    }
    // Expose modal and Supabase for enterprise-proposals-embed.js (save to account)
    const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    await initializeAppState(supabase);
    await setupUserMenuAndAuth(supabase, getState());
    await checkAndSetNotifications(supabase);
    window.showModal = showModal;
    window.hideModal = hideModal;
    window.getState = getState;
    window.proposalsSupabase = supabase;
    if (document.getElementById('modal-backdrop')) setupModalListeners();
    if (typeof window.tryLoadProposalFromUrl === 'function') window.tryLoadProposalFromUrl();
    // Proposals page has no data load; keep loader visible for 1.5s for consistent UX
    setTimeout(hideGlobalLoader, 1500);
});
