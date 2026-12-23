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

## Electron runs

- First run (2026-12-23, over `cbd8c8e`): 24 host tests passed, 9 failed; the QA gates of the
  restaurant, of fast food and of the read-only program had findings. All are answered in the code
  or the tests, `npm run verify` is green, **the run after the fixes has not taken place yet**.
- Not proven yet: the 9 tests (A10 and S19 among them), the QA gates, the printed papers, the
  kitchen's window beside the till, a full year's volume, Windows, a real printer.
