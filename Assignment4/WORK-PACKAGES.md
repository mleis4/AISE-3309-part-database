# Work packages

Any teammate or assistant can own one package. All packages start **planned**. The current PR and commit evidence establishes progress. The integration owner brings the packages together on `assignment4/engineering-part-sourcer`.

## Before parallel work

Land WP0 and agree on the routes, session shape, role policy, migration order and sample response bodies in [Architecture](ARCHITECTURE.md). A teammate can research parts for WP6, prepare UX structure from the agreed product flow, or write acceptance cases while WP0 is in progress. Use a single small integration PR to change a shared interface. Split large packages by endpoint, screen, or reproducible bug.

| ID | Package | Main ownership | Depends on | Ready when |
| --- | --- | --- | --- | --- |
| **WP0** | App bootstrap and database | `package.json`, lockfile, `src/app.js`, local entry point, `src/db/`, migration runner and local setup | A3 baseline | A teammate can restore native MySQL, apply migrations, install dependencies and start the app from the documented commands. |
| **WP1** | Accounts and private roles | `src/auth/`, project-access operations, scoped auth/ACL migrations and tests | WP0 and a working BOM lookup contract | Local sign-in works, owner grants Viewer or Editor, shared BOM appears in Shared with me, and revoked users lose private access. |
| **WP2** | BOM editor and sourcing SQL | `src/boms/`, `src/sourcing/`, BOM metadata, lines, comparison, audit, purchasing and CSV logic | WP0, session contract from WP1 | Create and modify a real BOM, run two independent complex queries, persist offer choices, and export grouped quantities. Real MySQL verifies transactions and shortage boundaries. |
| **WP3** | Browser experience | `public/` for landing, sign-in, workspace, comparison, import and purchasing | WP0 shell routes, WP1 and WP2 response contracts | Clean sign-in and tab flow, usable table at 1280 × 720, visible result after every mutation, keyboard navigation, and useful empty or error states. |
| **WP4** | Public sharing and Marketplace | `src/sharing/`, publication and snapshot migrations, public browser pages owned in coordination with WP3 | WP0, WP1 role check and WP2 BOM line contract | Guests can browse and view allowed snapshots, logged-in users can copy, owner controls publication, and revoked links stop working immediately. |
| **WP5** | Gemini BOM review | `src/review/` and associated review panel in coordination with WP3 | WP1 authorization and WP2 computed facts | A real bounded Gemini call with correct row links succeeds with the configured key. The SQL-backed issue list still works under quota or provider failure. |
| **WP6** | Verified catalogue and prepared projects | `db/seed/` and seed provenance, sourcing examples and optional small CSV | Agreed seed contract from WP0/WP2/WP4 before import | Four to six publishable projects, one rehearsed 8–12-line case, roughly 12–20 verified components and a predictable comparison, shortage and packaging case. |
| **WP7** | Release tests, deployment and hand-in | `test/` cross-feature verification, packaging scripts and release README; deploy settings with WP0 | Relevant completed feature packages, free hosted accounts for cloud gate | Exact submission ZIP restores and runs, independent hosted checks pass when a URL is shared, demo fits the course clock, and prompt/bug evidence is ready. |

## Good first contributions

- **Catalogue or fixture:** check three exact manufacturer part numbers and both distributor links, then record a source and expected quote behavior.
- **One modern interaction:** implement CSV preview so rejected and unmatched rows remain visible and can be resolved before import.
- **One query:** reproduce the known A3 result, then add stock-at-quantity and no-offer tests for the A4 audit.
- **One permissions fix:** reproduce a Viewer being offered an edit action, then verify the UI and server agree about access.
- **One test:** open a published project in a guest browser and assert only its public fields are shown, then revoke it and repeat.

## Handoffs

When taking over a prior patch, identify the failing browser or SQL case first, inspect the latest integration commit, then keep the fix in the owning package. Record the base SHA, the commands you ran, and any schema changes. Reassignments need only a work package or issue ID, a reproducible case and a pointer to the branch. No teammate needs access to another person's AI chat, API key, or local database to take over.
