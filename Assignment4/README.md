# Engineering Part Sourcer · Assignment 4

Group 6 (AISE 3309). A parts sourcing workspace for student engineering teams: build or import a bill of materials (BOM), check distributor stock at the real order quantity, compare supplier offers including packaging and shipping, resolve shortages and hand off a grouped purchase list. Teammates collaborate privately as Viewer or Editor; guests open read-only public snapshots and browse the Marketplace; signed-in users copy a project into their own private BOM. An optional Gemini reviewer summarizes what needs attention, grounded in SQL-computed facts.

Planning docs: [Architecture](ARCHITECTURE.md) · [Delivery and demo](DELIVERY.md) · [Work packages](WORK-PACKAGES.md) · [Contributing](CONTRIBUTING.md) · [Seed provenance](db/seed/PROVENANCE.md)

> **New here?** Follow [SETUP.md](SETUP.md): step-by-step for Mac and Windows, about 10 minutes.

## Tested versions

| Component | Version tested |
| --- | --- |
| Node.js | 22.23 (any Node 20+ should work) |
| MySQL | 8.0.46 Community (native). The schema targets MySQL 8.0.16+ (CHECK constraints). MySQL 8.4 LTS is expected to work. |
| OS | Ubuntu 24.04 (the team also uses Windows with MySQL Workbench) |
| Browser | Chromium (Playwright) at 1280×720 and 390×844 |

## Run it locally (native MySQL)

1. **Create a MySQL user** for the app (once), in the MySQL client or Workbench:
   ```sql
   CREATE USER 'eps'@'localhost' IDENTIFIED BY 'choose-a-password';
   GRANT ALL ON ep_sourcer_a4.* TO 'eps'@'localhost';
   ```
2. **Configure** `Assignment4/.env` from the template and fill in `DB_PASSWORD`, a random `BETTER_AUTH_SECRET` and the accounts you want:
   ```sh
   cd Assignment4
   cp .env.example .env          # Windows: copy .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"   # paste as BETTER_AUTH_SECRET
   ```
3. **Install** exactly what the lockfile pins:
   ```sh
   npm ci
   ```
4. **Create the database** by restoring the submitted export (graded data):
   ```sh
   npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql
   ```
   In a full repository checkout only, `npm run db:setup -- --fresh` rebuilds it instead from `../Assignment3/DUMP` plus the A4 migrations and seed. That folder is not in the ZIP.
   `--fresh` drops and recreates `DB_NAME`. The setup applies any pending migrations in `db/migrations/` and loads the seed in `db/seed/` (both are idempotent).
5. **Provision sign-in accounts.** Public sign-up is turned off; accounts come from `PROVISION_ACCOUNTS` in `.env` (`email:password:Name`, comma-separated) or from arguments:
   ```sh
   npm run accounts:provision
   npm run accounts:provision -- grader@example.com 'a-long-password' "Course Grader"
   ```
   An email that already exists in the A3 `customer` table (for example `jordan.li1@example.com`) is linked to that customer and sees its BOMs.
6. **Start** and open http://localhost:3000:
   ```sh
   npm start
   ```

Run the tests (they use the database in `.env`; point `DOTENV_CONFIG_PATH` at a copy with a disposable `DB_NAME` to keep them separate):
```sh
npm test
```

### Optional: AI features (Claude or Gemini)

Add `ANTHROPIC_API_KEY` (Claude, default model `claude-opus-5-5`) or `GEMINI_API_KEY` to `.env`. `AI_PROVIDER=auto` picks Claude first, then Gemini. With no key every AI feature falls back to a deterministic path: smart import uses the line parser, substitutes are ranked by spec match and stock, and the assistant says it is unavailable. Run `npm run eval:smart-import` (add `-- --basic` for the line parser only) to score extraction against `test/evals/smart-import-cases.json`.

### Gemini reviewer

Create a free key in [Google AI Studio](https://aistudio.google.com/apikey) and add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, default `gemini-2.5-flash`) to `.env`. Without a key, **Review BOM** still shows the SQL-computed stock and price facts and says the AI review is not configured.

## Demo case (from the seed)

| Feature | Where | Expected |
| --- | --- | --- |
| Copy a shared BOM | Marketplace → **Open Battery Charger** → Copy BOM | Private copy with 5 lines owned by you |
| Stock audit | Copy → **Stock audit** → Show shortages only | Samsung CC27227-J needs 50, best single listing 13, **37 short** |
| Offer comparison | Yageo CC13864-K → **Compare offers** | Mouser **10.11** is the best estimate although Farnell has the lower unit price (13.29 total) |
| Edit a quantity | CC27227-J quantity | `0` is rejected; **12** saves, survives refresh and clears the shortage |
| Remove a line | onsemi TR21613-K → Remove | Copy has **4** lines after refresh; the published source still has 5 |

The **Rover Motor Controller** project (real DigiKey/Mouser part numbers) adds a no-offer line, a 15-unit shortage, an LCSC minimum-order case and a cheapest-unit-vs-cheapest-total case. Prices and stock are prepared CAD planning estimates, not live quotes.

## Where things are

```text
src/app.js            Express app: security headers, routes, page shells
src/server.js         Local entry point (listen)
api/index.js          Vercel entry point (exports the app)
src/auth/             Better Auth config, session → A3 customer mapping
src/boms/             BOM ownership/roles, lines, selections, CSV import, purchasing
src/sourcing/         Offer comparison and stock audit SQL, catalogue search
src/sharing/          Collaborators, publication snapshots, Marketplace, copy
src/review/           Review BOM: SQL facts, prompt, validation
src/ai/                AI layer: provider interface (Claude, Gemini, mock), features
                      (smart import, substitutes, assistant), quota and rate limits
public/               HTML shells, CSS, browser modules (no build step)
db/migrations/        001 Better Auth tables, 002 A4 additive schema, 003 AI usage
db/seed/              Verified catalogue and prepared projects
db/export/            Fresh database export for the archive
scripts/              setup-db, migrate, seed, provision-accounts, export-dump, package-zip
test/                 node:test integration tests against MySQL (AI uses a mock provider)
```

The two complex queries are `compareOffers` and `stockAudit` in [src/sourcing/queries.js](src/sourcing/queries.js).

## Coursework archive

```sh
npm run package      # exports DB_NAME to db/export/ and writes dist/AISE3309-Assignment04_Group6.zip
```
Run it against a clean, freshly seeded database. The archive excludes `.env`, `node_modules` and all account/session rows.

## Hosted build (Vercel Hobby + TiDB Cloud Starter)

`vercel.json` and `api/index.js` are prepared but the hosted build has **not been verified yet**. Steps: import the repo in Vercel with **Root Directory** `Assignment4`; create a TiDB Cloud Starter cluster; set the environment variables from `.env.example` in Vercel (`DB_SSL=true`, `BETTER_AUTH_URL=https://<your-domain>`, a new `BETTER_AUTH_SECRET`); run `npm run db:setup -- --fresh` and `npm run accounts:provision` once from a machine with the same variables. See [docs/HOSTING.md](docs/HOSTING.md) for the checks to run before sharing the URL.
