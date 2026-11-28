# UI/UX logic review — prompt

Paste everything below the line into Claude Code (or another AI reviewer) from the
project folder. It reviews the app as a user would use it, not the code style.

---

You are reviewing the UI and UX logic of **PI & PO Maker** (BizDoc), an offline-first
invoicing app for small businesses in Nepal. The owner is often on a phone, often
not technical, and uses it to raise quotations, proforma invoices, purchase orders,
tax invoices and delivery notes for their customers.

Source: `src/app/*.js` (built in the order in `src/app/_order.json`), styles in
`src/styles.css`. Build with `node build.js`, serve the folder, and open
`/app/`. Test at **375×812 (phone)** first, then desktop. Use real-looking data:
at least 2 businesses, 10 customers, 30 products in nested categories, and one of
each document type.

Do not change code. Produce a report.

## What to check

Walk through each flow end to end, tapping like a user would, and check:

### 1. Navigation and the Back button
- Every screen you can reach has a way back, and the phone/browser Back button
  goes back **one level** (product → sub-category → category → tab → Dashboard →
  leave app). It never jumps to an unrelated tab and never leaves the app early.
- Refreshing the page keeps you where you were.
- Closing a page or popup with typed but unsaved changes asks first; closing one
  with no changes does not ask.
- After saving, you land somewhere that makes sense (the thing you saved is
  visible, scroll position kept).

### 2. Forms
- Fields are in the order a person fills them in (the required/main field first,
  e.g. Description before Part Number).
- Required fields are marked, and errors say which field and how to fix it, next
  to the field, without wiping what was typed.
- Inputs are sized to what they hold (a quantity box is not full width; an
  address is). The right keyboard opens on phones (numbers, phone, email).
- No field asks for something the app already knows or can work out (e.g. the
  same unit asked twice, or a value that should default from the category).
- Related fields sit together; optional/advanced fields are tucked away, not in
  the way of the common case.
- Defaults are sensible; a new document is dated today in local time.

### 3. Buttons and actions
- Each screen has one obvious main action. Destructive actions (delete) are
  separated from safe ones and always confirm.
- Labels say what happens ("Save product", not "Submit"); the same action keeps
  the same name everywhere, and the success message uses that word.
- Tap targets are at least 44×44 px with at least 8 px between them.
- Rows in a list do not carry a whole row of icon buttons the user rarely needs;
  check how much vertical space each list item uses.
- Icon-only buttons have a label for screen readers and a clear meaning.
- Buttons show a busy state during slow work (PDF, share, backup) and can't be
  pressed twice.

### 4. Spacing and layout
- Spacing follows a scale (4 / 8 / 12 / 16 / 24 px); list any one-off values.
- No double padding (a card inside a page inside a panel, each adding its own).
- No empty gaps between sections, no wasted space above the first field, and the
  save button is reachable without long scrolling.
- Nothing is wider than the phone screen; no horizontal scrolling.
- Dark mode and the large text size don't break any layout.

### 5. Logic and data
- Numbers add up: line totals, discounts, VAT, grand total, amount in words,
  dynamic QR amount — all agree on screen, in the preview and in the PDF.
- Switching business switches everything (customers, products, numbering, logo,
  bank/QR).
- Empty states explain what to do and offer the action.
- Deleting something used elsewhere (a customer with documents, a category with
  products) is handled clearly.
- Search, filters and selections behave predictably and reset when they should.

### 6. Feedback and wording
- Every action gives visible feedback (toast, change on screen).
- Text is plain and short; no jargon, no internal names, no ALL CAPS shouting.
- Messages say what happened and what to do next.

## Report format

Group findings by screen. For each finding give:

- **Where:** screen and element (and `file:line` if you found it)
- **Problem:** what a user experiences
- **Why it matters:** who it hurts and how often
- **Fix:** a concrete change
- **Severity:** Blocker / Major / Minor / Polish

End with the top 10 fixes in order, and a list of what you could not test.
