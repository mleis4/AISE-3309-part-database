# Working in Assignment4

Read [README](README.md), the sections of [Architecture](ARCHITECTURE.md) that affect your work, and your entry in [Work packages](WORK-PACKAGES.md). Read [Delivery](DELIVERY.md) when touching a rubric feature, the demo dataset, or the archive.

- Implement assigned work on a topic branch from `assignment4/engineering-part-sourcer` unless asked to work on the integration branch. Keep commits scoped to this assignment. Coordinate edits to shared contracts, dependencies, migrations and fixture data.
- Use the existing Assignment 3 schema as the baseline. Put A4 migrations, seeds, code and tests under this directory. Run database changes against an explicitly selected disposable schema during development.
- Verify actual SQL behavior with native MySQL for grading. Report hosted checks separately. Verify that a feature works through its browser entry point and that writes persist on refresh.
- Read authorization from the session and check it server-side. Treat imported CSV, shared project descriptions, and Gemini output as untrusted input. Preserve ownership, the composite part identity and A3 selection invariants.
- Keep credentials, connection strings, populated environment files, live session data and real users' personal information out of Git, archives and AI chats. Use placeholders in setup docs. Keep paid services and billing changes off the default path.
- Distinguish planned, implemented, locally tested and hosted-tested work. Cite actual commands and observed results in your handoff. Add prompt and debugging evidence only for work that actually happened.
- Before passing work back, report the work package, branch and commit, affected contract or migrations, reproduction or verification steps, and remaining blockers.
