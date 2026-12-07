# AI log: Assignment 3

Every AI-assisted change to the Assignment 3 files, with how it was checked. This log is the evidence for the "AI Use and Understanding" criterion and feeds the A4 reflection.

## 2026-11-25: Claude (Claude Code, main session), first complete draft with mock data

The work was done in one session, following the agent specs in `.claude/agents/` (ddl-builder, insert-writer, data-generator, query-author, submission-packager) and `COURSE_SCOPE.md`, without starting separate subagents.

**Files written:** `SRC/build_ddl.py` → `SQL/task3.sql`; `SQL/task4.sql`; `SRC/generate_data.py` → `SRC/load_data.sql`, `SRC/samples.md`; `SRC/check_data.sql`; `SQL/task6.sql`, `SQL/task7.sql`, `SQL/task8.sql`; `explanation.md`; `capture_responses.py` → `responses/*.json`, `DUMP/ep_sourcer_dump.sql`; `build_report.py` → `AISE3309-Assignment03_Group6.{html,pdf}`, `screenshots/README.md`; `package.py` → `AISE3309-Assignment03_Group6.zip`.

**How the output was checked**
- `export_schema.py` was rerun first (exit 0, no problems). `task3.sql` is generated from `RELS`, so names, keys and FKs match `schema.json` by construction. `build_ddl.py` and `generate_data.py` were each run twice and gave byte-identical output (md5).
- Every file was run on MySQL 26.10 as `ep_agent` in `ep_sourcer_test`, in the documented order: task3 → task4 → load_data → check_data → task6 → task7 → task8. All 21 checks in `check_data.sql` return 0 (orphaned FKs, C2, C3 (two checks), C4, C5, shared-project AK).
- The dump was restored into `ep_sourcer_grade` and gave the same counts (Listing 7,259; BOMTotals 802 rows).
- Each query result was compared with the intent: Q3 shows "Empty Draft" with 0 parts (proves the outer join and COUNT(column)); Q7 returns one alternative from each UNION branch; the six failing statements in task7/task8 fail with exactly the predicted errors (3819, 1451, 1471, 1288, 1369 ×2).
- A grep for out-of-scope syntax (backticks, double quotes, LIMIT, IFNULL, IF(), GROUP_CONCAT, NOW(), ENUM, AUTO_INCREMENT, UNSIGNED, window functions, triggers) finds nothing outside comments.
- Numbers quoted in `explanation.md` and the report were read back from the captured responses and from the database.

**What the AI got wrong, and how it was corrected**
1. The first `load_data.sql` failed with `ERROR 1292: Incorrect datetime value '2026-03-08 02:49:00'`: random TIMESTAMPs fell in the hour skipped by the daylight-saving change. Fixed by generating times between 06:00 and 21:59 only.
2. Shared-project titles were built by cutting off the last word of the BOM name, which turned "3D Printer Mainboard Rev B" into "Open 3D Printer Mainboard Rev". Fixed by removing the known suffix list (v1, Rev A, ...) instead.
3. M2 at first wrote `UnitPrice * 1.10` directly into DECIMAL(10,2), and MySQL raised 118 "data truncated" warnings. Fixed with an explicit `CAST(... AS DECIMAL(10,2))`.
4. The first dump attempt failed (`FLUSH TABLES` needs the RELOAD privilege, which ep_agent does not have). Fixed with `--skip-lock-tables` instead of `--single-transaction`. mysqldump still prints a harmless warning about masking policies, but the dump is complete and restores correctly.
5. The first explanation draft quoted the M2 "before" average as 0.4803. The captured response says 0.479380, so it was corrected (the extra 0.2% rise comes from rounding to cents).

**Decisions the AI made that the group must confirm**
- All data types (`TYPES` in `build_ddl.py`), the nullable columns, the Packaging CHECK list and the two indexes.
- task4.sql runs on the empty schema before the bulk load, so its SELECT * results are short.
- task7.sql and task8.sql end with ROLLBACK so they can be rerun and the database stays equal to the dump.
- `explanation.md` and `ai_log.md` are not in the zip by default (the handout's list does not include them); `python package.py --with-explanation` adds them.

**Not done (only a person can do it):** Workbench screenshots (21, checklist in `screenshots/README.md`; reduced from 79 per-statement placeholders on 2026-11-25), a Workbench Data Export to replace the mysqldump stand-in, team contributions in the report, and rewriting the AI-drafted text in the group's own words.

## 2026-12-02: Workbench screenshots (Claude Code, desktop control)

**Asked:** "take the A3 screen shots in workbench".

**What was done:** Claude drove MySQL Workbench 26.10 on the group's machine (saved connection `root@localhost`), created an empty schema `ep_sourcer`, opened and ran each file with the Run button in the documented order (task3 → task4 → load_data → check_data → task6 → task7 → task8; "Stop on Error" turned off in the Run menu for task7/task8), and saved the 21 checklist PNGs plus `t4_q4_2.png` (rest of Q4's 16 rows) to `screenshots/`. Images were taken with a Windows screen capture cropped to the Workbench window.

