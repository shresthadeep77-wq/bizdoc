// ==================== VAT, DISCOUNTS & TOTALS — THE ONE CALCULATION ENGINE ====================
// Every money figure on a document comes from here: the builder, the preview,
// the PDF/PNG/print (which are captured from the preview), the customer report
// and the CSV export all read what these functions write. Nothing else
// calculates VAT, discounts or totals.
//
// The model (documents with calcVersion 2):
//
//   Category  ──►  tax rate %  +  "prices include VAT"            (inherited down the tree)
//   Product   ──►  entered price (what the user typed as its price)
//   Line      ──►  unit rate        = entered ÷ (1 + rate/100) if the price includes VAT, else entered
//                  discounted rate  = unit rate − unit rate × discount% / 100   (or a rate typed by hand)
//                  line total       = discounted rate × qty                     (all VAT-exclusive)
//   Document  ──►  taxable per rate = Σ line totals at that rate
//                  VAT per rate     = taxable × rate / 100
//                  grand total      = subtotal + VAT + charges
//
// VAT is worked out once, on the document, from VAT-exclusive amounts. A price
// that already includes VAT has that VAT taken out first, so it is never
// charged twice. Unrounded values are kept internally; rounding to paisa
// happens only on the figures that are shown.
//
// Documents saved before this engine (no calcVersion) keep the calculation they
// were issued with — see legacyDocTotals — so an old invoice never changes.

const CALC_VERSION = 2;

// Round to 2 decimals the way a person would (1.005 → 1.01). Going through the
// exponent string avoids binary float artefacts such as 1.005 * 100 = 100.4999…
//
// Numbers JavaScript writes in exponent form need care: "1.4e-14" + "e2" is
// not a number, and that turned float noise such as 100.00000000000001 − 100
// into NaN. Anything under a millionth is noise, not money, so it is 0; huge
// values (1e21 and up) are past paisa precision anyway and pass through.
const round2 = (x) => {
  const n = Number(x);
  if (!isFinite(n)) return 0;
  const a = Math.abs(n);
  if (a < 1e-6) return 0;
  if (String(a).includes("e")) return n;
  return (n < 0 ? -1 : 1) * Number(Math.round(Number(a + "e2")) + "e-2");
};

// Money for display: rounded half-up here, explicitly, rather than trusting
// each locale formatter to round a binary float (31.415 is 31.41499… inside).
const money = (x) => fmt(round2(x));

