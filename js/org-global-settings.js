import {
    normalizeGlobalSettings,
    salesforceAccountUrl,
    salesforceTaskUrl,
    shouldShowFiberToolkit,
    signaturePlaceholder,
} from './org-global-settings-core.mjs';

export {
    salesforceAccountUrl,
    salesforceTaskUrl,
    shouldShowFiberToolkit,
    signaturePlaceholder,
};

let cached = null;
let inflight = null;

export function getCachedOrgGlobalSettings() {
    return cached || normalizeGlobalSettings(null, { availability: 'unavailable' });
}

export function resetOrgGlobalSettingsCacheForTests() {
    cached = null;
    inflight = null;
}

export async function loadOrgGlobalSettings(supabase, { force = false } = {}) {
    if (!force && cached && cached.availability !== 'unavailable') return cached;
    if (!force && inflight) return inflight;

    inflight = (async () => {
        try {
            const { data, error } = await supabase
                .from('org_global_settings')
                .select('*')
                .eq('id', 1)
                .maybeSingle();
            if (error) {
                console.warn('org_global_settings unavailable:', error.message);
                cached = normalizeGlobalSettings(null, { availability: 'unavailable' });
                return cached;
            }
            cached = normalizeGlobalSettings(data);
            return cached;
        } catch (error) {
            console.warn('org_global_settings unavailable:', error?.message || error);
            cached = normalizeGlobalSettings(null, { availability: 'unavailable' });
            return cached;
        } finally {
            inflight = null;
        }
    })();

    return inflight;
}

export function applyFiberToolkitNavigation(root, settings) {
    const show = shouldShowFiberToolkit(settings);
    const nodes = root?.querySelectorAll?.('[data-fiber-toolkit-nav]');
    if (!nodes) return false;
    nodes.forEach((el) => {
        el.classList.toggle('hidden', !show);
        el.setAttribute('aria-hidden', show ? 'false' : 'true');
    });
    return true;
}

export function applySharePointGraphicsLink(root, settings) {
    const link = root?.getElementById?.('sharepoint-graphics-link')
        || root?.querySelector?.('#sharepoint-graphics-link');
    if (!link) return false;
    const url = settings?.sharepointGraphicsUrl || '';
    if (!url) {
        link.hidden = true;
        link.classList.add('hidden');
        link.removeAttribute('href');
        return true;
    }
    link.hidden = false;
    link.classList.remove('hidden');
    link.href = url;
    return true;
}