**How the output was checked:** every PNG was looked at before saving. Responses match the recorded ones: task3 27/27 OK; task4 SELECTs return 1, 4, 7 rows; check_data counts match (Listing 7,259; BOMLine 4,007); task7 fails only with 3819 and 1451 (and names `ep_sourcer`.`listing`); task8 fails only with 1471, 1288, 1369, 1369.

**Notes for the group:** this Workbench version's Output panel lists responses as `#n: OK, …` without the statement text, so each Output screenshot shows the script above it. The 1451 message in `t5_output.png` is cut at the right edge (the error number is visible). Schema `ep_sourcer` now exists on the server with the loaded data and both views.

## 2026-12-06: Report and archive fixes after a strict review (Claude Code)

**Asked:** "fix the issues in the pdf and zip right now", leaving out the team contributions and anything that needs all five members' approval.

**What was changed:**
- `SCHEMA_CHANGES.md` (report section 0): removed the note-to-self "The A3 report should say so…"; row 2 no longer mentions a "C3 trigger"; rows 1 and 4 now say their section numbers are from the A2 report.
- `build_report.py`:
  - added section 0.1, a per-relation normal-form table built from `RELS`, and a paragraph on redundancy and denormalization; the no-triggers section is now 0.2;
  - added a note at the start of section 1 that text responses come from `ep_sourcer_test` (mysql client) and screenshots from `ep_sourcer` (Workbench);
  - stopped printing each file's header comment twice (Tasks 1, 2, 5, 6);
  - corrected section 3.1 (7 BOMLine tuples, not 5; 21,772 generated tuples, not "about 24,000") and the size paragraph in 3.3;
  - replaced the yellow dump placeholder in 3.5 with a plain description;
  - fixed the t1_create caption (the Output panel shows "OK" lines, not "0 row(s) affected");
  - section 7 now says TIMESTAMP literals appear only in the generated load script;
  - finds Chrome on macOS too, and builds file URLs for both Windows and macOS paths.
- `SRC/generate_data.py` and `SRC/samples.md`: the Review sample caption now matches the five rows shown. Only the caption string changed; the generator was not rerun, so `load_data.sql` is unchanged.
- `SQL/task8.sql` (a comment only), `responses/task8.json` (the same comment) and `explanation.md`: the expected 1369 message now reads `'<schema>.InStockListing'` instead of naming the test database.
- The PDF was rebuilt (56 pages). The zip was rebuilt with `python package.py --with-explanation`, so `explanation.md` and `ai_log.md` are included.

**How the output was checked:** every page of the new PDF was rendered and the changed pages were viewed. A text search finds no "Placeholder", "24,000", "5 BOMLine" or "C3 trigger", and each file header appears once. No SQL statement was changed and no database was touched; recorded server responses are unchanged.

**Not done (left for the group):** team contributions (section 9); a Workbench Data Export to replace the mysqldump file in `DUMP/`; the wording of the AI-use statement (section 8), which should match this log; and any change to the Task 2, Q6 or M1 SQL, because those would need rerunning and new screenshots.

## 2026-12-06: Wording fixes after the second review (Claude Code)

**Asked:** "make the changes to the other parts that are just wording editting".

**What was changed (wording only):**
- `SRC/build_ddl.py`, `SQL/task3.sql`, `responses/task3.json`: the Customer.Password comment now says "a password hash" instead of "a salted hash", since the Task 2 value is an unsalted SHA-256. The line count is unchanged, and rerunning `build_ddl.py` gives a byte-identical `task3.sql`.
- `SQL/task8.sql` and `responses/task8.json`: the header now points to "explanation.md (Task 6 section)" instead of a "section V" that does not exist.
- `explanation.md`:
  - The Q6 heading now says "each line of a BOM that has one" in stock.
  - Q7 point 4 wrongly said a pair stored in both directions would come back once. Because the two rows differ in StoredAs, it would come back twice; this is now corrected.
  - The UNION vs UNION ALL answer now says why UNION ALL would give the same result.
