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
  ["businesses", "customers", "products", "documents", "purchases"].forEach(k => {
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
    if (!["PI", "PO", "QT", "INV", "DN", "CN"].includes(d.type)) d.type = "PI";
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

// ---- Where the data is kept ----
// The browser's database (IndexedDB), which holds hundreds of megabytes,
// instead of localStorage, which stops at about 5 MB — a business with a logo
// and a few hundred documents was reaching that and saves started failing.
//
// On the first start after this change the data is copied across, read back
// to confirm it arrived, and only then removed from localStorage. If IndexedDB
// can't be opened, the app carries on with localStorage exactly as before —
// unless the data already moved, in which case it stops and says so rather
// than starting empty and saving that over the real data.
const DATA_DB = "pipomaker_data", DATA_STORE = "kv", DATA_KEY = "db";
const STORAGE_FLAG = "pipomaker_storage";
let storageMode = "local"; // "idb" once IndexedDB is in use; "unavailable" if it should be but can't open
let _dataDbPromise = null;
const openDataDb = () => _dataDbPromise || (_dataDbPromise = new Promise((resolve, reject) => {
  if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is not available")); return; }
  const timer = setTimeout(() => reject(new Error("The device storage did not open in time")), 5000);
  const req = indexedDB.open(DATA_DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(DATA_STORE);
  req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
  req.onerror = () => { clearTimeout(timer); reject(req.error || new Error("The device storage could not be opened")); };
  req.onblocked = () => { clearTimeout(timer); reject(new Error("The device storage is busy — close other tabs of this app")); };
}));
const dataGet = async (key = DATA_KEY) => {
  const d = await openDataDb();
  return new Promise((resolve, reject) => {
    const r = d.transaction(DATA_STORE, "readonly").objectStore(DATA_STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
};
const dataPut = async (value, key = DATA_KEY) => {
  const d = await openDataDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(DATA_STORE, "readwrite");
    tx.objectStore(DATA_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("The save was interrupted"));
  });
};

// Saves are written one at a time; if more arrive meanwhile only the newest is
// written next. The snapshot is taken when saveDB() is called, so later edits
// can't sneak into a write that is already under way.
let _idbWriting = false, _idbPending = null, _saveFailedShown = false;
const writeToDevice = (snapshot) => {
  if (_idbWriting) { _idbPending = snapshot; return; }
  _idbWriting = true;
  dataPut(snapshot)
    .then(() => { _saveFailedShown = false; })
    .catch((e) => {
      console.error("Save failed:", e);
      if (!_saveFailedShown) { _saveFailedShown = true; toast("Couldn't save to this device — back up to Google Drive now", "err", 7000); }
    })
    .finally(() => {
      _idbWriting = false;
      if (_idbPending) { const next = _idbPending; _idbPending = null; writeToDevice(next); }
    });
};

const saveDB = () => {
  if (storageMode === "idb") { writeToDevice(JSON.stringify(db)); return; }
  if (storageMode === "unavailable") {
    if (!_saveFailedShown) { _saveFailedShown = true; toast("Not saved — this device's storage didn't open. Reload the app.", "err", 7000); }
    return;
  }
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    console.error("Save failed:", e);
    toast("Save failed — storage may be full (try a smaller logo/signature image)", "err");
  }
};

// Run once at start-up, before the first screen is drawn (see 29-boot.js).
const initStorage = async () => {
  let flag = null;
  try { flag = localStorage.getItem(STORAGE_FLAG); } catch (e) { /* blocked */ }
  try {
    const stored = await dataGet();
    if (stored) {
      try { db = normalizeDB(JSON.parse(stored)); }
      catch (e) {
        // Damaged: keep it untouched under its own key and stop, rather than
        // replace it with anything.
        try { await dataPut(stored, DATA_KEY + "_recovered_" + Date.now()); } catch (_) {}
        storageMode = "unavailable";
        throw new Error("The saved data on this device couldn't be read. It has been kept aside. Restore from your Google Drive backup or a backup file.");
      }
      storageMode = "idb";
    } else {
      // First start since the move: copy what localStorage holds across, and
      // confirm it by reading it back before letting go of the old copy.
      const snapshot = JSON.stringify(db);
      await dataPut(snapshot);
      if ((await dataGet()) !== snapshot) throw new Error("The copy to device storage didn't match");
      storageMode = "idb";
      try { localStorage.setItem(STORAGE_FLAG, "idb"); localStorage.removeItem(DB_KEY); } catch (e) { /* harmless */ }
    }
  } catch (e) {
    if (storageMode === "unavailable") throw e;
    if (flag === "idb") {
      storageMode = "unavailable";
      throw new Error("This device's storage couldn't be opened, so nothing has been loaded or changed. Reload the app. If it keeps happening, restore from your Google Drive backup.");
    }
    console.warn("Using localStorage:", e && e.message);
    storageMode = "local";
  }
  // Ask the browser not to clear this data when space runs low. Installed
  // apps usually get this; elsewhere it is a request, not a promise.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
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