const validTaxRate = (v) => {
  const n = Number(v);
  return v !== "" && v !== null && v !== undefined && isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

// The business-wide default, used where no category level sets its own.
const businessTaxDefault = (biz) => ({
  rate: validTaxRate(biz && biz.taxRate) ?? 0,
  includesVat: false,
  source: "business",
});

// VAT settings that apply at a category path. A level inherits from its parent
// unless it sets its own; the root ("" key) can override the business default.
const categoryTaxFor = (biz, path) => {
  if (biz && biz.vatRegistered === false) return { rate: 0, includesVat: false, source: "novat" };
  const map = (biz && biz.categoryTax) || {};
  const p = (path || []).map(s => String(s || "").trim()).filter(Boolean);
  for (let i = p.length; i >= 0; i--) {
    const key = p.slice(0, i).join(" › ");
    const e = map[key];
    if (e && validTaxRate(e.rate) !== null) {
      return { rate: validTaxRate(e.rate), includesVat: !!e.includesVat, source: key || "root", key };
    }
  }
  return businessTaxDefault(biz);
};

// A product's VAT: its category's — except products whose own old settings
// disagreed with the rest of their category when VAT moved to categories. Those
// keep their previous treatment (taxOverride) until someone resolves it.
const productTaxFor = (biz, product) => {
  // Whether the price was typed including VAT belongs to the product. Older
  // data (before the product carried it) still reads it from the category.
  const own = product && product.priceIncludesVat !== undefined ? !!product.priceIncludesVat : null;
  if (biz && biz.vatRegistered === false) return { rate: 0, includesVat: false, source: "novat" };
  const o = product && product.taxOverride;
  if (o && validTaxRate(o.rate) !== null) return { rate: validTaxRate(o.rate), includesVat: own ?? !!o.includesVat, source: "product" };
  const t = categoryTaxFor(biz, productPath(product || {}));
  return own === null ? t : { ...t, includesVat: own };
};

// One-time move of a business onto the current VAT model (runs at start-up,
// saves nothing that a document depends on — documents keep their own rates):
// - "Default VAT (All categories)" and Settings' rate were two settings that
//   could disagree; the one documents actually used becomes the single
//   standard rate.
// - "prices include VAT" moves from categories onto each product, keeping
//   what each product effectively had.
const VAT_MODEL = 3;
const migrateVatModel = (biz) => {
  if (!biz || biz.vatModel >= VAT_MODEL) return false;
  const map = biz.categoryTax && typeof biz.categoryTax === "object" ? biz.categoryTax : {};
  (typeof db !== "undefined" ? db.products : []).filter(p => p.businessId === biz.id).forEach(p => {
    if (p.priceIncludesVat === undefined) {
      const o = p.taxOverride;
      p.priceIncludesVat = o && validTaxRate(o.rate) !== null ? !!o.includesVat : !!categoryTaxFor({ ...biz, vatRegistered: true }, productPath(p)).includesVat;
    }
  });
  const root = map[""];
  if (root && validTaxRate(root.rate) !== null) biz.taxRate = validTaxRate(root.rate);
  delete map[""];
  Object.keys(map).forEach(k => { if (map[k]) map[k] = { rate: map[k].rate }; });
  (typeof db !== "undefined" ? db.products : []).filter(p => p.businessId === biz.id && p.taxOverride).forEach(p => { p.taxOverride = { rate: p.taxOverride.rate }; });
  biz.vatModel = VAT_MODEL;
  return true;
};

// Fill in a line's derived figures from its snapshot. Pure arithmetic on what
// the line itself stores — it never looks up the product or category again,
// which is what keeps a saved document fixed when a category changes later.
const priceLine = (li) => {
  const entered = Number(li.enteredPrice) || 0;
  // A damaged rate (hand-edited data) must not quietly become 0% VAT: take the
  // line's category rate as it is now, and mark the line so it can be seen.
  let rate = validTaxRate(li.taxRate);
  if (rate === null) {
    const biz = typeof activeBiz === "function" ? activeBiz() : null;
    rate = biz ? categoryTaxFor(biz, li.catPath || []).rate : 0;
    li.taxRateRepaired = true;
  }
  // Quantities below zero would give negative VAT; there are no credit lines.
  const qty = Math.max(0, Number(li.qty) || 0);
  li.qty = qty;
  li.taxRate = rate;
  li.includesVat = !!li.includesVat;
  li.unitRate = li.includesVat && rate > 0 ? entered / (1 + rate / 100) : entered;
  if (li.manualRate) {
    li.discountType = "manual";
    li.discountedRate = Number(li.discountedRate) || 0;
  } else {
    const pct = Math.min(100, Math.max(0, Number(li.discountValue) || 0));
    li.discountType = "percent";
    li.discountValue = pct;
    li.discountedRate = li.unitRate - (li.unitRate * pct / 100);
  }
  li.lineTotal = li.discountedRate * qty;
  // Older code paths and exports read these three names.
  li.rate = li.discountedRate;
  li.listRate = entered;
  li.discountPct = li.discountType === "percent" ? li.discountValue : 0;
  li.taxable = rate > 0;
  return li;
};

// Build a new line from a catalogue product (or an ad-hoc item described the
// same way), taking a snapshot of the tax settings that apply right now.
const makeLine = ({ product, description, unit, qty, enteredPrice, catPath, discountPct, biz, extra }) => {
  const b = biz || activeBiz();
  const path = catPath || (product ? productPath(product) : []);
  const tax = product ? productTaxFor(b, product) : categoryTaxFor(b, path);
  const li = Object.assign({
    productId: product ? product.id : undefined,
    partNumber: product && product.partNumber ? product.partNumber : "",
    description: description != null ? description : (product ? product.description : ""),
    unit: unit || (product ? product.unit : "pcs") || "pcs",
    qty: Math.max(0, Number(qty) || 0),
    catPath: path,
    categoryName: path.join(" › "),
    enteredPrice: enteredPrice != null ? Number(enteredPrice) || 0 : Number(product && product.rate) || 0,
    taxRate: tax.rate,
    includesVat: tax.includesVat,
    taxSource: tax.source,
    discountValue: Number(discountPct) || 0,
    manualRate: false,
    weight: product ? Number(product.weight) || 0 : 0,
  }, extra || {});
  return priceLine(li);
};

const CHARGE_KEYS = ["delivery", "freight", "insurance", "legal", "inspection", "other1", "other2"];
const chargesTotal = (t) => CHARGE_KEYS.reduce((s, k) => s + (Number(t[k]) || 0), 0);

// The calculation documents were issued with before calcVersion 2. Kept exactly
// as it was so a historical document's figures never move.
const legacyDocTotals = (doc) => {
  const t = doc.totals || (doc.totals = {});
  const lines = doc.lineItems || [];
  const r = (Number(t.taxRate) || 0) / 100;
  const sep = !!doc.separateVat;
  let base = 0, taxableBase = 0, tax = 0;
  lines.forEach(li => {
    const line = li.qty * li.rate;
    if (sep && li.taxable && li.rateIncludesVat && r > 0) {
      const b = line / (1 + r); base += b; taxableBase += b; tax += line - b;
    } else if (sep && li.taxable) {
      base += line; taxableBase += line; tax += line * r;
    } else {
      base += line; if (li.taxable) taxableBase += line;
    }
  });
  if (!sep) tax = taxableBase * r;
  t.subtotal = base;
  t.discountGiven = lines.reduce((s, li) => {
    const list = Number(li.listRate);
    if (!list && list !== 0) return s;
    return s + (li.qty * Math.max(0, list - li.rate));
  }, 0);
  t.taxable = taxableBase;
  t.tax = tax;
  t.total = t.subtotal + t.tax + chargesTotal(t);
  return t;
};

const isCalcV2 = (doc) => !!doc && doc.calcVersion === CALC_VERSION;

// Totals for a whole document. Writes them onto doc.totals and returns them.
const computeDocTotals = (doc) => {
  if (!isCalcV2(doc)) return legacyDocTotals(doc);
  const t = doc.totals || (doc.totals = {});
  const lines = doc.lineItems || [];
  lines.forEach(priceLine);

  // Taxable value grouped by rate, unrounded until the end.
  const groups = new Map();
  let exactSubtotal = 0, exactDiscount = 0;
  lines.forEach(li => {
    exactSubtotal += li.lineTotal;
    exactDiscount += (Number(li.qty) || 0) * Math.max(0, li.unitRate - li.discountedRate);
    groups.set(li.taxRate, (groups.get(li.taxRate) || 0) + li.lineTotal);
  });
  t.taxGroups = [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rate, taxable]) => ({ rate, taxable: round2(taxable), tax: round2(taxable * rate / 100) }));

  // Every figure that is shown is rounded once, and the grand total is built
  // from those shown figures — so the summary always adds up on paper. With
  // several rates the subtotal is the sum of the rounded "Taxable @ rate" rows
  // printed under it (otherwise they could differ from it by a paisa); with one
  // rate that is simply the rounded exact sum.
  t.subtotal = round2(t.taxGroups.reduce((s, g) => s + g.taxable, 0));
  t.exactSubtotal = exactSubtotal;
  t.taxable = round2(t.taxGroups.filter(g => g.rate > 0).reduce((s, g) => s + g.taxable, 0));
  t.tax = round2(t.taxGroups.reduce((s, g) => s + g.tax, 0));
  t.taxRate = t.taxGroups.length === 1 ? t.taxGroups[0].rate : 0;
  t.mixedRates = t.taxGroups.length > 1;
  t.charges = round2(chargesTotal(t));
  t.total = round2(t.subtotal + t.tax + t.charges);
  t.discountGiven = round2(exactDiscount);
  return t;
};

