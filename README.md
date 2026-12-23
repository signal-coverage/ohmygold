# OhMyGold

Personal finance with double-entry accounting rigor. You record what happened (a salary, an expense, a currency conversion, a loan) and the app writes the balanced journal entry behind it.

- Entries are never edited or deleted. A mistake is reversed or corrected with another entry.
- Several currencies per ledger, with FIFO cost lots and realized exchange gains and losses.
- Reports: balances, net worth, income and expense, cash flow, account statement and the net worth bridge.
- Excel: export a ledger, download an empty template, and import a workbook into a new ledger after a preview.
- Period locks, balance assertions, a hash-chained audit trail and an integrity check that rereads the whole ledger.

## Run it

You need Node.js 24 (24.11 or later), a PostgreSQL database and a [Clerk](https://clerk.com) application.

1. Install the dependencies.

   ```bash
   npm install
   ```

2. Apply the migrations, connected as the **owner** of the database. They create the tables, the triggers, the system currencies and the role `ohmygold_app`.

   ```bash
   DATABASE_URL="postgres://<owner>:<password>@<host>:5432/<database>" npm run db:migrate
   ```

   In PowerShell, set the variable first and clear it afterwards:

   ```powershell
   $env:DATABASE_URL = "postgres://<owner>:<password>@<host>:5432/<database>"
   npm run db:migrate
   Remove-Item Env:DATABASE_URL
   ```

3. Give the application role a password, once per environment, as the owner:

   ```sql
   ALTER ROLE ohmygold_app WITH LOGIN PASSWORD '...';
   ```

4. Put the three variables below in `.env.local`, which Git ignores. Here `DATABASE_URL` uses `ohmygold_app`, not the owner.

5. Start the app, open <http://localhost:3000>, sign up and create your first ledger.

   ```bash
   npm run dev
   ```

For a production build, run `npm run build` and then `npm start`.

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. The app connects as `ohmygold_app`, so row-level security applies. Only migrations use the owner. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key. |
| `CLERK_SECRET_KEY` | Clerk secret key. Server only: never commit it. |

On a hosting platform, check two limits. Importing needs requests of up to 300 seconds (`maxDuration` in `app/api/workbook`) and bodies of a little over 5 MiB. A platform with lower limits works, but refuses the larger files.

Previews and imports hold a database connection while they run, so each user may run one at a time and the server three; more get a 429. The count lives in the memory of one process. With several instances (serverless functions included) each one counts on its own: put a shared limiter in front, or make the connection pool large enough for all of them.

Roles, migrations and database hardening are explained in [server/db/README.md](server/db/README.md).

## Import and export

Everything is under **Import and export** in a ledger. The template is also under `/templates`, linked from **New ledger**.

1. **Export this ledger** downloads one `.xlsx` with its accounts, categories, rates and operations. Any member can do it, also in an archived ledger.
2. To import, choose a file and a name for the new ledger, and press **Check the file**. The report shows the balances the import would give, or every problem with its sheet, row and column. Nothing is stored yet.
3. Press **Import**. If you ticked **Replace**, type the name of the current ledger: once the new one is complete, the old one is archived. Only an owner can do this, and nothing is deleted. The page compares the number of entries of the ledger and of the file, warns when the file has fewer, and lists what the new ledger will not have. Set the period lock again afterwards.

Things to know:

- **A workbook is a copy, not a backup.** An import creates a new ledger with new ids and a new audit trail. Back up the database itself.
- The totals and the checksum detect corruption, not authenticity: anybody can edit a workbook.
- A file holds at most 5 MiB, 20,000 rows per sheet and, to be imported from the app, 5,000 operations. A larger ledger can be exported, but not imported again from here.
- If the old ledger changed after the check, it is not archived and both stay active. The page says so.
- If the reply is lost, press the button again: the same import is found, not repeated. After reloading the page, look for the new ledger in the list first.

The format, the limits and the checks are explained in [server/db/README.md](server/db/README.md#excel-workbook).

## How it is built

Next.js 16 (App Router), React 19, HeroUI 3, Tailwind CSS 4, tRPC 11 with React Query, Clerk, Prisma 8 and PostgreSQL.

Dependencies point inwards. `server/domain` holds the accounting rules and knows nothing about the database or the web. `server/application` holds the use cases and reaches storage only through ports. `server/infrastructure` implements those ports with Prisma and reads and writes `.xlsx` with exceljs, and `server/api` exposes the use cases over tRPC, or over plain HTTP for files. The interface (`app`, `components`, `lib`) talks only to that API. PostgreSQL checks the critical rules again with constraints, triggers and row-level security.

Money is decimal text from the database to the screen, never a JavaScript number.

| Path | What is there |
| --- | --- |
| `app` | Pages. Each one keeps its own components next to it. |
| `components` | Components used by more than one page. `components/ui` wraps HeroUI, which is imported nowhere else. |
| `lib` | Client helpers: formatting, forms, tRPC, test utilities. |
| `server` | Domain, application, infrastructure, API and database schema. |
| `docs/superpowers` | The design spec and the implementation plans. |

## Tests

| Command | What it runs |
| --- | --- |
| `npm test` | The two tiers below. No database or keys needed. Also runs before each commit. |
| `npm run test:unit` | Domain, use cases and pure client logic, in Node. |
| `npm run test:ui` | Components and pages in jsdom, against a fake API. |
| `npm run test:db` | Constraints, triggers, row-level security and the use cases end to end, on an embedded PostgreSQL. |
| `TEST_DATABASE_URL=... npm run test:db` | The same plus the concurrency tests, on a real server. Run it before the first deploy. |

Check types and style with `npx next typegen`, `npx tsc --noEmit` and `npm run lint`.

## Known limitations

- **The interface has not been checked in a browser.** It was verified with jsdom tests, type checks and a production build, with no Clerk keys or database. Look over the layout, the sign-in flow and keyboard use on the first run. There is no dark theme switch.
- Exchange rates are entered by hand.
- There is no way to invite members or change their roles from the app.
- Past balance assertions and the audit trail cannot be browsed: the API has no endpoint for them. The integrity check does verify both.
- A statement labels a reversal, but not the operation it reversed.
- A period lock can be moved to an earlier day, but not removed.
- Excel import and export have not been tried with a file saved by Excel, LibreOffice or Google Sheets, only with files made by the tests.
- Excel files leave out members, settings, the period lock, balance assertions and tags.
- Importing needs an open ledger: with none yet, create one first and replace it.
