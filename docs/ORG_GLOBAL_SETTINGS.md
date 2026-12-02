# CRM global settings

Company identity, export brand, external links, and AI default prompts live in `public.org_global_settings` (one row, `id = 1`). This is a companion to `org_settings`, which stays limited to feature flags such as email/calendar and Pathfinder.

Per-user AI guidance in User Settings (`user_ai_profiles`) is unchanged. Routes still append that guidance after the CRM default.

## Resolution

1. If `ai_prompts` has a non-empty string for the function, that string is the system prompt.
2. Otherwise the route uses a neutral built-in prompt with no customer name.
3. If `company_name` is set and the prompt does not already mention it, the route prepends `You represent {company}.`
4. The signed-in user's global and function-specific profile prompts are appended after that base. They do not replace it.

If the table is missing or the read fails, AI calls still run on the neutral prompts, Salesforce and SharePoint links stay inactive, and Proposals / IRR stay visible so a deploy ahead of the migration does not hide a working page. After the migration, the empty row hides fiber proposals and IRR until an admin turns them on.

## Admin

CRM managers and admins edit the row in **Admin → System Settings → Company & AI Defaults**. Everyone signed in can read it. Writes require `user_quotas.is_manager` or the `is_admin` metadata flag. This migration does not change `is_manager()`.

Leave a prompt blank to keep the neutral wording. Cognito refinement has its own default (`cognito-outreach-refine`) and still uses the person's Cognito outreach profile for the per-user layer.

## Existing GPC / Rightfiber deployment

The migration does **not** copy the old hardcoded copy. For the live CRM, run the optional seed in the same change window as the migration so reps keep the previous voice, Salesforce links, proposal library labels, and fiber tools:

`supabase/optional/seed_org_global_settings_existing_gpc.sql`

Run it once in the Supabase SQL editor (or `psql`) for that project only. Do not run it on a new customer. New customers fill the admin form instead.

Until that seed or an admin save, the app still loads: AI answers with neutral prompts, exports use a generic palette and the product name when no logo is set, and fiber tools hide only after the empty settings row exists.