// What the summary under the item table shows, for both the builder and the
// printed document — so they can never disagree. Amounts come from
// computeDocTotals; this only decides which lines to show.
//
// "Separate VAT/Tax" is presentation only. It never touches a unit rate or a
// total: on, VAT is shown as its own line(s); off, the total is labelled as
// including VAT and the VAT inside it is stated underneath. Several tax rates
// always get one taxable/VAT pair per rate, because a single "VAT" line could
// not say what it was calculated on.
const docSummaryRows = (doc) => {
  const t = doc.totals || {};
  // A business without VAT registration: no VAT lines at all.
  if (doc.noVat) return { rows: [{ key: "subtotal", label: "Subtotal", value: t.subtotal }], grandLabel: "TOTAL", note: "" };
  const groups = t.taxGroups || [];
  const rows = [{ key: "subtotal", label: "Subtotal (excl. VAT)", value: t.subtotal }];
  let note = "";
  if (doc.separateVat !== false) {
    if (groups.length > 1) {
      groups.forEach(g => {
        rows.push({ key: "taxable-" + g.rate, label: `Taxable @ ${g.rate}%`, value: g.taxable, sub: true });
        rows.push({ key: "vat-" + g.rate, label: `VAT @ ${g.rate}%`, value: g.tax, sub: true });
      });
      rows.push({ key: "vat", label: "Total VAT", value: t.tax });
    } else {
      rows.push({ key: "vat", label: groups.length ? `VAT @ ${groups[0].rate}%` : "VAT", value: t.tax });
    }
  } else {
    // Prices shown including VAT: one items line that already has the VAT in
    // it, so Subtotal + charges = Grand total on the page. The VAT inside is
    // stated in the note.
    rows[0] = { key: "subtotal", label: "Items total (incl. VAT)", value: round2((Number(t.subtotal) || 0) + (Number(t.tax) || 0)) };
    note = groups.length > 1
      ? "Includes VAT: " + groups.map(g => `${fmt(g.tax)} @ ${g.rate}%`).join(", ")
      : `Includes VAT${groups.length ? " @ " + groups[0].rate + "%" : ""}: ${fmt(t.tax)}`;
  }
  return { rows, grandLabel: doc.separateVat !== false ? "GRAND TOTAL" : "GRAND TOTAL (incl. VAT)", note };
};

