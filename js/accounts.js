import { SUPABASE_URL, SUPABASE_ANON_KEY, formatDate, formatMonthYear, formatSimpleDate, parseCsvRow, getDealNotesStatus, themes, setupModalListeners, showModal, hideModal, updateActiveNavLink, setupUserMenuAndAuth, initializeAppState, getState, loadSVGs, showGlobalLoader, hideGlobalLoader, setupGlobalSearch, checkAndSetNotifications, injectGlobalNavigation, logToSalesforce, showToast, showActionSuccessConfirm, filterOutOwnershipOrphanedCrmRows } from './shared_constants.js';
import { AI_FUNCTION_IDS, attachAIFeedbackHandler, callAiApi, mountAIFeedback, renderAIFeedback } from './ai-memory.js';
import { createCalendarEvent, getIntegrationState } from './integrations.js';
import { fetchPlanForAccount } from './account-plan-data.js';
import { initStrategicMode, setAccountViewMode, updateStrategicModeControls, cancelPlanAutosave, flushPlanAutosave, promoteActivityToInteractionLog } from './account-plan-ui.js';
import { resolveAccessibleAccountId } from './saos-access.mjs';
import { getAccountMutationErrorMessage } from './account-mutation.mjs';
import { getCachedOrgGlobalSettings, salesforceAccountUrl } from './org-global-settings.js';

