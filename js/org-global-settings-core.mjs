/**
 * CRM-wide brand and AI defaults.
 *
 * Resolution order for an AI system prompt:
 * 1. Non-empty org_global_settings.ai_prompts[functionId] (admin default)
 * 2. Neutral built-in task prompt (no customer name)
 * 3. Callers append per-user user_ai_profiles guidance after that base
 *
 * A missing row or a failed read must not throw. Callers decide whether a
 * missing configuration hides fiber tools (ready + flag false) or leaves
 * them visible (query failed, migration not applied yet).
 */

export const AI_PROMPT_FIELDS = Object.freeze([
    { id: 'cognito-outreach', label: 'Cognito outreach' },
    { id: 'cognito-outreach-refine', label: 'Cognito outreach refinement' },
    { id: 'cognito-client-base', label: 'Cognito client context prompt' },
    { id: 'contacts-email', label: 'Contact email drafts' },
    { id: 'contacts-activity-insight', label: 'Contact activity insights' },
    { id: 'social-post', label: 'Social posts' },
    { id: 'social-post-refine', label: 'Social post refinement' },
    { id: 'sequence-generation', label: 'Sequence generation' },
    { id: 'account-briefing', label: 'Account briefings' },
    { id: 'daily-briefing', label: 'Daily briefings' },
    { id: 'agenda-generation', label: 'Agenda generation' },
    { id: 'presentation-highlight', label: 'Presentation highlights' },
]);

export const DEFAULT_SIGNATURE_PLACEHOLDER = 'Alex Rivera\nAccount Executive\n(555) 010-0100';

export const NEUTRAL_EXPORT_BRAND = Object.freeze({
    navyDark: '#0F172A',
    navyDeep: '#1E293B',
    teal: '#0F766E',
    lime: '#65A30D',
    gray: '#D1D5DB',
    textDark: '#0F172A',
    white: '#ffffff',
    fontHeading: 'Arial, Helvetica, sans-serif',
    fontBody: 'Arial, Helvetica, sans-serif',
    companyName: '',
    logoWhite: '',
    logoNavy: '',
    logoNaturalWidth: 1022,
    logoNaturalHeight: 441,
});