// Turn a document saved before category VAT into one that uses it. Only for
// creating a NEW document from an old one (converting a quotation into an
// invoice) — never applied to a saved document behind the user's back.
//
// Each line keeps its description, quantity, price as entered and discount; its
// VAT comes from the product's category as it is today. A rate that was typed
// by hand is taken as the price, with no discount.
const toCategoryVat = (doc, biz) => {
  if (isCalcV2(doc)) return doc;
  doc.lineItems = (doc.lineItems || []).map(li => {
    const product = li.productId != null ? db.products.find(p => p.id === li.productId) : null;
    const list = Number(li.listRate);
    const hasList = li.listRate !== undefined && li.listRate !== null && isFinite(list);
    const typed = !!li.manualRate || !hasList;
    return makeLine({
      product: product || null,
      description: li.description, unit: li.unit, qty: li.qty,
      enteredPrice: typed ? Number(li.rate) || 0 : list,
      catPath: Array.isArray(li.catPath) ? li.catPath : (product ? productPath(product) : []),
      discountPct: typed ? 0 : Number(li.discountPct) || 0,
      biz,
      extra: {
        productId: li.productId, partNumber: li.partNumber || "",
        packQty: li.packQty, packUnit: li.packUnit, packs: li.packs,
        weight: Number(li.weight) || (product ? Number(product.weight) || 0 : 0),
      },
    });
  });
  doc.calcVersion = CALC_VERSION;
  doc.separateVat = true;
  const t = doc.totals || (doc.totals = {});
  delete t.taxRate;
  computeDocTotals(doc);
  return doc;
};

// Re-price every catalogue line of a draft for the current customer's rate
// card. Only the discount changes; each line's tax snapshot stays as taken.
const applyDiscountToLine = (li, pct) => {
  li.discountValue = Math.min(100, Math.max(0, Number(pct) || 0));
  li.manualRate = false;
  return priceLine(li);
};
