const { callScopedJson, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "cognito-outreach";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    subject: { type: "STRING" },
    body: { type: "STRING" },
  },
  required: ["subject", "body"],
};

module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const { alertData, accountData, context } = await readJsonBody(req);
    required(alertData, "Missing alertData.");
    required(accountData, "Missing accountData.");

    const userMessage = [
      `Signal headline: ${alertData.headline || ""}`,
      `Signal summary: ${alertData.summary || ""}`,
      `Trigger type: ${alertData.trigger_type || ""}`,
      `Account: ${accountData.name || ""}`,
      context ? `Available context:\n${JSON.stringify(context, null, 2)}` : "",
      "",
      "Return a JSON object with a compelling subject and a polished outreach body.",
    ].join("\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(FUNCTION_ID);
    const { data, model } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.55,
      maxOutputTokens: 1024,
    });

    return sendJson(res, 200, { ...data, model });
  } catch (error) {
    console.error("[api/ai/get-gemini-suggestion]", error);
    return sendError(res, error);
  }
};