document.addEventListener("DOMContentLoaded", async () => {
    injectGlobalNavigation();
    const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    let state = {
        currentUser: null,
        isFormDirty: false,

        // Master lists for the main account list view
        accounts: [],
        contacts: [],
        activities: [],
        deals: [],
        dealStages: [],

        // A dedicated object to hold data for ONLY the selected account
        selectedAccountId: null,
        selectedAccountDetails: {
            account: null,
            contacts: [],
            activities: [],
            deals: [],
            tasks: [],
            contact_sequences: [],
            proposals: [],
            pathfinderCandidates: []
        },
        pathfinderEnabled: false,

        contactViewMode: 'list', // 'list' or 'org'

        accountViewMode: 'tactical',
        accountPlan: null,
    };

    let draggedContactId = null;

    // --- DOM Element Selectors ---
    const navSidebar = document.querySelector(".nav-sidebar");
    const accountList = document.getElementById("account-list");
    const mobileAccountSelect = document.getElementById("mobile-account-select");
    const accountSearch = document.getElementById("account-search");
    const addAccountBtn = document.getElementById("add-account-btn");
    const addAccountMobileBtn = document.getElementById("add-account-mobile-btn");
    const bulkImportAccountsBtn = document.getElementById("bulk-import-accounts-btn");
    const bulkExportAccountsBtn = document.getElementById("bulk-export-accounts-btn");
    const accountCsvInput = document.getElementById("account-csv-input");
    const accountForm = document.getElementById("account-form");
    const saveAccountBtn = document.getElementById("save-account-btn");
    const deleteAccountBtn = document.getElementById("delete-account-btn");
    const addDealBtn = document.getElementById("add-deal-btn");
    const addTaskAccountBtn = document.getElementById("add-task-account-btn");
    
    const contactListView = document.getElementById("contact-list-view");
    const contactOrgChartView = document.getElementById("contact-org-chart-view");
    const accountContactsList = document.getElementById("account-contacts-list");
    const contactListBtn = document.getElementById("contact-list-btn");
    const contactOrgChartBtn = document.getElementById("contact-org-chart-btn");
    const orgChartMaximizeBtn = document.getElementById("org-chart-maximize-btn");
    const pathfinderAccountBtn = document.getElementById("pathfinder-account-btn");
    const pathfinderPendingLink = document.getElementById("pathfinder-pending-link");
    const orgChartModalBackdrop = document.getElementById("org-chart-modal-backdrop");
    const orgChartModalContent = document.getElementById("org-chart-modal-content");
    const orgChartModalCloseBtn = document.getElementById("org-chart-modal-close-btn");
    
    const accountActivitiesList = document.getElementById("account-activities-list");
    const accountDealsCards = document.getElementById("account-deals-cards");
    const accountProposalsList = document.getElementById("account-proposals-list");
    const accountPendingTaskReminder = document.getElementById("account-pending-task-reminder");
    const aiBriefingBtn = document.getElementById("ai-briefing-btn");
    const zoominfoAccountBtn = document.getElementById("zoominfo-account-btn");
    const salesforceAccountBtn = document.getElementById("salesforce-account-btn");
    const accountFilterIcons = document.getElementById("account-filter-icons");
    const accountTierFilters = document.getElementById("account-tier-filters");
    const accountIndustrySelect = document.getElementById("account-industry");
    const draftAgendaBtn = document.getElementById("draft-agenda-btn");
    const agendaModalBackdrop = document.getElementById("agenda-modal-backdrop");
    const agendaModalClose = document.getElementById("agenda-modal-close");
    const agendaEditToggle = document.getElementById("agenda-edit-toggle");
    const agendaCreateSection = document.getElementById("agenda-create-section");
    const agendaCannedList = document.getElementById("agenda-canned-list");
    const agendaOrderList = document.getElementById("agenda-order-list");
    const agendaAddCustomBtn = document.getElementById("agenda-add-custom-btn");
    const agendaPrompt = document.getElementById("agenda-prompt");
    const agendaGenerateBtn = document.getElementById("agenda-generate-btn");
    const agendaLoading = document.getElementById("agenda-loading");
    const agendaResultWrap = document.getElementById("agenda-result-wrap");
    const agendaResult = document.getElementById("agenda-result");
    const agendaCopyBtn = document.getElementById("agenda-copy-btn");
    const agendaCalendarBtn = document.getElementById("agenda-calendar-btn");

    function isMobileAccountsViewport() {
        return window.matchMedia('(max-width: 768px)').matches;
    }

    function applyMobileAccountsDefaults() {
        if (!isMobileAccountsViewport()) return;
        state.contactViewMode = 'list';
    }

    if (accountActivitiesList) {
        accountActivitiesList.addEventListener("click", async (e) => {
            const promoteBtn = e.target.closest(".btn-promote-activity");
            if (promoteBtn) {
                const id = promoteBtn.getAttribute("data-activity-id");
                if (!id) return;
                const act = state.selectedAccountDetails.activities.find((a) => String(a.id) === String(id));
                if (act) {
                    promoteActivityToInteractionLog(act);
                }
                return;
            }

            const btn = e.target.closest(".btn-log-sf");
            if (!btn) return;
            const id = btn.getAttribute("data-activity-id");
            if (!id) return;
            const act = state.selectedAccountDetails.activities.find((a) => String(a.id) === String(id));
            if (act) {
                const account = state.selectedAccountDetails.account;
                logToSalesforce({ subject: act.description, notes: act.description, type: act.type, created_at: act.date, sf_account_locator: account?.sf_account_locator });
                showActionSuccessConfirm({
                    title: "Log to Salesforce",
                    message: "A new Salesforce task tab should have opened. Were you able to log the activity successfully?",
                    yesLabel: "Yes, log complete",
                    noLabel: "No, not yet",
                    onYes: async () => {
                        const { error } = await supabase.from("activities").update({ logged_to_sf: true }).eq("id", act.id);
                        if (!error) {
                            act.logged_to_sf = true;
                            btn.style.display = "none";
                        }
                    },
                    onNo: () => {}
                });
            }
        });
    }

    let tomSelectIndustry = null;
    let createAccountInFlight = false;
    let accountSaveInFlight = false;
    let essentialAccountListenersAttached = false;
    let pageEventListenersAttached = false;

    function initTomSelect(el, opts = {}) {
        if (typeof window.TomSelect === 'undefined') return null;
        try {
            return new window.TomSelect(el, { create: true, ...opts });
        } catch (e) {
            return null;
        }
    }

    function getDealStageColorClass(stageName) {
        if (!stageName) return "deal-stage-default";
        const s = (stageName || "").toLowerCase();
        if (s.includes("closed won") || s.includes("won")) return "deal-stage-won";
        if (s.includes("closed lost") || s.includes("lost")) return "deal-stage-lost";
        if (s.includes("discovery") || s.includes("qualification")) return "deal-stage-discovery";
        if (s.includes("proposal") || s.includes("quote")) return "deal-stage-proposal";
        if (s.includes("negotiation") || s.includes("contract")) return "deal-stage-negotiation";
        return "deal-stage-default";
    }

    function escapeNotesForHtml(notes) {
        if (!notes || !notes.trim()) return "";
        return (notes || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");
    }

    const PRODUCT_FAMILIES = ["Internet", "Ethernet", "Dark Fiber", "UC", "PRI/SIP", "SD-WAN", "Firewall", "5G", "Cloud Connect", "Waves"];

    function getProductClass(productName) {
        const p = productName.toLowerCase().trim();
        if (p.includes("dark fiber")) return "product-dark-fiber";
        if (p.includes("internet")) return "product-internet";
        if (p.includes("ethernet")) return "product-ethernet";
        if (p.includes("uc")) return "product-uc";
        if (p.includes("pri") || p.includes("sip")) return "product-pri-sip";
        if (p.includes("sdwan") || p.includes("sd-wan")) return "product-sdwan";
        if (p.includes("firewall")) return "product-firewall";
        if (p.includes("5g")) return "product-5g";
        if (p.includes("cloud")) return "product-cloud";
        if (p.includes("wave")) return "product-waves";
        return "product-default";
    }

    function getProductPillHtml(dealId, productsString) {
        const activeProducts = (productsString || "").split(",").map((p) => p.trim().toLowerCase()).filter((p) => p);
        return `<div class="flex flex-wrap gap-1 mt-1 justify-start">
            ${PRODUCT_FAMILIES.map((p) => {
                const isMatch = (ap) => ap === p.toLowerCase() ||
                    (p === "PRI/SIP" && (ap.includes("pri") || ap.includes("sip"))) ||
                    (p === "SD-WAN" && (ap.includes("sdwan") || ap.includes("sd-wan"))) ||
                    (p === "Dark Fiber" && ap.includes("dark fiber"));
                const isActive = activeProducts.some(isMatch);
                if (isActive) {
                    return `<span class="product-pill product-pill-toggle active cursor-pointer hover:opacity-80 transition-opacity ${getProductClass(p)}" data-deal-id="${dealId}" data-product="${p}" title="Remove ${p}">${p}</span>`;
                }
                return `<span class="product-pill product-pill-toggle cursor-pointer hover:bg-[var(--bg-medium)] transition-colors" data-deal-id="${dealId}" data-product="${p}" style="background-color: transparent; color: var(--text-muted); border-color: var(--border-color);" title="Add ${p}">${p}</span>`;
            }).join("")}
        </div>`;
    }

    // --- Dirty Check and Navigation ---
    const handleNavigation = (url) => {
        if (state.isFormDirty) {
            showModal("Unsaved Changes", "You have unsaved changes that will be lost. Are you sure you want to leave?", () => {
                state.isFormDirty = false;
                window.location.href = url;
            }, true, `<button id="modal-confirm-btn" class="btn-primary">Discard & Leave</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);
        } else {
            window.location.href = url;
        }
    };

    const confirmAndSwitchAccount = async (newAccountId) => {
        const switchAccount = async () => {
            cancelPlanAutosave();
            state.selectedAccountId = newAccountId;
            renderAccountList();
            await loadDetailsForSelectedAccount();
        };

        if (state.isFormDirty) {
            showModal("Unsaved Changes", "You have unsaved changes. Are you sure you want to switch accounts?", async () => {
                state.isFormDirty = false;
                hideModal();
                await switchAccount();
            }, true, `<button id="modal-confirm-btn" class="btn-primary">Discard & Switch</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);
        } else {
            await switchAccount();
        }
    };

    function waitForNextPaint() {
        return new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
    }

    function buildAIPromptRecord(functionId, payload) {
        return JSON.stringify({
            function_id: functionId,
            captured_at: new Date().toISOString(),
            payload
        }, null, 2);
    }

    // --- Data Fetching ---
    async function loadInitialData() {
        if (!state.currentUser) return;
        const [accountsRes, dealsRes, activitiesRes, contactsRes, dealStagesRes, orgSettingsRes] = await Promise.all([
            supabase.from("accounts").select("*").eq("user_id", getState().effectiveUserId),
            supabase.from("deals").select("id, account_id, stage").eq("user_id", getState().effectiveUserId),
            supabase.from("activities").select("id, account_id, contact_id, date").eq("user_id", getState().effectiveUserId),
            supabase.from("contacts").select("id, account_id, reports_to").eq("user_id", getState().effectiveUserId),
            supabase.from("deal_stages").select("*").order('sort_order'),
            supabase.from("org_settings").select("pathfinder_enabled").eq("id", 1).maybeSingle()
        ]);

        if (accountsRes.error) throw accountsRes.error;
        if (dealsRes.error) throw dealsRes.error;
        if (activitiesRes.error) throw activitiesRes.error;
        if (contactsRes.error) throw contactsRes.error;
        if (dealStagesRes.error) throw dealStagesRes.error;
        if (orgSettingsRes.error) console.warn('[accounts] Pathfinder setting unavailable:', orgSettingsRes.error.message || orgSettingsRes.error);
        
        state.accounts = accountsRes.data || [];
        state.contacts = contactsRes.data || [];
        state.deals = filterOutOwnershipOrphanedCrmRows(dealsRes.data || [], state.accounts, state.contacts);
        state.activities = filterOutOwnershipOrphanedCrmRows(activitiesRes.data || [], state.accounts, state.contacts);
        state.dealStages = dealStagesRes.data || [];
        state.pathfinderEnabled = orgSettingsRes.data?.pathfinder_enabled === true;

        renderAccountList();
    }

    function buildEmailLogActivities(contacts, emailLog) {
        const contactsByEmail = new Map();
        contacts.forEach((contact) => {
            const email = (contact.email || '').trim().toLowerCase();
            if (!email) return;
            if (!contactsByEmail.has(email)) contactsByEmail.set(email, []);
            contactsByEmail.get(email).push(contact);
        });

        return emailLog.flatMap((email) => {
            const recipients = contactsByEmail.get((email.recipient || '').trim().toLowerCase()) || [];
            return recipients.map((contact) => ({
                id: `email-log-${email.id}`,
                contact_id: contact.id,
                account_id: contact.account_id,
                date: email.created_at,
                type: 'Logged Email',
                description: `Subject: ${email.subject || '(No Subject)'}`,
                user_id: getState().effectiveUserId,
                logged_to_sf: true,
                source_table: 'email_log',
                email_log_id: email.id
            }));
        });
    }

    async function loadDetailsForSelectedAccount() {
        if (!state.selectedAccountId) return;

        const accessibleAccountId = resolveAccessibleAccountId(state.accounts, state.selectedAccountId);
        if (!accessibleAccountId) {
            cancelPlanAutosave();
            hideAccountDetails(true);
            return;
        }
        state.selectedAccountId = accessibleAccountId;

        if (contactListView) contactListView.innerHTML = '<ul id="account-contacts-list"><li>Loading...</li></ul>';
        if (contactOrgChartView) contactOrgChartView.innerHTML = '<p class="placeholder-text" style="text-align: center; padding: 2rem 0;">Loading...</p>';
        if (accountActivitiesList) accountActivitiesList.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">Loading...</p>';
        if (accountDealsCards) accountDealsCards.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">Loading...</p>';
        
        const account = state.accounts.find(a => Number(a.id) === state.selectedAccountId);
        state.selectedAccountDetails.account = account;

        const [contactsRes, dealsRes, activitiesRes, tasksRes, proposalsRes, planResult, emailLogRes, pathfinderRes] = await Promise.all([
            supabase.from("contacts").select("*").eq("account_id", state.selectedAccountId),
            supabase.from("deals").select("*").eq("account_id", state.selectedAccountId),
            supabase.from("activities").select("*").eq("account_id", state.selectedAccountId),
            supabase.from("tasks").select("*").eq("account_id", state.selectedAccountId),
            supabase.from("proposal_specs").select("id, name, updated_at").eq("account_id", state.selectedAccountId).order("updated_at", { ascending: false }),
            fetchPlanForAccount(supabase, state.selectedAccountId, state.currentUser?.id),
            supabase.from("email_log").select("*"),
            state.pathfinderEnabled
                ? supabase.from("pathfinder_candidates").select("id, status").eq("account_id", state.selectedAccountId)
                : Promise.resolve({ data: [], error: null })
        ]);

        if (contactsRes.error) throw contactsRes.error;
        if (dealsRes.error) throw dealsRes.error;
        if (activitiesRes.error) throw activitiesRes.error;
        if (tasksRes.error) throw tasksRes.error;
        if (proposalsRes.error) throw proposalsRes.error;
        if (emailLogRes.error) throw emailLogRes.error;
        if (pathfinderRes.error) throw pathfinderRes.error;

        const contactIds = (contactsRes.data || []).map(c => c.id);
        const sequencesRes = contactIds.length > 0
            ? await supabase.from("contact_sequences").select("*").in('contact_id', contactIds)
            : { data: [], error: null };

        if (sequencesRes.error) throw sequencesRes.error;

        const contactsDetail = contactsRes.data || [];
        const crmActivities = filterOutOwnershipOrphanedCrmRows(activitiesRes.data || [], state.accounts, contactsDetail);
        const emailLogActivities = buildEmailLogActivities(contactsDetail, emailLogRes.data || []);
        state.selectedAccountDetails.contacts = contactsDetail;
        state.selectedAccountDetails.deals = filterOutOwnershipOrphanedCrmRows(dealsRes.data || [], state.accounts, contactsDetail);
        state.selectedAccountDetails.activities = [...crmActivities, ...emailLogActivities];
        state.selectedAccountDetails.tasks = filterOutOwnershipOrphanedCrmRows(tasksRes.data || [], state.accounts, contactsDetail);
        state.selectedAccountDetails.contact_sequences = sequencesRes.data || [];
        state.selectedAccountDetails.proposals = proposalsRes.data || [];
        state.selectedAccountDetails.pathfinderCandidates = pathfinderRes.data || [];

        if (planResult.ok && planResult.row) {
            state.accountPlan = {
                rowId: planResult.row.id,
                plan: planResult.row.plan,
                updated_at: planResult.row.updated_at,
            };
        } else {
            state.accountPlan = null;
            if (planResult.error) {
                console.warn('[accounts] account plan fetch:', planResult.error);
            }
        }

        renderAccountDetails();
        renderPathfinderAccountControls();
        updateStrategicModeControls();
    }
    
    async function refreshData(options = {}) {
        const { manageLoader = true } = options;
        if (manageLoader) showGlobalLoader();
        try {
            await loadInitialData();
            if (state.selectedAccountId) {
                await loadDetailsForSelectedAccount();
            }
        } finally {
            if (manageLoader) {
                await waitForNextPaint();
                hideGlobalLoader();
            }
        }
    }

        
    const hideAccountDetails = (clearSelection = false) => {
        if (accountForm) {
            accountForm.reset();
            accountForm.querySelector("#account-id").value = '';
            document.getElementById("account-last-saved").textContent = "";
            if (tomSelectIndustry) tomSelectIndustry.clear();
        }
        
        if (contactListView) contactListView.innerHTML = '<p id="account-contacts-empty" class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">Select an account to see contacts.</p><ul id="account-contacts-list" class="hidden"></ul>';
        if (contactOrgChartView) contactOrgChartView.innerHTML = "";
        if (accountActivitiesList) accountActivitiesList.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">Select an account to see related activities.</p>';
        if (accountDealsCards) accountDealsCards.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">Select an account to see deals.</p>';
        if (accountProposalsList) accountProposalsList.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] py-2">Select an account to see proposals.</p>';
        if (accountPendingTaskReminder) accountPendingTaskReminder.classList.add('hidden');
        if (pathfinderAccountBtn) pathfinderAccountBtn.classList.add('hidden');
        if (pathfinderPendingLink) pathfinderPendingLink.classList.add('hidden');
        const reassignBtnEl = document.getElementById('reassign-account-btn');
        if (reassignBtnEl) reassignBtnEl.classList.add('hidden');

        const sfLocatorDisplay = document.getElementById("sf-locator-display");
        const sfLocatorInput = document.getElementById("sf-locator-input");
        const sfLocatorWrap = document.getElementById("sf-locator-inline-wrap");
        if (sfLocatorDisplay) sfLocatorDisplay.textContent = "Salesforce ID";
        if (sfLocatorDisplay) sfLocatorDisplay.classList.remove("has-value");
        if (sfLocatorInput) sfLocatorInput.value = "";
        if (sfLocatorWrap) sfLocatorWrap.classList.remove("edit-mode");
        const zoominfoLocatorDisplay = document.getElementById("zoominfo-locator-display");
        const zoominfoLocatorInput = document.getElementById("zoominfo-locator-input");
        const zoominfoLocatorWrap = document.getElementById("zoominfo-locator-inline-wrap");
        if (zoominfoLocatorDisplay) zoominfoLocatorDisplay.textContent = "Zoom Info Company Id";
        if (zoominfoLocatorDisplay) zoominfoLocatorDisplay.classList.remove("has-value");
        if (zoominfoLocatorInput) zoominfoLocatorInput.value = "";
        if (zoominfoLocatorWrap) zoominfoLocatorWrap.classList.remove("edit-mode");

        if (clearSelection) {
            state.selectedAccountId = null;
            state.selectedAccountDetails = { account: null, contacts: [], activities: [], deals: [], tasks: [], contact_sequences: [], proposals: [], pathfinderCandidates: [] };
            state.accountPlan = null;
            document.querySelectorAll(".list-item.selected").forEach(item => item.classList.remove("selected"));
            state.isFormDirty = false;
            if (state.accountViewMode === 'strategic') {
                setAccountViewMode('tactical', { skipDirtyCheck: true });
            }
        }
        updateStrategicModeControls();
    };

    function renderPathfinderAccountControls() {
        const account = state.selectedAccountDetails.account;
        const visible = state.pathfinderEnabled && Boolean(account);
        if (pathfinderAccountBtn) {
            pathfinderAccountBtn.classList.toggle('hidden', !visible);
            pathfinderAccountBtn.disabled = !visible;
        }
        if (!pathfinderPendingLink) return;

        const pendingCount = (state.selectedAccountDetails.pathfinderCandidates || [])
            .filter((candidate) => candidate.status === 'pending').length;
        pathfinderPendingLink.classList.toggle('hidden', !visible || pendingCount === 0);
        if (visible && pendingCount > 0) {
            pathfinderPendingLink.href = `pathfinder.html?accountId=${encodeURIComponent(account.id)}`;
            pathfinderPendingLink.textContent = `${pendingCount} Pathfinder candidate${pendingCount === 1 ? '' : 's'}`;
        }
    }

    // --- Render Functions ---
    const getAccountFilter = () => {
        const active = accountFilterIcons?.querySelector(".account-filter-icon.active");
        return active?.dataset.filter || "all";
    };

    const getAccountTierFilter = () => {
        const active = accountTierFilters?.querySelector(".account-tier-filter.active");
        return active?.dataset.tierFilter || "all";
    };

    const normalizeAccountTier = (tier) => {
        const value = String(tier ?? '').trim();
        if (value === 'Tier 1' || value === 'Tier 2' || value === 'Tier 3') return value;
        return 'Unassigned';
    };

    const resolveAccountTierSlug = (tier) => {
        const normalized = normalizeAccountTier(tier);
        if (normalized === 'Tier 1') return 'tier-1';
        if (normalized === 'Tier 2') return 'tier-2';
        if (normalized === 'Tier 3') return 'tier-3';
        return 'tier-unassigned';
    };

    const escapeAccountListHtml = (value) => String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const buildAccountListNameHtml = (name) => (
        `<span class="account-list-name">${escapeAccountListHtml(name || 'Unnamed Account')}</span>`
    );

    /** Map SAOS snapshot tier to the canonical accounts.tier column value. */
    const mapSnapshotTierToAccountTier = (snapshotTier) => {
        const normalized = String(snapshotTier ?? '').trim();
        if (normalized === 'Tier 1' || normalized === 'Tier 2' || normalized === 'Tier 3') {
            return normalized;
        }
        return 'Unassigned';
    };

    /**
     * Mirror snapshot tier to the CRM row whenever the plan autosaves.
     */
    async function syncAccountTierFromPlan(plan) {
        if (!state.selectedAccountId || !plan) return;
        const sections = plan?.current_draft?.sections;
        const snapshot = sections?.account_snapshot;
        const tier = mapSnapshotTierToAccountTier(snapshot?.tier);
        const account = state.accounts.find((row) => Number(row.id) === Number(state.selectedAccountId));
        if (account && account.tier === tier) return;

        const { error } = await supabase
            .from('accounts')
            .update({ tier })
            .eq('id', state.selectedAccountId);

        if (error) {
            console.error('[accounts] Failed to sync tier from SAOS:', error);
            return;
        }

        if (account) account.tier = tier;
        if (state.selectedAccountDetails.account) {
            state.selectedAccountDetails.account.tier = tier;
        }
        renderAccountList();
    }

    const renderAccountList = () => {
        if (!accountList || !accountSearch || !accountFilterIcons) {
            console.error("Render failed: A required DOM element is missing.");
            return;
        }

        const searchTerm = accountSearch.value.toLowerCase();
        const statusFilter = getAccountFilter();
        const tierFilter = getAccountTierFilter();
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        let hotAccountIds = new Set();
        let accountsWithOpenDealsIds = new Set();

        try {
            hotAccountIds = new Set(
                state.activities
                .filter(act => act.date && new Date(act.date) > thirtyDaysAgo)
                .map(act => {
                    if (act.account_id) return act.account_id;
                    const contact = state.contacts.find(c => c.id === act.contact_id);
                    return contact ? contact.account_id : null;
                })
                .filter(id => id)
            );
        } catch (error) {
            console.error("Error calculating hot accounts:", error);
        }

        try {
            accountsWithOpenDealsIds = new Set(
                state.deals
                .filter(deal => deal.stage && deal.stage !== 'Closed Won' && deal.stage !== 'Closed Lost')
                .map(deal => Number(deal.account_id))
                .filter(id => id && !isNaN(id))
            );
        } catch (error) {
            console.error("Error calculating accounts with open deals:", error);
        }

        const filteredAccounts = state.accounts.filter(account => {
            const matchesSearch = (account.name || "").toLowerCase().includes(searchTerm);
            if (!matchesSearch) return false;

            const accountTier = normalizeAccountTier(account.tier);
            if (tierFilter !== 'all' && accountTier !== tierFilter) return false;

            switch (statusFilter) {
                case 'hot':
                    return hotAccountIds.has(account.id);
                case 'with_deals':
                    return accountsWithOpenDealsIds.has(Number(account.id));
                case 'customer':
                    return account.is_customer === true;
                case 'prospect':
                    return account.is_customer !== true;
                case 'all':
                default:
                    return true;
            }
        });

        const sortedAccounts = [...filteredAccounts].sort((a, b) => (a.name || "").localeCompare(b.name || ""));

        accountList.innerHTML = "";
        sortedAccounts.forEach((account) => {
                const i = document.createElement("div");
                const tierSlug = resolveAccountTierSlug(account.tier);
                i.className = `list-item list-item--${tierSlug}`;
                i.dataset.id = account.id;
                i.dataset.tier = normalizeAccountTier(account.tier);

                const hasOpenDeal = accountsWithOpenDealsIds.has(Number(account.id));
                const isHot = hotAccountIds.has(account.id);

                const dealIcon = hasOpenDeal ? '<span class="deal-open-icon">$</span>' : '';
                const hotIcon = isHot ? '<span class="hot-contact-icon">🔥</span>' : '';

                i.innerHTML = `<div class="account-list-item-row">${buildAccountListNameHtml(account.name)}<div class="list-item-icons">${hotIcon}${dealIcon}</div></div>`;

                if (account.id === state.selectedAccountId) {
                    i.classList.add("selected");
                }
                accountList.appendChild(i);
            });

        if (mobileAccountSelect) {
            mobileAccountSelect.innerHTML = '<option value="">Select an account</option>' + sortedAccounts
                .map((account) => `<option value="${account.id}">${(account.name || 'Unnamed Account').replace(/</g, '&lt;')}</option>`)
                .join('');
            mobileAccountSelect.value = state.selectedAccountId ? String(state.selectedAccountId) : '';
        }
    };

    const reassignAccountBtn = document.getElementById('reassign-account-btn');
    let reassignAccountUsersCache = null;

    function syncReassignAccountButtonVisibility() {
        if (!reassignAccountBtn) return;
        const show =
            getState().isManager === true &&
            !!state.selectedAccountId &&
            !!state.selectedAccountDetails.account;
        reassignAccountBtn.classList.toggle('hidden', !show);
    }

    async function openReassignAccountModal() {
        if (!getState().isManager || !state.selectedAccountId || !state.selectedAccountDetails.account) return;
        const account = state.selectedAccountDetails.account;
        let users = reassignAccountUsersCache;
        if (!users) {
            const { data, error } = await supabase.rpc('get_admin_users');
            if (error || !data?.length) {
                showToast('Could not load users for reassignment.', 'error');
                console.error(error);
                return;
            }
            reassignAccountUsersCache = data;
            users = data;
        }
        const ownerId = account.user_id ? String(account.user_id) : '';
        const optionsHtml = users
            .filter((u) => u.user_id && String(u.user_id) !== ownerId)
            .sort((a, b) => (a.full_name || a.email || '').localeCompare(b.full_name || b.email || ''))
            .map(
                (u) =>
                    `<option value="${u.user_id}">${(u.full_name || u.email || 'User').replace(/</g, '&lt;')}</option>`
            )
            .join('');
        if (!optionsHtml) {
            showToast('No other users available to assign to.', 'error');
            return;
        }
        const ownerRow = ownerId ? users.find((u) => String(u.user_id) === ownerId) : null;
        const ownerName = ownerRow?.full_name || ownerRow?.email || ownerId || 'Unknown';
        const body = `
            <p class="text-sm mb-3" style="color:var(--text-medium)">Move <strong>${(account.name || 'Account').replace(/</g, '&lt;')}</strong> and all of its <strong>contacts</strong> to a new owner. Optionally also reassign activities, deals, and tasks on this account so they show under the new owner in lists and reports.</p>
            <p class="text-xs mb-2" style="color:var(--text-medium)">Current owner: ${String(ownerName).replace(/</g, '&lt;')}</p>
            <label class="block text-sm font-medium mb-1" for="reassign-account-to-user">New owner</label>
            <select id="reassign-account-to-user" class="w-full rounded px-2 py-2" style="border:1px solid var(--border-color);background:var(--input-bg);color:var(--text-light)">${optionsHtml}</select>
            <div class="reassign-account-options mt-4 space-y-2 text-sm min-w-0" style="color:var(--text-light)">
                <div class="reassign-account-option-row flex items-start gap-2">
                    <input type="checkbox" id="reassign-include-activities" class="reassign-account-option-cb mt-1">
                    <label class="reassign-account-option-label mb-0 font-normal cursor-pointer" for="reassign-include-activities">Include activity history <span style="color:var(--text-medium)">(set user_id on activities)</span></label>
                </div>
                <div class="reassign-account-option-row flex items-start gap-2">
                    <input type="checkbox" id="reassign-include-deals" class="reassign-account-option-cb mt-1">
                    <label class="reassign-account-option-label mb-0 font-normal cursor-pointer" for="reassign-include-deals">Include deals <span style="color:var(--text-medium)">(set user_id)</span></label>
                </div>
                <div class="reassign-account-option-row flex items-start gap-2">
                    <input type="checkbox" id="reassign-include-tasks" class="reassign-account-option-cb mt-1">
                    <label class="reassign-account-option-label mb-0 font-normal cursor-pointer" for="reassign-include-tasks">Include tasks <span style="color:var(--text-medium)">(set user_id)</span></label>
                </div>
            </div>`;
        showModal(
            'Reassign account',
            body,
            async () => {
                const sel = document.getElementById('reassign-account-to-user');
                const toUserId = sel?.value;
                if (!toUserId) {
                    showToast('Select a user to reassign to.', 'error');
                    return false;
                }
                const incAct = document.getElementById('reassign-include-activities')?.checked === true;
                const incDeals = document.getElementById('reassign-include-deals')?.checked === true;
                const incTasks = document.getElementById('reassign-include-tasks')?.checked === true;
                showGlobalLoader();
                try {
                    const { error: refreshErr } = await supabase.auth.refreshSession();
                    if (refreshErr) console.warn('refreshSession before reassign:', refreshErr);
                    const aid = account.id;
                    const { error: accErr } = await supabase
                        .from('accounts')
                        .update({ user_id: toUserId })
                        .eq('id', aid);
                    if (accErr) throw accErr;
                    const { error: contactErr } = await supabase
                        .from('contacts')
                        .update({ user_id: toUserId })
                        .eq('account_id', aid);
                    if (contactErr) throw contactErr;
                    if (incAct) {
                        const { error: actErr } = await supabase
                            .from('activities')
                            .update({ user_id: toUserId })
                            .eq('account_id', aid);
                        if (actErr) throw actErr;
                    }
                    if (incDeals) {
                        const { error: dealErr } = await supabase
                            .from('deals')
                            .update({ user_id: toUserId })
                            .eq('account_id', aid);
                        if (dealErr) throw dealErr;
                    }
                    if (incTasks) {
                        const { error: taskErr } = await supabase
                            .from('tasks')
                            .update({ user_id: toUserId })
                            .eq('account_id', aid);
                        if (taskErr) throw taskErr;
                    }
                    state.isFormDirty = false;
                    await refreshData({ manageLoader: false });
                    state.selectedAccountId = account.id;
                    renderAccountList();
                    await loadDetailsForSelectedAccount();
                    showToast('Account reassigned.', 'success');
                    return true;
                } catch (err) {
                    console.error(err);
                    const raw = (err && err.message) ? String(err.message) : '';
                    let msg = raw || 'Could not reassign account.';
                    if (
                        raw.includes('unique_account_name_per_user') ||
                        raw.includes('duplicate key') ||
                        raw.includes('23505')
                    ) {
                        msg =
                            'The new owner already has an account with this name (unique name per user). Rename one of the accounts and try again.';
                    }
                    showModal('Reassign failed', msg, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    return false;
                } finally {
                    await waitForNextPaint();
                    hideGlobalLoader();
                }
            },
            true,
            `<button id="modal-confirm-btn" class="btn-primary">Reassign</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`
        );
    }

    const renderAccountDetails = () => {
        applyMobileAccountsDefaults();
        const { account, contacts, activities, deals, tasks, contact_sequences, proposals } = state.selectedAccountDetails;

        if (!account) {
            hideAccountDetails(true);
            return;
        }

        if (accountPendingTaskReminder) {
            const pendingAccountTasks = tasks.filter(task => task.status === 'Pending');
            if (pendingAccountTasks.length > 0) {
                const taskCount = pendingAccountTasks.length;
                accountPendingTaskReminder.textContent = `${taskCount} Pending Tasks Due`;
                accountPendingTaskReminder.classList.remove('hidden');
            } else {
                accountPendingTaskReminder.textContent = '';
                accountPendingTaskReminder.classList.add('hidden');
            }
        }

        accountForm.querySelector("#account-id").value = account.id;
        accountForm.querySelector("#account-name").value = account.name || "";
        
        const websiteInput = accountForm.querySelector("#account-website");
        const websiteLink = document.getElementById("account-website-link");
        websiteInput.value = account.website || "";
        
        const updateWebsiteLink = (url) => {
            if (!url || !url.trim()) { if (websiteLink) websiteLink.classList.add('hidden'); return; }
            let fullUrl = url.trim();
            if (!fullUrl.startsWith('http://') && !fullUrl.startsWith('https://')) { fullUrl = 'https://' + fullUrl; }
            if (websiteLink) { websiteLink.href = fullUrl; websiteLink.classList.remove('hidden'); }
        };
        updateWebsiteLink(account.website);
        if (tomSelectIndustry) {
            tomSelectIndustry.setValue(account.industry || "");
        } else {
            accountForm.querySelector("#account-industry").value = account.industry || "";
        }
        accountForm.querySelector("#account-phone").value = account.phone || "";
        accountForm.querySelector("#account-address").value = account.address || "";
        accountForm.querySelector("#account-notes").value = account.notes || "";
        document.getElementById("account-last-saved").textContent = account.last_saved ? `Last Saved: ${formatDate(account.last_saved)}` : "";
        accountForm.querySelector("#account-sites").value = account.quantity_of_sites || "";
        accountForm.querySelector("#account-employees").value = account.employee_count || "";
        accountForm.querySelector("#account-is-customer").checked = account.is_customer;

        const sfLocatorDisplay = document.getElementById("sf-locator-display");
        const sfLocatorInput = document.getElementById("sf-locator-input");
        const sfLocatorWrap = document.getElementById("sf-locator-inline-wrap");
        if (sfLocatorDisplay) {
            const val = (account.sf_account_locator || "").trim();
            sfLocatorDisplay.textContent = val || "Salesforce ID";
            sfLocatorDisplay.classList.toggle("has-value", !!val);
        }
        if (sfLocatorInput) {
            sfLocatorInput.value = (account.sf_account_locator || "").trim();
        }
        if (sfLocatorWrap) {
            sfLocatorWrap.classList.remove("edit-mode");
        }
        const zoominfoLocatorDisplayZi = document.getElementById("zoominfo-locator-display");
        const zoominfoLocatorInputZi = document.getElementById("zoominfo-locator-input");
        const zoominfoLocatorWrapZi = document.getElementById("zoominfo-locator-inline-wrap");
        if (zoominfoLocatorDisplayZi) {
            const ziVal = (account.zoominfo_company_id || "").trim();
            zoominfoLocatorDisplayZi.textContent = ziVal || "Zoom Info Company Id";
            zoominfoLocatorDisplayZi.classList.toggle("has-value", !!ziVal);
        }
        if (zoominfoLocatorInputZi) {
            zoominfoLocatorInputZi.value = (account.zoominfo_company_id || "").trim();
        }
        if (zoominfoLocatorWrapZi) {
            zoominfoLocatorWrapZi.classList.remove("edit-mode");
        }

        accountDealsCards.innerHTML = "";
        if (deals.length === 0) {
            accountDealsCards.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">No deals yet.</p>';
        } else {
            deals.forEach((deal) => {
                const stageClass = getDealStageColorClass(deal.stage);
                const notes = (deal.notes || "").trim();
                const notesEscaped = escapeNotesForHtml(notes);
                const dealId = deal.id;
                const truncate = (str, max = 30) => {
                    if (!str) return '';
                    return str.length > max ? str.substring(0, max) + '...' : str;
                };
                const safeName = (deal.name || "").replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const actionButtons = '';

                const notesStatus = getDealNotesStatus(deal);
                const updatedLabel = deal.notes_last_updated ? formatSimpleDate(deal.notes_last_updated) : "—";
                const frontContent = `
                    <div class="deal-card-header">
                        <div class="deal-card-commit-row">
                            <label class="deal-card-commit-toggle" for="deal-commit-${dealId}">
                                <input type="checkbox" id="deal-commit-${dealId}" class="deal-card-commit-input commit-deal-checkbox sr-only" data-deal-id="${dealId}" ${deal.is_committed ? "checked" : ""}>
                                <span class="deal-card-commit-slider"></span>
                                <span class="deal-card-commit-label">Committed</span>
                            </label>
                            <span class="deal-card-stage deal-card-editable" data-field="stage">${deal.stage}</span>
                        </div>
                        ${actionButtons}
                        <span class="deal-card-notes-dot deal-card-notes-dot--${notesStatus.status}" title="${(notesStatus.label || "").replace(/"/g, "&quot;")}" aria-hidden="true"><span class="deal-card-notes-light deal-card-notes-light--top"></span><span class="deal-card-notes-light deal-card-notes-light--mid"></span><span class="deal-card-notes-light deal-card-notes-light--bottom"></span></span>
                    </div>
                    <div class="deal-card-value deal-card-editable" data-field="mrc">$${deal.mrc || 0}/mo</div>
                    <div class="deal-card-name deal-card-editable" data-field="name" title="${safeName}">${truncate(safeName, 30)}</div>
                    <div class="deal-card-products">${getProductPillHtml(dealId, deal.products)}</div>
                    <div class="deal-card-footer">
                        ${deal.close_month ? `<span class="deal-card-close deal-card-editable" data-field="close_month">${formatMonthYear(deal.close_month)}</span>` : '<span class="deal-card-close deal-card-empty deal-card-editable" data-field="close_month">Mo / Yr</span>'}
                        ${deal.term ? `<span class="deal-card-term deal-card-editable" data-field="term">Term: ${deal.term}</span>` : '<span class="deal-card-term deal-card-empty deal-card-editable" data-field="term">Term</span>'}
                    </div>
                `;
                const backContent = `
                    <div class="deal-card-back-content">
                        <div class="deal-card-back-body">${notesEscaped || '<span class="text-[var(--text-muted)]">No notes</span>'}</div>
                        <div class="deal-card-back-footer">
                            <span class="deal-card-notes-updated">Updated ${updatedLabel}</span>
                            <button type="button" class="btn-icon btn-icon-sm deal-card-back-edit" data-deal-id="${dealId}" title="Edit notes"><i class="fas fa-pen"></i></button>
                        </div>
                    </div>`;
                const card = document.createElement("div");
                card.className = `deal-card ${stageClass} deal-card-flippable`;
                card.dataset.dealId = dealId;
                card.innerHTML = `
                    <div class="deal-card-flip-inner">
                        <div class="deal-card-front">${frontContent}</div>
                        <div class="deal-card-back">${backContent}</div>
                    </div>
                `;
                accountDealsCards.appendChild(card);
                const flipInner = card.querySelector(".deal-card-flip-inner");
                const backEditBtn = card.querySelector(".deal-card-back-edit");
                flipInner.addEventListener("click", (e) => {
                    if (card.classList.contains("deal-card-editing") || card.classList.contains("deal-card-notes-editing")) return;
                    const isSaveBtn = e.target.closest(".deal-card-save-btn");
                    const isCancelBtn = e.target.closest(".deal-card-cancel-btn");
                    if (isSaveBtn || isCancelBtn) return;
                    const isCommit = e.target.closest(".deal-card-commit-toggle");
                    const isBackEdit = e.target.closest(".deal-card-back-edit");
                    const isNotesSave = e.target.closest(".deal-card-notes-save");
                    const isNotesCancel = e.target.closest(".deal-card-notes-cancel");
                    const isProductPill = e.target.closest(".product-pill-toggle");
                    const inlineInput = e.target.closest(".deal-card-inline-input, .deal-card-inline-select");
                    const inlineEditable = e.target.closest(".deal-card-editable");
                    if (isProductPill) { e.stopPropagation(); handleProductPillToggle(e.target.closest(".product-pill-toggle")); return; }
                    if (isBackEdit) { e.stopPropagation(); enterNotesEditMode(card, dealId, deal.notes || ""); return; }
                    if (isNotesSave || isNotesCancel) return;
                    if (inlineInput) { e.stopPropagation(); return; }
                    if (inlineEditable) { e.stopPropagation(); startAccountDealInlineEdit(card, inlineEditable, dealId); return; }
                    if (card.classList.contains("deal-card-flipped")) { card.classList.remove("deal-card-flipped"); return; }
                    if (isCommit) return;
                    card.classList.add("deal-card-flipped");
                });
                if (backEditBtn) {
                    backEditBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        enterNotesEditMode(card, dealId, deal.notes || "");
                    });
                }
            });
        }

        if (accountProposalsList) {
            accountProposalsList.innerHTML = "";
            if (!proposals || proposals.length === 0) {
                const openUrl = account ? "proposals.html?account_id=" + encodeURIComponent(account.id) : "proposals.html";
                accountProposalsList.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)]">No proposals saved. <a href="' + openUrl + '" class="text-[var(--primary-blue)] hover:underline">Open Proposals</a> to create one.</p>';
            } else {
                proposals.forEach((p) => {
                    const name = (p.name || "Proposal").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                    const updated = p.updated_at ? formatSimpleDate(p.updated_at) : "—";
                    const row = document.createElement("div");
                    row.className = "flex items-center gap-1 py-2 px-2 rounded-lg hover:bg-[var(--bg-medium)] group";
                    row.innerHTML = `<a href="proposals.html?load=${encodeURIComponent(p.id)}" class="flex items-center gap-2 flex-1 min-w-0 no-underline text-[var(--text-primary)]"><i class="fas fa-file-lines text-[var(--text-muted)] flex-shrink-0" aria-hidden="true"></i><span class="min-w-0"><span class="font-medium">${name}</span><span class="block text-xs text-[var(--text-muted)]">Updated ${updated}</span></span></a><button type="button" class="proposal-delete-btn p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 opacity-0 group-hover:opacity-100 transition-opacity" title="Delete proposal" data-proposal-id="${p.id}"><i class="fas fa-trash text-sm" aria-hidden="true"></i></button>`;
                    const deleteBtn = row.querySelector(".proposal-delete-btn");
                    deleteBtn.addEventListener("click", async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        showModal("Delete proposal?", "Are you sure you want to delete this proposal? This cannot be undone.", async () => {
                            const { error } = await supabase.from("proposal_specs").delete().eq("id", p.id);
                            if (error) {
                                showToast("Error deleting proposal: " + (error.message || "Unknown"), "error");
                                return;
                            }
                            state.selectedAccountDetails.proposals = state.selectedAccountDetails.proposals.filter((x) => x.id !== p.id);
                            accountProposalsList.removeChild(row);
                            showToast("Proposal deleted.", "success");
                        }, true, '<button id="modal-cancel-btn" class="btn-secondary">Cancel</button><button id="modal-confirm-btn" class="btn-primary">Delete</button>');
                    });
                    accountProposalsList.appendChild(row);
                });
            }
        }

        renderContactView();

        accountActivitiesList.innerHTML = "";
        if (activities.length === 0) {
            accountActivitiesList.innerHTML = '<p class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">No activities yet.</p>';
        } else {
            activities.sort((a, b) => new Date(b.date) - new Date(a.date)).forEach((act) => {
                const c = contacts.find((c) => c.id === act.contact_id);
                const typeLower = act.type.toLowerCase();
                let iconClass = "icon-default", icon = "fa-circle-info", iconPrefix;
                if (typeLower.includes("cognito") || typeLower.includes("intelligence")) { icon = "fa-magnifying-glass"; }
                else if (typeLower.includes("email")) { iconClass = "icon-email"; icon = "fa-envelope"; }
                else if (typeLower.includes("call")) { iconClass = "icon-call"; icon = "fa-phone"; }
                else if (typeLower.includes("meeting")) { iconClass = "icon-meeting"; icon = "fa-video"; }
                else if (typeLower.includes("linkedin")) { iconClass = "icon-linkedin"; icon = "fa-linkedin-in"; iconPrefix = "fa-brands"; }
                const item = document.createElement("div");
                item.className = "recent-activity-item";
                const logSfBtnHtml = (act.logged_to_sf || act.source_table === 'email_log') ? '' : `<button type="button" class="btn-log-sf" data-activity-id="${act.id}" title="Log to Salesforce"><i class="fa-brands fa-salesforce"></i> Log to SF</button>`;
                const promoteBtnHtml = act.source_table === 'email_log' ? '' : `<button type="button" class="btn-promote-activity" data-activity-id="${act.id}" title="Promote to Strategic Interaction Log"><i class="fas fa-arrow-up-right-dots" aria-hidden="true"></i> Promote</button>`;
                item.innerHTML = `
                    <div class="activity-icon-wrap ${iconClass}"><i class="${iconPrefix || "fas"} ${icon}"></i></div>
                    <div class="activity-body">
                        <div class="activity-meta">${act.type} with ${c ? `${c.first_name} ${c.last_name}` : "Unknown"}</div>
                        <div class="activity-description">${act.description}</div>
                        <div class="activity-date">${formatDate(act.date)}</div>
                    </div>
                    <div class="activity-actions">${promoteBtnHtml}${logSfBtnHtml}</div>
                `;
                accountActivitiesList.appendChild(item);
            });
        }

        syncReassignAccountButtonVisibility();
        state.isFormDirty = false;
    };

    const renderContactView = () => {
        if (!contactListView || !contactOrgChartView || !contactListBtn || !contactOrgChartBtn) {
            console.error('Contact view elements not found. Skipping render.');
            return;
        }

        if (state.contactViewMode === 'org') {
            contactListView.classList.add('hidden');
            contactOrgChartView.classList.remove('hidden');
            contactListBtn.classList.remove('active');
            contactOrgChartBtn.classList.add('active');
            if (orgChartMaximizeBtn) orgChartMaximizeBtn.classList.remove('hidden');
            renderOrgChart();
        } else {
            contactListView.classList.remove('hidden');
            contactOrgChartView.classList.add('hidden');
            contactListBtn.classList.add('active');
            contactOrgChartBtn.classList.remove('active');
            if (orgChartMaximizeBtn) orgChartMaximizeBtn.classList.add('hidden');
            renderContactList();
        }
    };

    const renderContactList = () => {
        const { contacts, contact_sequences } = state.selectedAccountDetails;
        const listElement = document.getElementById('account-contacts-list');
        const contactsEmptyEl = document.getElementById('account-contacts-empty');
        if (!listElement) return;

        if (contactsEmptyEl) contactsEmptyEl.classList.add('hidden');
        listElement.classList.remove('hidden');
        listElement.innerHTML = "";
        if (contacts.length === 0) {
            contactListView.innerHTML = '<p id="account-contacts-empty-msg" class="recent-activities-empty text-sm text-[var(--text-medium)] px-4 py-6">No contacts yet.</p><ul id="account-contacts-list" class="hidden"></ul>';
            return;
        }
        const emptyMsg = document.getElementById('account-contacts-empty-msg');
        if (emptyMsg) emptyMsg.remove();
        contacts
            .sort((a, b) => (a.first_name || "").localeCompare(b.first_name || ""))
            .forEach((c) => {
                const inSeq = contact_sequences.some((cs) => cs.contact_id === c.id && cs.status === "Active");
                const emailIcon = c.email ? '<i class="fas fa-envelope contact-attribute-icon email-icon" title="Has email"></i>' : '';
                const phoneIcon = c.phone ? '<i class="fas fa-phone contact-attribute-icon phone-icon" title="Has phone"></i>' : '';
                const sequenceIcon = inSeq ? '<span class="sequence-status-icon"><i class="fa-solid fa-paper-plane"></i></span>' : '';

                const li = document.createElement("li");
                li.className = "account-contact-item";
                li.innerHTML = `
                    <a href="contacts.html?contactId=${c.id}" class="account-contact-link" data-contact-id="${c.id}">
                        <div class="account-contact-info">
                            <div class="account-contact-name-row">
                                <span class="account-contact-name">${c.first_name} ${c.last_name}</span>
                                <div class="account-contact-icons">${emailIcon}${phoneIcon}${sequenceIcon}</div>
                            </div>
                            <small class="account-contact-title">${c.title || "No Title"}</small>
                        </div>
                    </a>
                `;
                listElement.appendChild(li);
            });
    };

    const ZOOM_CONTROLS_HTML = `<div class="org-chart-zoom-controls">
        <button type="button" id="org-chart-zoom-out-btn" class="org-chart-zoom-btn" title="Zoom out"><i class="fas fa-minus"></i></button>
        <button type="button" id="org-chart-zoom-in-btn" class="org-chart-zoom-btn" title="Zoom in"><i class="fas fa-plus"></i></button>
    </div>`;

    const renderOrgChart = (container = null, options = {}) => {
        const briefingOnly = options.briefingOnly === true;
        const target = container || contactOrgChartView;
        if (!target) return;

        const contacts = state.selectedAccountDetails?.contacts ?? [];
        const contactMap = new Map(contacts.map(c => [c.id, { ...c, children: [] }]));
        const tree = [];
        contactMap.forEach(contact => {
            if (contact.reports_to && contactMap.has(Number(contact.reports_to))) {
                contactMap.get(Number(contact.reports_to)).children.push(contact);
            } else {
                tree.push(contact);
            }
        });
        console.log("Org Chart Debug -> Contacts:", contacts.length, "Tree Nodes:", tree.length);

        const createNodeHtml = (contact) => {
            const sortedChildren = contact.children.sort((a, b) => (a.first_name || "").localeCompare(b.first_name || ""));
            let childrenHtml = '';
            if (sortedChildren && sortedChildren.length > 0) {
                childrenHtml = `<ul class="org-chart-children">
                    ${sortedChildren.map(child => createNodeHtml(child)).join('')}
                </ul>`;
            }
            return `<li class="org-chart-node">
                <div class="contact-card" draggable="true" data-contact-id="${contact.id}">
                    <div class="contact-card-name">${contact.first_name} ${contact.last_name}</div>
                    <div class="contact-card-title">${contact.title || 'N/A'}</div>
                </div>
                ${childrenHtml}
            </li>`;
        };

        const createOrphanCardHtml = (contact) => `
            <div class="org-chart-orphan-card-wrap" role="listitem">
                <div class="contact-card" draggable="true" data-contact-id="${contact.id}">
                    <div class="contact-card-name">${contact.first_name} ${contact.last_name}</div>
                    <div class="contact-card-title">${contact.title || 'N/A'}</div>
                </div>
            </div>`;

        const sortedTree = tree.sort((a, b) => (a.first_name || "").localeCompare(b.first_name || ""));
        if (sortedTree.length > 0) {
            const mainRoots = sortedTree.filter((n) => n.children && n.children.length > 0);
            const orphanRoots = sortedTree.filter((n) => !n.children || n.children.length === 0);
            let innerParts = '';
            if (mainRoots.length > 0) {
                innerParts += `<ul class="org-chart-root">${mainRoots.map((n) => createNodeHtml(n)).join('')}</ul>`;
            }
            if (orphanRoots.length > 0) {
                innerParts += `<div class="org-chart-orphan-band">
                    <div class="org-chart-orphan-label">No reporting manager in CRM</div>
                    <div class="org-chart-orphan-row" role="list">${orphanRoots.map(createOrphanCardHtml).join('')}</div>
                </div>`;
            }
            const chartHtml = `<div class="org-chart-scalable-inner">${innerParts}</div>`;
            const viewportContent = `<div class="org-chart-viewport"><div class="org-chart-scalable">${chartHtml}</div></div>`;
            if (briefingOnly) {
                target.innerHTML = `<div class="org-chart-render-target briefing-org-chart-shell">${viewportContent}</div>`;
                const viewport = target.querySelector('.org-chart-viewport');
                if (viewport) fitOrgChartStaticSnapshot(viewport, { preferWidth: false });
                return;
            }
            if (target === contactOrgChartView) {
                target.innerHTML = `<div class="org-chart-render-target">${viewportContent}</div>${ZOOM_CONTROLS_HTML}`;
            } else {
                target.innerHTML = viewportContent;
            }
            const viewport = target.querySelector('.org-chart-viewport');
            if (viewport) fitOrgChartInViewport(viewport);
        } else {
            const placeholder = `<p class="placeholder-text" style="text-align: center; padding: 2rem 0;">No contacts found. Start adding contacts to build your org chart.</p>`;
            if (briefingOnly) {
                target.innerHTML = '';
                return;
            }
            if (target === contactOrgChartView) {
                target.innerHTML = `<div class="org-chart-render-target">${placeholder}</div>${ZOOM_CONTROLS_HTML}`;
            } else {
                target.innerHTML = placeholder;
            }
        }

        setupOrgChartDragDrop(target);
    };

    /**
     * One-shot scale for briefing modal / print snapshot (no panning, no rAF).
     * In the AI briefing card (.ai-briefing-org-wrap), uses width-first scale so tall trees stay readable;
     * viewport height is set to fit the scaled chart (no inner vertical scroll). Elsewhere, scales to fit both dimensions.
     */
    function fitOrgChartStaticSnapshot(viewport, options = {}) {
        const scalable = viewport.querySelector('.org-chart-scalable');
        if (!scalable) return;
        viewport.dataset.panX = '0';
        viewport.dataset.panY = '0';
        viewport.dataset.zoomFactor = '1';
        scalable.style.removeProperty('transform');
        scalable.style.removeProperty('top');
        scalable.style.removeProperty('left');
        scalable.style.removeProperty('transform-origin');
        viewport.style.removeProperty('padding-bottom');
        viewport.style.removeProperty('height');
        void viewport.offsetHeight;
        const pad = 16;
        const vw = viewport.clientWidth;
        const vh = viewport.clientHeight;
        if (vw < 8) return;
        const w = Math.max(scalable.scrollWidth, 1);
        const h = Math.max(scalable.scrollHeight, 1);
        const maxScale = 1.35;
        const inBriefingCard = !!viewport.closest('.ai-briefing-org-wrap');
        const preferWidth =
            options.preferWidth === true || (options.preferWidth !== false && inBriefingCard);
        let s;
        if (preferWidth) {
            s = Math.min((vw - pad) / w, maxScale);
            s = Math.max(0.08, s);
            scalable.style.transformOrigin = 'top center';
            scalable.style.top = '0';
            scalable.style.left = '50%';
            scalable.style.transform = `translateX(-50%) scale(${s})`;
            const scaledH = h * s;
            viewport.style.height = `${Math.ceil(scaledH + 20)}px`;
        } else {
            if (vh < 8) return;
            s = Math.min((vw - pad) / w, (vh - pad) / h, maxScale);
            s = Math.max(0.08, s);
            scalable.style.transform = `translate(-50%, -50%) scale(${s})`;
        }
    }

    // --- FIXED: Population & Baller Panning ---
    function fitOrgChartInViewport(viewport, zoomFactor) {
        if (!viewport) return;
        const scalable = viewport.querySelector('.org-chart-scalable');
        if (!scalable) return;
        
        // Initialize persistent state
        if (zoomFactor !== undefined) viewport.dataset.zoomFactor = String(zoomFactor);
        if (!viewport.dataset.panX) viewport.dataset.panX = '0';
        if (!viewport.dataset.panY) viewport.dataset.panY = '0';

        const apply = () => {
            // Base scale for "V8" logic (0.7 is a good safe start)
            const baseScale = 0.7; 
            const zoom = parseFloat(viewport.dataset.zoomFactor || '1');
            const px = viewport.dataset.panX;
            const py = viewport.dataset.panY;

            // Force centering + manual pan + zoom
            scalable.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px)) scale(${baseScale * zoom})`;
        };

        // Force a render cycle wait
        requestAnimationFrame(() => requestAnimationFrame(apply));
        
        // Bind the click-to-drag repositioning
        setupOrgChartPanning(viewport, apply);
    }

    function setupOrgChartPanning(viewport, updateFn) {
        if (viewport._panInitialized) return;
        viewport._panInitialized = true;

        let isPanning = false;
        let startX, startY;

        viewport.addEventListener('mousedown', (e) => {
            // Prevent panning if clicking a contact card
            if (e.target.closest('.contact-card') || e.target.closest('button')) return;
            
            isPanning = true;
            viewport.style.cursor = 'grabbing';
            
            // Use the stored pan coordinates as the baseline
            startX = e.clientX - (parseInt(viewport.dataset.panX) || 0);
            startY = e.clientY - (parseInt(viewport.dataset.panY) || 0);
        });

        window.addEventListener('mousemove', (e) => {
            if (!isPanning) return;
            viewport.dataset.panX = String(e.clientX - startX);
            viewport.dataset.panY = String(e.clientY - startY);
            updateFn();
        });

        window.addEventListener('mouseup', () => {
            isPanning = false;
            viewport.style.cursor = 'grab';
        });
    }

    const setupOrgChartDragDrop = (container = null) => {
        const chartContainer = container || contactOrgChartView;
        if (!chartContainer) return;

        const isCircular = (targetId, draggedId) => {
            const contacts = state.selectedAccountDetails.contacts;
            const contactMap = new Map(contacts.map(c => [c.id, c]));

            let currentId = targetId;
            while (currentId) {
                if (currentId === draggedId) {
                    return true;
                }
                const currentContact = contactMap.get(currentId);
                currentId = currentContact && currentContact.reports_to ? Number(currentContact.reports_to) : null;
            }
            return false;
        };

        chartContainer.querySelectorAll('.contact-card').forEach(card => {
            card.addEventListener('dragstart', (e) => {
                const targetCard = e.target.closest('.contact-card');
                if (!targetCard) return;
                
                draggedContactId = Number(targetCard.dataset.contactId);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', draggedContactId);
                setTimeout(() => targetCard.classList.add('dragging'), 0);
            });

            card.addEventListener('dragend', (e) => {
                const targetCard = e.target.closest('.contact-card');
                if (targetCard) targetCard.classList.remove('dragging');
                draggedContactId = null;
            });

            card.addEventListener('dragover', (e) => {
                e.preventDefault();
                const targetCard = e.target.closest('.contact-card');
                if (targetCard && Number(targetCard.dataset.contactId) !== draggedContactId) {
                    e.dataTransfer.dropEffect = 'move';
                    targetCard.classList.add('drop-target');
                }
            });

            card.addEventListener('dragleave', (e) => {
                const targetCard = e.target.closest('.contact-card');
                if (targetCard) targetCard.classList.remove('drop-target');
            });

            card.addEventListener('drop', async (e) => {
                e.preventDefault();
                e.stopPropagation();

                const targetCard = e.target.closest('.contact-card');
                if (!targetCard) return;

                const localDraggedContactId = draggedContactId;
                const targetContactId = Number(targetCard.dataset.contactId);

                targetCard.classList.remove('drop-target');

                if (localDraggedContactId && localDraggedContactId !== targetContactId) {
                    
                    if (isCircular(targetContactId, localDraggedContactId)) {
                        showModal("Invalid Move", "Cannot move a manager to report to one of their own subordinates.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                        return;
                    }

                    const { error } = await supabase.from('contacts')
                        .update({ reports_to: targetContactId })
                        .eq('id', localDraggedContactId); 

                    if (error) {
                        console.error("Error updating reporting structure:", error);
                        showModal("Error", `Could not update reporting structure: ${error.message}`, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    } else {
                        state.selectedAccountDetails.contacts = state.selectedAccountDetails.contacts.map(contact =>
                            contact.id === localDraggedContactId
                                ? { ...contact, reports_to: targetContactId }
                                : contact
                        );
                        
                        refreshOrgChartViews();
                    }
                }
            });
        });

        chartContainer.addEventListener('dragover', (e) => {
            e.preventDefault();
            const targetCard = e.target.closest('.contact-card');
            if (!targetCard) {
                e.dataTransfer.dropEffect = 'move';
                chartContainer.classList.add('drop-target-background');
            }
        });
        
        chartContainer.addEventListener('dragleave', (e) => {
             if (e.target === chartContainer) {
                 chartContainer.classList.remove('drop-target-background');
             }
        });

        chartContainer.addEventListener('drop', async (e) => {
            e.preventDefault();
            chartContainer.classList.remove('drop-target-background');
            
            const localDraggedContactId = draggedContactId;

            const targetCard = e.target.closest('.contact-card');
            if (targetCard || !localDraggedContactId) {
                return;
            }

            const contact = state.selectedAccountDetails.contacts.find(c => c.id === localDraggedContactId);
            if (contact && contact.reports_to === null) {
                return;
            }
            
            const { error } = await supabase.from('contacts')
                .update({ reports_to: null })
                .eq('id', localDraggedContactId);
            
            if (error) {
                console.error("Error breaking reporting structure:", error);
                showModal("Error", `Could not update reporting structure: ${error.message}`, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            } else {
                state.selectedAccountDetails.contacts = state.selectedAccountDetails.contacts.map(contact =>
                    contact.id === localDraggedContactId
                        ? { ...contact, reports_to: null }
                        : contact
                );
                
                refreshOrgChartViews();
            }
        });
    };

    const refreshOrgChartViews = () => {
        renderOrgChart();
        if (orgChartModalBackdrop && !orgChartModalBackdrop.classList.contains('hidden') && orgChartModalContent) {
            renderOrgChart(orgChartModalContent);
            setupOrgChartDragDrop(orgChartModalContent);
        }
    };


    // --- Deal Handlers ---
    async function handleCommitDeal(dealId, isCommitted) {
        const { error } = await supabase.from('deals').update({ is_committed: isCommitted }).eq('id', dealId);
        if (error) {
            const checkbox = document.querySelector(`.commit-deal-checkbox[data-deal-id="${dealId}"]`);
            if (checkbox) checkbox.checked = !isCommitted;
            showModal("Error", 'Error updating commit status: ' + error.message, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
        } else {
            const dealMaster = state.deals.find(d => d.id === dealId);
            if (dealMaster) dealMaster.is_committed = isCommitted;
            const dealDetails = state.selectedAccountDetails.deals.find(d => d.id === dealId);
            if (dealDetails) dealDetails.is_committed = isCommitted;
        }
    }

    async function handleProductPillToggle(pillElement) {
        const dealId = Number(pillElement.dataset.dealId);
        const productName = pillElement.dataset.product;
        const deal = state.selectedAccountDetails.deals.find((d) => String(d.id) === String(dealId));
        if (!deal || !productName) return;

        const isActive = pillElement.classList.contains("active");
        let currentProducts = (deal.products || "").split(",").map((p) => p.trim()).filter((p) => p);

        if (isActive) {
            currentProducts = currentProducts.filter((p) => {
                const pLower = p.toLowerCase();
                const targetLower = productName.toLowerCase();
                if (targetLower === "pri/sip") return !pLower.includes("pri") && !pLower.includes("sip");
                if (targetLower === "sd-wan") return !pLower.includes("sdwan") && !pLower.includes("sd-wan");
                if (targetLower === "dark fiber") return !pLower.includes("dark fiber");
                return pLower !== targetLower;
            });
        } else {
            currentProducts.push(productName);
        }

        const newProductsString = currentProducts.join(", ");
        deal.products = newProductsString;

        if (dealId === "new") {
            renderAccountDetails();
            return;
        }
        const { error } = await supabase.from("deals").update({ products: newProductsString }).eq("id", dealId);
        if (error) return;
        const dealMaster = state.deals.find((d) => d.id === dealId);
        if (dealMaster) dealMaster.products = newProductsString;
        renderAccountDetails();
    }

    async function saveAccountDealField(dealId, field, value) {
        const deal = state.selectedAccountDetails.deals.find((d) => d.id === dealId);
        if (!deal) return;

        let updateVal = value;
        if (field === 'mrc') updateVal = parseFloat(value) || 0;
        if (field === 'close_month') updateVal = value || null;
        if (field === 'name' && !String(value || '').trim()) {
            showModal("Error", "Deal name is required.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }

        const { error } = await supabase.from('deals').update({ [field]: updateVal }).eq('id', dealId);
        if (error) {
            showModal("Error", "Error saving deal: " + error.message, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }

        const dealMaster = state.deals.find((d) => d.id === dealId);
        if (dealMaster) dealMaster[field] = updateVal;
        deal[field] = updateVal;
        renderAccountDetails();
    }

    function createAccountInlineCloseFan(options, currentVal, placeholder, onSelect) {
        const wrap = document.createElement('div');
        wrap.className = 'deal-card-stage-fan-wrap deal-card-close-fan';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'deal-card-stage-trigger deal-card-close-fan-trigger';
        const currentLabel = options.find(o => o.value === currentVal)?.label || placeholder;
        trigger.innerHTML = `${currentLabel} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
        wrap.appendChild(trigger);
        const fan = document.createElement('div');
        fan.className = 'deal-card-stage-fan';
        options.forEach((opt, i) => {
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'deal-card-stage-pill deal-stage-default';
            pill.textContent = opt.label;
            pill.dataset.value = opt.value;
            pill.style.setProperty('--fan-i', `${i}`);
            pill.addEventListener('click', (e) => {
                e.stopPropagation();
                onSelect(opt.value, opt.label);
                trigger.innerHTML = `${opt.label} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
            });
            fan.appendChild(pill);
        });
        wrap.appendChild(fan);
        const closeFan = () => {
            wrap.classList.remove('open');
            document.removeEventListener('click', closeFan);
        };
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            if (wrap.classList.contains('open')) closeFan();
            else {
                wrap.classList.add('open');
                setTimeout(() => document.addEventListener('click', closeFan), 0);
            }
        });
        wrap.addEventListener('click', (e) => e.stopPropagation());
        fan.querySelectorAll('.deal-card-stage-pill').forEach((p) => p.addEventListener('click', () => closeFan()));
        return wrap;
    }

    function startAccountDealInlineEdit(card, el, dealId) {
        const field = el.dataset.field;
        const deal = state.selectedAccountDetails.deals.find((d) => d.id === dealId);
        if (!deal || !field || el.classList.contains('deal-card-editing')) return;

        if (field === 'stage') {
            const stages = (state.dealStages || []).sort((a, b) => a.sort_order - b.sort_order);
            const currentStage = deal.stage || '';
            const wrap = document.createElement('div');
            wrap.className = 'deal-card-stage-fan-wrap';
            const hiddenInput = document.createElement('input');
            hiddenInput.type = 'hidden';
            hiddenInput.className = 'deal-card-stage-input';
            hiddenInput.dataset.field = 'stage';
            hiddenInput.value = currentStage;
            wrap.appendChild(hiddenInput);
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = `deal-card-stage-trigger ${getDealStageColorClass(currentStage)}`;
            trigger.innerHTML = `${currentStage || 'Stage'} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
            wrap.appendChild(trigger);
            const fan = document.createElement('div');
            fan.className = 'deal-card-stage-fan';
            const total = stages.length;
            const spread = Math.min(120, Math.max(60, (total - 1) * 25));
            const startAngle = 90 + spread / 2;
            stages.forEach((s, i) => {
                const angle = total <= 1 ? 90 : startAngle - (spread * i) / (total - 1);
                const pill = document.createElement('button');
                pill.type = 'button';
                pill.className = `deal-card-stage-pill ${getDealStageColorClass(s.stage_name)}`;
                pill.textContent = s.stage_name;
                pill.dataset.stage = s.stage_name;
                pill.style.setProperty('--fan-angle', `${angle}deg`);
                pill.style.setProperty('--fan-i', `${i}`);
                pill.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const val = s.stage_name;
                    hiddenInput.value = val;
                    closeFan();
                    await saveAccountDealField(dealId, 'stage', val);
                    const span = document.createElement('span');
                    span.className = 'deal-card-stage deal-card-editable';
                    span.dataset.field = 'stage';
                    span.textContent = val;
                    wrap.replaceWith(span);
                    card.className = card.className.replace(/\bdeal-stage-\w+/g, '').trim();
                    card.classList.add(getDealStageColorClass(val));
                });
                fan.appendChild(pill);
            });
            wrap.appendChild(fan);
            const closeFan = () => {
                wrap.classList.remove('open');
                document.removeEventListener('click', closeFan);
            };
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                if (wrap.classList.contains('open')) closeFan();
                else {
                    wrap.classList.add('open');
                    setTimeout(() => document.addEventListener('click', closeFan), 0);
                }
            });
            wrap.addEventListener('click', (e) => e.stopPropagation());
            fan.querySelectorAll('.deal-card-stage-pill').forEach((p) => p.addEventListener('click', () => closeFan()));
            el.replaceWith(wrap);
            return;
        }

        if (field === 'close_month') {
            const closeMonthStr = (deal.close_month || '').toString();
            const [year, month] = closeMonthStr.split('-');
            const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const monthOptions = monthNames.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }));
            const currentYear = new Date().getFullYear();
            const yearOptions = [currentYear, currentYear + 1, currentYear + 2].map(y => ({ value: String(y), label: String(y) }));
            let selectedMonth = month || '';
            let selectedYear = year || '';
            const closeWrap = document.createElement('div');
            closeWrap.className = 'deal-card-close-picker';
            const hiddenClose = document.createElement('input');
            hiddenClose.type = 'hidden';
            hiddenClose.className = 'deal-card-close-input';
            hiddenClose.dataset.field = 'close_month';
            hiddenClose.value = deal.close_month || '';
            const syncHidden = () => {
                hiddenClose.value = (selectedYear && selectedMonth) ? `${selectedYear}-${selectedMonth}` : '';
            };
            const monthFan = createAccountInlineCloseFan(monthOptions, month, 'Mo', (val) => {
                selectedMonth = val;
                syncHidden();
            });
            monthFan.classList.add('deal-card-close-month-fan');
            const yearFan = createAccountInlineCloseFan(yearOptions, year, 'Yr', (val) => {
                selectedYear = val;
                syncHidden();
            });
            yearFan.classList.add('deal-card-close-year-fan');
            closeWrap.appendChild(monthFan);
            closeWrap.appendChild(yearFan);
            closeWrap.appendChild(hiddenClose);
            const onClose = async () => {
                document.removeEventListener('click', onClose);
                const val = hiddenClose.value || null;
                await saveAccountDealField(dealId, 'close_month', val);
                const span = document.createElement('span');
                span.className = val ? 'deal-card-close deal-card-editable' : 'deal-card-close deal-card-empty deal-card-editable';
                span.dataset.field = 'close_month';
                span.textContent = val ? formatMonthYear(val) : 'Mo / Yr';
                closeWrap.replaceWith(span);
            };
            const openHandler = (e) => {
                if (!closeWrap.contains(e.target)) onClose();
            };
            setTimeout(() => document.addEventListener('click', openHandler), 0);
            el.replaceWith(closeWrap);
            return;
        }

        if (field === 'term') {
            const termOptions = [
                { value: '12', label: '12' },
                { value: '24', label: '24' },
                { value: '36', label: '36' },
                { value: '48', label: '48' },
                { value: '60', label: '60' }
            ];
            const termValue = (deal.term || '').replace(/\D/g, '') || '';
            const termFan = createAccountInlineCloseFan(termOptions, termValue, 'Term', async (val) => {
                await saveAccountDealField(dealId, 'term', val);
                const span = document.createElement('span');
                span.className = val ? 'deal-card-term deal-card-editable' : 'deal-card-term deal-card-empty deal-card-editable';
                span.dataset.field = 'term';
                span.textContent = val ? `Term: ${val}` : 'Term';
                termWrap.replaceWith(span);
            });
            termFan.classList.add('deal-card-close-term-fan');
            const termWrap = document.createElement('div');
            termWrap.className = 'deal-card-term-fan-wrap';
            termWrap.appendChild(termFan);
            el.replaceWith(termWrap);
            return;
        }

        let input;
        if (field === 'mrc') {
            input = document.createElement('input');
            input.type = 'number';
            input.min = '0';
            input.step = '0.01';
            input.value = deal.mrc || 0;
            input.className = 'deal-card-inline-input';
        } else if (field === 'name') {
            input = document.createElement('input');
            input.type = 'text';
            input.value = deal.name || '';
            input.className = 'deal-card-inline-input';
        } else {
            return;
        }

        el.classList.add('deal-card-editing');
        const originalHtml = el.innerHTML;
        el.textContent = '';
        el.appendChild(input);
        input.focus();

        const restoreDisplay = (value) => {
            el.classList.remove('deal-card-editing');
            el.textContent = '';
            if (field === 'mrc') {
                el.textContent = `$${typeof value === 'number' ? value : (parseFloat(value) || 0)}/mo`;
            } else if (field === 'name') {
                const safe = (value || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                el.textContent = safe.length > 30 ? safe.substring(0, 30) + '...' : safe;
                el.title = value || '';
            }
        };

        const save = async () => {
            let value;
            if (field === 'mrc') value = parseFloat(input.value) || 0;
            else if (field === 'name') value = input.value.trim();
            else value = input.value || '';

            if (field === 'name' && !value) {
                el.classList.remove('deal-card-editing');
                el.innerHTML = originalHtml;
                showModal("Error", "Deal name is required.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                return;
            }
            restoreDisplay(value);
            await saveAccountDealField(dealId, field, value);
        };

        input.addEventListener('blur', save);
        input.addEventListener('keydown', (evt) => {
            if (evt.key === 'Enter') {
                evt.preventDefault();
                input.blur();
            }
            if (evt.key === 'Escape') {
                evt.preventDefault();
                el.classList.remove('deal-card-editing');
                el.innerHTML = originalHtml;
            }
        });
    }

    function enterNotesEditMode(card, dealId, currentNotes) {
        const backContent = card.querySelector(".deal-card-back-content");
        const backBody = card.querySelector(".deal-card-back-body");
        const backEditBtn = card.querySelector(".deal-card-back-edit");
        if (!backContent || !backBody || !backEditBtn) return;
        card.classList.add("deal-card-notes-editing");
        backBody.dataset.originalNotes = currentNotes;
        const textarea = document.createElement("textarea");
        textarea.className = "deal-card-notes-textarea";
        textarea.value = currentNotes;
        textarea.rows = 4;
        backBody.innerHTML = "";
        backBody.appendChild(textarea);
        const wrap = document.createElement("div");
        wrap.className = "deal-card-notes-edit-actions";
        wrap.innerHTML = `<button type="button" class="btn-icon btn-icon-sm deal-card-notes-cancel" title="Cancel"><i class="fas fa-times"></i></button><button type="button" class="btn-icon btn-icon-sm deal-card-notes-save" title="Save notes"><i class="fas fa-check"></i></button>`;
        backEditBtn.replaceWith(wrap);
        const saveBtn = wrap.querySelector(".deal-card-notes-save");
        const cancelBtn = wrap.querySelector(".deal-card-notes-cancel");
        const exitNotesEdit = () => {
            card.classList.remove("deal-card-notes-editing");
            const orig = backBody.dataset.originalNotes || "";
            const escaped = orig.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");
            backBody.removeAttribute("data-original-notes");
            backBody.innerHTML = escaped || '<span class="text-[var(--text-muted)]">No notes</span>';
            const newEditBtn = document.createElement("button");
            newEditBtn.type = "button";
            newEditBtn.className = "btn-icon btn-icon-sm deal-card-back-edit";
            newEditBtn.dataset.dealId = dealId;
            newEditBtn.title = "Edit notes";
            newEditBtn.innerHTML = "<i class=\"fas fa-pen\"></i>";
            wrap.replaceWith(newEditBtn);
        };
        saveBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const value = textarea.value.trim();
            const notesUpdatedLast = new Date().toISOString().slice(0, 10);
            let payload = { notes: value, notes_last_updated: notesUpdatedLast };
            let { error } = await supabase.from("deals").update(payload).eq("id", dealId);
            if (error) {
                const msg = (error.message || "").toLowerCase();
                if (msg.includes("notes_last_updated") || msg.includes("column") || error.code === "22P02") {
                    payload = { notes: value };
                    const retry = await supabase.from("deals").update(payload).eq("id", dealId);
                    if (retry.error) {
                        return;
                    }
                } else {
                    return;
                }
            }
            const deal = state.deals.find(d => d.id === dealId);
            if (deal) {
                deal.notes = value;
                deal.notes_last_updated = notesUpdatedLast;
            }
            const dealDetails = state.selectedAccountDetails.deals.find(d => d.id === dealId);
            if (dealDetails) {
                dealDetails.notes = value;
                dealDetails.notes_last_updated = notesUpdatedLast;
            }
            backBody.dataset.originalNotes = value;
            exitNotesEdit();
            const updatedDeal = deal || dealDetails || { notes: value, notes_last_updated: notesUpdatedLast };
            const newStatus = getDealNotesStatus(updatedDeal);
            const dot = card.querySelector(".deal-card-notes-dot");
            if (dot) {
                dot.className = `deal-card-notes-dot deal-card-notes-dot--${newStatus.status}`;
                dot.title = newStatus.label;
            }
            const updatedEl = card.querySelector(".deal-card-notes-updated");
            if (updatedEl) updatedEl.textContent = `Updated ${formatSimpleDate(notesUpdatedLast)}`;
        });
        cancelBtn.addEventListener("click", (e) => { e.stopPropagation(); exitNotesEdit(); });
    }

    function enterDealFocusMode(focusedElement) {
        if (!focusedElement) return;
        let backdrop = document.getElementById('deal-focus-backdrop');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.id = 'deal-focus-backdrop';
            backdrop.className = 'deal-focus-backdrop';
            const main = document.querySelector('main');
            if (main) main.appendChild(backdrop);
        }
        focusedElement.classList.add('deal-card-focus-mode');
    }
    function exitDealFocusMode() {
        document.querySelectorAll('.deal-card-focus-mode').forEach(el => el.classList.remove('deal-card-focus-mode'));
        document.getElementById('deal-focus-backdrop')?.remove();
    }

    function enterDealEditMode(dealId) {
        const deal = state.selectedAccountDetails.deals.find(d => d.id === dealId);
        if (!deal) return;
        const card = accountDealsCards?.querySelector(`.deal-card[data-deal-id="${dealId}"]`);
        if (!card) return;
        if (card.classList.contains('deal-card-editing')) return;

        card.classList.add('deal-card-editing');
        enterDealFocusMode(card);

        const valueEl = card.querySelector('.deal-card-value');
        if (valueEl) {
            valueEl.textContent = '';
            valueEl.appendChild(document.createTextNode('$'));
            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'deal-card-inline-input deal-card-value-input';
            input.dataset.field = 'mrc';
            input.value = deal.mrc || 0;
            input.min = 0;
            input.step = 0.01;
            input.placeholder = '0';
            valueEl.appendChild(input);
            valueEl.appendChild(document.createTextNode('/mo'));
        }

        const nameEl = card.querySelector('.deal-card-name');
        if (nameEl) {
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'deal-card-inline-input deal-card-name-input';
            input.dataset.field = 'name';
            input.value = deal.name || '';
            input.placeholder = 'Deal name';
            nameEl.textContent = '';
            nameEl.appendChild(input);
        }

        const stageEl = card.querySelector('.deal-card-stage');
        if (stageEl) {
            const stages = state.dealStages.sort((a, b) => a.sort_order - b.sort_order);
            const currentStage = deal.stage || '';
            const wrap = document.createElement('div');
            wrap.className = 'deal-card-stage-fan-wrap';
            const hiddenInput = document.createElement('input');
            hiddenInput.type = 'hidden';
            hiddenInput.className = 'deal-card-stage-input';
            hiddenInput.dataset.field = 'stage';
            hiddenInput.value = currentStage;
            wrap.appendChild(hiddenInput);

            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = `deal-card-stage-trigger ${getDealStageColorClass(currentStage)}`;
            trigger.textContent = currentStage || 'Stage';
            trigger.innerHTML = `${currentStage || 'Stage'} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
            wrap.appendChild(trigger);

            const fan = document.createElement('div');
            fan.className = 'deal-card-stage-fan';
            const total = stages.length;
            const spread = Math.min(120, Math.max(60, (total - 1) * 25));
            const startAngle = 90 + spread / 2;
            stages.forEach((s, i) => {
                const angle = total <= 1 ? 90 : startAngle - (spread * i) / (total - 1);
                const pill = document.createElement('button');
                pill.type = 'button';
                pill.className = `deal-card-stage-pill ${getDealStageColorClass(s.stage_name)}`;
                pill.textContent = s.stage_name;
                pill.dataset.stage = s.stage_name;
                pill.style.setProperty('--fan-angle', `${angle}deg`);
                pill.style.setProperty('--fan-i', `${i}`);
                pill.addEventListener('click', (e) => {
                    e.stopPropagation();
                    hiddenInput.value = s.stage_name;
                    trigger.innerHTML = `${s.stage_name} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
                    trigger.className = `deal-card-stage-trigger ${getDealStageColorClass(s.stage_name)}`;
                });
                fan.appendChild(pill);
            });
            wrap.appendChild(fan);

            const closeFan = () => {
                wrap.classList.remove('open');
                document.removeEventListener('click', closeFan);
            };
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                if (wrap.classList.contains('open')) {
                    closeFan();
                } else {
                    wrap.classList.add('open');
                    setTimeout(() => document.addEventListener('click', closeFan), 0);
                }
            });
            wrap.addEventListener('click', (e) => e.stopPropagation());
            fan.querySelectorAll('.deal-card-stage-pill').forEach((p) => {
                p.addEventListener('click', () => closeFan());
            });
            stageEl.replaceWith(wrap);
        }

        const footerEl = card.querySelector('.deal-card-footer');
        if (footerEl) {
            const closeEl = footerEl.querySelector('.deal-card-close');
            const termEl = footerEl.querySelector('.deal-card-term');
            const closeWrap = document.createElement('div');
            closeWrap.className = 'deal-card-close-picker';
            const closeMonthStr = (deal.close_month || '').toString();
            const [year, month] = closeMonthStr.split('-');
            const hiddenClose = document.createElement('input');
            hiddenClose.type = 'hidden';
            hiddenClose.className = 'deal-card-close-input';
            hiddenClose.dataset.field = 'close_month';
            hiddenClose.value = deal.close_month || '';

            const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const monthOptions = monthNames.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }));
            const currentYear = new Date().getFullYear();
            const yearOptions = [currentYear, currentYear + 1, currentYear + 2].map(y => ({ value: String(y), label: String(y) }));

            let selectedMonth = month || '';
            let selectedYear = year || '';

            const createCloseFan = (options, currentVal, placeholder, onSelect) => {
                const wrap = document.createElement('div');
                wrap.className = 'deal-card-stage-fan-wrap deal-card-close-fan';
                const trigger = document.createElement('button');
                trigger.type = 'button';
                trigger.className = 'deal-card-stage-trigger deal-card-close-fan-trigger';
                const currentLabel = options.find(o => o.value === currentVal)?.label || placeholder;
                trigger.innerHTML = `${currentLabel} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
                wrap.appendChild(trigger);
                const fan = document.createElement('div');
                fan.className = 'deal-card-stage-fan';
                options.forEach((opt, i) => {
                    const pill = document.createElement('button');
                    pill.type = 'button';
                    pill.className = 'deal-card-stage-pill deal-stage-default';
                    pill.textContent = opt.label;
                    pill.dataset.value = opt.value;
                    pill.style.setProperty('--fan-i', `${i}`);
                    pill.addEventListener('click', (e) => {
                        e.stopPropagation();
                        onSelect(opt.value, opt.label);
                        trigger.innerHTML = `${opt.label} <i class="fas fa-chevron-down deal-card-stage-chevron"></i>`;
                    });
                    fan.appendChild(pill);
                });
                wrap.appendChild(fan);
                const closeFan = () => {
                    wrap.classList.remove('open');
                    document.removeEventListener('click', closeFan);
                };
                trigger.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (wrap.classList.contains('open')) closeFan();
                    else {
                        wrap.classList.add('open');
                        setTimeout(() => document.addEventListener('click', closeFan), 0);
                    }
                });
                wrap.addEventListener('click', (e) => e.stopPropagation());
                fan.querySelectorAll('.deal-card-stage-pill').forEach((p) => p.addEventListener('click', () => closeFan()));
                return wrap;
            };

            const syncHidden = () => {
                hiddenClose.value = (selectedYear && selectedMonth) ? `${selectedYear}-${selectedMonth}` : '';
            };

            const monthFan = createCloseFan(monthOptions, month, 'Mo', (val) => {
                selectedMonth = val;
                syncHidden();
            });
            monthFan.classList.add('deal-card-close-month-fan');
            const yearFan = createCloseFan(yearOptions, year, 'Yr', (val) => {
                selectedYear = val;
                syncHidden();
            });
            yearFan.classList.add('deal-card-close-year-fan');

            closeWrap.appendChild(monthFan);
            closeWrap.appendChild(yearFan);
            closeWrap.appendChild(hiddenClose);
            if (closeEl) closeEl.replaceWith(closeWrap);
            else footerEl.insertBefore(closeWrap, footerEl.firstChild);

            const termOptions = [
                { value: '12', label: '12' },
                { value: '24', label: '24' },
                { value: '36', label: '36' },
                { value: '48', label: '48' },
                { value: '60', label: '60' }
            ];
            const termValue = (deal.term || '').replace(/\D/g, '') || '';
            const termHidden = document.createElement('input');
            termHidden.type = 'hidden';
            termHidden.className = 'deal-card-term-input';
            termHidden.dataset.field = 'term';
            termHidden.value = deal.term || '';
            const termFan = createCloseFan(termOptions, termValue, 'Term', (val) => {
                termHidden.value = val;
            });
            termFan.classList.add('deal-card-close-term-fan');
            const termWrap = document.createElement('div');
            termWrap.className = 'deal-card-term-fan-wrap';
            termWrap.appendChild(termFan);
            termWrap.appendChild(termHidden);
            if (termEl) termEl.replaceWith(termWrap);
            else footerEl.appendChild(termWrap);
        }

        const productsEl = card.querySelector('.deal-card-products');
        if (productsEl) {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.className = 'deal-card-products-input';
            input.dataset.field = 'products';
            input.value = deal.products || '';
            const wrapper = document.createElement('div');
            wrapper.className = 'deal-card-products';
            wrapper.innerHTML = getProductPillHtml(dealId, deal.products);
            wrapper.appendChild(input);
            productsEl.replaceWith(wrapper);
            wrapper.addEventListener('click', (e) => {
                const pill = e.target.closest('.product-pill-toggle');
                if (!pill) return;
                e.stopPropagation();
                const pid = Number(pill.dataset.dealId);
                const theDeal = state.selectedAccountDetails.deals.find((d) => String(d.id) === String(pid));
                if (!theDeal) return;
                const productName = pill.dataset.product;
                let currentProducts = (theDeal.products || '').split(',').map((p) => p.trim()).filter((p) => p);
                const isActive = pill.classList.contains('active');
                if (isActive) {
                    currentProducts = currentProducts.filter((p) => {
                        const pLower = p.toLowerCase();
                        const targetLower = productName.toLowerCase();
                        if (targetLower === 'pri/sip') return !pLower.includes('pri') && !pLower.includes('sip');
                        if (targetLower === 'sd-wan') return !pLower.includes('sdwan') && !pLower.includes('sd-wan');
                        if (targetLower === 'dark fiber') return !pLower.includes('dark fiber');
                        return pLower !== targetLower;
                    });
                } else {
                    currentProducts.push(productName);
                }
                const newProductsString = currentProducts.join(', ');
                theDeal.products = newProductsString;
                input.value = newProductsString;
                wrapper.innerHTML = getProductPillHtml(dealId, theDeal.products);
                wrapper.appendChild(input);
            });
        }

        const editBtn = card.querySelector('.edit-deal-btn');
        if (editBtn) {
            editBtn.classList.remove('edit-deal-btn');
            editBtn.classList.add('deal-card-save-btn');
            editBtn.dataset.dealId = dealId;
            editBtn.title = 'Save';
            editBtn.innerHTML = '<i class="fas fa-check"></i>';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn-icon btn-icon-sm deal-card-cancel-btn';
            cancelBtn.dataset.dealId = dealId;
            cancelBtn.title = 'Cancel';
            cancelBtn.innerHTML = '<i class="fas fa-times"></i>';
            editBtn.parentNode.insertBefore(cancelBtn, editBtn);
        }
    }

    function exitDealEditMode(dealId, refresh = false) {
        exitDealFocusMode();
        if (refresh) {
            renderAccountDetails();
            return;
        }
        const card = accountDealsCards?.querySelector(`.deal-card[data-deal-id="${dealId}"]`);
        if (!card) return;
        card.classList.remove('deal-card-editing');
        renderAccountDetails();
    }

    async function handleSaveDeal(dealId) {
        const card = accountDealsCards?.querySelector(`.deal-card[data-deal-id="${dealId}"]`);
        if (!card) return;
        const getVal = (field) => {
            const el = card.querySelector(`[data-field="${field}"]`);
            if (!el) return '';
            if (el.value !== undefined && el.value !== null) return String(el.value).trim();
            return (el.textContent || '').trim();
        };
        const rawName = getVal('name');
        const name = rawName.replace(/^\s*Deal Name\s*$/i, '').trim();
        if (!name) {
            showToast('Deal name is required.', 'error');
            return;
        }
        const rawTerm = getVal('term');
        const term = rawTerm.replace(/^Term:\s*/i, '').trim() || rawTerm.trim();
        const rawMrc = getVal('mrc');
        const mrcNum = parseFloat(String(rawMrc).replace(/[^\d.]/g, '')) || 0;
        const rawClose = getVal('close_month');
        const close_month = (rawClose && /^\d{4}-\d{2}$/.test(String(rawClose).trim())) ? String(rawClose).trim() : null;
        const dealData = {
            name,
            term,
            stage: getVal('stage'),
            mrc: mrcNum,
            close_month,
            products: getVal('products'),
            is_committed: false
        };
        const { error } = await supabase.from('deals').update(dealData).eq('id', dealId);
        if (error) {
            showToast('Error updating deal: ' + error.message, 'error');
            return;
        }
        const dealMaster = state.deals.find(d => d.id === dealId);
        if (dealMaster) Object.assign(dealMaster, dealData);
        const dealDetails = state.selectedAccountDetails.deals.find(d => d.id === dealId);
        if (dealDetails) Object.assign(dealDetails, dealData);
        exitDealEditMode(dealId, true);
    }

    // MODIFIED: This function is now async to await the canvas generation
    async function handlePrintBriefing() {
        const accountName = state.selectedAccountDetails.account?.name;

        // 1. Find the modal's briefing container
        const briefingContainer = document.querySelector('.ai-briefing-container');
        if (!briefingContainer) {
            alert("Please generate a briefing first.");
            return;
        }

        // --- snapdom Logic ---
        
        // 2. Clone the container to work on it
        const printClone = briefingContainer.cloneNode(true);
        
        // 3. Find the org chart *placeholder* element *within the clone*
        const chartElement = printClone.querySelector('.org-chart-print-container');
        
        // 4. Find the *live* org chart *inner div* to "screenshot"
        const sourceChartElement = briefingContainer.querySelector('#org-chart-render-target'); // <-- ORG CHART FIX 1: Target new ID
        let originalStyle = null; // Store original style here

        if (chartElement && sourceChartElement && sourceChartElement.innerHTML.trim() !== "" && !sourceChartElement.querySelector('.placeholder-text')) {
            try {
                sourceChartElement.querySelectorAll('.org-chart-viewport').forEach((vp) => fitOrgChartStaticSnapshot(vp));
                // --- ORG CHART FIX 2: Temporarily reset zoom for a clean screenshot ---
                originalStyle = sourceChartElement.getAttribute('style');
                // Force zoom: 1, add a background (which snapdom needs), and keep padding
                sourceChartElement.setAttribute('style', 'transform-origin: top left; zoom: 1; background: var(--bg-dark, #2d3748); padding: 10px;');
                
                // 5. "Screenshot" the live org chart element at high resolution using snapdom
                const result = await snapdom(sourceChartElement, {
                    backgroundColor: '#2d3748', // Explicitly set dark background
                    scale: 1.5 // Increase scale for better resolution
                });
                const canvas = await result.toCanvas();
                const imgDataUrl = canvas.toDataURL('image/png');
                
                // --- ORG CHART FIX 3: Restore original style to the live modal ---
                if (originalStyle) {
                    sourceChartElement.setAttribute('style', originalStyle);
                } else {
                    sourceChartElement.removeAttribute('style');
                }

                // 7. Create new, simple HTML for the image
                const orgChartImageHtml = `
                    <div class="briefing-section">
                            <img src="${imgDataUrl}" style="width: 100%; max-width: 100%; height: auto; border: 1px solid #ccc; border-radius: 4px;">
                    </div>
                `;
                
                // 8. *Replace* the complex HTML chart in our clone with the simple image
                chartElement.parentNode.replaceChild(
                    document.createRange().createContextualFragment(orgChartImageHtml),
                    chartElement
                );
                
            } catch (err) {
                console.error("snapdom failed:", err);
                if (sourceChartElement) {
                    if (originalStyle) {
                        sourceChartElement.setAttribute('style', originalStyle);
                    } else {
                        sourceChartElement.removeAttribute('style');
                    }
                }
            }
        }
        
        // 9. Get the *entire* inner HTML of our modified clone
        const briefingHtml = printClone.innerHTML;
        
        // --- End of snapdom Logic ---

        // 10. Create the iframe
        const printFrame = document.createElement('iframe');
        printFrame.style.position = 'absolute';
        printFrame.style.width = '0';
        printFrame.style.height = '0';
        printFrame.style.border = '0';
        document.body.appendChild(printFrame);

        const frameDoc = printFrame.contentWindow.document;
        frameDoc.open();
        
        // 11. Write the new content to the iframe
        frameDoc.write(`
            <html>
                <head>
                    <title>AI Briefing: ${accountName || 'Account'}</title>
                    <link rel="stylesheet" href="css/style.css">
                    
                    <style>
                        @media print {

                            /* --- FONT FIX: Force sans-serif on all text elements --- */
                            body, p, li, h1, h2, h3, h4, h5, h6, strong, div {
                                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
                                color: #2d3748 !important;
                            }

                            body {
                                margin: 20px;
                                -webkit-print-color-adjust: exact;
                                print-color-adjust: exact;
                            }
                            @page {
                                size: auto;
                                margin: 20px;
                            }

                            /* --- Report Header Block (Your style) --- */
                            .report-header {
                                background-color: #3b82f6 !important;
                                color: #ffffff !important;
                                padding: 20px;
                                border-radius: 8px;
                                margin-bottom: 25px;
                                page-break-inside: avoid;
                            }
                            .report-header h2, .report-header h3 {
                                color: #ffffff !important;
                                margin: 0;
                            }
                            .report-header h2 { font-size: 1.75rem; font-weight: 600; }
                            .report-header h3 { font-size: 1.25rem; font-weight: 400; opacity: 0.9; margin-top: 4px; }

                            /* --- Section Headers (h4) (Your style) --- */
                            h4 {
                                font-size: 1.1rem;
                                font-weight: 600;
                                color: #3b82f6 !important;
                                border-bottom: 2px solid #3b82f6 !important;
                                padding-bottom: 6px;
                                margin-top: 30px;
                                margin-bottom: 16px;
                            }
                            
                            /* Allow sections to split across pages so the engine does not leave huge blank gaps */
                            .briefing-section {
                                background-color: #f9f9f9 !important;
                                page-break-inside: auto !important;
                                break-inside: auto !important;
                                border: 1px solid #eee !important;
                                padding: 16px !important;
                                border-radius: 8px !important;
                                margin-bottom: 16px !important;
                                font-size: 0.95rem;
                                line-height: 1.6;
                            }

                            /* --- AI Recommendation Box (Your style) --- */
                            .briefing-section.recommendation {
                                background-color: #eef5ff !important;
                                border-color: #b0cfff !important;
                            }

                            /* --- BORDER/FONT FIX: Added !important --- */
                            div.briefing-pre {
                                background-color: #fff !important;
                                border: 1px solid #ddd !important;
                                white-space: pre-wrap !important;
                                word-wrap: break-word !important;
                                padding: 12px !important;
                                border-radius: 6px !important;
                                font-family: inherit !important; /* <-- Use the body's sans-serif font */
                                font-size: 0.9rem !important;
                                page-break-inside: auto !important;
                                break-inside: auto !important;
                            }
                            
                            /* --- This ensures our new canvas image looks good --- */
                            .briefing-section img {
                                width: 100%;
                                max-width: 100%;
                                height: auto;
                                border: 1px solid #ccc;
                                border-radius: 4px;
                                page-break-inside: avoid !important;
                                break-inside: avoid !important;
                            }
                        }
                    </style>
                </head>
                <body>
                    <div class="report-header">
                        <h2>AI Reconnaissance Report</h2>
                        <h3>${accountName || 'Selected Account'}</h3>
                    </div>
                    
                    <div class="ai-briefing-container">${briefingHtml}</div>
                
                </body>
            </html>
        `);
        frameDoc.close();

        const originalTitle = document.title;
        document.title = `AI Briefing: ${accountName || 'Account'}`;

        setTimeout(() => {
            try {
                printFrame.contentWindow.focus();
                printFrame.contentWindow.print();
            } catch (e) {
                console.error("Print failed:", e);
                alert("Could not open print dialog. Please check your browser's popup settings.");
            } finally {
                if (document.body.contains(printFrame)) {
                    document.body.removeChild(printFrame);
                }
                document.title = originalTitle;
            }
        }, 250); // This timeout helps the iframe's content render
    }

    const ZOOMINFO_COMPANY_BASE = "https://app.zoominfo.com/#/apps/profile/company";

    function openSalesforceAccount(locator) {
        const url = salesforceAccountUrl(getCachedOrgGlobalSettings(), locator);
        if (!url) {
            showToast('Salesforce is not configured. An admin can set the instance URL under Admin → System Settings.', 'error');
            return false;
        }
        window.open(url, "_blank");
        return true;
    }

    function handleOpenZoomInfo() {
        if (!state.selectedAccountId) {
            showModal("Error", "Please select an account first.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }
        const account = state.selectedAccountDetails.account;
        if (!account) return;
        const companyId = (account.zoominfo_company_id || "").trim();
        if (companyId) {
            window.open(`${ZOOMINFO_COMPANY_BASE}/${encodeURIComponent(companyId)}`, "_blank");
            return;
        }
        showModal(
            "Zoom Info Company Id",
            `<p class="text-sm text-[var(--text-medium)] mb-2">No Zoom Info Company Id is stored for this account. Enter the Company Id to open the account in ZoomInfo.</p><label for="modal-zoominfo-company-id" class="block text-sm font-medium mb-1">Zoom Info Company Id</label><input type="text" id="modal-zoominfo-company-id" placeholder="e.g. 123456789" class="w-full px-3 py-2 border border-[var(--border-color)] rounded-lg">`,
            async () => {
                const input = document.getElementById("modal-zoominfo-company-id");
                const value = (input?.value || "").trim();
                if (!value) {
                    showModal("Error", "Please enter a Zoom Info Company Id.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    return;
                }
                window.open(`${ZOOMINFO_COMPANY_BASE}/${encodeURIComponent(value)}`, "_blank");
                const { error } = await supabase.from("accounts").update({ zoominfo_company_id: value }).eq("id", account.id);
                if (!error) {
                    state.selectedAccountDetails.account = { ...account, zoominfo_company_id: value };
                    const idx = state.accounts.findIndex(a => a.id === account.id);
                    if (idx !== -1) state.accounts[idx] = { ...state.accounts[idx], zoominfo_company_id: value };
                }
                const display = document.getElementById("zoominfo-locator-display");
                if (display) {
                    display.textContent = value || "Zoom Info Company Id";
                    display.classList.toggle("has-value", !!value);
                }
                hideModal();
            },
            true,
            `<button id="modal-confirm-btn" class="btn-primary">Open</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`
        );
    }

    function handleOpenSalesforce() {
        if (!state.selectedAccountId) {
            showModal("Error", "Please select an account first.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }
        const account = state.selectedAccountDetails.account;
        if (!account) return;
        const locator = (account.sf_account_locator || "").trim();
        if (locator) {
            openSalesforceAccount(locator);
            return;
        }
        showModal(
            "Salesforce Account ID",
            `<p class="text-sm text-[var(--text-medium)] mb-2">No Salesforce Account ID is stored for this account. Enter the ID to open the account in Salesforce.</p><label for="modal-sf-account-locator" class="block text-sm font-medium mb-1">Salesforce Account ID</label><input type="text" id="modal-sf-account-locator" placeholder="e.g. 001XXXXXXXXXXXX" class="w-full px-3 py-2 border border-[var(--border-color)] rounded-lg">`,
            async () => {
                const input = document.getElementById("modal-sf-account-locator");
                const value = (input?.value || "").trim();
                if (!value) {
                    showModal("Error", "Please enter a Salesforce Account ID.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    return;
                }
                if (!openSalesforceAccount(value)) return;
                const { error } = await supabase.from("accounts").update({ sf_account_locator: value }).eq("id", account.id);
                if (!error) {
                    state.selectedAccountDetails.account = { ...account, sf_account_locator: value };
                    const idx = state.accounts.findIndex(a => a.id === account.id);
                    if (idx !== -1) state.accounts[idx] = { ...state.accounts[idx], sf_account_locator: value };
                }
                hideModal();
            },
            true,
            `<button id="modal-confirm-btn" class="btn-primary">Open</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`
        );
    }

    function truncateForAI(value, maxLength = 1200) {
        const text = value == null ? '' : String(value).trim();
        return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}...`;
    }

    function compactSAOSPlanForBriefing(accountPlan) {
        const sections = accountPlan?.plan?.current_draft?.sections;
        if (!sections || typeof sections !== 'object') return null;

        const compactValue = (value, depth = 0) => {
            if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
            if (typeof value === 'string') return truncateForAI(value, 900);
            if (Array.isArray(value)) return value.slice(0, 8).map(item => compactValue(item, depth + 1));
            if (typeof value === 'object') {
                if (depth >= 3) return truncateForAI(JSON.stringify(value), 900);
                return Object.fromEntries(
                    Object.entries(value)
                        .slice(0, 20)
                        .map(([key, item]) => [key, compactValue(item, depth + 1)])
                );
            }
            return String(value);
        };

        const pickSection = (key) => {
            const value = sections[key];
            if (value == null) return null;
            return compactValue(value);
        };

        const interactionLog = Array.isArray(sections.interaction_log)
            ? sections.interaction_log
                .filter(entry => entry && typeof entry === 'object' && !['activity', 'crm'].includes(String(entry.source || '').toLowerCase()))
                .slice(-8)
                .map(entry => ({
                    date: entry.date || entry.date_label || '',
                    source: entry.source || '',
                    text: truncateForAI(entry.text || entry.interaction || entry.key_insight || entry.note, 500),
                    score: entry.score
                }))
            : [];

        return {
            updated_at: accountPlan.updated_at,
            account_snapshot: pickSection('account_snapshot'),
            pursuit_thesis: pickSection('pursuit_thesis'),
            influence_mapping: pickSection('influence_mapping'),
            critical_unknowns: pickSection('critical_unknowns'),
            competitive_landscape: pickSection('competitive_landscape'),
            white_space: pickSection('white_space'),
            land_and_expand: pickSection('land_and_expand'),
            plan_30_60_90: pickSection('plan_30_60_90'),
            strategic_signals: interactionLog
        };
    }

    // --- AI Briefing Handler ---
    async function handleGenerateBriefing() {
        if (!state.selectedAccountId) {
            showModal("Error", "Please select an account to generate a briefing.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }
        const { account, contacts, activities, deals, proposals, contact_sequences } = state.selectedAccountDetails;
        if (!account) return;

        showModal("Generating AI Reconnaissance Report", `<div class="loader"></div><p class="placeholder-text" style="text-align: center;">Scanning internal records and external sources...</p>`, null, false, `<button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);

        try {
            let orgChartText = "No hierarchy defined.";
            if (contacts.length > 0) {
                const contactMap = new Map(contacts.map(c => [c.id, { ...c, children: [] }]));
                const tree = [];
                contactMap.forEach(contact => {
                    if (contact.reports_to && contactMap.has(Number(contact.reports_to))) {
                        contactMap.get(Number(contact.reports_to)).children.push(contact);
                    } else {
                        tree.push(contact);
                    }
                });
                
                const buildTextTree = (node, prefix = "") => {
                    let text = `${prefix}- ${node.first_name} ${node.last_name} (${node.title || 'N/A'})\n`;
                    node.children
                        .sort((a, b) => (a.first_name || "").localeCompare(b.first_name || ""))
                        .forEach(child => {
                            text += buildTextTree(child, prefix + "  ");
                        });
                    return text;
                };
                orgChartText = tree
                    .sort((a, b) => (a.first_name || "").localeCompare(b.first_name || ""))
                    .map(node => buildTextTree(node)).join('');
            }

            const internalData = {
                accountName: account.name,
                account: {
                    name: account.name,
                    tier: account.tier,
                    industry: account.industry,
                    city: account.city,
                    state: account.state,
                    website: account.website,
                    sf_account_locator: account.sf_account_locator,
                    zoominfo_company_id: account.zoominfo_company_id
                },
                contacts: contacts.map(c => ({
                    name: `${c.first_name || ''} ${c.last_name || ''}`.trim(),
                    title: c.title,
                    email: c.email,
                    phone: c.phone,
                    reports_to: c.reports_to,
                    role: c.role,
                    department: c.department
                })),
                orgChart: orgChartText,
                deals: deals.map(d => ({
                    name: d.name,
                    stage: d.stage,
                    mrc: d.mrc,
                    close_month: d.close_month,
                    products: d.products,
                    is_committed: d.is_committed,
                    notes: truncateForAI(d.notes, 900)
                })),
                activities: activities.sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 12).map(act => {
                    const contact = contacts.find(c => c.id === act.contact_id);
                    const contactName = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() : 'Account-Level';
                    return `[${formatDate(act.date)}] ${act.type} with ${contactName}: ${truncateForAI(act.description, 600)}`;
                }).join('\n'),
                proposals: (proposals || []).slice(0, 5).map(p => ({ name: p.name, updated_at: p.updated_at })),
                contact_sequence_summary: {
                    active_enrollments: (contact_sequences || []).filter(seq => String(seq.status || '').toLowerCase() !== 'completed').length,
                    total_enrollments: (contact_sequences || []).length
                },
                strategic_account_plan: compactSAOSPlanForBriefing(state.accountPlan)
            };

            const requestBody = { internalData };
            const briefing = await callAiApi(supabase, 'get-account-briefing', requestBody);

            const keyPlayersHtml = String(briefing.key_players || '').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
            const icebreakersHtml = String(briefing.icebreakers || '').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

            let orgChartDisplayHtml = '';
            if (contacts.length > 0) {
                const snapHost = document.createElement('div');
                snapHost.className = 'ai-briefing-org-snapshot-host';
                snapHost.style.cssText = 'position:fixed;left:-9999px;top:0;width:680px;height:280px;display:flex;flex-direction:column;overflow:hidden;visibility:hidden;pointer-events:none;';
                document.body.appendChild(snapHost);
                renderOrgChart(snapHost, { briefingOnly: true });
                snapHost.querySelectorAll('[draggable="true"]').forEach((el) => el.setAttribute('draggable', 'false'));
                const shell = snapHost.querySelector('.briefing-org-chart-shell');
                const hasChart = shell && shell.innerHTML.trim() !== '';
                snapHost.remove();

                if (hasChart) {
                    const unassignedEl = document.getElementById('unassigned-contacts-container');
                    let unassignedHtml = '';
                    if (unassignedEl && unassignedEl.innerHTML.trim() !== '') {
                        const unassignedClone = unassignedEl.cloneNode(true);
                        unassignedClone.querySelectorAll('[draggable="true"]').forEach(el => el.setAttribute('draggable', 'false'));
                        unassignedClone.querySelectorAll('.org-chart-zoom-controls').forEach(el => el.remove());
                        unassignedHtml = `<div class="unassigned-contacts-briefing">${unassignedClone.innerHTML}</div>`;
                    }
                    orgChartDisplayHtml = `
                    <h4><i class="fas fa-sitemap"></i> Org Chart</h4>
                    <div class="briefing-section org-chart-print-container ai-briefing-org-wrap">
                        <div id="org-chart-render-target" class="ai-briefing-org-chart-target">
                            ${shell.outerHTML}
                            ${unassignedHtml}
                        </div>
                    </div>`;
                } else {
                    orgChartDisplayHtml = `
                    <h4><i class="fas fa-users"></i> Key Players in CRM</h4>
                    <div class="briefing-section">
                        <p>${keyPlayersHtml}</p>
                    </div>`;
                }
            }

            const briefingHtml = `
                <div class="ai-briefing-container">
                    <h4><i class="fas fa-database"></i> Internal Intelligence (What We Know)</h4>
                    <div class="briefing-section">
                        <p><strong>Relationship Summary:</strong> ${briefing.summary}</p>
                        ${orgChartDisplayHtml}
                        <p><strong>Open Pipeline:</strong> ${briefing.pipeline}</p>
                        <p><strong>Recent Activity:</strong></p>
                        <div class="briefing-pre">${briefing.activity_highlights}</div>
                    </div>
                    <h4><i class="fas fa-globe"></i> External Intelligence (What's Happening Now)</h4>
                    <div class="briefing-section">
                        <p><strong>Latest News & Signals:</strong> ${briefing.news}</p>
                        <p><strong>Potential New Contacts:</strong> ${briefing.new_contacts}</p>
                        <p><strong>Social Icebreakers:</strong></p>
                        <div class="briefing-pre">${icebreakersHtml}</div>
                    </div>
                    <h4><i class="fas fa-lightbulb"></i> AI Recommendation</h4>
                    <div class="briefing-section recommendation">
                        <p>${briefing.recommendation}</p>
                    </div>
                    <div id="account-briefing-feedback-slot"></div>
                </div>`;
            
            const modalFooter = `
                <button id="print-briefing-btn" class="btn-secondary"><i class="fas fa-print"></i> Print / Download</button>
                <button id="modal-ok-btn" class="btn-primary">Close</button>
            `;
            showModal(`AI Briefing: ${account.name}`, briefingHtml, null, false, modalFooter, null, { closeOnBackdropClick: false, closeOnEscape: false });
            await mountAIFeedback(document.getElementById('account-briefing-feedback-slot'), supabase, {
                userId: state.currentUser.id,
                prompt: buildAIPromptRecord('get-account-briefing', requestBody),
                response: JSON.stringify(briefing, null, 2),
                label: 'Was this account briefing useful?',
                functionId: AI_FUNCTION_IDS.ACCOUNT_BRIEFING
            });

            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    document.querySelectorAll('.ai-briefing-org-wrap .org-chart-viewport').forEach((vp) => fitOrgChartStaticSnapshot(vp));
                });
            });

        } catch (error) {
            console.error("Error invoking AI Briefing Edge Function:", error);
            showModal("Error", `Failed to generate AI briefing: ${error.message}. Please try again.`, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
        }
    }

    function setButtonBusy(button, busy, busyHtml, idleHtml) {
        if (!button) return;
        button.disabled = busy;
        button.setAttribute('aria-busy', String(busy));
        button.innerHTML = busy ? busyHtml : idleHtml;
    }

    function retainCreatedAccount(createdAccount) {
        if (!createdAccount?.id) return;
        const existingIndex = state.accounts.findIndex((account) => Number(account.id) === Number(createdAccount.id));
        if (existingIndex === -1) {
            state.accounts = [...state.accounts, createdAccount];
        } else {
            state.accounts[existingIndex] = { ...state.accounts[existingIndex], ...createdAccount };
        }
        state.selectedAccountId = Number(createdAccount.id);
    }

    function openNewAccountModal() {
        hideAccountDetails(true);
        const body = `
            <form id="new-account-form" class="new-account-form" novalidate>
                <label for="modal-account-name">Account Name</label>
                <input type="text" id="modal-account-name" name="accountName" required autofocus autocomplete="organization">
                <p id="new-account-status" class="new-account-status" role="alert" aria-live="assertive"></p>
            </form>`;
        showModal(
            "New Account",
            body,
            async () => {
                if (createAccountInFlight) return false;
                const form = document.getElementById('new-account-form');
                const nameInput = document.getElementById("modal-account-name");
                const status = document.getElementById('new-account-status');
                const confirmBtn = document.getElementById('modal-confirm-btn');
                const cancelBtn = document.getElementById('modal-cancel-btn');
                if (!form || !nameInput || !form.reportValidity()) return false;

                const name = nameInput.value.trim();
                if (!name) {
                    nameInput.setCustomValidity('Account name is required.');
                    form.reportValidity();
                    nameInput.setCustomValidity('');
                    return false;
                }

                createAccountInFlight = true;
                form.setAttribute('aria-busy', 'true');
                if (status) status.textContent = '';
                if (cancelBtn) cancelBtn.disabled = true;
                setButtonBusy(
                    confirmBtn,
                    true,
                    '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i><span>Creating…</span>',
                    'Create Account'
                );

                try {
                    const { data: newAccountArr, error } = await supabase
                        .from("accounts")
                        .insert([{ name, user_id: getState().effectiveUserId }])
                        .select();
                    if (error) throw error;

                    const createdAccount = newAccountArr?.[0];
                    state.isFormDirty = false;
                    retainCreatedAccount(createdAccount);
                    renderAccountList();
                    hideModal();
                    showToast(`Account “${name}” created.`, 'success');

                    try {
                        await refreshData();
                        retainCreatedAccount(createdAccount);
                        renderAccountList();
                    } catch (refreshError) {
                        console.error('[accounts] Account created but refresh failed:', refreshError);
                        retainCreatedAccount(createdAccount);
                        renderAccountList();
                        showToast('Account created, but the page could not refresh. Reload the page to see the latest data.', 'warning', 7000);
                    }
                    return false;
                } catch (error) {
                    console.error('[accounts] Account creation failed:', error);
                    if (status) status.textContent = getAccountMutationErrorMessage(error, 'create');
                    return false;
                } finally {
                    createAccountInFlight = false;
                    if (form.isConnected) form.setAttribute('aria-busy', 'false');
                    if (cancelBtn?.isConnected) cancelBtn.disabled = false;
                    if (confirmBtn?.isConnected) {
                        setButtonBusy(confirmBtn, false, '', 'Create Account');
                    }
                }
            },
            true,
            '<button type="button" id="modal-confirm-btn" class="btn-primary" aria-busy="false">Create Account</button><button type="button" id="modal-cancel-btn" class="btn-secondary">Cancel</button>',
            null,
            { closeOnBackdropClick: false, closeOnEscape: false }
        );

        const form = document.getElementById('new-account-form');
        const modalContent = form?.closest('.modal-content');
        modalContent?.classList.add('new-account-modal-content');
        form?.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!createAccountInFlight) document.getElementById('modal-confirm-btn')?.click();
        });
        requestAnimationFrame(() => document.getElementById('modal-account-name')?.focus());
    }

    function handleAddAccountClick() {
        if (state.isFormDirty) {
            showModal("Unsaved Changes", "You have unsaved changes. Discard and add a new account?", () => {
                state.isFormDirty = false;
                hideModal();
                openNewAccountModal();
                return false;
            }, true, `<button type="button" id="modal-confirm-btn" class="btn-primary">Discard & Add New</button><button type="button" id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);
        } else {
            openNewAccountModal();
        }
    }

    async function handleAccountFormSubmit(event) {
        event.preventDefault();
        if (accountSaveInFlight || !accountForm) return;
        const id = Number(accountForm.querySelector("#account-id")?.value);
        if (!id) return;
        const industryValue = tomSelectIndustry ? (tomSelectIndustry.getValue() || "").trim() : (accountForm.querySelector("#account-industry")?.value || "").trim();
        const data = {
            name: accountForm.querySelector("#account-name")?.value.trim(),
            website: accountForm.querySelector("#account-website")?.value.trim(),
            industry: industryValue,
            phone: accountForm.querySelector("#account-phone")?.value.trim(),
            address: accountForm.querySelector("#account-address")?.value.trim(),
            notes: accountForm.querySelector("#account-notes")?.value,
            last_saved: new Date().toISOString(),
            quantity_of_sites: parseInt(accountForm.querySelector("#account-sites")?.value) || null,
            employee_count: parseInt(accountForm.querySelector("#account-employees")?.value) || null,
            is_customer: accountForm.querySelector("#account-is-customer")?.checked
        };
        if (!data.name) {
            showModal("Account not saved", "Account name is required.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
            return;
        }

        accountSaveInFlight = true;
        accountForm.setAttribute('aria-busy', 'true');
        setButtonBusy(
            saveAccountBtn,
            true,
            '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i><span class="sr-only">Saving account</span>',
            '<i class="fas fa-floppy-disk" aria-hidden="true"></i>'
        );
        try {
            const { error } = await supabase.from("accounts").update(data).eq("id", id);
            if (error) throw error;

            state.isFormDirty = false;
            state.selectedAccountId = id;
            const accountIndex = state.accounts.findIndex((account) => Number(account.id) === id);
            if (accountIndex !== -1) state.accounts[accountIndex] = { ...state.accounts[accountIndex], ...data };
            if (Number(state.selectedAccountDetails.account?.id) === id) {
                state.selectedAccountDetails.account = { ...state.selectedAccountDetails.account, ...data };
            }
            const lastSaved = document.getElementById('account-last-saved');
            if (lastSaved) lastSaved.textContent = `Saved ${formatDate(data.last_saved)}`;
            showToast('Account saved.', 'success');

            try {
                await refreshData();
                state.selectedAccountId = id;
            } catch (refreshError) {
                console.error('[accounts] Account saved but refresh failed:', refreshError);
                state.selectedAccountId = id;
                renderAccountList();
                showToast('Account saved, but the page could not refresh. Reload the page to see the latest data.', 'warning', 7000);
            }
        } catch (error) {
            console.error('[accounts] Account save failed:', error);
            showModal("Account not saved", getAccountMutationErrorMessage(error, 'save'), null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
        } finally {
            accountSaveInFlight = false;
            accountForm.setAttribute('aria-busy', 'false');
            setButtonBusy(saveAccountBtn, false, '', '<i class="fas fa-floppy-disk" aria-hidden="true"></i>');
        }
    }

    function setupEssentialAccountListeners() {
        if (essentialAccountListenersAttached) return;
        essentialAccountListenersAttached = true;
        setupModalListeners();
        addAccountBtn?.addEventListener("click", handleAddAccountClick);
        addAccountMobileBtn?.addEventListener("click", handleAddAccountClick);
        accountForm?.addEventListener('input', () => {
            state.isFormDirty = true;
        });
        accountForm?.addEventListener("submit", handleAccountFormSubmit);
    }

    // --- Event Listener Setup ---
    function setupPageEventListeners() {
        if (pageEventListenersAttached) return;
        pageEventListenersAttached = true;
        setupModalListeners();

        if (accountIndustrySelect && !tomSelectIndustry) {
            tomSelectIndustry = initTomSelect(accountIndustrySelect, {
                placeholder: '-- Select Industry --',
                searchField: ['text'],
                dropdownParent: 'body'
            });
        }

        if (navSidebar) {
            navSidebar.addEventListener('click', (e) => {
                const navButton = e.target.closest('a.nav-button');
                if (navButton) {
                    e.preventDefault();
                    handleNavigation(navButton.href);
                }
            });
        }

        window.addEventListener('beforeunload', (event) => {
            if (state.isFormDirty) {
                event.preventDefault();
                event.returnValue = '';
            }
        });

        if (accountSearch) accountSearch.addEventListener("input", renderAccountList);
        if (mobileAccountSelect) {
            mobileAccountSelect.addEventListener("change", async () => {
                const raw = mobileAccountSelect.value;
                const accountId = raw ? Number(raw) : null;
                if (!accountId) {
                    hideAccountDetails(true);
                    renderAccountList();
                    return;
                }
                if (accountId !== state.selectedAccountId) {
                    await confirmAndSwitchAccount(accountId);
                }
            });
        }
        if (accountFilterIcons) {
            accountFilterIcons.addEventListener("click", (e) => {
                const btn = e.target.closest(".account-filter-icon");
                if (btn) {
                    accountFilterIcons.querySelectorAll(".account-filter-icon").forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    renderAccountList();
                }
            });
        }
        if (accountTierFilters) {
            accountTierFilters.addEventListener("click", (e) => {
                const btn = e.target.closest(".account-tier-filter");
                if (btn) {
                    accountTierFilters.querySelectorAll(".account-tier-filter").forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    renderAccountList();
                }
            });
        }

        if (accountList) {
            accountList.addEventListener("click", (e) => {
                const item = e.target.closest(".list-item");
                if (item) {
                    const accountId = Number(item.dataset.id);
                    if (accountId !== state.selectedAccountId) {
                        confirmAndSwitchAccount(accountId);
                    }
                }
            });
        }

        if (accountDealsCards) {
            accountDealsCards.addEventListener('click', (e) => {
                const saveBtn = e.target.closest('.deal-card-save-btn');
                const cancelBtn = e.target.closest('.deal-card-cancel-btn');
                const commitToggle = e.target.closest('.deal-card-commit-toggle');
                const commitCheck = commitToggle?.querySelector('.commit-deal-checkbox') || e.target.closest('.commit-deal-checkbox');
                if (saveBtn) handleSaveDeal(Number(saveBtn.dataset.dealId));
                if (cancelBtn) exitDealEditMode(Number(cancelBtn.dataset.dealId));
                if (commitCheck) {
                    handleCommitDeal(Number(commitCheck.dataset.dealId), commitCheck.checked);
                }
            });
        }

        if (deleteAccountBtn) {
            deleteAccountBtn.addEventListener("click", async () => {
                if (!state.selectedAccountId) return;
                showModal("Confirm Deletion", "Are you sure you want to delete this account? This cannot be undone.",
                    async () => {
                        const { error } = await supabase.from("accounts").delete().eq("id", state.selectedAccountId);
                        if (error) {
                            showModal("Error", "Error deleting account: " + error.message, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                            return;
                        }
                        state.selectedAccountId = null;
                        state.isFormDirty = false;
                        await refreshData();
                        hideAccountDetails(true);
                        hideModal();
                        showModal("Success", "Account deleted successfully!", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    }, true, `<button id="modal-confirm-btn" class="btn-danger">Delete</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);
            });
        }

        if (reassignAccountBtn) {
            reassignAccountBtn.addEventListener("click", () => {
                openReassignAccountModal();
            });
        }

        // --- Draft agenda modal ---
        let agendaSortable = null;
        function agendaOrderListItems() {
            if (!agendaOrderList) return;
            const checked = agendaCannedList ? Array.from(agendaCannedList.querySelectorAll(".agenda-canned-cb:checked")).map(cb => cb.value) : [];
            const existingOrder = Array.from(agendaOrderList.querySelectorAll("li")).map(li => {
                const text = li.querySelector(".agenda-order-text");
                const custom = li.dataset.custom === "true";
                return { text: text ? text.textContent.trim() : "", custom };
            });
            const customItems = existingOrder.filter(o => o.custom).map(o => o.text);
            const order = [...new Set(checked)];
            customItems.forEach(t => {
                if (t && !order.includes(t)) order.push(t);
            });
            agendaOrderList.innerHTML = "";
            order.forEach(text => {
                const li = document.createElement("li");
                li.dataset.custom = customItems.includes(text) ? "true" : "false";
                li.innerHTML = `<span class="agenda-drag-handle" aria-hidden="true"><i class="fas fa-grip-vertical"></i></span><span class="agenda-order-text">${escapeHtml(text)}</span>${li.dataset.custom === "true" ? '<button type="button" class="agenda-order-remove" title="Remove"><i class="fas fa-times"></i></button>' : ""}`;
                agendaOrderList.appendChild(li);
            });
            agendaOrderList.querySelectorAll(".agenda-order-remove").forEach(btn => {
                btn.addEventListener("click", () => {
                    btn.closest("li").remove();
                });
            });
            if (agendaSortable) {
                agendaSortable.destroy();
                agendaSortable = null;
            }
            if (typeof Sortable !== "undefined" && agendaOrderList) {
                agendaSortable = new Sortable(agendaOrderList, {
                    handle: ".agenda-drag-handle",
                    animation: 150,
                    forceFallback: true,
                    fallbackOnBody: true,
                    ghostClass: "agenda-drag-ghost"
                });
            }
        }
        function escapeHtml(s) {
            const div = document.createElement("div");
            div.textContent = s;
            return div.innerHTML;
        }
        function openAgendaModal() {
            if (!agendaModalBackdrop) return;
            agendaOrderListItems();
            if (agendaCreateSection) {
                agendaCreateSection.classList.remove("agenda-create-collapsed");
            }
            if (agendaResultWrap) agendaResultWrap.classList.add("hidden");
            if (agendaEditToggle) agendaEditToggle.classList.add("hidden");
            if (agendaLoading) agendaLoading.classList.add("hidden");
            if (agendaPrompt) agendaPrompt.value = "";
            if (agendaResult) {
                agendaResult.value = "";
                agendaResult.rows = 10;
            }
            agendaModalBackdrop.classList.remove("agenda-modal--result-visible");
            agendaModalBackdrop.classList.remove("hidden");
        }
        function closeAgendaModal() {
            if (agendaModalBackdrop) agendaModalBackdrop.classList.add("hidden");
        }
        if (draftAgendaBtn) {
            draftAgendaBtn.addEventListener("click", () => {
                if (!state.selectedAccountId) return;
                openAgendaModal();
            });
        }
        if (agendaModalClose) agendaModalClose.addEventListener("click", closeAgendaModal);
        if (agendaModalBackdrop) {
            agendaModalBackdrop.addEventListener("click", (e) => {
                if (e.target === agendaModalBackdrop) closeAgendaModal();
            });
        }
        if (agendaCannedList) {
            agendaCannedList.addEventListener("change", () => agendaOrderListItems());
        }
        if (agendaAddCustomBtn) {
            agendaAddCustomBtn.addEventListener("click", () => {
                const text = window.prompt("Custom agenda item:", "");
                if (text == null || !text.trim()) return;
                const trimmed = text.trim();
                const li = document.createElement("li");
                li.dataset.custom = "true";
                li.innerHTML = `<span class="agenda-drag-handle" aria-hidden="true"><i class="fas fa-grip-vertical"></i></span><span class="agenda-order-text">${escapeHtml(trimmed)}</span><button type="button" class="agenda-order-remove" title="Remove"><i class="fas fa-times"></i></button>`;
                agendaOrderList.appendChild(li);
                li.querySelector(".agenda-order-remove").addEventListener("click", () => li.remove());
            });
        }
        if (agendaGenerateBtn) {
            agendaGenerateBtn.addEventListener("click", async () => {
                if (!agendaOrderList || !agendaResult) return;
                const items = Array.from(agendaOrderList.querySelectorAll("li")).map(li => {
                    const t = li.querySelector(".agenda-order-text");
                    return t ? t.textContent.trim() : "";
                }).filter(Boolean);
                if (items.length === 0) {
                    showToast("Add at least one agenda item.", "error");
                    return;
                }
                agendaGenerateBtn.disabled = true;
                if (agendaLoading) agendaLoading.classList.remove("hidden");
                try {
                    const accountName = state.selectedAccountDetails.account?.name || "";
                    const agendaContext = {
                        account: {
                            name: state.selectedAccountDetails.account?.name,
                            tier: state.selectedAccountDetails.account?.tier,
                            industry: state.selectedAccountDetails.account?.industry
                        },
                        contacts: (state.selectedAccountDetails.contacts || []).slice(0, 12).map(contact => ({
                            name: `${contact.first_name || ''} ${contact.last_name || ''}`.trim(),
                            title: contact.title
                        })),
                        open_deals: (state.selectedAccountDetails.deals || []).slice(0, 8).map(deal => ({
                            name: deal.name,
                            stage: deal.stage,
                            mrc: deal.mrc,
                            close_month: deal.close_month,
                            products: deal.products
                        })),
                        recent_activity: (state.selectedAccountDetails.activities || [])
                            .slice()
                            .sort((a, b) => new Date(b.date) - new Date(a.date))
                            .slice(0, 8)
                            .map(activity => ({
                                date: activity.date,
                                type: activity.type,
                                description: truncateForAI(activity.description || activity.subject, 500)
                            })),
                        strategic_account_plan: compactSAOSPlanForBriefing(state.accountPlan)
                    };
                    const data = await callAiApi(supabase, "generate-agenda", {
                        items,
                        prompt: agendaPrompt?.value?.trim() || "",
                        accountName,
                        context: agendaContext
                    });
                    if (data?.agenda) {
                        agendaResult.value = data.agenda;
                        const lines = (data.agenda || "").split("\n").length;
                        agendaResult.rows = Math.min(Math.max(lines, 10), 50);
                        if (agendaCreateSection) agendaCreateSection.classList.add("agenda-create-collapsed");
                        if (agendaResultWrap) agendaResultWrap.classList.remove("hidden");
                        if (agendaEditToggle) agendaEditToggle.classList.remove("hidden");
                        if (agendaModalBackdrop) agendaModalBackdrop.classList.add("agenda-modal--result-visible");
                        const agendaFeedbackSlot = document.getElementById("agenda-feedback-slot");
                        if (agendaFeedbackSlot) {
                            agendaFeedbackSlot.innerHTML = renderAIFeedback(data.personal_context_id, 'Was this agenda draft useful?');
                            if (data.personal_context_id) {
                                attachAIFeedbackHandler(agendaFeedbackSlot, supabase);
                            }
                        }
                    } else {
                        throw new Error(data?.error || "No agenda returned");
                    }
                } catch (err) {
                    showToast(err?.message || "Failed to generate agenda", "error");
                } finally {
                    agendaGenerateBtn.disabled = false;
                    if (agendaLoading) agendaLoading.classList.add("hidden");
                }
            });
        }
        if (agendaCopyBtn) {
            agendaCopyBtn.addEventListener("click", () => {
                if (!agendaResult?.value) return;
                navigator.clipboard.writeText(agendaResult.value).then(() => showToast("Copied to clipboard", "success")).catch(() => showToast("Copy failed", "error"));
            });
        }
        if (agendaCalendarBtn) {
            agendaCalendarBtn.addEventListener("click", async () => {
                if (!agendaResult?.value) return;
                const accountName = state.selectedAccountDetails?.account?.name || "Customer meeting";
                const startTime = Math.floor(Date.now() / 1000) + 3600;
                try {
                    await createCalendarEvent(
                        supabase,
                        {
                            title: `Meeting — ${accountName}`,
                            description: agendaResult.value,
                            startTime,
                            endTime: startTime + 3600,
                        },
                        { onNotice: (msg, type) => showToast(msg, type) }
                    );
                } catch (error) {
                    showToast(error.message || "Could not create calendar event.", "error");
                }
            });
            getIntegrationState(supabase).then((integrationState) => {
                if (!integrationState.orgEnabled) {
                    agendaCalendarBtn.classList.add("hidden");
                }
            }).catch(() => {
                agendaCalendarBtn.classList.add("hidden");
            });
        }
        if (agendaEditToggle) {
            agendaEditToggle.addEventListener("click", () => {
                if (agendaCreateSection) agendaCreateSection.classList.remove("agenda-create-collapsed");
                if (agendaModalBackdrop) agendaModalBackdrop.classList.remove("agenda-modal--result-visible");
            });
        }

        if (bulkImportAccountsBtn) bulkImportAccountsBtn.addEventListener("click", () => accountCsvInput.click());

        if (bulkExportAccountsBtn) {
            bulkExportAccountsBtn.addEventListener("click", () => {
                const accountsToExport = state.accounts;
                if (accountsToExport.length === 0) {
                    showModal("Info", "No accounts to export.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    return;
                }

                const headers = ["name", "website", "industry", "phone", "address", "quantity_of_sites", "employee_count", "is_customer"];
                let csvContent = headers.join(",") + "\n";

                accountsToExport.forEach(account => {
                    const row = headers.map(header => {
                        let value = account[header];
                        if (value === null || value === undefined) return '';
                        value = String(value).replace(/"/g, '""');
                        return `"${value}"`;
                    });
                    csvContent += row.join(",") + "\n";
                });

                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const link = document.createElement("a");
                const url = URL.createObjectURL(blob);
                link.setAttribute("href", url);
                link.setAttribute("download", "accounts_export.csv");
                link.style.visibility = 'hidden';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            });
        }

        if (accountCsvInput) {
            accountCsvInput.addEventListener("change", (e) => {
                const file = e.target.files[0];
                if (!file) return;

                Papa.parse(file, {
                    header: true,
                    skipEmptyLines: true,
                    dynamicTyping: true,
                    complete: async (results) => {
                        const csvRecords = results.data;
                        const requiredHeaders = ["name"];
                        const actualHeaders = results.meta.fields;

                        if (!requiredHeaders.every(h => actualHeaders.includes(h))) {
                            showModal("Import Error", `CSV must contain a 'name' column.`, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                            return;
                        }

                        const recordsToUpdate = [];
                        const recordsToInsert = [];
                        const existingAccountMap = new Map(state.accounts.map(acc => [String(acc.name).trim().toLowerCase(), acc]));

                        csvRecords.forEach(record => {
                            if (!record.name) return;

                            const recordName = String(record.name).trim().toLowerCase();
                            const existingAccount = existingAccountMap.get(recordName);
                            const processedRecord = {
                                name: String(record.name).trim(),
                                website: record.website || null,
                                industry: record.industry || null,
                                phone: record.phone || null,
                                address: record.address || null,
                                quantity_of_sites: (record.quantity_of_sites === 0) ? 0 : (parseInt(record.quantity_of_sites) || null),
                                employee_count: (record.employee_count === 0) ? 0 : (parseInt(record.employee_count) || null),
                                is_customer: record.is_customer === true,
                                user_id: getState().effectiveUserId
                            };

                            if (existingAccount) {
                                let changes = {};
                                for (const key in processedRecord) {
                                    if (key !== 'user_id' && key !== 'name' && processedRecord[key] !== existingAccount[key]) {
                                        changes[key] = { old: existingAccount[key], new: processedRecord[key] };
                                    }
                                }
                                if (Object.keys(changes).length > 0) {
                                    recordsToUpdate.push({ ...processedRecord, id: existingAccount.id, changes });
                                }
                            } else {
                                recordsToInsert.push(processedRecord);
                            }
                        });

                        if (recordsToInsert.length === 0 && recordsToUpdate.length === 0) {
                            showModal("Info", "No new accounts or changes found to import.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                            return;
                        }

                        const modalBodyHtml = `
                            <p>Review the changes below and select the records you wish to import.</p>
                            <div class="table-container-scrollable" style="max-height: 400px;">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th><input type="checkbox" id="select-all-checkbox" checked></th>
                                            <th>Action</th><th>Name</th><th>Changes</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${recordsToInsert.map((r, index) => `
                                            <tr class="import-row" data-action="insert" data-index="${index}">
                                                <td><input type="checkbox" class="row-select-checkbox" checked></td>
                                                <td class="status-insert" style="color: var(--success-color);">New</td><td>${r.name}</td><td>New account will be created.</td>
                                            </tr>`).join('')}
                                        ${recordsToUpdate.map((r, index) => `
                                            <tr class="import-row" data-action="update" data-index="${index}">
                                                <td><input type="checkbox" class="row-select-checkbox" checked></td>
                                                <td class="status-update" style="color: var(--warning-yellow);">Update</td><td>${r.name}</td>
                                                <td>${Object.keys(r.changes).map(key => `<p><small><strong>${key}:</strong> <span style="color: #d9534f; text-decoration: line-through;">'${r.changes[key].old}'</span> &rarr; <strong style="color: #5cb85c;">'${r.changes[key].new}'</strong></small></p>`).join('')}</td>
                                            </tr>`).join('')}
                                    </tbody>
                                </table>
                            </div>`;

                        showModal("Confirm CSV Import", modalBodyHtml, async () => {
                            const selectedCheckboxes = document.querySelectorAll('#modal-body .row-select-checkbox:checked');
                            let successCount = 0,
                                errorCount = 0;

                            const updatePromises = [];
                            const insertPromises = [];

                            selectedCheckboxes.forEach(cb => {
                                const row = cb.closest('.import-row');
                                const action = row.dataset.action;
                                const index = parseInt(row.dataset.index);

                                if (action === 'insert') {
                                    const record = recordsToInsert[index];
                                    insertPromises.push(supabase.from("accounts").insert(record));
                                } else if (action === 'update') {
                                    const record = recordsToUpdate[index];
                                    const updateData = Object.keys(record.changes).reduce((acc, key) => {
                                        acc[key] = record.changes[key].new;
                                        return acc;
                                    }, {});
                                    updatePromises.push(supabase.from("accounts").update(updateData).eq('id', record.id));
                                }
                            });

                            const results = await Promise.allSettled([...insertPromises, ...updatePromises]);
                            results.forEach(result => {
                                if (result.status === 'fulfilled' && !result.value.error) successCount++;
                                else errorCount++;
                            });

                            let resultMessage = `Import finished: ${successCount} successful operations.`;
                            if (errorCount > 0) resultMessage += ` ${errorCount} failed. Check console for details.`;
                            showModal("Import Complete", resultMessage, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);

                            await refreshData();
                            return true;
                        }, true, `<button id="modal-confirm-btn" class="btn-primary">Process Selected</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);

                        const selectAllCheckbox = document.getElementById('select-all-checkbox');
                        if (selectAllCheckbox) {
                            selectAllCheckbox.addEventListener('change', (e) => {
                                document.querySelectorAll('#modal-body .row-select-checkbox').forEach(cb => cb.checked = e.target.checked);
                            });
                        }
                    },
                    error: (err) => {
                        showModal("Import Error", `Error parsing CSV file: ${err.message}`, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    }
                });
                e.target.value = "";
            });
        }

        if (addDealBtn) {
            addDealBtn.addEventListener("click", async () => {
                if (!state.selectedAccountId) return showModal("Error", "Please select an account first.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                if (state.dealStages.length === 0) {
                    showModal("No Deal Stages Defined", "Please contact your administrator to define deal stages before creating a deal.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                    return;
                }
                const accountId = parseInt(state.selectedAccountId, 10);
                if (!Number.isSafeInteger(accountId) || accountId < 1) {
                    showToast('Invalid account. Please select an account again.', 'error');
                    return;
                }
                const userUuid = getState().effectiveUserId || state.currentUser?.id;
                if (!userUuid) {
                    showToast('Session expired. Please sign in again.', 'error');
                    return;
                }
                const firstStage = state.dealStages.sort((a, b) => a.sort_order - b.sort_order)[0]?.stage_name || '';
                const insertData = {
                    user_id: userUuid,
                    account_id: accountId,
                    name: 'New Deal',
                    term: '',
                    stage: firstStage,
                    mrc: 0,
                    close_month: null,
                    products: '',
                    is_committed: false
                };
                const { data: inserted, error } = await supabase.from('deals').insert([insertData]).select('*').single();
                if (error) {
                    showToast('Error creating deal: ' + error.message, 'error');
                    return;
                }
                state.selectedAccountDetails.deals.unshift(inserted);
                const inMaster = state.deals.find(d => d.id === inserted.id);
                if (!inMaster) {
                    const withAccount = { ...inserted, account_name: state.accounts.find(a => a.id === inserted.account_id)?.name || 'N/A' };
                    state.deals = [withAccount, ...state.deals];
                }
                renderAccountDetails();
            });
        }

        if (contactListView) {
            contactListView.addEventListener("click", (e) => {
                const targetLink = e.target.closest(".account-contact-link");
                if (targetLink) {
                    e.preventDefault();
                    handleNavigation(targetLink.href);
                }
            });
        }

        if (addTaskAccountBtn) {
            addTaskAccountBtn.addEventListener("click", async () => {
                if (!state.selectedAccountId) return showModal("Error", "Please select an account to add a task for.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);

                const currentAccount = state.accounts.find(a => a.id === state.selectedAccountId);
                if (!currentAccount) return showModal("Error", "Selected account not found.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);

                showModal(`Create Task for ${currentAccount.name}`,
                    `<label>Description:</label><input type="text" id="modal-task-description" required><br><label>Due Date:</label><input type="date" id="modal-task-due-date">`,
                    async () => {
                        const description = document.getElementById('modal-task-description')?.value.trim();
                        if (!description) {
                            showModal("Error", "Task description is required.", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                            return false;
                        }
                        const newTask = {
                            user_id: getState().effectiveUserId,
                            description,
                            due_date: document.getElementById('modal-task-due-date')?.value || null,
                            status: 'Pending',
                            account_id: state.selectedAccountId,
                            contact_id: null
                        };
                        const { error } = await supabase.from('tasks').insert([newTask]);
                        if (error) {
                            showModal("Error", 'Error adding task: ' + error.message, null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                            return false;
                        }
                        await refreshData();
                        hideModal();
                        showModal("Success", "Task created successfully!", null, false, `<button id="modal-ok-btn" class="btn-primary">OK</button>`);
                        return true;
                    }, true, `<button id="modal-confirm-btn" class="btn-primary">Add Task</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>`);
            });
        }
        if (pathfinderAccountBtn) {
            pathfinderAccountBtn.addEventListener('click', async () => {
                const account = state.selectedAccountDetails.account;
                if (!state.pathfinderEnabled || !account || !state.currentUser) return;

                pathfinderAccountBtn.disabled = true;
                try {
                    const { error } = await supabase.from('pathfinder_scan_jobs').insert({
                        user_id: account.user_id,
                        account_id: account.id,
                        requested_by: state.currentUser.id,
                        trigger: 'manual',
                        status: 'queued'
                    });
                    if (error?.code === '23505') {
                        showToast('Pathfinder already has a queued or running scan for this account.', 'info');
                        return;
                    }
                    if (error) throw error;
                    showToast(`Pathfinder scan queued for ${account.name}.`, 'success');
                } catch (error) {
                    console.error('[accounts] Pathfinder queue failed:', error);
                    showToast(`Unable to queue Pathfinder: ${error.message}`, 'error');
                } finally {
                    pathfinderAccountBtn.disabled = false;
                }
            });
        }
        if (aiBriefingBtn) {
            aiBriefingBtn.addEventListener("click", handleGenerateBriefing);
        }
        if (zoominfoAccountBtn) {
            zoominfoAccountBtn.addEventListener("click", handleOpenZoomInfo);
        }
        if (salesforceAccountBtn) {
            salesforceAccountBtn.addEventListener("click", handleOpenSalesforce);
        }

        const sfLocatorEditBtn = document.getElementById("sf-locator-edit-btn");
        const sfLocatorInputEl = document.getElementById("sf-locator-input");
        const sfLocatorWrapEl = document.getElementById("sf-locator-inline-wrap");
        if (sfLocatorEditBtn && sfLocatorInputEl && sfLocatorWrapEl) {
            sfLocatorEditBtn.addEventListener("click", () => {
                if (!state.selectedAccountId || !state.selectedAccountDetails.account) return;
                sfLocatorInputEl.value = (state.selectedAccountDetails.account.sf_account_locator || "").trim();
                sfLocatorWrapEl.classList.add("edit-mode");
                sfLocatorInputEl.focus();
            });
            const commitSfLocatorEdit = async () => {
                const value = sfLocatorInputEl.value.trim();
                const account = state.selectedAccountDetails.account;
                if (!account) return;
                sfLocatorWrapEl.classList.remove("edit-mode");
                const { error } = await supabase.from("accounts").update({ sf_account_locator: value || null }).eq("id", account.id);
                if (!error) {
                    state.selectedAccountDetails.account = { ...account, sf_account_locator: value || null };
                    const idx = state.accounts.findIndex(a => a.id === account.id);
                    if (idx !== -1) state.accounts[idx] = { ...state.accounts[idx], sf_account_locator: value || null };
                }
                const display = document.getElementById("sf-locator-display");
                if (display) {
                    display.textContent = value || "Salesforce ID";
                    display.classList.toggle("has-value", !!value);
                }
            };
            sfLocatorInputEl.addEventListener("blur", commitSfLocatorEdit);
            sfLocatorInputEl.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    sfLocatorInputEl.blur();
                }
            });
        }
        const zoominfoLocatorEditBtn = document.getElementById("zoominfo-locator-edit-btn");
        const zoominfoLocatorInputEl = document.getElementById("zoominfo-locator-input");
        const zoominfoLocatorWrapEl = document.getElementById("zoominfo-locator-inline-wrap");
        if (zoominfoLocatorEditBtn && zoominfoLocatorInputEl && zoominfoLocatorWrapEl) {
            zoominfoLocatorEditBtn.addEventListener("click", () => {
                if (!state.selectedAccountId || !state.selectedAccountDetails.account) return;
                zoominfoLocatorInputEl.value = (state.selectedAccountDetails.account.zoominfo_company_id || "").trim();
                zoominfoLocatorWrapEl.classList.add("edit-mode");
                zoominfoLocatorInputEl.focus();
            });
            const commitZoominfoLocatorEdit = async () => {
                const value = zoominfoLocatorInputEl.value.trim();
                const account = state.selectedAccountDetails.account;
                if (!account) return;
                zoominfoLocatorWrapEl.classList.remove("edit-mode");
                const { error } = await supabase.from("accounts").update({ zoominfo_company_id: value || null }).eq("id", account.id);
                if (!error) {
                    state.selectedAccountDetails.account = { ...account, zoominfo_company_id: value || null };
                    const idx = state.accounts.findIndex(a => a.id === account.id);
                    if (idx !== -1) state.accounts[idx] = { ...state.accounts[idx], zoominfo_company_id: value || null };
                }
                const display = document.getElementById("zoominfo-locator-display");
                if (display) {
                    display.textContent = value || "Zoom Info Company Id";
                    display.classList.toggle("has-value", !!value);
                }
            };
            zoominfoLocatorInputEl.addEventListener("blur", commitZoominfoLocatorEdit);
            zoominfoLocatorInputEl.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    zoominfoLocatorInputEl.blur();
                }
            });
        }

        document.body.addEventListener('click', (e) => {
            if (e.target.id === 'print-briefing-btn') {
                handlePrintBriefing();
            }
        });

        if (contactListBtn) {
            contactListBtn.addEventListener('click', () => {
                state.contactViewMode = 'list';
                localStorage.setItem('contact_view_mode', 'list');
                renderContactView();
            });
        }
        if (contactOrgChartBtn) {
            contactOrgChartBtn.addEventListener('click', () => {
                state.contactViewMode = 'org';
                localStorage.setItem('contact_view_mode', 'org');
                renderContactView();
            });
        }
        if (contactOrgChartView) {
            contactOrgChartView.addEventListener('click', (e) => {
                const zoomOut = e.target.closest('#org-chart-zoom-out-btn');
                const zoomIn = e.target.closest('#org-chart-zoom-in-btn');
                const viewport = contactOrgChartView.querySelector('.org-chart-viewport');
                if (!viewport) return;
                if (zoomOut) {
                    const current = parseFloat(viewport.dataset.zoomFactor || '1');
                    fitOrgChartInViewport(viewport, Math.max(0.5, current - 0.25));
                } else if (zoomIn) {
                    const current = parseFloat(viewport.dataset.zoomFactor || '1');
                    fitOrgChartInViewport(viewport, Math.min(2, current + 0.25));
                }
            });
        }
        if (orgChartMaximizeBtn) {
            orgChartMaximizeBtn.addEventListener('click', () => {
                if (!orgChartModalBackdrop || !orgChartModalContent) return;
                orgChartModalBackdrop.classList.remove('hidden');
                renderOrgChart(orgChartModalContent);
                setupOrgChartDragDrop(orgChartModalContent);
                requestAnimationFrame(() => {
                    const modalViewport = orgChartModalContent.querySelector('.org-chart-viewport');
                    if (modalViewport) fitOrgChartInViewport(modalViewport);
                });
            });
        }
        if (orgChartModalCloseBtn && orgChartModalBackdrop) {
            orgChartModalCloseBtn.addEventListener('click', () => {
                orgChartModalBackdrop.classList.add('hidden');
            });
        }
        if (orgChartModalBackdrop) {
            orgChartModalBackdrop.addEventListener('click', (e) => {
                if (e.target === orgChartModalBackdrop) {
                    orgChartModalBackdrop.classList.add('hidden');
                }
            });
        }

        initStrategicMode({
            supabase,
            getSelectedAccountId: () => state.selectedAccountId,
            getSelectedAccount: () => state.selectedAccountDetails.account,
            getSelectedAccountDetails: () => state.selectedAccountDetails,
            getAccountPlan: () => state.accountPlan,
            isFormDirty: () => state.isFormDirty,
            clearFormDirty: () => { state.isFormDirty = false; },
            setAccountViewModeInState: (mode) => { state.accountViewMode = mode; },
            onPlanUpdated: (plan, meta) => {
                if (!state.accountPlan) return;
                state.accountPlan = {
                    ...state.accountPlan,
                    plan,
                    updated_at: meta?.updated_at ?? state.accountPlan.updated_at,
                };
                syncAccountTierFromPlan(plan);
            },
            onToast: (message, type) => {
                if (typeof showToast === 'function') {
                    const toastType = type === 'error'
                        ? 'error'
                        : type === 'warning'
                            ? 'info'
                            : 'success';
                    showToast(message, toastType);
                }
            },
            onConfirmDiscardUnsaved: (onConfirm) => {
                showModal(
                    'Unsaved Changes',
                    'You have unsaved tactical account changes. Switch to Strategic mode anyway?',
                    () => {
                        hideModal();
                        onConfirm();
                    },
                    true,
                    '<button id="modal-confirm-btn" class="btn-primary">Discard & Switch</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>'
                );
            },
            onConfirmRestore: (message, onConfirm) => {
                showModal(
                    'Restore Snapshot',
                    message,
                    () => {
                        hideModal();
                        onConfirm();
                    },
                    true,
                    '<button id="modal-confirm-btn" class="btn-primary">Restore</button><button id="modal-cancel-btn" class="btn-secondary">Cancel</button>'
                );
            },
            getAccountsList: () => state.accounts.map((account) => ({
                id: account.id,
                name: account.name,
            })),
            switchStrategicAccount: async (accountId) => {
                if (Number(accountId) === Number(state.selectedAccountId)) return;
                await flushPlanAutosave();
                cancelPlanAutosave();
                state.selectedAccountId = accountId;
                renderAccountList();
                await loadDetailsForSelectedAccount();
            },
        });
    }
    async function initializePage() {
        setupEssentialAccountListeners();
        await loadSVGs();
        const appState = await initializeAppState(supabase);
        if (!appState.currentUser) {
            hideGlobalLoader();
            return;
        }
        state.currentUser = appState.currentUser;
        applyMobileAccountsDefaults();
        setupPageEventListeners();

        try {
            await loadInitialData();

            const urlParams = new URLSearchParams(window.location.search);
            const accountIdFromUrl = urlParams.get('accountId');
            
            const savedView = localStorage.getItem('contact_view_mode') || 'list';
            state.contactViewMode = savedView;

            const accessibleAccountIdFromUrl = resolveAccessibleAccountId(state.accounts, accountIdFromUrl);
            if (accessibleAccountIdFromUrl) {
                state.selectedAccountId = accessibleAccountIdFromUrl;
                await loadDetailsForSelectedAccount();
            } else {
                hideAccountDetails(true);
                if (accountIdFromUrl) {
                    urlParams.delete('accountId');
                    urlParams.delete('saos');
                    urlParams.delete('mode');
                    const safeQuery = urlParams.toString();
                    window.history.replaceState({}, '', `accounts.html${safeQuery ? `?${safeQuery}` : ''}`);
                    showToast('That account is not available in your current access scope.', 'error');
                }
            }
            
            await setupUserMenuAndAuth(supabase, getState());
            window.addEventListener('effectiveUserChanged', async () => {
                showGlobalLoader();
                try {
                    await loadInitialData();
                    if (!state.selectedAccountId) {
                        hideAccountDetails(false);
                        return;
                    }
                    const stillMine = state.accounts.some(a => Number(a.id) === Number(state.selectedAccountId));
                    if (!stillMine) {
                        hideAccountDetails(true);
                        return;
                    }
                    await loadDetailsForSelectedAccount();
                } finally {
                    await waitForNextPaint();
                    hideGlobalLoader();
                }
            });
            
            // --- THIS IS THE FIX ---
            // Reverted to the "known working" call, as you pointed out.
            await setupGlobalSearch(supabase); 
            // --- END OF FIX ---

            await checkAndSetNotifications(supabase);

            const shouldOpenStrategicFromUrl = urlParams.get('saos') === '1' || urlParams.get('mode') === 'strategic';
            if (shouldOpenStrategicFromUrl && state.selectedAccountId && state.accountPlan) {
                setAccountViewMode('strategic', { skipDirtyCheck: true });
            }

        } catch (error) {
            console.error("Critical error during page initialization:", error);
            showModal(
                "Loading Error",
                "There was a problem loading account data. Please refresh the page to try again.",
                null,
                false,
                `<button id="modal-ok-btn" class="btn-primary">OK</button>`
            );
        } finally {
            await waitForNextPaint();
            hideGlobalLoader();
        }
    }
    initializePage();
});
