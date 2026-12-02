const { callScopedText, loadProductVerbiage, required } = require("../_lib/ai-route-helpers");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "social-post";


module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const body = await readJsonBody(req);
    const { userPrompt, product_names, article, industry } = body;
    const topic = userPrompt || article?.summary || article?.title || article?.headline;
    required(topic, "Missing social post topic.");

    const [productContext, resolved] = await Promise.all([
      loadProductVerbiage(product_names, industry),
      resolveRouteSystemPrompt(FUNCTION_ID),
    ]);
    const { systemPrompt, productContextLabel } = resolved;
    const userMessage = [
      article ? `Article/item JSON:\n${JSON.stringify(article, null, 2)}` : `Topic: ${topic}`,
      productContext ? `${productContextLabel}:\n${productContext}` : "",
      "Create a post that adds perspective beyond the source material.",
    ].filter(Boolean).join("\n\n");
    const { text, model } = await callScopedText({
      userId: user.id,
      functionId: FUNCTION_ID,
      systemPrompt,
      userMessage,
      temperature: 0.6,
      maxOutputTokens: 2200,
    });
    const suggestion = text.trim();
    if (!suggestion) {
      throw Object.assign(new Error("No social post suggestion returned."), { status: 502 });
    }

    return sendJson(res, 200, { suggestion, post_body: suggestion, hashtags: "", model });
  } catch (error) {
    console.error("[api/ai/generate-social-post]", error);
    return sendError(res, error);
  }
};
