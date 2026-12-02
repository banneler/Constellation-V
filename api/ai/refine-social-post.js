const { callScopedJson, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "social-post-refine";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    suggestion: { type: "STRING" },
  },
  required: ["suggestion"],
};


module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const { originalText, customPrompt, article } = await readJsonBody(req);
    required(originalText, "Missing originalText.");
    required(customPrompt, "Missing customPrompt.");

    const userMessage = [
      `Original draft:\n${originalText}`,
      "",
      `User edit request: ${customPrompt}`,
      article ? `Source article/context:\n${JSON.stringify(article, null, 2)}` : "",
    ].join("\n");

    const { systemPrompt } = await resolveRouteSystemPrompt(FUNCTION_ID);
    const { data, model } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.45,
      maxOutputTokens: 1800,
    });

    return sendJson(res, 200, { ...data, model });
  } catch (error) {
    console.error("[api/ai/refine-social-post]", error);
    return sendError(res, error);
  }
};
