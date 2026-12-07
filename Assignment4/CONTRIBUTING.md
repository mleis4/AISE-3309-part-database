# Contribute to Assignment 4

Use the same workflow whether you work by hand, use Claude Code, or use another assistant. The integration branch is `assignment4/engineering-part-sourcer`. The code and docs for this app are under `Assignment4/`.

## Pick up one feature or bug

1. Check the integration branch and open PRs. Choose one work package from [Work packages](WORK-PACKAGES.md), or write a short bug reproduction with expected and actual behavior. Tell the team which package or bug you are taking so two people avoid the same files.
2. Create a topic branch from the latest integration branch. If the owner grants push access, push your branch to the team repo. Otherwise use your fork and target the same integration branch when opening a PR.

   ```sh
   git fetch origin assignment4/engineering-part-sourcer
   git switch -c a4/your-name-short-task origin/assignment4/engineering-part-sourcer
   ```

3. Give the assistant the repo checkout, the work package ID, and the [handoff](CLAUDE-HANDOFF.md). It should read [AGENTS.md](AGENTS.md), the architecture sections it needs, and the current files before writing code.
4. Make the change and run the smallest relevant test plus the affected browser flow. Use disposable MySQL data. If you touch multiple packages, coordinate the contract change first or split it into a small integration PR and a follow-on feature PR.
5. Open the PR against `assignment4/engineering-part-sourcer`. Include proof in the description. Flag dependencies and anything the integration owner must check before merging. Mats and Anish control the coursework handoff and demo snapshot.

## Local setup contract

The app scaffold must document tested Node and MySQL versions, the exact `npm ci` and start commands, and how to restore the [A3 dump](../Assignment3/DUMP/ep_sourcer_dump.sql), apply A4 migrations, seed fixtures and provision local accounts. Until the scaffold lands, this repo contains planning files and the A3 baseline. Use the build status in Git rather than inferring readiness from this guide.

Each contributor gets their own local database or unique disposable schema name. Keep individual database and Gemini values in `Assignment4/.env`. Commit safe defaults in `.env.example` only. Use a dedicated integration or preview database with prepared data for hosted trials. Run migrations against it with coordination.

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
