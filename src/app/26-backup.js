// ==================== BACKUP ====================
// When each kind of backup was last made, and how many documents existed then
// — kept beside the data, not in it, so a backup never carries its own date.
const BACKUP_META_KEY = "pipomaker_backup_meta";
const readBackupMeta = () => { try { return JSON.parse(localStorage.getItem(BACKUP_META_KEY)) || {}; } catch (e) { return {}; } };
const recordBackup = (kind) => {
  try {
    const m = readBackupMeta();
    m[kind] = Date.now();
    m.docsAtLast = db.documents.length;
    localStorage.setItem(BACKUP_META_KEY, JSON.stringify(m));
  } catch (e) { /* storage full or blocked: the reminder simply shows again */ }
};
const lastBackupAt = () => { const m = readBackupMeta(); return Math.max(m.drive || 0, m.file || 0) || null; };
// How often to remind (Settings → Data & backup), kept on this device.
// 0 turns the reminder off.
const BACKUP_DAYS_KEY = "pipomaker_backup_days";
const backupReminderDays = () => {
  const v = localStorage.getItem(BACKUP_DAYS_KEY);
  return v === null ? 7 : Math.max(0, Number(v) || 0);
};
const setBackupReminderDays = (n) => { try { localStorage.setItem(BACKUP_DAYS_KEY, String(n)); } catch (e) { /* blocked storage: keep the default */ } };
// Due after the chosen number of days, or 10 documents made since, or never —
// once there is something worth keeping.
const backupDue = () => {
  const every = backupReminderDays();
  if (!every) return null;
  if (!db.documents.length && !db.customers.length && !db.products.length) return null;
  const m = readBackupMeta(), last = lastBackupAt();
  if (!last) return { reason: "never" };
  const days = Math.floor((Date.now() - last) / 86400000);
  const newDocs = db.documents.length - (m.docsAtLast || 0);
  if (days >= every) return { reason: "days", days };
  if (newDocs >= 10) return { reason: "docs", newDocs };
  return null;
};
const timeAgo = (t) => {
  if (!t) return "never";
  const d = Math.floor((Date.now() - t) / 86400000);
  if (d <= 0) { const h = Math.floor((Date.now() - t) / 3600000); return h <= 0 ? "just now" : `${h} hour${h === 1 ? "" : "s"} ago`; }
  return d === 1 ? "yesterday" : `${d} days ago`;
};
const formatBytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;

// The progress panel for backups and restores: a bar, the percentage, and
// what is happening. Announced to screen readers as it changes.
const transferProgress = (title) => {
  document.querySelectorAll(".xfer").forEach(x => x.remove());
  const box = el("div", { class: "xfer", role: "status", "aria-live": "polite" });
  const head = el("div", { class: "xfer-head" });
  const name = el("span", { class: "xfer-title" }, title);
  const pct = el("span", { class: "xfer-pct" }, "");
  head.appendChild(name); head.appendChild(pct);
  const bar = el("div", { class: "xfer-bar" });
  const fill = el("span");
  bar.appendChild(fill);
  const note = el("div", { class: "xfer-note" }, "Starting…");
  box.appendChild(head); box.appendChild(bar); box.appendChild(note);
  document.body.appendChild(box);
  let last = -1;
  const close = (ms) => setTimeout(() => { box.classList.add("leaving"); setTimeout(() => box.remove(), 250); }, ms);
  return {
    step: (text) => { box.classList.add("indeterminate"); pct.textContent = ""; note.textContent = text; },
    set: (fraction, label) => {
      const p = Math.max(0, Math.min(100, Math.round(fraction * 100)));
      box.classList.remove("indeterminate");
      fill.style.width = p + "%";
      pct.textContent = p + "%";
      if (label && (p !== last || p === 0)) note.textContent = label;
      last = p;
    },
    done: (text) => { box.classList.remove("indeterminate"); fill.style.width = "100%"; pct.textContent = "100%"; note.textContent = text; box.classList.add("ok"); close(1800); },
    fail: (text) => { box.classList.remove("indeterminate"); note.textContent = text; box.classList.add("bad"); close(5000); },
  };
};

// Prinsha_Suppliers_backup_2026-11-30_1432.json — named after the business so
// backups of different businesses (or devices) are told apart at a glance.
// The file holds every business on this device, so with more than one it says
// how many more ("_+2"). The time keeps two backups on one day apart.
const backupFileName = () => {
  const biz = activeBiz() || db.businesses[0];
  const name = safeFilePart(biz ? biz.name : "", 40) || "pipomaker";
  const more = db.businesses.length > 1 ? `_+${db.businesses.length - 1}` : "";
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, "0") + String(now.getMinutes()).padStart(2, "0");
  return `${name}${more}_backup_${today()}_${hhmm}.json`;
};

const exportBackup = async () => {
  track("backup.exported");
  const filename = backupFileName();
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  const savedBk = await writeToFolder(blob, filename, "backups");
  if (savedBk) {
    recordBackup("file");
    toast(`Backup saved to "${savedBk.name}/backups"`, "ok", 6000);
    return;
  }
  recordBackup("file");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  a.click();
  // Revoking straight away can cancel the download before it starts (Firefox).
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast("Backup downloaded");
};

