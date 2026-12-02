const { callGemini, withDynamicPrompts } = require("../_lib/gemini");
const { handleOptions, readJsonBody, sendError, sendJson } = require("../_lib/http");
const { resolveRouteSystemPrompt } = require("../_lib/org-global-settings");
const { createPersonalContext, getDynamicPrompts, getUserFromRequest } = require("../_lib/supabase");

const FUNCTION_ID = "agenda-generation";

module.exports = async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });

  try {
    const { user } = await getUserFromRequest(req);
    const body = await readJsonBody(req);
    const items = Array.isArray(body.items) ? body.items.map((item) => String(item).trim()).filter(Boolean) : [];
    const prompt = body.prompt != null ? String(body.prompt).trim() : "";
    const accountName = body.accountName != null ? String(body.accountName).trim() : "";
    const context = body.context && typeof body.context === "object" ? body.context : null;

    if (items.length === 0) {
      return sendJson(res, 400, { error: 'Missing or empty "items" array in request body.' });
    }

    const [{ systemPrompt }, dynamicPrompts] = await Promise.all([
      resolveRouteSystemPrompt(FUNCTION_ID),
      getDynamicPrompts(user.id, FUNCTION_ID),
    ]);
    const itemsBlock = items.map((item, index) => `${index + 1}. ${item}`).join("\n");
    const userMessage = [
      accountName ? `Account/company name: ${accountName}` : "",
      "Agenda items in order:",
      itemsBlock,
      prompt ? `Additional context from user: ${prompt}` : "",
      context ? `Account context for relevance:\n${JSON.stringify(context, null, 2)}` : "",
    ].filter(Boolean).join("\n\n");

    const result = await callGemini({
      systemPrompt: withDynamicPrompts(systemPrompt, dynamicPrompts),
      userMessage,
      temperature: 0.6,
      maxOutputTokens: 1024,
    });
    const agenda = String(result.text || "").trim();
    if (!agenda) {
      throw Object.assign(new Error("No agenda copy returned."), { status: 502 });
    }

    const contextId = await createPersonalContext(user.id, userMessage, agenda, FUNCTION_ID);
    return sendJson(res, 200, {
      agenda,
      generated_at: new Date().toISOString(),
      model: result.model,
      personal_context_id: contextId,
    });
  } catch (error) {
    console.error("[api/ai/generate-agenda]", error);
    return sendError(res, error);
  }
};
