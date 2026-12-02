const { supabaseRest } = require("./supabase");

const CACHE_TTL_MS = 30_000;
let corePromise = null;
let cached = null;
let cachedAt = 0;

function loadCore() {
  if (!corePromise) {
    corePromise = import("../../js/org-global-settings-core.mjs");
  }
  return corePromise;
}

async function loadOrgGlobalSettings({ force = false } = {}) {
  const { normalizeGlobalSettings } = await loadCore();
  if (!force && cached && Date.now() - cachedAt < CACHE_TTL_MS) return cached;

  try {
    const rows = await supabaseRest("org_global_settings?id=eq.1&select=*&limit=1", { serviceRole: true });
    const row = Array.isArray(rows) ? rows[0] || null : null;
    cached = normalizeGlobalSettings(row);
    cachedAt = Date.now();
    return cached;
  } catch (error) {
    console.warn("[org-global-settings] using neutral defaults:", error?.message || error);
    cached = null;
    cachedAt = 0;
    return normalizeGlobalSettings(null, { availability: "unavailable" });
  }
}

async function resolveRouteSystemPrompt(functionId) {
  const core = await loadCore();
  const settings = await loadOrgGlobalSettings();
  return {
    settings,
    systemPrompt: core.resolveSystemPrompt(functionId, settings),
    productContextLabel: core.productContextLabel(settings),
    formatSenderLine(identity) {
      return core.formatSenderLine(identity, settings);
    },
  };
}

function resetOrgGlobalSettingsCacheForTests() {
  cached = null;
  cachedAt = 0;
}

module.exports = {
  loadOrgGlobalSettings,
  resetOrgGlobalSettingsCacheForTests,
  resolveRouteSystemPrompt,
};
