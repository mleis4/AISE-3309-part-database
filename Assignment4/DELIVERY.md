# Delivery, verification and presentation

## Grading target

The official A4 brief requires an AI-assisted full-stack app attached to the team's MySQL database, five distinct functions proven through the UI, a mix of writes and reads, at least two meaningful SQL queries, a developer reflection and a source/data archive. A supporting read used only to confirm a mutation does not count as its own function. Show input, action and result for each counted function. [Official A4 activity](https://ca.kritik.io/course/cmuagw8am00mp0pwzfmfzy0dc/activity/cmwwjakit000u0pvig7lwgz40) · [Full rubric](https://ca.kritik.io/course/cmuagw8am00mp0pwzfmfzy0dc/activity/cmwwjakit000u0pvig7lwgz40/rubric/cmwwjakix000v0pviegejbyi5)

### Course acceptance

- [ ] **Task 1 · Prompt and generate.** Use an LLM to generate the app. Save actual prompts and prepare five independently actionable features. The stock audit takes a BOM and shortage filter. Supplier comparison takes a part and purchase quantity. Each answers a different sourcing question. Use the ordinary workspace read to confirm edits.
- [ ] **Task 2 · Integrate and configure.** Connect a standalone browser and Express app to the real Assignment 3 database on native MySQL. Keep host, username, password and database in local `.env` configuration and provide safe placeholders in `.env.example`. Verify the browser-to-API-to-MySQL path with the original relation and key names.
- [ ] **Task 3 · Refine, debug and test.** Run all five actions in a browser using a clean restore. Check correct results and useful error behavior. Keep evidence of a real issue, diagnosis and retest. Be able to explain the two queries and their results.
- [ ] **Live demo and reflection.** Make the problem and goal clear, show input → action → result for each of the five, and present one developer reflection slide with the tool, three to five actual prompts, what worked on the first try, the hardest bug and how the fix was verified.
- [ ] **Final archive.** Submit one ZIP with complete application source, `package.json`, `.env.example`, and a fresh database dump after testing. Inspect the exact ZIP for the exclusions in [Archive](#archive) and run it from a clean extraction.

The coursework acceptance path is local native MySQL. Add hosted access, collaborative roles, Marketplace browsing and the runtime Gemini reviewer around the verified five-feature path. Keep the first snapshot and the required reflection usable through provider or credential delays.

### Rubric evidence

| Rubric area | Evidence to show |
| --- | --- |
| Functionality | A clear problem, all five actions from a normal browser, visible outcomes and changes that survive refresh |
| Operations and query complexity | A transactional insert, an update, a delete, a stock-aware multi-table offer comparison and an independently filtered BOM audit |
| UI and validation | A clear reliable flow on the projector, meaningful inline messages and matching server-side validation |
| AI process and reflection | The actual tool, three to five real development prompts, what worked, the hardest real defect, the fix and verification |

## Graded five and verified fallback data

Use the following as a tested baseline while preparing the final engineering-team case. These outcomes were reproduced directly on the A3 MySQL dump. They describe expected app behavior once wired to the UI. The final seeded catalogue may use different verified part numbers and prepared estimates, with equivalent deterministic checks.

| Counted feature | SQL behavior | A3 baseline to reproduce |
| --- | --- | --- |
| **Copy a shared BOM** | Insert the destination header and lines in one transaction. Identify the source uniquely. Copy from published rows when a snapshot is available. | Leila Patel's **Open Battery Charger** has five lines. The title appears under five owners, so source owner/key matters. |
| **Stock audit** | Left join listings, group by part line, and calculate best eligible single-listing stock. Provide a shortage-only filter. | Samsung `CC27227-J` needs **50**. Its best listing has **13**, giving a shortfall of **37**. |
| **Offer comparison** | Join Part, Listing and Distributor, compare order quantity to available stock and rank known comparable estimates. | Four Yageo `CC13864-K` units give **Mouser 10.11** and **Farnell 13.29**. The lower unit price belongs to Farnell. These are A3 sample estimates. |
| **Edit a quantity** | Update the exact line under the correct project and persist the new revision. | Show invalid `0` rejected, then save **12** for the Samsung part and clear the shortage on a fresh audit. |
| **Remove a line** | Delete the exact line and applicable selection in one transaction. Preserve the catalogue part and original shared project. | Remove onsemi `TR21613-K` from the copy, then reload and see **4** lines. The shared source still has **5**. |

The verified fallback uses `leila.patel143@example.com` as source and `jordan.li1@example.com` as a possible destination. Both are synthetic A3 fixture identities. Provision real app sessions independently from the A3 mock passwords. The final exhibition case should use an ordinary project title and accounts prepared for presentation and reviewer use. Choose the engineering team later without changing the app contracts.

## Release gates

1. **Native MySQL and first upload.** Land the WP0–WP2 baseline, a minimal WP3 browser and the WP4 copy path with one published seed. Prove all five actions, sign-in, creating a blank BOM and adding a part. Run on native MySQL and take a restorable ZIP snapshot. The first latest-files cutoff is **Dec 7 at 11:59 p.m. Toronto time**. Mats is the Group 6 leader for the Kritik Create stage. Confirm where the first files go from live course instructions and check the receipt. Aim for an internal handoff by 8 p.m. to give the team time.
2. **Hosted app and rehearsal.** Finish public and named sharing, the Marketplace, CSV and purchasing, then wire the Gemini review. Try real sessions on a Vercel Hobby URL and the free hosted database. Repeat all counted actions from the hosted build and exercise the local fallback. Keep each verified snapshot runnable. The Gemini API key and model access require a separate live check. A failed AI call leaves the SQL-based audit usable.
3. **Final presentation and upload.** The demo is in the final lab during the week of Dec 7. The Lab 002 window on record is **Dec 9, 3:30–5:30 p.m. at ACEB 4440**. Verify the exact Group 6 slot. The final Brightspace archive and Kritik Evaluate are due **Dec 9 at 11:59 p.m.** Kritik Feedback closes **Dec 10 at 11:59 p.m.** The instructor also requests presentation feedback for two other groups. [A4 activity and stages](https://ca.kritik.io/course/cmuagw8am00mp0pwzfmfzy0dc/activity/cmwwjakit000u0pvig7lwgz40) · [Presentation notice](https://westernu.brightspace.com/d2l/le/news/201850/428888/view)

## Acceptance tests

| Area | Minimum proof |
| --- | --- |
| Startup | Restore the actual candidate ZIP into a blank native MySQL database, configure local environment, install from lockfile, start and sign in. A second teammate should be able to repeat it. |
| Data and SQL | Compare results to the case table, test exact stock, unknown stock, packaging order quantity, and an empty/no-offer row. Check both actual query plans. Verify grouped shipping is charged once where known. |
| Mutations | Duplicate names produce a conflict. Failed copy rolls back header and lines. Invalid quantities fail in the browser and at the server. Deleting a line cleans its selection. Confirm changes after refresh and on a fresh query. |
| Private collaboration | Account A grants Viewer to B, which reads but cannot save. A promotes B to Editor, B changes a line and A sees it after refresh. A revokes access and B loses it immediately. Account C cannot read the live BOM. |
| Guest access | A guest can open an allowed read-only snapshot and browse Marketplace. Link-only projects stay out of the gallery. The public projection excludes private fields. A signed-in copy is independent. Revocation stops the old link. |
| CSV | Preview valid, ambiguous, invalid and unmatched rows. Preserve unresolved rows, prevent duplicate surprises, and make export quantities and links match the purchase list. |
| Gemini | Run a live review with a real key, verify references and arithmetic against app facts, resolve one issue and rerun. Check signed-out, out-of-scope, quota and unavailable-provider outcomes. |
| Hosted compatibility | Restore or migrate a clean hosted candidate, confirm constraints and TLS, repeat five actions and sharing in a private window, and verify a normal sign-in after reload. |

## Archive

Include application source, `package.json`, lockfile, `.env.example`, a README with setup commands and tested versions, A4 migrations and seeds, and a freshly exported database dump containing the final tested A4 data. Keep presentation and reviewer credentials, real account/session records, paid keys, `.env`, and `node_modules` outside the ZIP. Include a documented local account provisioning command so a clean import can be tested with new credentials. Use a native MySQL client to verify the exact export, relational constraints and view reads. Keep the prepared rehearsal baseline available separately for repeat runs.

## Demo

The instructor gives **10 minutes**. Allow **1 minute setup**, **30 seconds problem overview**, **5 minutes for the feature demo**, an **optional 1 minute for AI features**, and **2 minutes 30 seconds Q&A**. Reserve the last 30–45 seconds of the five-minute demo for the required developer reflection. Use the optional minute for the runtime Gemini feature. The instructor allows a prerecorded demo with live commentary if slow queries are an issue. [Presentation notice](https://westernu.brightspace.com/d2l/le/news/201850/428888/view)

1. State the problem in plain terms. A parts list gives quantities. The app finds what can actually be sourced and shows what needs attention.
2. Open a prepared Marketplace project as a guest. Sign in, make a private copy and show the five lines or the selected final count. Explain why the copy has its own owner.
3. Run the shortage audit, then compare the two offers. Explain how shipping and order quantity can change the lowest estimated cost.
4. Edit the quantity, show the cleared issue, remove a line and refresh the page. Show the grouped purchasing list if time permits.
5. Show the developer reflection. Use the optional AI minute to run **Review BOM** against the current project and inspect a grounded finding. Show named collaboration briefly if rehearsed within the clock. Keep the graded five actions ahead of optional extras.

## Questions to prepare

- Why do joins and updates need manufacturer plus part number?
- Why does the audit use a left join, and how do you treat zero offers?
- How does pricing change when minimum packs or shipping affect the order?
- What rolls back if copying lines fails after the header insert?
- Why does deleting a line need to clean up its selected offer?
- How do the server and database enforce Viewer, Editor, guest and owner access?
- Why does the published copy stay stable while the team edits a live BOM?
- What did Claude get wrong during development, and what evidence showed your fix worked?
- Which facts does SQL calculate for Gemini, and how are the returned references verified?

Keep three to five actual prompts and one genuine debugging example. Use a short symptom, cause, fix and proof sequence. Keep the reflection on AI-assisted development distinct from the runtime reviewer.