- `build_report.py`:
  - The Q6 row of the query table now matches the new Q6 heading.
  - The t5_output caption explains the 1451 line cut at the panel edge and the message MySQL itself cuts after "ON DELETE RE".
  - Section 3.5 notes that the dump's table names are lower case and when that matters.
  - The section 7 intro now says which rows are marked `-- MySQL-specific:` and which are ISO features kept as comments.

**Not changed:**
- The Q6 and Q7 comments in `task6.sql`, because those lines are visible in the Workbench screenshots.
- All SQL statements and recorded responses. No database was touched.

**How the output was checked:** the PDF was rebuilt (still 56 pages) and pages 26, 45 and 54 were viewed. A text search finds no "salted" or "section V".

## 2026-12-06: team contributions in the report

**Asked:** "add contributions to the report".

**What was done:** Claude filled `CONTRIB` in `build_report.py` with one entry per member, following the review split the group was given (Shaan: Task 1; Ayman: Tasks 2–3 and the dump; Samuel: Task 4; Anish: Tasks 5–6; Mats: setup, report and packaging), and rebuilt the PDF and the zip.

**How the output was checked:** the rebuilt HTML no longer contains "[to be completed by the group]".

**Notes for the group:** these entries are a draft based on the planned split. Each member should correct their own entry before submission.

## 2026-12-06: Restored a comment to match its screenshot (Claude Code)

**Asked:** fix "The p.50 code listing doesn't match its screenshot."

**What was changed:** the first round of fixes (above) had changed the expected 1369 message in the line 114 comment of `SQL/task8.sql` to `'<schema>.InStockListing'`. That line is visible in `t6_modify.png`, which shows the original `'ep_sourcer_test.InStockListing'`. The comment was restored to the original in `SQL/task8.sql`, in `responses/task8.json` (the same comment) and in `explanation.md` (which quotes the recorded error). The note at the start of report section 1 already explains why the text output names `ep_sourcer_test`.

**How the output was checked:** line 114 of `task8.sql` was compared with the screenshot. These three files now differ from main only in changes that appear in no screenshot. The PDF was rebuilt and page 50 was viewed.

## 2026-12-06: Report fixes after the third review (Claude Code)

**Asked:** fix the report-only issues found in a third review (items 3 to 6).

**What was changed (report text and layout only):**
- `build_report.py`, section 0.1: the paragraph no longer says "no fact is stored twice". It now names the real-world dependency PostCode → City, Province, Country in Customer, says that Customer would not be in 3NF if it were declared, and gives the reasons for keeping the address in Customer as a deliberate denormalization. The claim that the dependency holds in the loaded data was checked on all 300 generated customers (no postal code maps to two cities).
- `SCHEMA_CHANGES.md` (report section 0):
  - Row 1 no longer refers to `RELS`, a name from the code.
  - Row 4 no longer says the summary was added to the Assignment 2 report, because that PDF was never rebuilt and does not contain it. It now points to section 0.1 of this report. The text of the submitted A2 PDF was searched to confirm both points.
- `build_report.py`: the sample-record tables in section 3.4 use a slightly smaller font, so the Listing table no longer runs past the right edge of the page.

**Not changed:** no SQL file, recorded response, screenshot or database.

**How the output was checked:** the PDF and zip were rebuilt and the changed pages were viewed.

## 2026-12-06: Dump views made portable (Claude Code)

**Asked:** fix the dump so its views work on another server, and explain in section 3.5 why the dump is not a Workbench Data Export.

**What was found first:** Claude opened MySQL Workbench 26.10 on the group's Mac (connection Local MySQL) to make a Workbench export. This version has no Server > Data Export screen; the only export command, Dump to Disk on a schema's right-click menu, was greyed out. Nothing was created, changed or run in Workbench or on the server.

**What was changed:**
- `DUMP/ep_sourcer_dump.sql`: removed the two lines `/*!50013 DEFINER=`ep_agent`@`localhost` SQL SECURITY DEFINER */`, one for each view. With them, the views named a user that exists only on the machine where the dump was made, so after a restore elsewhere every query on BOMTotals or InStockListing would fail with ERROR 1449. Without them, the user who restores the dump becomes the views' owner. No other line changed: the tables, data and view definitions are the same.
- `build_report.py`, section 3.5: says why the dump was made with `mysqldump` and that the views name no owner.

**How the output was checked:** `grep` finds no `ep_agent` left in the dump, and the diff shows only the two deleted lines. The restore was not run, because the project allows the agent no server that a fresh restore could go to. The remaining view statements have the standard form `CREATE ALGORITHM=UNDEFINED VIEW ...`. The PDF and zip were rebuilt and section 3.5 was viewed.
