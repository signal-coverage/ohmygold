# Wallet home and quick entry (UI redesign, part 1)

Items marked **(call)** were decided by the designer, not by the product owner. Check those first.

## 1. Intent

OhMyGold today reads like a spreadsheet for an accountant. The product owner wants a day-to-day expense tracker that feels like a virtual wallet: open it, see what you have and what you spent, and record a new expense in a few seconds. Tables are for looking things up and for Excel import/export only.

The redesign has three parts. This document covers part 1 only:

1. Home and quick entry (this document).
2. The remaining screens.
3. Landing page and branded sign-in and sign-up.

## 2. Goals, non-goals, anti-goals

Goals:

- A new home for a ledger, replacing the current "Panel": available money, spent this month, account cards, spending by category, recent movements.
- A quick-entry panel that is always visible on the home, for expenses, income and movements between own accounts.
- A new user gets a ready wallet without creating a ledger, accounts or categories.
- Dollars are shown separately from pesos, never summed.
- Desktop first. The layout must not break on a narrow window: the columns stack.

Non-goals: landing and auth pages; redesign of other screens; budgets; recurring expenses; credit cards; automatic exchange rates (later); a custom color palette (later); a mobile app (later, separate, on the same API).

Anti-goals: asking the user for a market exchange rate; accounting words (debit, credit, entry, ledger) on the home; a spreadsheet-like table on the home.

## 3. Constraints

- The accounting engine and its rules do not change. New behavior lives in application use cases, the API and the UI.
- Business logic stays on the server, so the later mobile app reuses it.
- UI copy is Spanish; code, comments and tests are English. Decimal comma for amounts.
- Strict TDD. React components follow the project's file split (types, consts, styles, utils, `components/` folders).
- Next 16 differs from older versions: read `node_modules/next/dist/docs/` before writing Next code.

## 4. Approaches considered

| Quick entry | Trade-off |
|---|---|
| A. A "+ Gasto" button that opens a modal | Clean home, reachable from any screen. One extra click per expense. |
| B. An inline entry row above the list | Fastest for many entries in a row. Looks like a spreadsheet. |
| **C. A fixed panel in the right column** (chosen) | Always ready, matches the reference. Takes a third of the home and exists only there. |

The product owner compared A and B as prototypes and picked A, then gave a visual reference and chose its fixed panel instead.

## 5. Behavior

### 5.1 First visit

A signed-in user with no ledger gets one created for them and lands on its home, instead of the "new ledger" form. It is created in a single transaction by a new use case, which does nothing if the user already has a ledger (two open tabs must not create two) **(call)**:

- Name "Mi billetera", functional currency ARS **(call)**.
- Accounts: "Banco" (ARS), "Efectivo" (ARS), "Dólares" (USD) **(call)**.
- Expense categories: Comida, Transporte, Servicios, Salud, Hogar, Ocio, Otros. Income categories: Sueldo, Otros ingresos **(call)**.
- These accounts open on an early fixed date, so that yesterday's or last month's expense can be recorded **(call)**.

"Nuevo libro" stays for anyone who wants another wallet or another main currency. Existing ledgers are not migrated.

Because all balances start at zero, each account that has no movements yet offers "Saldo inicial": how much it held before anything recorded here. It is an opening balance dated on the same early fixed date, so later entries, backdated ones included, add to it or subtract from it. For a dollar account it also asks "Valor del cambio" (what each dollar cost), which the engine needs as the cost of those dollars.

It is offered only while the account has no movements. Correcting a balance later is an adjustment, done on the existing new-operation screen, which stays reachable from "Movimientos" **(call)**.

### 5.2 Home

- **Disponible:** the sum of the user's asset accounts in the main currency. Each other currency has its own line (for example `US$ 200`). No conversion, no "Incompleto" banner.
- **Spent and earned this month:** per currency, never converted. A new read-only use case returns spending by category, in each posting's own currency. It excludes reversed operations and their reversals, and the technical expense accounts (rounding, unreconciled difference, exchange loss). Fees and taxes count.
- **Account cards:** one per asset account that is not a system account.
- **Recent movements:** ordered by the movement's date, newest first, so an edited movement keeps its place **(call)**. In plain words: title, category, account, date, and a signed amount where money leaving is `−` and money entering is `+`. A movement between own accounts has no sign. Reversed operations and their reversals are hidden here; the full history stays in "Movimientos".

