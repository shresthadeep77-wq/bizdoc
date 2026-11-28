// ==================== STORAGE ====================
const DB_KEY = "pipomaker_v1";
const DEFAULT_UNITS = ["pcs", "kg", "set", "box", "m", "ft", "litre", "bundle"];

const defaultDB = () => ({
  businesses: [],
  activeBusinessId: null,
  customers: [],
  products: [],
  documents: [],
  nextIds: { biz: 1, cust: 1001, prod: 1, doc: 1 }
});

// Bring any database up to the shape the current code expects.
//
// Every way data gets in — normal load, a backup file, Google Drive, a copy
// found in this browser's storage — goes through here. A backup made by an
// older build (or hand-edited, or half-written) is missing fields that newer
// features read, and one missing field used to blank the whole screen with no
// way back. Filling the gaps up front means a partial backup loads and works
// instead of bricking the app.
const normalizeDB = (raw) => {
  const db = (raw && typeof raw === "object") ? raw : {};
  const base = defaultDB();

  // Top-level lists must exist and be arrays before anything iterates them.
  ["businesses", "customers", "products", "documents"].forEach(k => {
    if (!Array.isArray(db[k])) db[k] = [];
  });
  db.businesses = db.businesses.filter(b => b && typeof b === "object");
  db.nextIds = Object.assign({}, base.nextIds, (db.nextIds && typeof db.nextIds === "object") ? db.nextIds : {});

  db.businesses.forEach(b => {
    // Logo, signature and stamp are only ever images uploaded from this device.
    // A backup file could carry any URL there, which would make every document
    // fetch it from a third party; keep only embedded image data.
    ["logo", "signature", "stamp"].forEach(k => {
      if (b[k] && !/^data:image\//i.test(String(b[k]))) b[k] = "";
    });
    if (!Array.isArray(b.units) || !b.units.length) b.units = DEFAULT_UNITS.slice();
    if (!Array.isArray(b.banks)) b.banks = [];
    // Every document type needs a next-number counter (see DOC_TYPES seqKeys).
    ["nextPi", "nextPo", "nextQt", "nextInv", "nextDn"].forEach(k => {
      if (!(Number(b[k]) > 0)) b[k] = 1;
    });
    if (!b.qtFormat) b.qtFormat = "QT-{YYYY}-{####}";
    // Per-type validity: older records only had piValidityDays.
    if (b.piValidityDays === undefined) b.piValidityDays = 5;
    if (b.qtValidityDays === undefined) b.qtValidityDays = 15;
    if (b.poValidityDays === undefined) b.poValidityDays = 30;
  });

  // Ids must be usable: ours are numbers, but CSV/JSON round-trips can turn
  // them into strings, which then never match a === lookup and the record
  // silently disappears from every list.
  const numId = (v) => (typeof v === "string" && v.trim() !== "" && !isNaN(v)) ? Number(v) : v;
  const bizIds = new Set(db.businesses.map(b => (b.id = numId(b.id))));
  ["customers", "products", "documents"].forEach(k => {
    db[k] = db[k].filter(r => r && typeof r === "object");
    db[k].forEach(r => { r.id = numId(r.id); r.businessId = numId(r.businessId); });
  });
  db.customers.forEach(c => { if (!Array.isArray(c.discountRules)) c.discountRules = []; });

  // ---- VAT moves from products to categories (runs once per business) ----
  // Products used to carry their own "Taxable" and "Rate includes VAT". Those
  // now belong to the category (05b-vat-and-totals.js). Each category whose
  // products all agree takes their setting — written only where it differs
  // from what the level would inherit anyway. Where products in one category
  // disagree, nothing is overwritten: each keeps its old treatment as a flagged
  // per-product exception, listed in that category's VAT settings so the
  // owner can resolve it. Documents are not touched: old ones keep their own
  // calculation (no calcVersion), and their figures never move.
  //
  // Self-contained on purpose — this runs while the file is loading, before
  // the helpers in later files exist.
  const taxKey = (p) => [p.category, p.subCategory1, p.subCategory2, p.subCategory3]
    .map(x => String(x || "").trim()).filter(Boolean).join(" › ");
  db.businesses.forEach(b => {
    if (!b.categoryTax || typeof b.categoryTax !== "object" || Array.isArray(b.categoryTax)) b.categoryTax = {};
    if (b.categoryTaxMigrated) return;
    // Old documents took the business rate (or nothing) for every taxable line.
    const bizRate = Number(b.taxRate) || 0;
    const byPath = new Map();
    db.products.filter(p => p.businessId === b.id).forEach(p => {
      const taxable = !!p.taxable;
      const sig = { rate: taxable ? bizRate : 0, includesVat: taxable && !!p.rateIncludesVat };
      const key = taxKey(p);
      if (!byPath.has(key)) byPath.set(key, []);
      byPath.get(key).push({ p, sig });
    });
    const inherited = (key) => {
      const segs = key ? key.split(" › ") : [];
      for (let i = segs.length - 1; i >= 0; i--) {
        const e = b.categoryTax[segs.slice(0, i).join(" › ")];
        if (e) return e;
      }
      return { rate: bizRate, includesVat: false };
    };
    const conflicts = [];
    // Shallow paths first, so a deeper level compares against its parent's result.
    [...byPath.keys()].sort((x, y) => (x ? x.split(" › ").length : 0) - (y ? y.split(" › ").length : 0)).forEach(key => {
      const list = byPath.get(key);
      const kinds = new Set(list.map(x => x.sig.rate + "|" + x.sig.includesVat));
      if (kinds.size === 1) {
        const sig = list[0].sig, inh = inherited(key);
        if (!b.categoryTax[key] && (sig.rate !== Number(inh.rate) || sig.includesVat !== !!inh.includesVat)) {
          b.categoryTax[key] = { rate: sig.rate, includesVat: sig.includesVat };
        }
      } else {
        list.forEach(x => { x.p.taxOverride = { rate: x.sig.rate, includesVat: x.sig.includesVat, fromMigration: true }; });
        conflicts.push(key);
      }
    });
    b.categoryTaxConflicts = conflicts;
    b.categoryTaxMigrated = 1;
  });

  // Documents carry the most optional structure, so they need the most filling in.
  db.documents.forEach(d => {
    d.customerId = numId(d.customerId);
    // An unknown type (hand-edited or damaged backup) crashed every list that
    // looks up DOC_TYPES[d.type]; keep the document but treat it as a PI.
    // (A literal list: DOC_TYPES is declared later and this runs at load.)
    if (!["PI", "PO", "QT", "INV", "DN"].includes(d.type)) d.type = "PI";
    if (!d.shipping) d.shipping = { deliveryLocation: "", freightType: "", shipDate: "", grossWeight: "", cubicWeight: "", totalPackages: "" };
    if (!d.currency) d.currency = (db.businesses.find(b => b.id === d.businessId) || {}).currency || "NPR";
    if (!d.additional) d.additional = { origin: "", embarkation: "", discharge: "", reason: "" };
    if (!Array.isArray(d.lineItems)) d.lineItems = [];
    if (!d.status) d.status = "Draft";
    const t = d.totals || (d.totals = {});
    ["subtotal", "taxable", "tax", "delivery", "freight", "insurance", "legal", "inspection", "other1", "other2", "total", "discountGiven"].forEach(k => {
      if (typeof t[k] !== "number" || isNaN(t[k])) t[k] = 0;
    });
    if (typeof t.taxRate !== "number" || isNaN(t.taxRate)) t.taxRate = 0;
  });

  // A pointer at a business that no longer exists renders an empty app.
  db.activeBusinessId = numId(db.activeBusinessId);
  if (!bizIds.has(db.activeBusinessId)) {
    db.activeBusinessId = db.businesses.length ? db.businesses[0].id : null;
  }

  // Next ids must clear everything already stored, or the next record created
  // reuses a live id and quietly overwrites/merges with an existing one.
  const maxOf = (list) => list.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
  db.nextIds.biz = Math.max(Number(db.nextIds.biz) || 1, maxOf(db.businesses) + 1);
  db.nextIds.cust = Math.max(Number(db.nextIds.cust) || 1001, maxOf(db.customers) + 1);
  db.nextIds.prod = Math.max(Number(db.nextIds.prod) || 1, maxOf(db.products) + 1);
  db.nextIds.doc = Math.max(Number(db.nextIds.doc) || 1, maxOf(db.documents) + 1);
  return db;
};

const loadDB = () => {
  let raw = null;
  try {
    raw = localStorage.getItem(DB_KEY);
    return normalizeDB(JSON.parse(raw));
  } catch (e) {
    // Starting empty is the only way to keep the app usable, but the boot
    // sequence saves straight away — which would overwrite the user's real data
    // with that empty copy. Park the unreadable original under its own key
    // first; "Data saved on this device" lists it so it can be loaded back.
    console.error("Saved data could not be loaded:", e);
    try { if (raw) localStorage.setItem(DB_KEY + "_recovered_" + Date.now(), raw); } catch (_) {}
    return defaultDB();
  }
};

const saveDB = () => {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    console.error("Save failed:", e);
    toast("Save failed — storage may be full (try a smaller logo/signature image)", "err");
  }
};

// Swap in a whole database from a backup/restore. Always normalised first, so a
// backup from an older build can't leave the app in a state it can't render.
const replaceDB = (raw) => { db = normalizeDB(raw); saveDB(); };

let db = loadDB();

// Units for the active business (falls back to a sensible default outside biz context)
const bizUnits = () => (activeBiz()?.units && activeBiz().units.length) ? activeBiz().units : DEFAULT_UNITS;

// Hands out the next id. It does not save: every caller saves once after adding
// its record, and saving the whole database on each id made a 500-row import
// serialise everything 500 times. normalizeDB() keeps next ids above anything
// stored, so an id handed out but never saved cannot collide later.
const uid = (kind) => { if (!db.nextIds) db.nextIds = {}; if (db.nextIds[kind] === undefined) db.nextIds[kind] = 1; return db.nextIds[kind]++; };
