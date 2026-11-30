# Discord verification — Timmy Max

## Before merging or submitting
- Operator: confirm that the bilingual terms and privacy policy accurately describe the deployed features, providers, applicable legal obligations and data handling. Obtain legal review as appropriate.
- Verify the official support invite works and set up a restricted privacy ticket or private support contact; assign a responsible operator to monitor requests. The public page directs visitors there; there is no automatic request intake or deletion endpoint in this change.
- Check AI provider account terms and configuration, including Gemini tier/data-use settings if enabled. Do not submit Discord API message content to a provider that uses it for model training without Discord's express permission. Disable the affected AI flow until compliant. OpenAI adapter sets store:false; this alone does not establish a universal retention period.
- Establish documented retention and deletion procedures for active state, SQLite, transcripts, images, remote state/history and backups. Confirm actual storage settings privately. Do not run a blanket delete or restore old records that have been removed.
- Discord requirements: https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service and https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy.

## Manual private request workflow
1. Receive a request privately via official support, never in a public channel. Record the request date, type and minimum necessary identifiers. Verify the requester's Discord identity and authority without collecting passwords, tokens or unnecessary documents.
2. Identify relevant records by verified Discord ID and applicable guilds: state JSON/Supabase snapshots, warnings, tickets and transcripts, XP/links SQLite, media and provider integrations; check Discord-side logs and messages within your control. Do not disclose other users' records.
3. Promptly fulfill applicable access/correction/deletion requests; if deletion is required, use a targeted, reviewed maintenance operation for active records and applicable copies/history, not a full reset. Coordinate with providers and server admins where relevant. If retention is required by law, document scope and reason.
4. Confirm completion privately, record minimal evidence of completion and ensure backup restoration does not reintroduce deleted data. Do not claim deletion until verified. Current persistence implementation stores revision history and does not implement universal per-user erasure; implement and test a targeted maintenance procedure before relying on it for production.

## Publish
1. Run npm test and npm run check on supported Node. Merge only after owner review and successful checks.
2. Deploy the existing Railway service, keeping all storage variables, volume, and Supabase configuration unchanged.
3. Open the actual public HTTPS origin in a private browser at /terms and /privacy. Both must return HTTP 200, without login. Check mobile layout and support link.
4. In https://discord.com/developers/applications select Timmy Max > General Information. Paste the actual HTTPS /terms URL in Terms of Service URL and /privacy URL in Privacy Policy URL. Save changes, revisit verification, and submit if eligible. The domain is determined by the existing deployment, not assumed here.
