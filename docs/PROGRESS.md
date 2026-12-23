# Progress

Kept until 1.0.0. The contract is `program-docs/engines/engine-restaurant-doc.md`.

| Slice | Content                                                                            | State |
| ----- | ---------------------------------------------------------------------------------- | ----- |
| 1     | Kind of business, settings, reasons, audit, business day, staff, undo              | done  |
| 2     | Menu: products, portions, options, menus, notes, stations; halls and tables        | done  |
| 3     | Orders: lines, sending, holding, voiding, moving, merging; kitchen slip and screen | done  |
| 4     | Till and payment: splits, tips, credit, refund, invoice, quick sale                | done  |
| 5     | Delivery, couriers, reservations                                                   | done  |
| 6     | Stock (a sale may take it below zero), recipes, costs, promotions, stamps          | done  |
| 7     | Gün sonu, Bugün, reports, imports, backup, tours, sample                           | done  |
| 8     | Host acceptance, QA, volume: written; the Electron runs are waited for             | now   |

## The first Electron run (2026-12-23, over `cbd8c8e`): 24 passed, 9 failed

To be settled before 1.0.0, each at its real cause:

- `backup` S13: "Rezervasyonlar" is not in the menu of the other computer after the restore.
- `budgets` A10: the e-Fatura switch's track takes the click (`check()` never lands).
- `imports` (.csv, .xlsx): the kinds come in the new order (groups, products, materials, recipes,
  tables, staff, customers); the test holds the old one.
- `layout` 1280: "Bahçe 10" is cut on the plan; 1920: four empty elements of an order's line are
  reported as cut.
- `scenarios` S05: the new address's dialog has no field found by `/^Adres(?! )/`.
- `scenarios` quick presses: a success message lies over "Ödeme al" and takes its clicks.
- `shell`: "“Boy” için en az 1 seçim" is not said when the choice is missing.
- The papers' collector sends `billing.invoice.issue` without `invoice` and `version`.

The commits after `cbd8c8e` have passed the tests of the files they touch, not yet `npm run verify`.
