// Calculation tests for category-based VAT, discounts and totals.
//
//   node --test tests/
//
// No dependencies: Node's own test runner. The real app files are loaded into
// a sandbox exactly as the build concatenates them, so these test the code
// that ships, not a copy of it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const APP = path.join(__dirname, "..", "src", "app");
const FILES = ["01-storage.js", "03-helpers.js", "04-bulk-selection.js", "05-category-tree-discounts.js", "05b-vat-and-totals.js"];

// A fresh sandbox per test, optionally pre-loaded with saved data.
const load = (saved) => {
  const store = new Map();
  if (saved) store.set("pipomaker_v1", JSON.stringify(saved));
  const ctx = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    document: { querySelector: () => null, querySelectorAll: () => [] },
    window: {},
  };
  vm.createContext(ctx);
  const code = FILES.map(f => fs.readFileSync(path.join(APP, f), "utf8")).join("\n\n")
    + "\n;this.api = { getDb: () => db, setDb: (d) => { db = d; }, normalizeDB, amountToWords, toCategoryVat, isCalcV2, round2, money, fmt, makeLine, priceLine, computeDocTotals, legacyDocTotals, docSummaryRows, categoryTaxFor, productTaxFor, migrateVatModel, CALC_VERSION };";
  vm.runInContext(code, ctx);
  return ctx.api;
};

// Objects made inside the sandbox have its prototypes, which strict deep-equal
// treats as different; compare plain copies.
const plain = (x) => JSON.parse(JSON.stringify(x));

const near = (actual, expected, eps = 1e-6, msg) =>
  assert.ok(Math.abs(actual - expected) < eps, `${msg || ""} expected ${expected}, got ${actual}`);

// One business, its categories' VAT, and a document built from lines.
const setup = (categoryTax, bizExtra) => {
  const api = load();
  const biz = Object.assign({ id: 1, name: "T", taxRate: 13, categoryTax: categoryTax || {}, categoryTaxMigrated: 1 }, bizExtra || {});
  const db = api.getDb();
  db.businesses = [biz]; db.activeBusinessId = 1;
  return { api, biz };
};
const doc = (api, lines, extra) => {
  const d = Object.assign({ type: "PI", calcVersion: api.CALC_VERSION, separateVat: true, lineItems: lines, totals: {} }, extra || {});
  api.computeDocTotals(d);
  return d;
};
const product = (rate, category, extra) => Object.assign({ id: 1, description: "Item", unit: "pcs", rate, category }, extra || {});

test("Test 1 — VAT-inclusive category: 113 at 13% is a unit rate of 100", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(113, "CPVC"), qty: 1, discountPct: 0, biz });
  near(li.unitRate, 100, 1e-9, "unit rate");
  near(li.discountedRate, 100, 1e-9, "discounted rate");
  const d = doc(api, [li]);
  assert.equal(d.totals.subtotal, 100);
  assert.equal(d.totals.tax, 13);
  assert.equal(d.totals.total, 113);
});

test("Test 2 — VAT-inclusive category with 50% discount, qty 2", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(100, "CPVC"), qty: 2, discountPct: 50, biz });
  near(li.unitRate, 88.49557522123894, 1e-9, "unit rate");
  near(li.discountedRate, 44.24778761061947, 1e-9, "discounted rate");
  near(li.lineTotal, 88.49557522123894, 1e-9, "line total");
  near(li.lineTotal * 0.13, 11.504424778761062, 1e-9, "exact VAT");
  const d = doc(api, [li]);
  assert.equal(d.totals.subtotal, 88.5);
  assert.equal(d.totals.tax, 11.5);
  assert.equal(d.totals.total, 100);
});

test("Test 3 — VAT-exclusive category with 50% discount, qty 2", () => {
  const { api, biz } = setup({ PVC: { rate: 13, includesVat: false } });
  const li = api.makeLine({ product: product(100, "PVC"), qty: 2, discountPct: 50, biz });
  assert.equal(li.unitRate, 100);
  assert.equal(li.discountedRate, 50);
  const d = doc(api, [li]);
  assert.equal(d.totals.subtotal, 100);
  assert.equal(d.totals.tax, 13);
  assert.equal(d.totals.total, 113);
});

