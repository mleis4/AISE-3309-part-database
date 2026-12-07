# Developer reflection: AI-assisted development (draft for the slide)

Tool: **Claude Code** (Claude Opus 5.5) running in a cloud session, with parallel sub-agents for independent work packages. Every result below was checked against native MySQL 8.0.46 and in Chromium.

## Real prompts used (abridged)

1. **Kick-off (the team's handoff prompt):** "Open the `assignment4/engineering-part-sourcer` branch, read `Assignment4/CLAUDE-HANDOFF.md` and follow its full implementation instructions. Begin with WP0 and get the five graded flows working in a browser against native MySQL… Work in small commits and report what you actually tested."
2. **Seed catalogue (WP6 agent):** "16–20 real components with real manufacturer part numbers… a DigiKey Canada and a Mouser Canada listing wherever you can verify them… Never invent a SKU… include a SHORTAGE case, a PACKAGING (min order / multiple) case, a CHEAPEST-UNIT vs CHEAPEST-TOTAL case and a NO-OFFER case."
3. **CSV import and purchasing (WP2 agent):** "Re-parse server-side (never trust client classification), apply atomically in one transaction with the expected revision… shipping added ONCE per distributor… spreadsheet-injection safe."
4. **Gemini reviewer (WP5 agent):** "Compute deterministic facts in SQL/app code first… validate model output strictly: drop findings whose lineIds/factIds are not in the facts set… no key / provider error / timeout → the SQL audit stays usable."
5. **Independent review:** "Do an independent, read-only code review… correctness bugs that would break a graded flow, authorization holes, SQL injection, XSS… a prioritized list of concrete findings with file:line and how confident you are (verified by running vs reasoning)."

## What worked
- Writing the data contract and the five graded cases first (DELIVERY.md) gave every agent exact numbers to test against: 37 short, Mouser 10.11 vs Farnell 13.29, 5 → 4 lines.
- Splitting work by file ownership (worktrees per package) let three agents build CSV/purchasing, the Gemini reviewer and the public pages in parallel without conflicts.
- An independent reviewer that had not written the code found a real bug the author missed (below).

## What the AI got wrong
- Better Auth's schema generator printed `userId … references auth_user(id)` as an inline column clause. **MySQL parses inline REFERENCES and silently ignores it**, so the generated tables would have had no foreign keys. We rewrote `001_auth.sql` with table-level `FOREIGN KEY` constraints and checked `information_schema.REFERENTIAL_CONSTRAINTS`.
- The first offer query passed three copies of the quantity parameter for two placeholders (`Too many bind parameters: expected at most 4, received 5`), caught by the first API smoke test.

## Hardest defect: expired sessions were still accepted

| | |
| --- | --- |
| **Symptom** | A session whose `auth_session.expiresAt` was set to `2020-01-01` still returned the user from `/api/me` and `200` from `/api/boms`. |
| **Cause** | The app's mysql2 pool uses `dateStrings: true` (so DATE/TIMESTAMP columns are exact strings for the UI). Better Auth shared that pool, so `session.expiresAt` came back as a **string**. Better Auth checks `session.expiresAt < new Date()`; comparing a string with a Date gives `NaN`, which is always false, so the session never expired (and refresh arithmetic broke too). |
| **Fix** | Give Better Auth its own pool (`getAuthPool()` in `src/db/pool.js`) with `dateStrings: false`, keeping the app pool unchanged. Commit `75385c0`. |
| **Proof** | Before: forced-expired cookie → `{"user":{…"Casey Outsider"…}}`. After: `{"user":null}` and `/api/boms` → **401**. Regression test "expired session" in `test/permissions.test.js` (63/63 tests pass). |

## Runtime AI vs development AI
The **Review BOM** feature is a separate, runtime use of Gemini. SQL computes the facts (shortages, packaging overshoot, cheaper totals); Gemini may only summarize and point to those fact and line ids, and its output is discarded if it cites anything else.