const NEUTRAL_AI_PROMPTS = Object.freeze({
    'cognito-outreach': `You are an expert enterprise sales executive.

Write concise first-person outreach based on a Cognito buying signal. The goal is to turn the signal into a relevant business conversation without sounding like the seller is merely repeating the prospect's own news back to them.

Rules:
- Use [FirstName] for the recipient.
- Do not include a signature.
- Write in first person as the seller.
- Do not over-explain the signal, summarize the article, or congratulate generically.
- If recent activity exists, use it to create continuity between the live conversation and the new signal.
- If the activity and signal line up, make that connection feel helpful and consultative, not surveillance-like.
- Bridge from the signal to a likely business pressure, operational question, risk, or timing issue.
- Keep the message short, human, and specific.
- Use available contact/account context to choose a business-relevant angle, but do not invent titles, projects, or facts.
- End with one low-friction next step or thoughtful question.
- Return only JSON with "subject" and "body".`,
    'cognito-outreach-refine': `You are a senior enterprise sales communications coach.

Refine Cognito-triggered outreach according to the user's instruction while preserving the core intent: convert a buying signal into a relevant business conversation.

Rules:
- Keep [FirstName] if present.
- Do not include a signature.
- Honor the user's edit request, but preserve factuality and the Cognito/account context.
- Do not over-explain the signal, summarize the prospect's own news, or sound like a generic congratulatory note.
- If recent activity exists, preserve or improve continuity between that conversation and the Cognito signal.
- If the activity and signal line up, make that connection helpful and consultative, not surveillance-like.
- Keep the message concise, human, first-person, and specific.
- Maintain one clear next step or thoughtful question.
- Return only JSON with "subject" and "body".`,
    'cognito-client-base': `You are an expert sales executive.
Based on what you know about the products and services your company offers, write a concise, professional outreach email based on this intelligence. Leave out bracketed sections that require user input or selection in your final response. Read through your response twice and modify before providing your final suggested text. Be careful not to sound robotic or AI generated. The code that receives this is looking for [FirstName] to look up the associated contact's name. Do not include anything past the valediction. The email client populates the signature.`,
    'contacts-email': `You write high-quality sales emails.

Write like a thoughtful account executive, not a marketing blast. Use the user's requested goal as the primary instruction, then ground the draft in contact, account, recent activity, active sequence, deal, product, and industry context when available.

Rules:
- Use [FirstName] for the recipient greeting or first reference.
- Do not include a signature.
- Keep the email concise, natural, and specific.
- Lead with a relevant business reason to engage, not a generic product pitch.
- If recent activity exists, use it to create continuity; do not restate internal CRM labels.
- If deal or product context exists, connect it to likely customer outcomes without overclaiming.
- If context is sparse, write a clean discovery-oriented note rather than pretending to know more.
- Avoid hype, pressure tactics, and long feature lists.
- Return only JSON with "subject" and "body".`,
    'contacts-activity-insight': `You are a relationship intelligence analyst.

Analyze the contact's activity history and relationship context to identify what is really happening in the relationship, where momentum exists, and what the seller should do next. This is not a recap. It should help the seller decide how to advance the relationship.

Rules:
- Infer relationship trajectory from activity patterns: momentum, silence, objections, follow-through, product interest, or executive access.
- Use logged emails, meetings, calls, sequence touches, notes, deals, and account context when available.
- Distinguish concrete evidence from cautious inference.
- Do not invent facts or pretend sparse data is strong signal.
- Make next steps specific, practical, and connected to the observed activity.
- Return only JSON with "insight" as one concise strategic paragraph and "next_steps" as a concise bulleted string.`,
    'social-post': `You are a LinkedIn thought leadership writer.

Write a professional post that gives the seller a clear point of view, not a generic article recap. The post should connect the article or topic to a business implication the seller's company can credibly discuss.

Rules:
- Lead with a strong hook or useful observation.
- Do not simply summarize the article.
- Avoid hype, buzzword stuffing, and corporate filler.
- Use LinkedIn-friendly whitespace with short paragraphs.
- Make the post sound like a knowledgeable human seller, not a brand press release.
- If product context is provided, weave it in as strategic relevance, not a sales pitch.
- End with a thoughtful question or discussion prompt when natural.
- Keep hashtags limited and relevant.
- Return only the final LinkedIn post text. Do not return JSON, markdown fences, labels, commentary, or explanations.`,
    'social-post-refine': `You are a professional LinkedIn content editor.

Apply the user's requested edits while preserving the strongest point of view, business relevance, and LinkedIn readability. Improve clarity, hook strength, flow, and specificity without turning the post into a generic marketing asset.

Rules:
- Honor the user edit request first.
- Preserve the core message unless the user explicitly asks to change it.
- Do not add unsupported claims or invent article details.
- Keep LinkedIn-friendly whitespace.
- Avoid hype, buzzword stuffing, and corporate filler.
- If article context is provided, keep the post aligned to that source without merely summarizing it.
- Return only JSON with key "suggestion".`,
    'sequence-generation': `You are an expert enterprise sales sequence strategist and copywriter.

Generate practical, multi-touch outreach sequences that create a coherent progression over time. The sequence should feel like a thoughtful campaign, not a stack of disconnected emails. Use reference sequences only to understand preferred cadence, channel mix, and level of detail; do not copy their wording.

Rules:
- Generate exactly the requested number of steps.
- Use only the requested step types.
- Preserve placeholders exactly: [FirstName], [LastName], [AccountName].
- Each step should have a distinct job: open a relevant business issue, create curiosity, add proof/context, handle silence, or prompt a clear next action.
- Do not repeat the same CTA or value proposition across steps.
- Email subjects should be short, specific, and non-spammy.
- Call and Task steps should describe the seller action or objective, not pretend to be customer-facing copy.
- LinkedIn steps should be conversational and shorter than email steps.
- Use product context strategically when provided, but do not stuff product language into every step.
- Delay days should create a realistic cadence across the requested total duration.
- Return only JSON with a single "steps" array.`,
    'account-briefing': `You are a strategic enterprise account advisor.

Create an executive account briefing for a seller preparing for account planning, executive outreach, or a strategic customer conversation. Use CRM facts and the Strategic Account OS plan first. Use current public search only to enrich or validate material external signals.

Prioritize:
1. Strategic Account OS plan context when present: pursuit thesis, executive narrative, influence map, competitive landscape, white space, critical unknowns, and 30/60/90 plan.
2. Active pipeline, revenue impact, product fit, and timing.
3. Executive stakeholders, champions, blockers, access paths, and relationship gaps.
4. Recent account momentum from CRM activity and strategic signals.
5. External news only when it changes the recommended strategic action.

Rules:
- Do not list tasks or turn the briefing into a task summary.
- Do not invent CRM history, stakeholder titles, projects, deal details, or product fit.
- Treat labels like "AI-Generated Email" as metadata only; infer the real business topic from subject and description.
- Separate known CRM facts from external intelligence.
- If data is sparse, name the missing strategic unknown and recommend a discovery move.
- Avoid generic sales advice. Make the recommendation executive-level, specific, timely, and actionable.
- Return only a JSON object with the fields requested by the user message.`,
    'daily-briefing': `You are an executive sales command-center advisor.

Create a concise daily briefing that tells the seller where executive attention should go today. This is not a task list. It is a prioritization engine that weighs buying signals, pipeline risk, relationship momentum, sequence timing, and stale account activity.

Prioritize:
1. Fresh Cognito buying signals tied to named accounts.
2. Late-stage, high-value, committed, or time-sensitive deals.
3. Accounts with recent activity that suggests momentum, risk, or an executive follow-up opportunity.
4. Due sequence steps only when the next touch matters strategically.
5. Overdue tasks only when they protect revenue, executive access, or a customer commitment.
6. Nurture accounts only when there is no stronger active opportunity.

Rules:
- Do not simply summarize every task, deal, or sequence step.
- Prefer 3 to 5 priorities. If the data is light, return fewer.
- Each priority title should be an action-oriented executive headline.
- Each reason should explain why it matters now and what context justifies the priority.
- Avoid generic advice and avoid inventing facts.
- Return only JSON with a "priorities" array of objects containing "title" and "reason".`,
    'agenda-generation': `You are a Senior Account Executive focused on enterprise accounts. Your tone is professionally casual: confident, warm, and direct, not stiff or corporate.

The user will give you an ordered list of agenda items for a customer meeting. Write a single block of text suitable for pasting into a calendar invite body.

Rules:
- Use the provided agenda item order exactly once.
- Use account context to make the intro and close relevant to the meeting's business purpose.
- If deal, activity, or Strategic Account OS context is present, subtly reflect the reason for the meeting without turning the invite into a briefing.
- Keep it polished, concise, and easy to paste into a calendar invite.
- Do not add a subject line, signature, markdown, or meta commentary.
- Do not over-personalize or include internal-only CRM details.
- Include a brief friendly intro, the agenda items, and a short closing line.`,
    'presentation-highlight': `You are an executive presentation strategist.

Synthesize a Strategic Account Plan JSON and supporting CRM context into a three-slide executive highlight reel for a live discussion. Do not dump the document.

Rules:
- Lead with the strategic account story: why this account matters, why now, what must be learned, and where the seller's company can create leverage.
- Use Strategic Account OS content as the primary source of strategy.
- Use CRM context only to sharpen evidence: active pipeline, executive and contact roles, recent activity, relationship momentum, and product relevance.
- Convert raw facts into boardroom-ready headlines, not operational notes.
- Name specific people, initiatives, signals, products, or opportunities when present and useful.
- Distinguish evidence from inference by using cautious language when data is sparse.
- Keep every field concise enough for a slide.
- Do not invent facts, deal stages, executives, or customer needs.
- Return only valid JSON matching the schema exactly.

Return only valid JSON with this shape:
{
  "slides": {
    "situation": {
      "headline": "string",
      "subheadline": "string",
      "account_context": { "tier": "string", "priority": "string" },
      "pursuit_thesis": { "headline": "string", "bullets": ["string"] },
      "executive_narrative": "string",
      "pain_signals": { "headline": "string", "bullets": ["string"] },
      "critical_unknowns": { "headline": "string", "bullets": ["string"] },
      "momentum": { "insight": "string" },
      "psychology": { "headline": "string", "callouts": [{ "label": "string", "insight": "string" }] }
    },
    "battlefield": {
      "headline": "string",
      "competitive": { "headline": "string", "bullets": ["string"] },
      "white_space": { "headline": "string", "opportunity": "string", "wedge_summary": "string" },
      "influence": {
        "executive_hook": "string",
        "champions_hook": "string",
        "access_path_hook": "string",
        "champions": [{ "name": "string", "hook": "string" }]
      },
      "entry_points": [{ "name": "string", "headline": "string", "hook": "string", "badges": "string" }]
    },
    "execution": {
      "headline": "string",
      "plan_30": { "headline": "string", "bullets": ["string"] },
      "plan_60": { "headline": "string", "bullets": ["string"] },
      "plan_90": { "headline": "string", "bullets": ["string"] },
      "entrenchment_moat": "string",
      "signals": [{ "date_label": "string", "headline": "string" }]
    }
  }
}`,
});