test("Test 4 — Separate VAT/Tax never changes the unit rate or the totals", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const li1 = api.makeLine({ product: product(100, "CPVC"), qty: 1, biz });
  const li2 = JSON.parse(JSON.stringify(li1));
  const on = doc(api, [li1], { separateVat: true });
  const off = doc(api, [li2], { separateVat: false });
  near(on.lineItems[0].unitRate, 88.49557522123894, 1e-9);
  near(off.lineItems[0].unitRate, 88.49557522123894, 1e-9, "unit rate with Separate VAT off");
  assert.deepEqual([off.totals.subtotal, off.totals.tax, off.totals.total], [on.totals.subtotal, on.totals.tax, on.totals.total]);
  assert.equal(on.totals.total, 100, "no duplicate VAT: 100 incl. VAT stays 100");
  // Presentation is the only difference.
  const sOn = api.docSummaryRows(on), sOff = api.docSummaryRows(off);
  assert.ok(sOn.rows.some(r => r.key === "vat"), "VAT shown as its own line when on");
  assert.ok(!sOff.rows.some(r => r.key === "vat"), "VAT not a separate line when off");
  assert.match(sOff.note, /Includes VAT @ 13%: 11\.50/);
});

test("Test 5 — several categories and tax rates are grouped by rate", () => {
  const { api, biz } = setup({
    A: { rate: 13, includesVat: false },
    B: { rate: 0, includesVat: false },
    C: { rate: 13, includesVat: true },
  });
  const lines = [
    api.makeLine({ product: product(1000, "A", { id: 1 }), qty: 100, biz }),   // 100,000 @13%
    api.makeLine({ product: product(200, "B", { id: 2 }), qty: 100, biz }),    //  20,000 @0%
    api.makeLine({ product: product(113, "C", { id: 3 }), qty: 10, biz }),     //   1,000 @13% (from 1,130 incl.)
  ];
  const d = doc(api, lines);
  assert.deepEqual(plain(d.totals.taxGroups), [
    { rate: 13, taxable: 101000, tax: 13130 },
    { rate: 0, taxable: 20000, tax: 0 },
  ]);
  assert.equal(d.totals.subtotal, 121000);
  assert.equal(d.totals.tax, 13130);
  assert.equal(d.totals.total, 134130);
  assert.equal(d.totals.mixedRates, true);
  const s = api.docSummaryRows(d);
  assert.deepEqual(plain(s.rows.map(r => r.key)), ["subtotal", "taxable-13", "vat-13", "taxable-0", "vat-0", "vat"]);
  // No line carries a VAT amount to print.
  d.lineItems.forEach(li => assert.equal(li.vat, undefined));
});

test("Test 6 — discount accuracy: 62.83 at 50% is 31.415 inside, 31.42 shown", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const li = api.makeLine({ product: product(62.83, "X"), qty: 350, discountPct: 50, biz });
  near(li.discountedRate, 31.415, 1e-12);
  assert.equal(api.money(li.discountedRate), "31.42");
  // The total uses the unrounded rate: 31.415 × 350 = 10,995.25, not 31.42 × 350 = 10,997.00.
  near(li.lineTotal, 10995.25, 1e-9);
});

test("Subtotal uses unrounded line totals (spec §8 example)", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const a = api.makeLine({ product: product(62.83, "X", { id: 1 }), qty: 350, discountPct: 50, biz });
  const b = api.makeLine({ product: product(33.628, "X", { id: 2 }), qty: 700, discountPct: 50, biz });
  near(b.discountedRate, 16.814, 1e-12);
  const d = doc(api, [a, b]);
  assert.equal(d.totals.subtotal, 22765.05); // 10,995.25 + 11,769.80
});

test("§9 example: 8,32,522 at 13% is 1,08,227.86 VAT and 9,40,749.86 total", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const d = doc(api, [api.makeLine({ product: product(832522, "X"), qty: 1, biz })]);
  assert.equal(d.totals.tax, 108227.86);
  assert.equal(d.totals.total, 940749.86);
});

test("§11 — no double VAT: 113 incl. 13% totals 113, never 113 + 14.69", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true } });
  const d = doc(api, [api.makeLine({ product: product(113, "C"), qty: 1, biz })]);
  assert.equal(d.totals.total, 113);
  assert.notEqual(d.totals.total, 127.69);
});

test("Charges stay outside the taxable base, as before", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const d = doc(api, [api.makeLine({ product: product(100, "X"), qty: 1, biz })]);
  d.totals.freight = 50; d.totals.insurance = 10.005;
  api.computeDocTotals(d);
  assert.equal(d.totals.tax, 13);
  assert.equal(d.totals.total, 173.01); // 100 + 13 + 50 + 10.01
});

