const { callScopedJson, loadProductVerbiage, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest, supabaseRest, encodeEq } = require("../_lib/supabase");

const FUNCTION_ID = "contacts-email";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    subject: { type: "STRING" },
    body: { type: "STRING" },
  },
  required: ["subject", "body"],
};


async function loadUserIdentity(userId) {
  const rows = await supabaseRest(
    `user_quotas?id=eq.${encodeEq(userId)}&select=full_name,title&limit=1`,
    { serviceRole: true }
  ).catch(() => []);
  return rows?.[0] || {};
}

module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const body = await readJsonBody(req);
    const { contactName, accountName, userPrompt, product_names, industry, context } = body;
    required(contactName, "Missing contactName.");
    required(userPrompt, "Missing userPrompt.");

    const [identity, productContext, resolved] = await Promise.all([
      loadUserIdentity(user.id),
      loadProductVerbiage(product_names, industry),
      resolveRouteSystemPrompt(FUNCTION_ID),
    ]);
    const { systemPrompt, formatSenderLine } = resolved;

    const userMessage = [
      formatSenderLine(identity),
      `Goal: ${userPrompt}`,
      `Recipient: ${contactName}`,
      accountName ? `Account: ${accountName}` : "",
      context ? `Relationship context:\n${JSON.stringify(context, null, 2)}` : "",
      productContext ? `Technical context to use:\n${productContext}` : "",
    ].filter(Boolean).join("\n\n");

    const { data, model } = await callScopedJson({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.55,
      maxOutputTokens: 1400,
    });

    return sendJson(res, 200, { ...data, model });
  } catch (error) {
    console.error("[api/ai/generate-prospect-email]", error);
    return sendError(res, error);
  }
};
