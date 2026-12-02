const { callScopedJson } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { createPersonalContext, getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "presentation-highlight";


const MAX_TEXT_FIELD_CHARS = 2400;
const MAX_ENTRY_POINTS = 8;
const MAX_INTERACTION_LOG = 24;

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function truncateText(value, max = MAX_TEXT_FIELD_CHARS) {
  const text = value != null ? String(value).trim() : "";
  return text.length <= max ? text : `${text.slice(0, max - 1)}...`;
}

function compactPlanForPresentation(plan) {
  if (!isPlainObject(plan)) return plan;
  const draft = isPlainObject(plan.current_draft) ? plan.current_draft : null;
  const sections = draft && isPlainObject(draft.sections) ? { ...draft.sections } : null;
  if (!sections) return plan;

  if (Array.isArray(sections.entry_points)) {
    sections.entry_points = sections.entry_points
      .filter(isPlainObject)
      .slice(0, MAX_ENTRY_POINTS)
      .map((point) => Object.fromEntries(
        Object.entries(point).map(([key, value]) => [key, typeof value === "string" ? truncateText(value, 900) : value])
      ));
  }

  if (Array.isArray(sections.interaction_log)) {
    sections.interaction_log = sections.interaction_log
      .filter((entry) => {
        if (!isPlainObject(entry)) return false;
        const source = entry.source != null ? String(entry.source).toLowerCase() : "";
        return source !== "activity" && source !== "crm";
      })
      .slice(0, MAX_INTERACTION_LOG)
      .map((entry) => ({
        ...entry,
        text: truncateText(entry.text ?? entry.interaction ?? entry.key_insight, 500),
      }));
  }

  return {
    schema_version: plan.schema_version ?? 2,
    current_draft: { sections },
  };
}

module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const body = await readJsonBody(req);
    const accountName = body.accountName != null ? String(body.accountName).trim() : "Account";
    const plan = compactPlanForPresentation(body.plan || {});
    const accountContext = isPlainObject(body.accountContext) ? body.accountContext : null;
    const userMessage = [
      `Account: ${accountName}`,
      "",
      "Strategic Account Plan JSON (schema v2, signal-only interaction_log):",
      JSON.stringify(plan, null, 2),
      accountContext ? "\nSupporting CRM context:" : "",
      accountContext ? JSON.stringify(accountContext, null, 2) : "",
    ].join("\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(FUNCTION_ID);
    const { data: highlight, model, rawText } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      temperature: 0.45,
      maxOutputTokens: 8192,
    });

    const contextId = await createPersonalContext(user.id, userMessage, rawText, FUNCTION_ID);
    return sendJson(res, 200, {
      highlight,
      generated_at: new Date().toISOString(),
      model,
      personal_context_id: contextId,
    });
  } catch (error) {
    console.error("[api/ai/generate-presentation-highlight]", error);
    return sendError(res, error);
  }
};