test("Category inheritance, 0% allowed, no 13% hardcoded", () => {
  const { api, biz } = setup({ PVC: { rate: 5, includesVat: true }, "PVC › Fittings": { rate: 0, includesVat: false } }, { taxRate: 7 });
  assert.deepEqual(pick(api.categoryTaxFor(biz, ["PVC", "Pipes"])), { rate: 5, includesVat: true });
  assert.deepEqual(pick(api.categoryTaxFor(biz, ["PVC", "Fittings", "Elbow"])), { rate: 0, includesVat: false });
  assert.deepEqual(pick(api.categoryTaxFor(biz, ["HDPE"])), { rate: 7, includesVat: false }, "falls back to the business rate");
  assert.deepEqual(pick(api.categoryTaxFor(biz, [])), { rate: 7, includesVat: false });
});
function pick(t) { return { rate: t.rate, includesVat: t.includesVat }; }

test("Test 7 — a document saved before the change keeps its original figures", () => {
  // Saved the old way: no calcVersion, a doc-level tax rate, "rate includes
  // VAT" lines and Separate VAT off. The old engine added VAT on top; that is
  // what was issued, so that is what must still show.
  const old = {
    id: 5, businessId: 1, type: "PI", number: "OLD-1", separateVat: false,
    lineItems: [{ description: "Old", qty: 2, rate: 100, listRate: 100, taxable: true, rateIncludesVat: true }],
    totals: { taxRate: 13, subtotal: 200, taxable: 200, tax: 26, total: 226 },
  };
  const api = load({ businesses: [{ id: 1, name: "T", taxRate: 13 }], activeBusinessId: 1, customers: [], products: [], documents: [old] });
  const d = api.getDb().documents[0];
  assert.equal(d.calcVersion, undefined, "migration does not convert documents");
  const before = JSON.stringify(d.totals);
  api.computeDocTotals(d);
  assert.equal(JSON.stringify(d.totals), before, "recalculating an old document changes nothing");
  assert.equal(d.totals.total, 226);
});

test("Test 8 — changing a category later leaves existing documents alone", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const d = doc(api, [api.makeLine({ product: product(113, "CPVC"), qty: 1, biz })]);
  assert.equal(d.totals.total, 113);
  biz.categoryTax.CPVC = { rate: 5, includesVat: false };       // category edited afterwards
  api.computeDocTotals(d);                                       // e.g. re-opened and re-saved
  assert.equal(d.lineItems[0].taxRate, 13, "line keeps its VAT snapshot");
  assert.equal(d.totals.total, 113, "figures unchanged");
  const fresh = api.makeLine({ product: product(113, "CPVC"), qty: 1, biz });
  assert.equal(fresh.taxRate, 5, "a new line uses the new setting");
  assert.equal(fresh.unitRate, 113);
});

test("Line snapshot holds everything spec §13 lists", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(100, "CPVC", { id: 9, description: "Elbow" }), qty: 3, discountPct: 10, biz });
  ["description", "productId", "categoryName", "catPath", "enteredPrice", "taxRate", "includesVat", "unitRate",
    "discountType", "discountValue", "discountedRate", "qty", "lineTotal"].forEach(k => assert.ok(k in li, "missing " + k));
  assert.equal(li.discountType, "percent");
  assert.equal(li.categoryName, "CPVC");
});

test("A rate typed by hand is kept as the discounted rate", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(113, "X"), qty: 2, biz });
  li.manualRate = true; li.discountedRate = 90;
  api.priceLine(li);
  assert.equal(li.discountType, "manual");
  assert.equal(li.discountedRate, 90);
  assert.equal(li.lineTotal, 180);
  near(li.unitRate, 100, 1e-9, "unit rate still from the category");
});