### 5.3 Editing and removing

Each movement on the home can be edited ("Editar") or removed ("Anular"). Nothing is overwritten or deleted.

- **Editar** fills the quick-entry panel with the movement, with a way to cancel **(call)**. Saving uses the existing correction use case with a fixed reason.
- The movement **keeps its original date** unless the user changes the date on purpose. The original version stays stored.
- An edited movement shows an **"Editado"** badge with the date it was last modified. Both facts already exist: the replacement points to the operation it replaces, and records when it was made.
- **Anular** asks for confirmation and records a reversal with a fixed reason. For dollar movements the confirmation warns that it cannot be re-entered with its earlier date, and suggests "Editar".

### 5.4 Quick-entry panel

Three tabs:

| Tab | Fields |
|---|---|
| Gasto | paid with, category, amount |
| Ingreso | received in, category, amount |
| Mover | from, to, amount |

All have a date (defaulting to now) and an optional note. Categories are picked from round icons. The amount can be typed or entered with the on-screen keypad. The server requires a description, so an empty note is filled with the category name, or "Movimiento entre cuentas" for Mover.

The amount is always in the chosen account's currency: record what actually left or entered that account. A price in dollars paid with pesos is recorded as the pesos paid **(call)**.

**Mover between currencies** (buying or selling dollars) adds "Valor del cambio": the rate the bank, wallet or broker actually gave, since it differs between services. The panel shows the resulting amount received, which can be corrected by hand.

### 5.5 Dollars without a quote

The engine values every foreign-currency expense and income in pesos. The user is never asked for that value; the server supplies it as a per-operation rate override, with a fixed reason **(call)**:

- **Expense:** the cost of the dollars being spent, so it produces no exchange gain or loss beyond rounding.
- **Income:** the rate of the user's latest exchange involving that currency, otherwise the cost of the latest dollars held. If there is neither, the panel asks "Valor del cambio" that one time.

Spending more dollars than the account holds, or dating a dollar expense before later dollar movements, is refused by the engine; the panel says so in plain words.

### 5.6 Navigation and visual direction

The product owner gave a reference (a banking dashboard) and asked for a UI like it, with basic colors for now.

- Top bar replaces the sidebar: brand on the left, icon buttons in the middle (the active one dark), user on the right. Sections: **Inicio**, **Movimientos** (today's journal), **Reportes**, **Ajustes**. Accounts and categories, exchange rates, declared balances, audit, import/export and settings are reached from Ajustes. Those screens keep their current look in part 1.
- Soft light background, white cards with large rounded corners, dark pill buttons. Neutral colors: no gradients or brand palette yet; color only tells categories apart and marks income.
- Three columns: (1) available money with one card per account, a donut of spending by category with percentage chips, and income and spending tiles with a small trend line; (2) the movements list with a round icon per category; (3) the quick-entry panel.

Not taken from the reference: the premium banner, search, notifications, card brands and numbers, and transfers to people.

### 5.7 Rearranging the home

The user can arrange the home's sections as they like, by drag and drop. The product owner approved the design on the condition of this feature.

- Movable sections: available money (with the account cards), spending by category, income and spending tiles, movements, quick entry.
- A section is dragged by a handle in its header, within a column or to another one. The three columns keep their widths, and an empty column still accepts a section **(call)**.
- It also works with the keyboard.
- "Restablecer" brings back the default arrangement **(call)**.
- The arrangement is remembered in the browser, per user, not on the server: no database change, but another computer or browser starts with the default **(call)**.
- On a narrow window the columns stack in order and rearranging still works.

## 6. Known limits after part 1

- A credit card cannot pay an expense: only asset accounts can.
- The net worth report still needs exchange rates to total dollars.

## 7. Left to the builder

Component breakdown, spacing and typography within 5.6, names of use cases and procedures, loading, empty and error states.
