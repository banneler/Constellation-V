const { callScopedJson, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "account-briefing";


module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const { internalData } = await readJsonBody(req);
    required(internalData, "Missing internalData.");

    const userMessage = [
      `Account name: ${internalData.accountName || ""}`,
      "",
      "CRM data context:",
      JSON.stringify(internalData, null, 2),
      "",
      "Task requirements:",
      "- Use Strategic Account OS plan context as the primary strategic source when present.",
      "- Use current news/search context only when it materially changes account strategy.",
      "- summary: executive-level relationship and strategy summary, not a generic account overview.",
      "- pipeline: summarize open revenue, product fit, timing, and strategic implications.",
      "- activity_highlights: scannable bullets. Start each line with a bullet. Emphasize momentum and meaning, not task recaps.",
      "- key_players: single comma-separated string of names and titles.",
      "- news: external intelligence that matters strategically, or a concise note if nothing material is found.",
      "- new_contacts: plausible externally discovered stakeholders only; otherwise say no material new contacts found.",
      "- icebreakers: executive-relevant conversation hooks grounded in known account context or public signals.",
      "- recommendation: executive strategy recommendation aligned to account priorities, influence map, technical needs, and revenue impact.",
      "- Return only JSON. Include fields expected by the existing account briefing UI: summary, pipeline, activity_highlights, news, new_contacts, icebreakers, key_players, recommendation.",
    ].join("\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(FUNCTION_ID);
    const { data, model } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      tools: [{ google_search: {} }],
      temperature: 0.45,
      maxOutputTokens: 4096,
    });

    return sendJson(res, 200, { ...data, model });
  } catch (error) {
    console.error("[api/ai/get-account-briefing]", error);
    return sendError(res, error);
  }
};