test("Migration: agreeing products set their category; conflicts are kept per product", () => {
  const api = load({
    businesses: [{ id: 1, name: "T", taxRate: 13 }], activeBusinessId: 1, customers: [], documents: [],
    products: [
      { id: 1, businessId: 1, description: "a", rate: 1, category: "CPVC", taxable: true, rateIncludesVat: true },
      { id: 2, businessId: 1, description: "b", rate: 1, category: "CPVC", taxable: true, rateIncludesVat: true },
      { id: 3, businessId: 1, description: "c", rate: 1, category: "PVC", taxable: true, rateIncludesVat: false },
      { id: 4, businessId: 1, description: "d", rate: 1, category: "Mixed", taxable: true, rateIncludesVat: true },
      { id: 5, businessId: 1, description: "e", rate: 1, category: "Mixed", taxable: false },
      { id: 6, businessId: 1, description: "f", rate: 1, category: "Exempt", taxable: false },
    ],
  });
  const db = api.getDb(), biz = db.businesses[0];
  assert.equal(biz.categoryTaxMigrated, 1);
  assert.deepEqual(plain(biz.categoryTax.CPVC), { rate: 13, includesVat: true });
  assert.equal(biz.categoryTax.PVC, undefined, "PVC matches the business default, so nothing is stored");
  assert.deepEqual(plain(biz.categoryTax.Exempt), { rate: 0, includesVat: false });
  assert.equal(biz.categoryTax.Mixed, undefined, "conflicting category is not overwritten");
  assert.deepEqual(plain(biz.categoryTaxConflicts), ["Mixed"]);
  const p4 = db.products.find(p => p.id === 4), p5 = db.products.find(p => p.id === 5);
  assert.deepEqual(pick(p4.taxOverride), { rate: 13, includesVat: true });
  assert.deepEqual(pick(p5.taxOverride), { rate: 0, includesVat: false });
  assert.deepEqual(pick(api.productTaxFor(biz, p4)), { rate: 13, includesVat: true });
  assert.equal(db.products.find(p => p.id === 1).taxOverride, undefined);
  // Product information is otherwise untouched.
  assert.equal(db.products.find(p => p.id === 1).description, "a");
});

test("Migration runs once and survives a reload", () => {
  const api = load({ businesses: [{ id: 1, name: "T", taxRate: 13 }], activeBusinessId: 1, customers: [], documents: [],
    products: [{ id: 1, businessId: 1, description: "a", rate: 1, category: "CPVC", taxable: true, rateIncludesVat: true }] });
  const saved = JSON.parse(JSON.stringify(api.getDb()));
  saved.businesses[0].categoryTax.CPVC = { rate: 5, includesVat: false };   // edited by the user since
  const again = load(saved);
  assert.deepEqual(plain(again.getDb().businesses[0].categoryTax.CPVC), { rate: 5, includesVat: false }, "user's edit is not re-migrated over");
});

test("round2 rounds half up without float artefacts", () => {
  const { api } = setup();
  assert.equal(api.round2(1.005), 1.01);
  assert.equal(api.round2(31.415), 31.42);
  assert.equal(api.round2(10995.245), 10995.25);
  assert.equal(api.round2(-2.675), -2.68);
  assert.equal(api.round2(0.1 + 0.2), 0.3);
});

test("Converting an old document makes a new one with category VAT; the old one is untouched", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  api.getDb().products = [{ id: 7, businessId: 1, description: "Elbow", rate: 100, category: "CPVC" }];
  const old = {
    type: "QT", separateVat: false,
    lineItems: [
      { productId: 7, description: "Elbow", qty: 2, rate: 90, listRate: 100, discountPct: 10, catPath: ["CPVC"], taxable: true, rateIncludesVat: true },
      { description: "Typed by hand", qty: 1, rate: 50, manualRate: true, taxable: true },
    ],
    totals: { taxRate: 13, subtotal: 230, tax: 29.9, total: 259.9, freight: 20 },
  };
  const before = JSON.stringify(old);
  const copy = JSON.parse(JSON.stringify(old));          // what convertDoc does first
  api.toCategoryVat(copy, biz);
  assert.equal(JSON.stringify(old), before, "source document unchanged");
  assert.ok(api.isCalcV2(copy));
  const [a, b] = copy.lineItems;
  near(a.unitRate, 88.49557522123894, 1e-9, "price 100 incl. 13% from CPVC");
  near(a.discountedRate, 79.64601769911505, 1e-9, "10% discount kept");
  assert.equal(a.productId, 7);
  assert.equal(b.enteredPrice, 50, "hand-typed rate becomes the price");
  assert.equal(b.discountValue, 0);
  assert.equal(copy.totals.freight, 20, "charges carried across");
  // 2 × 79.646 = 159.29 at 13%; the hand-typed line has no category, so it takes the business 13%, excl. VAT.
  assert.equal(copy.totals.subtotal, round2js(159.29203539823010 + 50));
  assert.equal(copy.totals.total, round2js(copy.totals.subtotal + copy.totals.tax + 20));
});
function round2js(x) { return Math.round(x * 100) / 100; }

