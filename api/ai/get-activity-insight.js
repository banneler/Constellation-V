const { callScopedJson, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "contacts-activity-insight";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    insight: { type: "STRING" },
    next_steps: { type: "STRING" },
  },
  required: ["insight", "next_steps"],
};


module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const { activityLog, accountName, contactName, context } = await readJsonBody(req);
    required(activityLog, "Missing activityLog.");

    const userMessage = [
      accountName ? `Account: ${accountName}` : "",
      contactName ? `Contact: ${contactName}` : "",
      "Activity log:",
      activityLog,
      context ? `Relationship context:\n${JSON.stringify(context, null, 2)}` : "",
    ].filter(Boolean).join("\n\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(FUNCTION_ID);
    const { data, model } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.35,
      maxOutputTokens: 1200,
    });

    return sendJson(res, 200, { ...data, model });
  } catch (error) {
    console.error("[api/ai/get-activity-insight]", error);
    return sendError(res, error);
  }
};
