/**
 * Edge-function copy of the prompt resolver in js/org-global-settings-core.mjs.
 * Keep the precedence identical: stored ai_prompts[functionId], else the
 * caller-supplied neutral fallback, then a company identity line when set.
 */

export type OrgGlobalSettingsRow = {
  company_name?: string | null;
  ai_prompts?: Record<string, unknown> | null;
} | null;

export async function fetchOrgGlobalSettings(): Promise<OrgGlobalSettingsRow> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return null;

  try {
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/org_global_settings?id=eq.1&select=company_name,ai_prompts&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Accept: "application/json",
        },
      },
    );
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? (rows[0] ?? null) : null;
  } catch {
    return null;
  }
}

export function resolveEdgeSystemPrompt(
  functionId: string,
  fallback: string,
  row: OrgGlobalSettingsRow,
): string {
  const prompts = row && row.ai_prompts && typeof row.ai_prompts === "object"
    ? row.ai_prompts
    : {};
  const stored = prompts[functionId];
  const base = typeof stored === "string" && stored.trim() ? stored.trim() : fallback;
  const company = row && typeof row.company_name === "string" ? row.company_name.trim() : "";
  if (!company) return base;
  if (base.toLowerCase().includes(company.toLowerCase())) return base;
  return `You represent ${company}.\n\n${base}`;
}