// ---- Added by the VAT logic check (prompts/vat-logic-check.md) ----

test("0% category with 'includes VAT' ticked extracts nothing", () => {
  const { api, biz } = setup({ Z: { rate: 0, includesVat: true } });
  const li = api.makeLine({ product: product(100, "Z"), qty: 1, biz });
  assert.equal(li.unitRate, 100);
  const d = doc(api, [li]);
  assert.equal(d.totals.tax, 0);
  assert.equal(d.totals.total, 100);
});

test("Decimal tax rates: 112.50 incl. 12.5% is 100 + 12.50", () => {
  const { api, biz } = setup({ X: { rate: 12.5, includesVat: true } });
  const d = doc(api, [api.makeLine({ product: product(112.5, "X"), qty: 1, biz })]);
  near(d.lineItems[0].unitRate, 100, 1e-9);
  assert.equal(d.totals.tax, 12.5);
  assert.equal(d.totals.total, 112.5);
});

test("Invalid category rates (over 100, negative, blank) fall back to the parent", () => {
  const { api, biz } = setup({ X: { rate: 150 }, Y: { rate: -5 }, W: { rate: "" } });
  ["X", "Y", "W"].forEach(k => assert.equal(api.categoryTaxFor(biz, [k]).rate, 13, k));
});

test("Discounts: 100% gives a zero line; over 100% is capped; applied once only", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const full = api.makeLine({ product: product(100, "X"), qty: 3, discountPct: 100, biz });
  assert.equal(full.discountedRate, 0);
  assert.equal(doc(api, [full]).totals.discountGiven, 300);
  assert.equal(api.makeLine({ product: product(100, "X"), qty: 1, discountPct: 150, biz }).discountedRate, 0);
  // re-pricing the same line twice must not compound the discount
  const li = api.makeLine({ product: product(100, "X"), qty: 1, discountPct: 10, biz });
  api.priceLine(li); api.priceLine(li);
  assert.equal(li.discountedRate, 90);
});

test("A hand-typed rate, then back to the rate card, restores the card price", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const li = api.makeLine({ product: product(100, "X"), qty: 1, discountPct: 10, biz });
  li.manualRate = true; li.discountedRate = 70; api.priceLine(li);
  assert.equal(li.lineTotal, 70);
  li.manualRate = false; api.priceLine(li);
  assert.equal(li.discountedRate, 90);
});

test("A draft line keeps its VAT snapshot if the product is moved to another category", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true }, H: { rate: 0, includesVat: false } });
  const p = product(113, "C");
  const li = api.makeLine({ product: p, qty: 1, biz });
  p.category = "H";
  const d = doc(api, [li]);
  assert.equal(li.taxRate, 13);
  assert.equal(d.totals.total, 113);
});

test("A product's migrated taxOverride wins over its category", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(100, "C", { taxOverride: { rate: 0, includesVat: false } }), qty: 1, biz });
  assert.equal(li.taxRate, 0);
  assert.equal(li.unitRate, 100);
});

test("Many lines: subtotal is the rounded exact sum and the summary adds up", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const lines = Array.from({ length: 500 }, (_, i) => api.makeLine({ product: product(0.333 + i * 0.0137, "X", { id: i }), qty: 3, discountPct: 7, biz }));
  const d = doc(api, lines);
  assert.equal(d.totals.subtotal, api.round2(lines.reduce((s, l) => s + l.lineTotal, 0)));
  assert.equal(d.totals.total, api.round2(d.totals.subtotal + d.totals.tax + d.totals.charges));
});

test("Amount in words uses the rounded total (1234.565 → 57 paisa)", () => {
  const { api } = setup();
  assert.match(api.amountToWords(api.round2(1234.565), "NPR"), /Fifty Seven Paisa Only$/);
});

// ---- Bugs found by the VAT check — fixed; these keep them fixed.

test("round2 handles numbers JavaScript writes in exponent form", () => {
  const { api } = setup();
  [1e-7, 5.5e-17, 1.4e-14, -1e-8].forEach(v => assert.equal(api.round2(v), 0, String(v)));
});

test("Typing the unit rate by hand on a VAT-inclusive line does not make 'discount given' NaN", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(113, "C"), qty: 1, biz });
  li.manualRate = true; li.discountedRate = 100;
  const d = doc(api, [li]);
  assert.ok(Number.isFinite(d.totals.discountGiven), "discountGiven is " + d.totals.discountGiven);
  assert.ok(Number.isFinite(d.totals.total));
});