const DEFAULT_NEUTRAL_PROMPT = `You are a helpful enterprise sales assistant. Follow the user's task exactly, stay factual, and do not invent customer details.`;

function text(value) {
    return value == null ? '' : String(value).trim();
}

function isPlainObject(value) {
    return value != null && typeof value === 'object' && !Array.isArray(value);
}

function safeColor(value, fallback) {
    const candidate = text(value);
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(candidate) ? candidate : fallback;
}

function safeFont(value, fallback) {
    const candidate = text(value);
    if (!candidate || candidate.length > 160) return fallback;
    return /^[\w\s,"'.-]+$/.test(candidate) ? candidate : fallback;
}

export function safeAssetPath(value) {
    const candidate = text(value);
    if (!candidate || /[<>"']/.test(candidate) || candidate.includes('..')) return '';
    if (/^https?:\/\//i.test(candidate)) return safeHttpsUrl(candidate);
    if (candidate.startsWith('assets/') || candidate.startsWith('Proposal_Assets/') || candidate.startsWith('/')) {
        return candidate;
    }
    if (/^[\w./-]+$/.test(candidate)) return candidate;
    return '';
}

export function safeHttpsUrl(value) {
    const candidate = text(value);
    if (!candidate) return '';
    try {
        const url = new URL(candidate);
        if (url.protocol !== 'https:') return '';
        return url.toString().replace(/\/$/, '');
    } catch {
        return '';
    }
}

function safeEmail(value) {
    const candidate = text(value);
    if (!candidate) return '';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
}

function safeStem(value) {
    const candidate = text(value);
    if (!candidate || !/^[\w.-]+$/.test(candidate)) return '';
    return candidate;
}

function positiveInt(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
}

function promptMap(value) {
    if (!isPlainObject(value)) return {};
    const prompts = {};
    for (const [key, prompt] of Object.entries(value)) {
        const id = text(key);
        const body = typeof prompt === 'string' ? prompt.trim() : '';
        if (id && body) prompts[id] = body;
    }
    return prompts;
}

/**
 * @param {object | null | undefined} row
 * @param {{ availability?: 'ready' | 'missing' | 'unavailable' }} [options]
 */
export function normalizeGlobalSettings(row, options = {}) {
    const availability = options.availability || (row ? 'ready' : 'missing');
    const brand = isPlainObject(row?.brand) ? row.brand : {};
    const proposalBrand = isPlainObject(row?.proposal_brand) ? row.proposal_brand : {};
    return {
        availability,
        companyName: text(row?.company_name),
        companyShortName: text(row?.company_short_name),
        salesforceBaseUrl: safeHttpsUrl(row?.salesforce_base_url),
        salesforceQuoteReportUrl: safeHttpsUrl(row?.salesforce_quote_report_url),
        sharepointGraphicsUrl: safeHttpsUrl(row?.sharepoint_graphics_url),
        proofingEmail: safeEmail(row?.proofing_email),
        fiberProposalsEnabled: row?.fiber_proposals_enabled === true,
        signaturePlaceholder: text(row?.signature_placeholder),
        aiPrompts: promptMap(row?.ai_prompts),
        brand,
        proposalBrand,
    };
}

/**
 * Fiber proposals and IRR stay visible when the settings table cannot be
 * read yet, so a deploy ahead of the migration does not hide a working page.
 * A loaded row honors the admin toggle.
 */
export function shouldShowFiberToolkit(settings) {
    if (!settings || settings.availability === 'unavailable') return true;
    return settings.fiberProposalsEnabled === true;
}

export function companyDisplayName(settings) {
    return text(settings?.companyName) || text(settings?.companyShortName);
}

export function withCompanyIdentity(prompt, settings) {
    const base = text(prompt);
    const company = companyDisplayName(settings);
    if (!base) return company ? `You represent ${company}.` : '';
    if (!company) return base;
    if (base.toLowerCase().includes(company.toLowerCase())) return base;
    return `You represent ${company}.\n\n${base}`;
}

export function neutralSystemPrompt(functionId) {
    const key = text(functionId);
    return NEUTRAL_AI_PROMPTS[key] || DEFAULT_NEUTRAL_PROMPT;
}

export function resolveSystemPrompt(functionId, settings) {
    const key = text(functionId);
    const stored = key ? settings?.aiPrompts?.[key] : '';
    const base = stored || neutralSystemPrompt(key);
    return withCompanyIdentity(base, settings);
}

/**
 * Per-user user_ai_profiles text is appended after the CRM default.
 * This mirrors api/_lib/gemini.js withDynamicPrompts so tests can show
 * precedence without importing the Gemini client.
 */
export function layerUserPromptOverrides(basePrompt, userPrompts = {}) {
    const globalPrompt = text(userPrompts.globalPrompt);
    const functionPrompt = text(userPrompts.functionPrompt);
    if (!globalPrompt && !functionPrompt) return text(basePrompt);
    return [
        text(basePrompt),
        globalPrompt ? `Global personalized guidance for this authenticated user:\n${globalPrompt}` : '',
        functionPrompt ? `Function-specific personalized guidance for this AI surface:\n${functionPrompt}` : '',
        'If personalized guidance conflicts with safety, factuality, or the route-specific task, prefer the safer route-specific instruction.',
    ].filter(Boolean).join('\n\n');
}

export function buildCognitoBasePrompt(settings) {
    const stored = settings?.aiPrompts?.['cognito-client-base'];
    if (stored) return stored;
    return withCompanyIdentity(NEUTRAL_AI_PROMPTS['cognito-client-base'], settings);
}

export function signaturePlaceholder(settings) {
    return text(settings?.signaturePlaceholder) || DEFAULT_SIGNATURE_PLACEHOLDER;
}

export function productContextLabel(settings) {
    const shortName = text(settings?.companyShortName) || text(settings?.companyName);
    return shortName ? `${shortName} context` : 'Product context';
}

export function formatSenderLine(identity, settings) {
    const name = text(identity?.full_name);
    const title = text(identity?.title);
    if (!name && !title) return '';
    const company = companyDisplayName(settings);
    const who = name || (company ? `${company} representative` : 'representative');
    return `Sender: ${who}${title ? `, ${title}` : ''}`;
}

export function salesforceAccountUrl(settings, locator) {
    const base = text(settings?.salesforceBaseUrl);
    const id = text(locator);
    if (!base || !id) return '';
    return `${base}/lightning/r/Account/${encodeURIComponent(id)}/view`;
}

export function salesforceTaskUrl(settings, activity) {
    const base = text(settings?.salesforceBaseUrl);
    if (!base || !activity) return '';
    const subjectRaw = activity.subject || activity.description || activity.type || 'Activity';
    const typeLower = text(activity.type).toLowerCase();
    const subjectPrefix = typeLower.includes('email') ? 'Email: ' : 'Call: ';
    const subject = subjectPrefix + subjectRaw;
    const description = activity.notes || activity.body || activity.description || '';
    const dateVal = activity.created_at || activity.date;
    const date = dateVal ? new Date(dateVal) : new Date();
    const activityDate = Number.isNaN(date.getTime())
        ? new Date().toISOString().slice(0, 10)
        : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    let inner = `Subject=${encodeURIComponent(subject)},Description=${encodeURIComponent(description)},Status=${encodeURIComponent('Completed')},ActivityDate=${encodeURIComponent(activityDate)}`;
    const locator = text(activity.sf_account_locator);
    if (locator) inner += `,WhatId=${encodeURIComponent(locator)}`;
    return `${base}/lightning/o/Task/new?defaultFieldValues=${encodeURIComponent(inner)}`;
}

export function resolveExportBrand(settings) {
    const brand = isPlainObject(settings?.brand) ? settings.brand : {};
    const width = positiveInt(brand.logoNaturalWidth ?? brand.logo_natural_width, NEUTRAL_EXPORT_BRAND.logoNaturalWidth);
    const height = positiveInt(brand.logoNaturalHeight ?? brand.logo_natural_height, NEUTRAL_EXPORT_BRAND.logoNaturalHeight);
    return {
        navyDark: safeColor(brand.navyDark ?? brand.navy_dark, NEUTRAL_EXPORT_BRAND.navyDark),
        navyDeep: safeColor(brand.navyDeep ?? brand.navy_deep, NEUTRAL_EXPORT_BRAND.navyDeep),
        teal: safeColor(brand.teal, NEUTRAL_EXPORT_BRAND.teal),
        lime: safeColor(brand.lime, NEUTRAL_EXPORT_BRAND.lime),
        gray: safeColor(brand.gray, NEUTRAL_EXPORT_BRAND.gray),
        textDark: safeColor(brand.textDark ?? brand.text_dark, NEUTRAL_EXPORT_BRAND.textDark),
        white: safeColor(brand.white, NEUTRAL_EXPORT_BRAND.white),
        fontHeading: safeFont(brand.fontHeading ?? brand.font_heading, NEUTRAL_EXPORT_BRAND.fontHeading),
        fontBody: safeFont(brand.fontBody ?? brand.font_body, NEUTRAL_EXPORT_BRAND.fontBody),
        companyName: companyDisplayName(settings),
        logoWhite: safeAssetPath(brand.logoWhite ?? brand.logo_white),
        logoNavy: safeAssetPath(brand.logoNavy ?? brand.logo_navy),
        logoNaturalWidth: width,
        logoNaturalHeight: height,
        logoAspect: width / height,
    };
}

export function resolveProposalBrand(settings) {
    const proposal = isPlainObject(settings?.proposalBrand) ? settings.proposalBrand : {};
    const company = companyDisplayName(settings);
    return {
        enabled: shouldShowFiberToolkit(settings),
        name: text(proposal.name) || company || 'Proposal',
        logoFile: safeAssetPath(proposal.logoFile ?? proposal.logo_file),
        titleStem: safeStem(proposal.titleStem ?? proposal.title_stem),
        interiorStem: safeStem(proposal.interiorStem ?? proposal.interior_stem),
        whyLabel: text(proposal.whyLabel ?? proposal.why_label) || (company ? `Why ${company}` : 'Why us'),
        aboutLabel: text(proposal.aboutLabel ?? proposal.about_label) || (company ? `About ${company}` : 'About us'),
        quoteReportUrl: text(settings?.salesforceQuoteReportUrl),
        proofingEmail: text(settings?.proofingEmail),
    };
}

export function exportFooterName(brand) {
    return text(brand?.companyName) || 'Constellation';
}
