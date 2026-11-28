# UI/UX review — 28 Nov 2026

Tested on a 375×812 phone screen in light mode, against the local build. The test
data was 1 business, 1 customer, 1 product and 1 tax invoice. Method:
[ui-ux-review-prompt.md](ui-ux-review-prompt.md).

Severity: **Blocker** loses data or traps the user · **Major** confuses or slows
common work · **Minor** noticeable friction · **Polish** looks/wording.

## Navigation and Back

| # | Where | Problem | Fix | Severity |
|---|---|---|---|---|
| N1 | Document builder | Adding a product, then pressing Back, **throws the whole new document away without asking**. The "unsaved changes" check only notices typing, not taps such as "+ Add" or removing an item (`20-modals.js`, `bg._dirty` is set only on `input` events). | Mark the builder as changed whenever its data changes (add/remove item, pick customer, toggles). Ask before discarding. | Blocker |
| N2 | Products → category → sub-category | Back skips the category levels and jumps to whatever tab you were on before. Refresh loses your place. Opening a category only changes `prodView.path` in memory, never the address. | Put the category path in the address (`#/products/Electrical/Switches`), so each level is a Back step. | Major |
| N3 | Settings | The bottom-bar Settings tab opens a page, but the address and browser tab title stay on the previous tab ("Documents"). After a refresh, Settings is gone. | Make Settings a real route (`#/settings`) like the other tabs, or stop showing it as a tab. | Major |
| N4 | Tabs | Back walks through every tab you visited (Products → Customers → Documents …), which feels random on a phone. | Back from any tab → Dashboard; from Dashboard → leave app. | Minor |
| N5 | Document builder footer | Two different "Back" buttons: the top one closes the page, the bottom one goes to the previous step. | Rename the step button "Previous" (or show it as ‹ only); keep "Back" for leaving. | Minor |

## Forms

| # | Where | Problem | Fix | Severity |
|---|---|---|---|---|
| F1 | New product | Description is the required, main field but comes third, after Part Number and Unit. | Order: Description, Category, Unit, Price, then the rest. | Major |
| F2 | New product | Category takes 4 full-width fields (Category, Sub Category 1/2/3). | One category picker showing the path *PVC › Pipes › 1in*, with "add level". | Major |
| F3 | New product | "Unit" and "Rate basis" both ask for pcs. | Rate basis follows Unit; show a separate rate basis only behind "Priced per a different unit". | Minor |
| F4 | New product, builder | Pricing, Packing and Shipping sit in boxes inside the page, so padding is doubled and fields are narrower. | Use plain section headings, not nested boxes. | Minor |
| F5 | Builder → Party | Customer has both a search box and a "-- select --" dropdown for the same choice. | One searchable picker, with "+ New customer" inside it. | Major |
| F6 | Builder → Party | Shipping details (freight, gross weight, packages) come on step 1, before there are any items. "Est. Gross Weight (auto)" is an empty, editable box that should fill in by itself. | Move shipping to Details. Show gross weight as a computed value, with an "override" link. | Minor |
| F7 | Builder → Party | Ship Date is free text ("to be discussed") and not a date. | Keep the free text, but rename it "Ship by" with examples, or offer a date with "To be discussed" as an option. | Polish |
| F8 | Builder → Items | The line item boxes (pcs / 1 / 250) have no labels: which one is the quantity and which is the rate? | Add small labels: Unit · Qty · Rate. | Major |
| F9 | Builder → Items | "Default qty" box and a quantity box on every product row do the same job. | Keep only the per-row quantity. | Minor |
| F10 | Builder → Items | "Update rates to current discount" shows even with no items or no discount. | Show it only when a customer discount applies and items exist. | Polish |
| F11 | Builder → Charges | Five empty charge boxes always show (Delivery, Freight, Insurance, Legal/Consular, Inspection). "Freight" also appears on Party, meaning the shipping method there. | Show charges that have a value, plus "+ Add charge". Rename the Party field "Ship by (land/air/sea)". | Minor |
| F12 | Builder → Charges | The two checkbox help texts are long, 2-line explanations. | Shorten to one line; put detail behind an (i). | Polish |
| F13 | Products list | Each product row has an unlabelled number box. It's an inline rate editor, and the rate is also shown just above it. | Remove it from the list. Edit the rate in the product page, or show it labelled "Rate" on tap. | Minor |

## Buttons and actions

| # | Where | Problem | Fix | Severity |
|---|---|---|---|---|
| B1 | Customers, Products, Documents, Dashboard "Recent" | Every row has a second line of 3–5 icon buttons (view, report, share, edit, copy, delete). This doubles row height, so about 4 rows fit on a phone. Delete (red) sits next to Edit. | Tap the row to open it. One ⋯ menu for Share, Copy, Report and Delete, with Delete last and confirmed. | Major |
| B2 | Documents | Quick buttons "+ PI / + PO / + QT" use abbreviations. There's no way to start a Tax invoice or Delivery note here, though Dashboard has all 5. Products and Customers have a round + button; Documents doesn't. | One "+ New document" button (or the round +) that offers all 5 types by full name. | Major |
| B3 | Products → Categories | "+ Add category", "Move products here", "Default VAT" wrap onto 2 lines, then "Select products to move" takes another line. | One line: "+ Add category" plus ⋯ (Move products, VAT, Select). | Minor |
| B4 | Settings | One "Save changes" button for everything, but Appearance changes apply immediately. "Business identity" looks selected (highlighted) on a phone list. | Save inside each section page. Settings that apply instantly need no Save. Drop the highlight on phone. | Minor |
| B5 | Builder → Items | The "×" to remove a line item is small and far from the item name. | A 44px "Remove" icon button aligned with the item. | Polish |

## Logic and data

| # | Where | Problem | Fix | Severity |
|---|---|---|---|---|
| L1 | Documents, Dashboard | Number shows the type twice: "INV #INV-2026-0001". | Show "INV-2026-0001" only, or drop the type chip when the number already has it. | Minor |
| L2 | Builder → Party | New proforma got number "20260001", while the invoice is "INV-2026-0001". The number formats look inconsistent between types. | Check the numbering defaults. Give every type the same pattern, e.g. `PI-2026-0001`. | Minor (verify) |
| L3 | Builder → Items | You can move to Items/Charges with no customer chosen. That's fine, but nothing marks the Party step as incomplete. | Show a dot on the Party step until a customer is picked. | Polish |

## Wording and look

| # | Where | Problem | Fix | Severity |
|---|---|---|---|---|
| W1 | Dashboard stats, "UNCATEGORIZED", "ITEM 1", "VAT RATE", Settings group headings | ALL CAPS labels. | Sentence case. | Polish |
| W2 | Lists | Dates show as 2026-11-28. | Show "28 Nov 2026" in lists (keep ISO in exports). | Polish |

## Top 10, in order

1. **N1:** ask before discarding a new or edited document (data loss).
2. **N2:** Back steps through category levels.
3. **B1:** replace the row of icon buttons with tap-to-open plus a ⋯ menu.
4. **F5:** one customer picker.
5. **F8:** label Unit / Qty / Rate on line items.
6. **B2:** one "+ New document" with all 5 types.
7. **N3:** Settings as a real route.
8. **F1 + F2:** product form order and a single category picker.
9. **F4 + F6 + F11:** remove nested boxes, move shipping to Details, show only used charges.
10. **L1 + L2:** document number display and numbering consistency.

## Not tested

- Large data (10+ customers, 30+ products, deep categories) and a second business.
- Dark mode, large text size, and desktop layout.
- Preview, PDF, share and dynamic QR output; Reports page; backup/restore.
- Screen reader and keyboard-only use.
