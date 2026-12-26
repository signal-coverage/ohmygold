# Each currency on its own: removing valuation

Items marked **(call)** were decided by the designer, not by the product owner. Check those first.

This is part 2 of three. Part 1 (categories) is merged. Part 3 adds banks and wallets.

## 1. Intent

There is no main currency. The app tracks money in several currencies and never turns one into another on its own. Today every posting also carries a value in the book's functional currency, which needs exchange rates, FIFO cost lots, realized gains and a rounding account. All of that goes.

## 2. Goals, non-goals, anti-goals

Goals:

- A movement records only the amounts the user typed, each in its own currency.
- A conversion is allowed between any two different currencies, including two that are not the peso.
- A movement that would leave a balance below zero asks for confirmation and then saves.
- Reports show one set of figures per currency.
- Valuation is gone from the engine and from the database schema.

Non-goals: banks and wallets (part 3); credit cards; a converted "total of everything"; fetching rates.

Anti-goals: keeping old books or old Excel files working (the project is in development and the product owner said not to); hiding valuation in the screens while the engine still computes it.

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. Delete cost lots, rates and functional amounts; check balances directly (chosen)** | Smallest model that matches the intent. Large change. |
| B. Keep FIFO lots for quantities only | Keeps the rules that block spending what is not there, but a lot cannot go below zero, so "confirm and save anyway" cannot work. |
| C. Keep the engine and hide valuation in the screens | Much less work, but contradicts removing it from the engine and the schema, and rates would still be required. |

The product owner approved A.

## 4. Behaviour

### 4.1 Money

- A posting has an account, a currency and an amount. Nothing else about value.
- The postings of an entry add up to zero **in each currency separately**. There is no rounding residue.
- A conversion still passes through the exchange clearing account, once per currency, so both currencies balance on their own.
- The system accounts for realized exchange gain, exchange loss and rounding are removed. The exchange clearing and unreconciled difference accounts stay.
- The rate of a conversion is not stored. Where a screen shows it, it is worked out from the two amounts. **(call)**

### 4.2 Entering movements

- **Expense, income, transfer:** account, amount, category, date, note. No rate field in any of them.
- **Conversion:** account and amount given, destination account and amount received, category, date, note. The screen shows the resulting rate (for example "1 USD = 1.250 ARS") as information. **(call)**
- **Opening balance and adjustment:** account and amount. No cost.
- **New book:** only a name. No functional currency, rate source or maximum rate age.
- The wallet a new user finds keeps its three starter accounts until part 3.
- Wherever currencies are listed, and where the functional currency ordered or preselected them, FIAT currencies come first and crypto currencies after. Inside each group, the most used comes first.
- "Most used" is the number of movements in the book in that currency; a tie, or no movements yet, goes by code. **(call)**

### 4.3 A balance below zero

- Applies to own accounts that hold money (assets). Liability accounts never ask.
- It triggers when the action would leave the account's balance below zero and lower than it was. That balance is the one the screens show, the movements dated up to now; for a movement dated in the future, it is the balance as of its date. **(call)** The actions are: expense, transfer, conversion, downward adjustment, annulment, correction. A correction counts once, by its net effect. **(call)**
- A movement dated in the past that dips below zero only between two dates, with a current balance that is fine, does not ask. **(call)**
- The server decides. It refuses with the account, its current balance and the resulting balance, and saves nothing. The screen shows them in a dialog ("Saldo actual", "Saldo resultante") with "Cancelar" and "Registrar igual"; confirming sends the same request again, marked as confirmed. The mark is not part of what the operation records. **(call)**
- When a correction touches two accounts that would both go below zero, the dialog lists both. **(call)**
- An Excel import does not ask. Its preview lists the accounts that would end below zero. **(call)**

### 4.4 Rules that go with the lots

Today lots also forbid some things. After this change:

- Annulling an income that was already spent is allowed, with the confirmation above.
- A movement may be dated before later movements of the same account.
- An account is closed only when its balance is exactly zero.
- Locked periods, balance assertions and reconciliations work as before, per currency.

### 4.5 What counts as money in and out

- Only incomes and expenses are money in and money out. A conversion, a transfer, an opening balance and an adjustment are not.
- A conversion still changes what is held in two currencies, so the cash flow report shows it apart. Per currency, its columns are: Saldo inicial, Entradas, Salidas, Neto (Entradas − Salidas), Conversiones (signed), Ajustes y saldos iniciales (signed), Saldo final. Saldo inicial + Neto + Conversiones + Ajustes y saldos iniciales = Saldo final.
- An annulled movement cancels itself out in the column it was counted in.
- The three places that add up income and spending agree on adjustments: they are never inside the income or expense totals. Ingresos y gastos shows the unreconciled difference on its own line, outside the totals; Inicio leaves it out, as today. **(call)**
- A bank's or broker's spread is part of the conversion rate and is not recorded apart. A commission charged separately is entered as an ordinary expense.

### 4.6 Screens

| Screen | Change |
|---|---|
| Inicio | No rate fields. Balances, spent and earned stay per currency. Convertir offers every other currency. Shows the confirmation dialog. |
| Movimientos | A conversion shows both amounts. Edit and annul show the confirmation dialog. |
| New operation form | No rate override, no cost. Shows the confirmation dialog. |
| Patrimonio | Balances by account, grouped by currency, with a total per currency. |
| Ingresos y gastos | By category, one block per currency. The unreconciled difference apart (4.5). |
| Flujo de fondos | One block per currency, monthly and total, with the columns of 4.5. |
| Account statement | No functional columns. |
| Bridge report | Removed, with its route and links. |
| Cotizaciones | Removed, with its route, links and the first-steps item. |
| Settings and preferences | No display currency, rate source or rate age. A page left empty is removed. **(call)** |
| Excel import and export | No rates sheet, no functional column, no functional currency in the book's data. |

## 5. Data

- The exchange rate table, the cost lot tables and every column that holds a functional amount, a rate or a unit cost are dropped, with their constraints, triggers and grants. The database still enforces that entries balance, now per currency.
- Commands lose the rate overrides, the opening cost, the executed functional value and the wallet's rate.
- The Excel workbook format and the posting rule version both go up one. An older file is refused with a message that says it comes from an earlier version.
- Books created before this change are not supported and may fail to open. The user creates a new book. Creating one and switching books must stay reachable when an old one fails. **(call)**
- The migration drops data. It is never run against a shared or development database without asking the owner first, and no database is reset or dropped.

## 6. Constraints

- Every change is test-driven; unit, UI and database tests, type check, lint and build pass at the end.
- Use the existing component library (HeroUI) for the dialog.
- Screen text is in Spanish; code and documents are in English.

## 7. Left to the builder

The order of the work, the split into tasks, names of new codes and functions, the shape of the report responses, and how the old migrations' SQL functions are replaced. The product owner prefers to review page by page once the engine is in place.
