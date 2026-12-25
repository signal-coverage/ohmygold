# Categories as labels on movements

Items marked **(call)** were decided by the designer, not by the product owner. Check those first.

This is part 1 of three. Part 2 removes currency valuation; part 3 adds banks and wallets and splits the quick-entry tabs.

## 1. Intent

The user wants to manage their own categories: add, edit and delete them, for every kind of movement, including transfers and conversions. Today a category is an accounting account, so it cannot be renamed or deleted, and transfers and conversions cannot have one.

## 2. Goals, non-goals, anti-goals

Goals:

- One category list per type: expense, income, transfer, conversion.
- Create, rename and delete categories.
- Every movement has exactly one category of its type.
- A movement's category can be changed without annulling and re-entering it.
- A new book starts empty.
- Fees no longer exist.

Non-goals: default categories; changing the category of many movements at once (later); budgets; sub-categories.

Anti-goals: keeping old data or old Excel files working (the project is in development and the product owner said not to).

## 3. Approaches considered

| What a category is | Trade-off |
|---|---|
| **A. A label on the movement (chosen)** | One mechanism for the four types; changing it moves no money. More to change now, including reports and Excel. |
| B. Keep expense and income as accounts, labels only for transfer and conversion | Less work, but two mechanisms; changing an expense's category annuls and re-creates it. |

The product owner chose A.

## 4. Behaviour

### 4.1 The lists

- A new book has no categories and no movements, including the wallet created for a new user. The four lists start empty.
- A movement needs a category. When the list of its type is empty, the quick-entry panel says so and offers "+ Nueva". **(call)**
- A name is unique within its list, ignoring case and extra spaces. **(call)**
- A category has a name, an icon and a colour, picked from the ones the app already has. Renaming does not change its look. **(call)**

The accounts a new wallet starts with today are removed in part 3, together with a way to create accounts from the home. **(call)**

### 4.2 Deleting

- A category used by at least one live movement cannot be deleted. The message says how many movements use it and links to them.
- Otherwise it disappears from every list. Annulled movements and replaced versions that used it still show its name in the history.

### 4.3 Changing a movement's category

- From the home ("Editar") and from the Movimientos screen. **(call)**
- When only the category changes, the movement is not annulled or re-created and gets no "Editado" badge. The change is recorded in the audit log. **(call)**
- When other things change too, the edit works as today and carries the chosen category.
- A movement in a locked period cannot change category. Renaming a category is always allowed. **(call)**

### 4.4 Where categories show

- Managed in a "Categorías" screen under Ajustes, one tab per type. The quick-entry panel has a "+ Nueva" shortcut. **(call)**
- The quick-entry panel shows the list of the chosen kind of movement. Until part 3, "Mover" shows the transfer or conversion list according to the two accounts chosen.
- A movement's title is its note, or else its category's current name.
- Spending by category and the income and expense report group by category. Transfers and conversions are not spending or income.

### 4.5 No fees

- A transfer or a conversion has no fee: not in any form, the correction dialog, the API or Excel.
- A charge from a bank or wallet is recorded as its own expense.

### 4.6 One category per movement

A movement cannot be split across categories, and income cannot carry deductions. Only the API and Excel could create these. **(call)**

### 4.7 Excel

The workbook lists categories with their type, and each movement names its category. Files exported before this change do not import.

## 5. Constraints

- Operations stay append-only. The category of a movement is stored beside it, not in it.
- Apart from removing fees, how amounts are recorded does not change with this work.
- UI copy is Spanish; HeroUI components; strict TDD.

## 6. Left to the builder

Table and account design, how expense and income entries balance without category accounts, what the migration does with existing development data, procedure names and component layout.
