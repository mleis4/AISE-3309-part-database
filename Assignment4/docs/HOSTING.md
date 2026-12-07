# Hosted build checklist (Vercel Hobby + TiDB Cloud Starter)

Status: **prepared, not yet verified.** Native MySQL remains the graded target.

## Setup
1. TiDB Cloud → create a free **Starter** cluster. Copy host, port (4000), user and password. Create database `ep_sourcer_a4`.
2. From a laptop, put those values in a separate env file (never commit it), with `DB_SSL=true`, then:
   ```sh
   DOTENV_CONFIG_PATH=.env.tidb npm run db:setup -- --fresh
   DOTENV_CONFIG_PATH=.env.tidb npm run accounts:provision
   ```
   If the A3 dump import fails on TiDB (views or CHECK syntax), restore `db/export/ep_sourcer_a4_dump.sql` instead with `--dump`.
3. Vercel → New Project → import the GitHub repo → **Root Directory: `Assignment4`**, Framework: Other. Add env vars: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true`, `DB_CONNECTION_LIMIT=2`, `BETTER_AUTH_SECRET` (new random value), `BETTER_AUTH_URL=https://<project>.vercel.app`, optional `GEMINI_API_KEY`.
4. Deploy.

## Checks before sharing the URL
- [ ] `GET /api/health` returns `{ ok: true }`; `/`, `/marketplace`, `/sign-in`, `/app`, `/p/<token>` load with CSS.
- [ ] Sign in, reload, still signed in (secure cookie on https).
- [ ] Foreign keys enforced: deleting a BOM removes its lines (TiDB needs FK support enabled, v8.5+).
- [ ] Repeat the five graded actions in a private window.
- [ ] Guest opens a link snapshot; revoke it; old link returns the not-available page.
- [ ] Viewer sees no edit actions and gets 403 from the API.
- [ ] Gemini review returns findings or the SQL facts with a clear unavailable message.
