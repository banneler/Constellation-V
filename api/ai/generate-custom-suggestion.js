const { callScopedJson, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "cognito-outreach";
const PROMPT_KEY = "cognito-outreach-refine";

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
    const body = await readJsonBody(req);
    const { originalSuggestion, userInstruction, alertData, accountData, context } = body;
    required(originalSuggestion?.subject, "Missing originalSuggestion.subject.");
    required(userInstruction, "Missing userInstruction.");

    const userMessage = [
      "Current email draft:",
      `Subject: ${originalSuggestion.subject}`,
      `Body: ${originalSuggestion.body || ""}`,
      "",
      `User instruction: ${userInstruction}`,
      accountData?.name ? `Account: ${accountData.name}` : "",
      alertData?.headline ? `Original signal: ${alertData.headline} - ${alertData.summary || ""}` : "",
      context ? `Available context:\n${JSON.stringify(context, null, 2)}` : "",
    ].filter(Boolean).join("\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(PROMPT_KEY);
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
    console.error("[api/ai/generate-custom-suggestion]", error);
    return sendError(res, error);
  }
};
