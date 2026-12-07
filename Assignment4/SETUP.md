# Run Part Sourcer on your computer (Mac and Windows)

About 10 minutes the first time. You end up with the app at **http://localhost:3000**, running against your own MySQL with the graded demo data.

> Every command below is typed in a terminal opened **inside the app folder**: `Assignment4/` in the repo, or the unzipped coursework ZIP folder.
> Mac: **Terminal**. Windows: **PowerShell** (Start menu → "PowerShell").

---

## 1. Install the two prerequisites (once)

| | Mac | Windows |
| --- | --- | --- |
| **Node.js 20 or newer** | Download the **LTS** installer from [nodejs.org](https://nodejs.org), or `brew install node` | Download the **LTS** `.msi` from [nodejs.org](https://nodejs.org) and click through the installer |
| **MySQL 8** | Homebrew: `brew install mysql` then `brew services start mysql`. Or the DMG from [dev.mysql.com/downloads/mysql](https://dev.mysql.com/downloads/mysql/) (choose a root password during install) | [MySQL Installer](https://dev.mysql.com/downloads/installer/) → "Server only" or "Full" (includes Workbench). Set a **root password** when asked and leave "Start MySQL at system startup" ticked |

Check both work (open a **new** terminal after installing):

```sh
node -v      # v20.x or higher
npm -v
```

If you already used MySQL Workbench for Assignment 3, MySQL is installed. You do **not** need the `mysql` command-line tool.

## 2. Get the code

Either unzip `AISE3309-Assignment04_Group6.zip`, or from the repo:

```sh
git clone https://github.com/mleis4/AISE-3309-part-database.git
cd AISE-3309-part-database
git switch claude/project-thread-x2ki4m      # or the integration branch once PR 5 is merged
cd Assignment4
```

## 3. Create your `.env`

Mac:
```sh
cp .env.example .env
```
Windows (PowerShell):
```powershell
Copy-Item .env.example .env
```

Open `.env` in any editor (VS Code, TextEdit, Notepad) and change **two lines**:

```ini
DB_USER=root
DB_PASSWORD=your-mysql-root-password
```

- Homebrew MySQL on a Mac has **no** root password by default: leave it empty (`DB_PASSWORD=`).
- Everything else can stay as it is for local use. `.env` is git-ignored; never commit it.

Optional, recommended if anyone else will use your machine: replace `BETTER_AUTH_SECRET` with the output of
```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 4. Install, load the database, create logins, start

```sh
npm ci
npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql
npm run accounts:provision
npm start
```

- `npm ci` installs exactly the versions in `package-lock.json`.
- `db:setup` creates the schema **`ep_sourcer_a4`** and loads the graded data (Assignment 3 tables + A4 tables + verified parts + Marketplace projects). `--fresh` replaces `ep_sourcer_a4` if it exists. It never touches other schemas.
- `accounts:provision` creates the sign-in accounts listed in `PROVISION_ACCOUNTS` in `.env`.
- When you see `listening on http://localhost:3000`, open **http://localhost:3000**.

Stop the app with **Ctrl+C**. Next time you only need `npm start`.

## 5. Sign in

| Email | Password |
| --- | --- |
| `demo@partsourcer.test` | `change-me-demo` |
| `grader@partsourcer.test` | `change-me-grader` |

These come from `.env.example` and only exist on your machine. To add your own account:

```sh
npm run accounts:provision -- you@example.com "a-long-password" "Your Name"
```

To try sharing, add a second account the same way and use **Share** on a BOM.

## 6. Quick demo path (the five graded features)

1. **Marketplace → Open Battery Charger → Copy BOM**: name the copy → you land in your private BOM with 5 parts.
2. **Stock audit** tab → tick **Show shortages only** → Samsung CC27227-J: needs 50, best stock 13, **37 short**.
3. **Parts** tab → Yageo CC13864-K → **Compare offers** → Mouser **10.11** total beats Farnell **13.29** even though Farnell's unit price is lower.
4. Change CC27227-J quantity to **0** → rejected; to **12** → **Save** → refresh → still 12; the audit shortage is gone.
5. onsemi TR21613-K → **Remove** → refresh → **4** parts. The Marketplace project still has 5.

The **Rover Motor Controller** project uses real DigiKey/Mouser part numbers and shows a shortage, a no-offer part and a minimum-order case.

## 7. Optional: AI features (Claude or Gemini)

Everything works without a key. To try the real AI features (smart paste import, substitute finder, the BOM assistant and **Review BOM**), add one key to `.env` and restart (`Ctrl+C`, `npm start`):

- Claude: `ANTHROPIC_API_KEY=...` from [console.anthropic.com](https://console.anthropic.com) (paid, keep the limits in `.env.example`).
- Gemini: `GEMINI_API_KEY=...` from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (create it in a project without billing for the free tier).

`AI_PROVIDER=auto` picks Claude first, then Gemini. Set `AI_PROVIDER=off` to turn AI off even with a key. Use your own key and never commit `.env`.

---

## Troubleshooting

| You see | Fix |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL isn't running. Mac: `brew services start mysql` (or System Settings → MySQL → Start). Windows: Start menu → **Services** → **MySQL80** → Start. |
| `ER_ACCESS_DENIED_ERROR` / `Access denied for user` | Wrong `DB_USER`/`DB_PASSWORD` in `.env`. Use the same login that works in MySQL Workbench. |
| `Database ep_sourcer_a4 already exists` | Add `--fresh` (step 4) to rebuild it, or change `DB_NAME` in `.env` to keep the old one. |
| `EADDRINUSE :::3000` | Something else uses port 3000. Set `PORT=3001` **and** `BETTER_AUTH_URL=http://localhost:3001` in `.env`, then open that URL. |
| Sign-in says **Too many sign-in attempts** | Wait one minute (limit: 10 sign-ins per minute). |
| Sign-in works but you're bounced back to sign-in | `BETTER_AUTH_URL` must match the address in your browser exactly (`localhost` vs `127.0.0.1`, same port). |
| `npm` or `node` "not recognized" (Windows) / "command not found" (Mac) | Close and reopen the terminal after installing Node. |
| `npm ci` fails on Windows with a permissions error | Run PowerShell from the app folder (not inside `C:\Program Files`), or delete `node_modules` and retry. |
| Want a clean slate | `npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql` then `npm run accounts:provision`. |

## Using your own MySQL user instead of root (optional)

In Workbench or any MySQL client:

```sql
CREATE USER 'eps'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL ON ep_sourcer_a4.* TO 'eps'@'localhost';
```

Then set `DB_USER=eps` and `DB_PASSWORD=choose-a-password` in `.env`.

## For developers

- Full repository checkout only (the ZIP has no `Assignment3/` folder): rebuild from the Assignment 3 dump instead of the export with `npm run db:setup -- --fresh`
- Tests: point a second env file at a throwaway schema, then `DOTENV_CONFIG_PATH=.env.test npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql` once and `DOTENV_CONFIG_PATH=.env.test npm test`. Tests use a mock AI provider, so no key is needed.
- After pulling: `npm ci` and `npm run db:migrate` (new files in `db/migrations/` are applied once, in order).
- How to contribute (branches, adding a feature, PR checklist): [CONTRIBUTING.md](CONTRIBUTING.md)
- Coursework ZIP: `npm run package` → `dist/AISE3309-Assignment04_Group6.zip`
- More detail: [README](README.md) · [Architecture](ARCHITECTURE.md) · [Hosting checklist](docs/HOSTING.md)