test("With several tax rates, the 'Taxable @ rate' rows add up to the subtotal shown", () => {
  const { api, biz } = setup({ A: { rate: 13, includesVat: false }, B: { rate: 5, includesVat: false } });
  const d = doc(api, [api.makeLine({ product: product(10.005, "A", { id: 1 }), qty: 1, biz }), api.makeLine({ product: product(20.005, "B", { id: 2 }), qty: 1, biz })]);
  assert.equal(api.round2(d.totals.taxGroups.reduce((s, g) => s + g.taxable, 0)), d.totals.subtotal);
});

test("Quantities below zero count as zero — no negative VAT", () => {
  const { api, biz } = setup({ X: { rate: 13, includesVat: false } });
  const li = api.makeLine({ product: product(100, "X"), qty: -2, biz });
  const d = doc(api, [li]);
  assert.equal(li.qty, 0);
  assert.equal(d.totals.tax, 0);
  assert.equal(d.totals.total, 0);
});

test("A damaged line tax rate falls back to its category, and is marked", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(113, "C"), qty: 1, biz });
  li.taxRate = "abc";
  api.priceLine(li);
  assert.equal(li.taxRate, 13);
  assert.equal(li.taxRateRepaired, true);
  near(li.unitRate, 100, 1e-9);
});

test("Editing a line's VAT rate on the document re-splits a VAT-inclusive price", () => {
  const { api, biz } = setup({ C: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(113, "C"), qty: 1, biz });
  li.taxRate = 5; li.taxEdited = true;
  const d = doc(api, [li]);
  near(li.unitRate, 107.61904761904762, 1e-9);
  assert.equal(d.totals.tax, 5.38);
  assert.equal(d.totals.total, 113, "the price including VAT is still what is charged");
});

test("VAT model move: one standard rate, and price-includes-VAT moves onto each product", () => {
  // Settings said 13%, but "Default VAT (All categories)" said 0% and was the one in use.
  const { api, biz } = setup({ "": { rate: 0, includesVat: false }, CPVC: { rate: 13, includesVat: true }, PVC: { rate: 5, includesVat: false } });
  const db = api.getDb();
  db.products = [product(113, "CPVC", { id: 1, businessId: 1 }), product(100, "PVC", { id: 2, businessId: 1 }), product(50, "", { id: 3, businessId: 1 }),
    product(80, "PVC", { id: 4, businessId: 1, taxOverride: { rate: 0, includesVat: true } })];
  const before = db.products.map(p => plain(api.productTaxFor(biz, p)));
  assert.equal(api.migrateVatModel(biz), true);
  assert.equal(biz.taxRate, 0, "the rate documents were actually using becomes the standard rate");
  assert.equal(biz.categoryTax[""], undefined, "no second default left behind");
  assert.deepEqual(plain(biz.categoryTax.CPVC), { rate: 13 }, "categories keep only a rate");
  assert.deepEqual(db.products.map(p => p.priceIncludesVat), [true, false, false, true]);
  // Every product is taxed exactly as before.
  const after = db.products.map(p => plain(api.productTaxFor(biz, p)));
  after.forEach((t, i) => { assert.equal(t.rate, before[i].rate, "rate " + i); assert.equal(t.includesVat, before[i].includesVat, "incl " + i); });
  assert.equal(api.migrateVatModel(biz), false, "runs once");
});

test("A credit note keeps its type when saved data is loaded again", () => {
  const api = load({ businesses: [{ id: 1, name: "T" }], customers: [], products: [],
    documents: [{ id: 9, businessId: 1, type: "CN", number: "CN-2026-0001", lineItems: [], totals: {} }] });
  assert.equal(api.getDb().documents[0].type, "CN");
});

test("Prices shown including VAT: the items line already holds the VAT, so the summary adds up", () => {
  const { api, biz } = setup({ CPVC: { rate: 13, includesVat: true } });
  const li = api.makeLine({ product: product(250, "CPVC"), qty: 1, biz });
  const off = doc(api, [li], { separateVat: false });
  const s = api.docSummaryRows(off);
  assert.equal(s.rows.length, 1);
  assert.equal(s.rows[0].label, "Items total (incl. VAT)");
  assert.equal(s.rows[0].value, off.totals.total, "items incl. VAT = grand total when there are no charges");
  assert.equal(s.grandLabel, "GRAND TOTAL (incl. VAT)");
  assert.match(s.note, /Includes VAT @ 13%: 28\.76/);
});
