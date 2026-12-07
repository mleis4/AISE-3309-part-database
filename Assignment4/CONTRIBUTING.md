# Contribute to Assignment 4

Use the same workflow whether you work by hand, use Claude Code, or use another assistant. The integration branch is `assignment4/engineering-part-sourcer`. The code and docs for this app are under `Assignment4/`.

## Pick up one feature or bug

1. Check the integration branch and open PRs. Choose one work package from [Work packages](WORK-PACKAGES.md), or write a short bug reproduction with expected and actual behavior. Tell the team which package or bug you are taking so two people avoid the same files.
2. Create a topic branch from the latest integration branch. If the owner grants push access, push your branch to the team repo. Otherwise use your fork and target the same integration branch when opening a PR.

   ```sh
   git fetch origin assignment4/engineering-part-sourcer
   git switch -c a4/your-name-short-task origin/assignment4/engineering-part-sourcer
   ```

3. Give the assistant the repo checkout, and the work package ID. It should read [AGENTS.md](AGENTS.md), the architecture sections it needs, and the current files before writing code.
4. Make the change and run the smallest relevant test plus the affected browser flow. Use disposable MySQL data. If you touch multiple packages, coordinate the contract change first or split it into a small integration PR and a follow-on feature PR.
5. Open the PR against `assignment4/engineering-part-sourcer`. Include proof in the description. Flag dependencies and anything the integration owner must check before merging. Mats and Anish control the coursework handoff and demo snapshot.

## First-time setup

Follow [SETUP.md](SETUP.md) (Mac and Windows, about 15 minutes). You need Node 22+ and MySQL 8. No AI key is required: the AI features fall back on their own, and the tests use a mock provider.

After every `git pull`:

```sh
cd Assignment4
npm ci               # dependencies may have changed
npm run db:migrate   # applies any new db/migrations/*.sql once, in order
```

## Run the tests

Use a separate schema so tests never touch your demo data. Copy `.env` to `.env.test`, set `DB_NAME=ep_sourcer_test` there, then:

```sh
DOTENV_CONFIG_PATH=.env.test npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql   # once
DOTENV_CONFIG_PATH=.env.test npm run db:migrate                                                    # after pulls
DOTENV_CONFIG_PATH=.env.test npm test                                                              # all tests
DOTENV_CONFIG_PATH=.env.test node --test test/core.test.js                                         # one file
```

On Windows PowerShell, set the variable first: `$env:DOTENV_CONFIG_PATH=".env.test"`. All tests must pass before you open a PR.

## Where to add things

| You want to… | Put it in |
| --- | --- |
| Add an API endpoint | A router in `src/<area>/routes.js`; business rules in `src/<area>/service.js`. Read the user with `requireUser` and check the BOM role with `assertRole`/`lockForWrite` in `src/boms/access.js`. Validate input with `src/http/validate.js`. |
| Change the schema | A new numbered file in `db/migrations/` (for example `004_your_change.sql`). Never edit a migration teammates have already applied. |
| Add or change a page | The HTML shell in `public/`, the logic in `public/js/` or `public/js/panels/`. The CSP allows no inline scripts or `style=""` attributes, so set styles from JS or CSS classes. |
| Add an AI feature | A file in `src/ai/features/` that calls the provider through `runAi` in `src/ai/run.js` with a JSON output schema (validated by `src/ai/schema.js`), a route in `src/ai/routes.js` behind `requireUser` and `aiRateLimit`, and a non-AI fallback for when no provider is configured. Test it with the mock provider (see `test/ai.test.js`). |
| Add demo data | `db/seed/` (with a source in `db/seed/PROVENANCE.md`), then `npm run db:seed`. |

Keep secrets (keys, passwords, `.env*` files) out of Git, screenshots and chat.

## Integration rules

- The bootstrap package owns `package.json`, lockfile, local startup, app entry and database pool. Ask its owner to land a library addition or coordinate one dependency edit at a time.
- Coordinate migration numbers and applied order in the PR. Once a migration is used by teammates, add a follow-up migration for subsequent changes.
- The seeded case is the team's reproducible demo. Put experimental data in a scratch database. Share new fixtures by adding small source-traced seed data, and retain the A3 baseline as a separate restore target.
- Put API details and permission changes in the architecture or agreed contract. A frontend package may develop against test fixtures, then it must verify against the real API before integration.
- Keep the branch clear about course availability. Native MySQL tests, cloud checks and A4 upload receipts are separate pieces of evidence.

## PR or bug handoff template

```text
Package or issue:
What changed:
Expected behavior and reproduction:
API, schema or fixture changes:
Commands run and observed results:
Browser flow verified:
Hosted check, if run:
Follow-up or blocker:
Development prompt or bug evidence, if relevant:
```

For a UI bug, include the page, viewport, account role and data needed to reproduce it. For a database bug, include the schema version, a small fixture and expected row state after the request. For a sharing bug, include the role and link visibility.