// ---- Restore from what's already on this device ----
// Everything lives in this browser's localStorage under DB_KEY. A copy can end
// up stranded under a different key — an older build, a renamed key, a
// half-finished import — and then the app boots straight into onboarding as if
// nothing was ever saved. This sweeps storage for anything that looks like our
// database so it can be picked back up instead of retyped.
const scanDeviceData = () => {
  const found = [];
  let keys = [];
  try { keys = Object.keys(localStorage); } catch (e) { return found; }
  keys.forEach(k => {
    let raw;
    try { raw = localStorage.getItem(k); } catch (e) { return; }
    if (!raw || raw.length < 20 || raw[0] !== "{") return;
    let v;
    try { v = JSON.parse(raw); } catch (e) { return; }
    if (!v || !Array.isArray(v.businesses) || !v.businesses.length) return;
    found.push({
      key: k, data: v, isCurrent: k === DB_KEY,
      sizeKB: Math.max(1, Math.round(raw.length / 1024)),
      names: v.businesses.map(b => b && b.name).filter(Boolean),
      businesses: v.businesses.length,
      customers: (v.customers || []).length,
      products: (v.products || []).length,
      documents: (v.documents || []).length,
    });
  });
  // The data in use now, when it lives in device storage (IndexedDB) rather
  // than in one of the localStorage keys swept above.
  if (typeof storageMode !== "undefined" && storageMode === "idb" && db.businesses.length) {
    found.push({
      key: "device storage", data: JSON.parse(JSON.stringify(db)), isCurrent: true,
      sizeKB: Math.max(1, Math.round(JSON.stringify(db).length / 1024)),
      names: db.businesses.map(b => b && b.name).filter(Boolean),
      businesses: db.businesses.length, customers: db.customers.length,
      products: db.products.length, documents: db.documents.length,
    });
  }
  // Richest copy first — most likely the real history.
  found.sort((a, b) => (b.documents + b.products + b.customers) - (a.documents + a.products + a.customers));
  return found;
};

const deviceEntrySummary = (e) =>
  `${e.products} product${e.products === 1 ? "" : "s"} • ${e.customers} customer${e.customers === 1 ? "" : "s"} • ${e.documents} document${e.documents === 1 ? "" : "s"} • ${e.sizeKB} KB`;

const deviceEntryNames = (e) =>
  e.names.length ? e.names.slice(0, 2).join(", ") + (e.names.length > 2 ? ` +${e.names.length - 2} more` : "") : "Unnamed business";

// Swap the app over to a copy found on this device. Confirms first if there is
// already data loaded that would be replaced.
const restoreDeviceEntry = (entry) => {
  track("backup.device_restore");
  const apply = () => {
    replaceDB(JSON.parse(JSON.stringify(entry.data)));
    if (modalStack.length) closeModal();
    render();
    toast(`Loaded ${entry.businesses} business${entry.businesses === 1 ? "" : "es"} from this device`, "ok", 4000);
  };
  if (db.businesses.length) {
    confirmModal(
      `This replaces every business, customer, product and document currently in the app with the copy saved on this device (${deviceEntrySummary(entry)}).`,
      apply, { title: "Load saved data?", confirmLabel: "Load it" });
  } else {
    apply();
  }
};

const openDeviceRestoreModal = () => {
  const found = scanDeviceData();
  const wrap = el("div");
  if (!found.length) {
    wrap.appendChild(el("div", { class: "picker-empty" }, "No saved data found in this browser."));
    wrap.appendChild(el("div", { style: { fontSize: "11.5px", color: "var(--muted)", padding: "0 4px" } },
      "Data is stored per browser and per device — a different browser, a private window, or cleared site data all start empty. Restore from a backup file or Google Drive instead."));
  } else {
    wrap.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "10px" } },
      `${found.length} saved cop${found.length === 1 ? "y" : "ies"} found in this browser's storage.`));
    const list = el("div", { class: "picker-list" });
    found.forEach(entry => {
      const row = el("div", { class: "picker-row" });
      const body = el("div", { class: "picker-body" });
      const txt = el("div", { style: { flex: "1", minWidth: "0" } });
      const nameRow = el("div", { style: { fontWeight: 600, fontSize: "13px" } }, deviceEntryNames(entry));
      if (entry.isCurrent) nameRow.appendChild(el("span", { style: { marginLeft: "6px", fontSize: "10px", fontWeight: 700, color: "var(--primary)" } }, "IN USE"));
      txt.appendChild(nameRow);
      txt.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginTop: "1px" } }, deviceEntrySummary(entry)));
      body.appendChild(txt);
      row.appendChild(body);
      row.appendChild(el("button", { class: "btn btn-secondary picker-use", onclick: () => restoreDeviceEntry(entry) }, "Load"));
      list.appendChild(row);
    });
    wrap.appendChild(list);
  }
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Close"));
  wrap.appendChild(bar);
  openModal("Data saved on this device", wrap, { page: true, guard: false });
};

const importBackup = () => {
  track("backup.imported");
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "application/json";
  inp.onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    const progress = transferProgress("Reading the backup file");
    progress.set(0, `Reading ${formatBytes(f.size)}`);
    r.onprogress = (ev) => { if (ev.lengthComputable && ev.total) progress.set(ev.loaded / ev.total, "Reading"); };
    r.onerror = () => progress.fail("Couldn't read that file");
    r.onload = () => {
      try {
        progress.done("Read — check it, then replace");
        const imported = JSON.parse(r.result);
        if (!imported.businesses) throw new Error("Invalid backup");
        confirmModal(
          "This replaces every business, customer, product, and document currently in the app with what's in this backup file. Your current data will be lost.",
          () => { replaceDB(imported); render(); toast("Backup restored"); },
          { title: "Replace all data?", confirmLabel: "Replace data" }
        );
      } catch (e) { toast("Invalid backup file: " + e.message, "err"); }
    };
    r.readAsText(f);
  };
  inp.click();
};
