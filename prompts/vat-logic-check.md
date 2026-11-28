# Prompt: VAT & tax logic check for BizDoc

Copy everything below the line into a new session opened in this repository.

---

Act as a senior engineer and a careful accountant reviewing the VAT, discount and
totals logic of BizDoc (PI & PO Maker), a browser-only invoicing app for Nepal.
Your job is to find every way a document could show or charge the wrong amount.
**Check, don't assume:** run code, compute by hand, and compare. Do not change any
code until you have reported what you found and I have agreed to the fixes.

## The system you are checking

- One calculation engine: `src/app/05b-vat-and-totals.js`. Everything money-related
  must go through it: `priceLine`, `makeLine`, `computeDocTotals`,
  `docSummaryRows`, `categoryTaxFor`, `productTaxFor`, `toCategoryVat`, `round2`,
  `money`.
- Callers: the document builder (`src/app/21-document-builder.js`), the
  preview/PDF/print (`src/app/23-preview-paginated-a4-book.js` — PDF, PNG,
  print and WhatsApp are captured from this one layout), the customer report
  (`13`), CSV export (`16`), the dashboard's monthly totals (`11`), the
  "update this rate in existing documents" flow (`20`), and the share message
  (`24`).
- Data migration of product VAT into categories: `normalizeDB` in
  `src/app/01-storage.js`.
- Existing tests: `tests/calc.test.js` (run `node --test tests/calc.test.js`).
  Rebuild with `node build.js`; `node build.js --check` must pass.

## The rules the code must follow

1. **VAT belongs to the category**, not the product: a tax rate (0–100%) and
   "prices include VAT". A sub-category inherits from its parent unless it sets
   its own; the top level falls back to the business tax rate in Settings. No
   rate is hard-coded.
2. **Unit rate** = entered price ÷ (1 + rate/100) when the category's prices
   include VAT; otherwise the entered price.
3. **Discounted rate** = unit rate − unit rate × discount% ÷ 100, or a rate typed
   by hand (then the discount is ignored). A discount is applied once only.
4. **Line total** = discounted rate × quantity. Every line figure is
   VAT-exclusive. No VAT appears on a line.
5. **VAT is calculated on the document**, grouped by tax rate:
   VAT per rate = taxable total at that rate × rate ÷ 100.
6. **Grand total** = subtotal + total VAT + charges (delivery, freight,
   insurance, legal/consular, inspection/cert., other). Charges are not taxed.
7. **No double VAT:** a price of 113 at 13% with "includes VAT" gives a unit rate
   of 100, VAT 13, total 113 — never 113 + 14.69.
8. **Rounding:** keep full precision inside; round half-up to 2 decimals only on
   shown figures. The grand total is built from the shown (rounded) subtotal,
   VAT and charges, so the printed summary always adds up.
9. **"Separate VAT/Tax"** only changes the summary layout (VAT as its own lines
   vs "total incl. VAT" with the VAT stated). It never changes a unit rate, a
   line total, VAT or the grand total.
10. **Snapshots:** each line stores the tax rate and "includes VAT" in force when
    it was added. Editing a category later must not change any saved document.
11. **Old documents** (no `calcVersion`) keep the calculation they were issued
    with, exactly. They change only through the explicit "Switch to category
    VAT…" action, which previews old vs new totals and applies only on Save.
    Converting a document always creates a new document using category VAT; the
    source is untouched.
12. **Migration:** when a category's products agreed on their old VAT settings,
    the category takes them; when they disagreed, nothing is overwritten and each
    product keeps a flagged `taxOverride`, resolvable in the category's VAT screen.

## What to check

**A. Trace the data flow.** Category → product → line snapshot → line total →
VAT groups → grand total → preview/PDF. List every place a money figure is
computed or displayed. Flag anything that calculates outside the engine, reads
a stale or rounded value as an input, or displays a figure that differs from the
one used in the total.

**B. Prove the arithmetic.** For each scenario, work the expected figures out by
hand first, then run them through the real engine and compare to the paisa:
- 113 incl. 13% → unit 100, VAT 13, total 113.
- 100 incl. 13%, 50% off, qty 2 → unit 88.495575…, discounted 44.247787…,
  line 88.495575…, VAT 11.50, total 100.00.
- 100 excl. 13%, 50% off, qty 2 → unit 100, discounted 50, VAT 13, total 113.
- 62.83, 50% off → discounted 31.415 inside, shown 31.42; × 350 = 10,995.25
  (not 31.42 × 350).
- Three categories (13% excl., 0%, 13% incl.) on one document → correct groups,
  per-rate VAT, and a summary that adds up.
- Subtotal 8,32,522 at 13% → VAT 1,08,227.86, total 9,40,749.86.
- Charges added: VAT unchanged, total includes them.

**C. Hunt for edge cases.** Try each and report what happens:
- 0% categories, 100% discounts, 0 or negative quantities, a price of 0.
- Tax rates with decimals (12.5%), rates outside 0–100, blank rates.
- Very large amounts (crore and above) and many small lines whose rounding
  could drift: does the printed summary still add up exactly?
- Paisa rounding at .xx5 (1.005, 2.675, 31.415), including in the
  "amount in words" line.
- A rate typed by hand, then "use rate card" again; switching customers with
  different discounts; "Update rates" after a discount change.
- A product moved to another category after it was added to a draft.
- Renaming a category: do its VAT settings move with it?
- A product with a migrated `taxOverride`: is it used, shown and resolvable?
- Delivery notes (no prices), quotations (no freight etc.) and conversions
  QT → PI → INV → DN.
- An old document: is it byte-for-byte unchanged after opening, previewing,
  editing and saving without switching? After switching, are the new figures
  right?
- Restoring a backup made before category VAT: does migration run once, and
  only once?

**D. Check consistency across outputs.** For one mixed-rate document, confirm
the builder, the preview, the PDF capture, the CSV export, the customer report
and the dashboard's "this month" all show the same subtotal, VAT and total.

**E. Check the tests.** Say which rules above `tests/calc.test.js` does not
cover, and write the missing tests (tests only — no app code changes yet). Run
the whole suite and report the result.

## How to report

1. **Verdict:** correct / correct with issues / incorrect.
2. **Issues table:** severity (Critical, High, Medium, Low), the rule broken,
   file and line, a reproducible example with expected vs actual figures, and
   the fix you recommend.
3. **Arithmetic results:** each scenario in B with expected, actual and
   pass/fail.
4. **Edge cases:** each item in C with what happened.
5. **Test coverage:** gaps found, tests added, and the test run output.
6. **Not verified:** anything you could not check, and why.

Never claim something passed unless you ran it. Never round a figure in your
working that the app does not round.
