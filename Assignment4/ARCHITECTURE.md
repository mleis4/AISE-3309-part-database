# Architecture and product behavior

## Release outcome

A student engineering team can make a parts list, work on it together, choose supplier offers and hand off a purchasing list. A guest can browse public projects and open a shared BOM. A signed-in user can create a private copy and modify it. The presentation uses the same screens, database paths and sign-in as a normal user.

**Core release.** Landing, sign-in, BOM creation and editing, catalogue search, supplier comparison, stock audit, private collaborators, public share snapshots, Marketplace, CSV import and export, grouped purchasing and a Gemini BOM review. Build the graded slice first and use the release gates in [Delivery](DELIVERY.md).

## Runtime

- One Node.js application with Express, ES modules, and `mysql2/promise`. Use server modules for auth, BOM, sourcing, publishing and review. Use vanilla browser JavaScript and shared CSS for the first release.
- Keep an Express app export for Vercel and a local entry point that starts listening. Put HTML, JS, CSS and fonts under `public/`. Explicitly map clean browser routes to the right page shell locally and on Vercel. The HTML shell contains no private project data. Load protected data through authenticated API requests. Vercel serves `public/` through its asset layer. [Express deployment](https://vercel.com/docs/frameworks/backend/express)
- Use prepared SQL and release pooled connections after requests. Run multi-statement mutations on one connection. Use native MySQL 8.4 for local integration tests and the grading ZIP. Use Vercel Hobby with a free TiDB Cloud Starter candidate for the hosted class version. Check connection pooling, TLS and the clean hosted load before giving out a URL. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel database pooling](https://vercel.com/kb/guide/connection-pooling-with-functions) · [TiDB free quotas](https://docs.pingcap.com/tidbcloud/serverless-limitations/)
- Keep writes on base tables. The A3 dump includes writable view demonstrations that TiDB handles differently. Validate the hosted schema's foreign keys and enabled checks with real test writes. Use a separate, repeatable hosted importer if the raw A3 dump needs adaptation. The native MySQL export is the graded artifact. [TiDB view compatibility](https://docs.pingcap.com/tidb/stable/sql-statement-create-view/#mysql-compatibility) · [TiDB constraints](https://docs.pingcap.com/tidb/stable/constraints/)

Suggested layout for new implementation files under `Assignment4/`:

```text
src/
  app.js                 Express app and route mounting
  server.js              Local server entry point
  db/                    Pool, migrations runner and transaction support
  auth/                  Better Auth and account-to-customer mapping
  boms/                  Ownership, role checks, lines, import and purchasing
  sourcing/              Catalogue, offers and stock audit
  sharing/               Snapshot publication, guests, Marketplace and copy
  review/                Grounded Gemini review and usage limits
public/                  Landing, sign-in, app shells, assets and browser code
db/migrations/           Ordered A4 changes with native/hosted notes
db/seed/                 Source-verified catalogue and prepared projects
scripts/                 Setup, seed, export and package commands
test/                    Native MySQL and browser checks
```

Use this layout as a starting point. Keep a behavior in one owning module and put anything shared by multiple work packages behind a reviewed contract.

## Data contract

Restore the A3 dump (`Assignment3/DUMP/ep_sourcer_dump.sql` in the repository) into a disposable database, then apply additive A4 migrations. Run the A3 task scripts against an A3-only database first if diagnosing baseline behavior. The dump creates lower-case table names, so consistently use lower-case SQL table names for portable imports. Keep the original A3 schema (`Assignment3/SQL/task3.sql` in the repository), documented invariants (`Assignment3/SCHEMA_CHANGES.md` in the repository) and course artifacts in place.

| Data | Contract |
| --- | --- |
| **Account and customer** | Better Auth owns credential and session tables. A small `app_account` mapping associates its stable user ID with `customer.Email`. Provision class accounts through auth with trusted email ownership. Use an A4 migration to allow unused legacy profile fields to be absent when necessary. The A3 mock credentials and address fields serve the class dataset. The A4 app collects only the account information it needs. |
| **BOM identity and revisions** | Reuse `bom` and `bomline`. Keep the internal BOM key `(CustomerEmail, BOM_name)` and the part key `(ManufacturerName, Manufacturer_PartNum)`. An `a4_bom_meta` row maps an opaque `bom_id` to the internal key and carries a revision for concurrent edits. Backfill existing BOMs and create the metadata when creating a BOM. |
| **Manual or unresolved lines** | Keep a workspace-scoped line table for manual entries and unmatched CSV rows. Store the raw label, quantity and optional part hints. Preserve those rows across a save and reload. Resolving one moves it into `bomline` transactionally. Apply an explicit merge or skip decision if the resolved part is already present. |
| **Offer and selection** | Reuse `listing`, `distributor` and `bomselection`. A listing's identity is `(DistributorName, Distributor_PartNum)`. Supplement listings with optional product URL, currency, source type, minimum order, order multiple and checked-at data. Store manual planning quotes under the owning BOM. Save a single chosen quote or catalogue listing per line and clear the other choice atomically. Use one source per displayed cost. |
| **Collaborators** | An `a4_bom_access` row is unique for BOM ID and collaborator account ID. Store Viewer or Editor. Derive Owner from the BOM's owner. Resolve a teammate's email to an existing, trusted account in the class build. Recheck the role server-side for each action and recheck under the same transaction for private mutations that change access or BOM contents. |
| **Published project** | Reuse `sharedproject` for the published title, description and source association. Add an A4 publication record with stable opaque public token, visibility and category, plus snapshot rows. Store only publishable fields in the snapshot. Each update to the snapshot is an explicit owner action. Keep an owner-managed publication separate from individual collaborator grants. |
| **AI usage** | Track review requests by account and time in shared storage for a real server-enforced quota. Keep deterministic review facts independent of the model. Store or display a generated result only after its row references and claims are validated. |

Foreign keys and unique constraints backstop application checks. On line deletion, clear a matching `bomselection` through the listing's part key in the same transaction. A3 rule C3 requires a selection to match a BOM line and permits one selected offer per part. Apply C5 by requiring at least one catalogue line before publishing and requiring the owner to unpublish before removing the last catalogue line from the shared source. Use a transaction for source copy and create a private destination under the caller's identity. Copy the published line data and initialize supplier selections for the new owner to choose.

## Auth, sharing and permission behavior

Use Better Auth email/password with real sessions and pre-provisioned class accounts. Give the presenter and grader separate accounts and prepared workspaces. Share the grader's credentials privately through the group. Keep passwords and production auth records outside the repo and the coursework dump. Account provisioning must make it possible to restore the ZIP and sign in locally using credentials supplied through the local environment. [Better Auth for Express](https://better-auth.com/docs/integrations/express) · [MySQL adapter](https://better-auth.com/docs/adapters/mysql)

The BOM **Share** panel has **People with access** and **Link access**. The owner enters a teammate's existing email, selects Viewer or Editor, and copies a workspace link to send in chat. Received projects show in **Shared with me**. Start grants as Viewer. The owner can promote to Editor or remove access. For a future self-signup flow, require proof of email ownership before redeeming an invitation. The class flow can use approved accounts and copied links.

| Capability | Owner | Editor | Viewer | Guest |
| --- | --- | --- | --- | --- |
| Open live BOM and its sourcing details | Yes | Yes | Yes |  |
| Edit lines, quantities, chosen offers and manual quotes | Yes | Yes |  |  |
| Add people, change roles, publish updates and manage visibility | Yes |  |  |  |
| Open a public snapshot | Yes | Yes | Yes | Yes |
| Copy a public snapshot into a new private BOM | Signed in | Signed in | Signed in | Sign in first |

New BOMs start **Restricted**. **Anyone with the link** serves the read-only published snapshot to a guest. **List in Marketplace** makes that snapshot discoverable in the gallery. Removing a Marketplace listing can preserve its guest link. Switching to Restricted revokes the public link and preserves named collaborators. Use an opaque guest token and return only the opted-in projection. Public responses contain title, description, category, part number, quantity and any selected supplier link explicitly included in the snapshot. Keep public access revocation immediate by avoiding cached private responses and stale public snapshots.

Marketplace cards show a title, short description, category and part count. Use a responsive scrollable grid with simple title search and category filters. Seed four to six prepared projects and use the same publishing path for user posts. **Copy BOM** returns a signed-out visitor to the same published project after sign-in, then confirms the name of their private copy. Make a concurrent duplicate-name attempt return a conflict and preserve the existing project.

## Routes and interfaces

The page routes are `/`, `/sign-in`, `/marketplace`, `/p/:token`, `/app` and `/app/boms/:bomId`. Use a real same-origin session for all live workspace data. Return JSON from the API. Use `401` for missing sign-in, `403` for an authenticated viewer attempting a known project write, `404` for inaccessible or missing private project IDs and revoked guest links, `409` for duplicates or stale revisions, and `422` for invalid input. Validate on the server and surface useful field or action messages in the browser.

| API | Inputs and result | Access |
| --- | --- | --- |
| `/api/auth/*` | Better Auth session, sign-in and sign-out using secure cookies | Session endpoints per library |
| `GET /api/boms`, `POST /api/boms` | Owned and shared-with-me summary with role, or create a blank named BOM | Signed in |
| `GET /api/boms/:bomId` | Role, revision, live name, catalogue and draft rows, and saved choices | Viewer or higher |
| `POST /api/boms/:bomId/lines`, `PATCH /api/boms/:bomId/lines/:lineId`, `DELETE /api/boms/:bomId/lines/:lineId` | Add, change or remove the identified row using the expected BOM revision. Return persisted outcome and new revision. | Editor or owner |
| `POST /api/boms/:bomId/import/preview`, `POST /api/boms/:bomId/import` | Parse and validate the CSV. Preview matched, ambiguous and unmatched rows. Apply the confirmed import atomically. | Editor or owner |
| `GET /api/parts`, `GET /api/offers` | Search by name, exact part number and category. Offer input has manufacturer, MPN and positive requested quantity. Return stock eligibility, package, price and cost assumptions. | Signed in |
| `GET /api/boms/:bomId/audit` | Shortage filter plus required quantity, best single-listing stock, eligible offer count and amount short | Viewer or higher |
| `PUT /api/boms/:bomId/lines/:lineId/selection`, `GET /api/boms/:bomId/purchasing` | Store the chosen offer or approved manual quote. Read supplier groups and cost breakdown. | Editor or owner to write, Viewer or higher to read |
| `GET /api/boms/:bomId/purchasing.csv` | Export the selected quantities, supplier SKUs and links with input safely represented as spreadsheet cells | Viewer or higher |
| `GET /api/boms/:bomId/access`, `PUT /api/boms/:bomId/access`, `DELETE /api/boms/:bomId/access/:accountId` | List, grant, change or remove a named collaborator | Owner |
| `PUT /api/boms/:bomId/publication`, `DELETE /api/boms/:bomId/publication` | Publish a validated snapshot, change listing visibility or revoke its guest token | Owner |
| `GET /api/marketplace`, `GET /api/public/projects/:token` | Bounded filtered list or read-only snapshot projection | Public |
| `POST /api/public/projects/:token/copy` | Verify a current publication and copy its lines into a new named private BOM atomically | Signed in |
| `POST /api/boms/:bomId/review` | One bounded Gemini review of current facts, with exact row references | Editor or owner |

Use the contract below for parallel work. Agree and record changes in the integration branch before clients depend on them.

- API IDs are strings. A workspace response has `{ id, name, role, revision, lines }`. Roles are `owner`, `editor` or `viewer`. A catalogue line uses `{ id, kind: "catalogue", manufacturer, mpn, name, quantity, selection }`. An unresolved or manual line uses `kind: "draft"` plus `label`, `quantity`, optional part hints and its own stable ID. Resolve a draft line through the line mutation by supplying the confirmed catalogue part key.
- Send the expected `revision` on every BOM content mutation. For delete, pass it as a query field. A successful mutation returns `{ bomId, revision }` plus the affected line ID if applicable. Re-read the workspace after success. An error is `{ code, message, fields? }`, with actionable field names or conflict guidance. Build the client's current project and form states around this shape.
- Use `{ manufacturer, mpn, quantity }` as the offer input. An offer has `{ distributor, sku, packaging, unitPrice, currency, stock, orderQuantity, eligible, estimatedTotal, productUrl, source }`. Represent decimal money as decimal strings and unknown values as null. A catalogue selection identifies `{ kind: "catalogue", distributor, sku }`. Saving a manual quote takes `{ kind: "manual", distributor, unitPrice, currency, productUrl? }` plus supported shipping or package estimates. A separate action clears a selection if needed.
- Send `{ email, role }` to grant or change collaborator access. Publish with `{ visibility, title, description, category }` and the owner's selected public fields. Use `link` and `marketplace` as the published visibility values. Deleting the publication returns it to Restricted. A public copy takes `{ name }` and returns the new `bomId`.
- A parts CSV needs at least `quantity` and either `manufacturer,mpn` or a user-entered `name`. Show the parsed rows and matching decisions before committing any write. For the application seed, capture manufacturer, MPN, name, category, supplier, SKU, package, source URL and checked-at date. Store prepared price/stock estimates and any minimum or multiple separately from the verified identity. Each seed project has a title, category, short description and a list of part keys and quantities.

## Sourcing and money

- Compare offers using manufacturer and MPN together. For one listing to satisfy a line, first calculate the order quantity required by the minimum and multiple, then require stock to meet that order quantity. Use the same eligibility rules in audit and offer comparison. Preserve lines without listings in the audit using a left join. Keep unknown stock separate from zero and surface it as requiring confirmation.
- Rank a comparable single-offer estimate using ordered quantity × unit price + known estimated fees. Treat an unknown fee or different currency explicitly. In the grouped purchase list add known shipping once per distributor order. Identify tax and other unknown inputs separately. Calculate monetary values with SQL DECIMAL or precise decimal arithmetic.
- Verify candidate MPNs and source links on DigiKey Canada and Mouser Canada. Start with roughly 12–20 components and an 8–12-line principal project. Use a source-verified catalogue and deliberately prepared CAD planning estimates, entered like normal saved quotes. Carry the estimate type and timestamp with the row. Keep a provider field so a future permitted API feed can be added. A verified example is [STM32G431CBT6 at DigiKey](https://www.digikey.ca/en/products/detail/stmicroelectronics/STM32G431CBT6/10231567) and [the same MPN at Mouser](https://www.mouser.ca/en/ProductDetail/STMicroelectronics/STM32G431CBT6?qs=sGAEpiMZZMvu0Nwh4cA1wdkQS7oyhcmXUCDxM4QRT0DQmnpltqqJkQ%3D%3D). Keep automated supplier lookup for a future provider agreement. [Mouser API terms](https://www.mouser.com/en/apiterms/)

## Gemini BOM reviewer

**Review BOM** answers what needs attention before buying. Compute the audit concerns, price and packaging facts in SQL and application code first. Send Gemini the minimum row IDs, verified facts and optional priority such as “minimize vendors” or “need parts by Friday.” Return a brief summary and up to three findings with row IDs, referenced fact IDs and specific next actions. Deep link each finding to a row or **Compare offers**. Where no promised delivery date exists, keep timing framed as an estimate or a check to perform.

Use the Google Gemini Developer API directly from the server so the user can use their AI Studio project. Select a text model with structured output verified against the project's free quota. Put the key and model in environment variables. One call per deliberate user action with bounded input and output, a timeout and account/global rate limits. Revalidate IDs, quantities and the current BOM revision. Treat imported names or notes as untrusted text. Keep pricing, permission decisions, picking a substitute and writes in the app. If Gemini is unavailable, preserve the computed review facts and present a useful retry message from the route. [Structured output](https://ai.google.dev/gemini-api/docs/structured-output) · [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)

## AI layer

Four features share one layer in `src/ai/`: **smart paste import** (free-form text to BOM rows), **substitute finder** (per line), the **assistant** and **Review BOM**. The assistant is a tool-using chat in the BOM's Ask tab and in a corner panel on every signed-in page; the corner panel is scoped to the open BOM, a BOM the user picks, or the parts catalogue (`POST /api/assistant`, catalogue search and offer tools only).

- **Providers** (`src/ai/providers/`): Claude (Anthropic SDK, structured outputs, adaptive effort), Gemini (REST, `responseJsonSchema`) and a mock for tests. All expose `session({system, tools, schema}).send(input)` returning `{text, json, toolCalls, usage}`; adapters keep native history so thinking blocks round-trip.
- **Contracts**: every structured answer is checked against its JSON schema in `src/ai/schema.js`; unknown tools are rejected. Each feature has a versioned prompt (`smart-import@…`, `substitutes@…`, `assistant@…`, `review@…`).
- **Grounding**: the model never decides facts. Specs come from a deterministic parser (`specs.js`), parts and prices from SQL (`catalogue.js`, same order-quantity rule as Compare offers). MPNs must appear in the pasted text, picks must be gathered candidates, money in prose must appear in the facts, and citations `[L3]` must name real lines.
- **Safety**: untrusted text (pastes, names, notes, earlier chat) is wrapped in tags and escaped; the assistant re-checks BOM access before every tool call, with a turn cap, call cap and result size cap. Writes (swap a part, import rows) stay in normal app routes that check revision and role.
- **Limits and cost**: in-memory sliding windows (12/min per account, 30/min per IP, `429` with `Retry-After`), durable hourly/daily quotas in `a4_review_usage`, and per-call provider, model, prompt version, tokens, cost and latency recorded there (`db/migrations/003_ai_usage.sql`).
- **Degradation**: provider missing, over quota or failing never breaks the page; each feature has a deterministic fallback or a clear retry message.

## User experience

A bright, calm engineering workspace with a readable table, one clear primary action per view, and visible stock and cost where they matter. Use Geist and IBM Plex Mono or equivalent local fonts. Check the layout on a projector-sized window at 1280 × 720 and on a small screen. Public navigation offers **Browse Marketplace** and **Sign in**. Signed-in navigation offers **My BOMs**, **Parts** and **Marketplace**, with **Shared with me** grouped in My BOMs. Put purchasing, supplier comparison, review and sharing in the BOM workflow. Make loading, empty states, editing feedback and errors specific to the action.

Use the real app with a normal signed-in project for the presentation. Keep the seeded project names natural and product copy limited to useful labels. Show factual statuses such as **6 short** and a quiet **Planning estimate** in offer details. Explain the prepared project and quote basis briefly in the spoken demo. The finished site can use its own workspace screenshot on the landing page.
