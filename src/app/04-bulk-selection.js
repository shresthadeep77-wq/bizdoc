// ==================== BULK SELECTION ====================
// One selection set per list kind. Entering select mode adds checkboxes to rows
// and shows an action bar; deletes route through deleteWithUndo so they're
// recoverable.
const bulkSel = { kind: null, ids: new Set() };

const bulkActive = (kind) => bulkSel.kind === kind;
const bulkToggleMode = (kind) => {
  if (bulkSel.kind === kind) { bulkSel.kind = null; bulkSel.ids.clear(); }
  else { bulkSel.kind = kind; bulkSel.ids.clear(); }
  render();
};
const bulkToggleId = (id) => {
  bulkSel.ids.has(id) ? bulkSel.ids.delete(id) : bulkSel.ids.add(id);
  updateBulkBar();
};
// Checkbox prepended to a row when its list is in select mode.
const bulkCheckbox = (kind, id) => {
  if (!bulkActive(kind)) return null;
  const cb = el("input", { type: "checkbox", class: "bulk-cb",
    onclick: (e) => { e.stopPropagation(); bulkToggleId(id); } });
  cb.checked = bulkSel.ids.has(id);
  return cb;
};

// Recomputes the count/label in the bar without a full re-render.
const updateBulkBar = () => {
  const lbl = document.getElementById("bulk-count");
  if (lbl) lbl.textContent = `${bulkSel.ids.size} selected`;
  const del = document.getElementById("bulk-delete");
  if (del) del.disabled = bulkSel.ids.size === 0;
  document.querySelectorAll(".bulk-cb").forEach(cb => {
    const row = cb.closest(".list-item");
    if (row) row.classList.toggle("row-selected", cb.checked);
  });
};

// The bar shown above a list while selecting. `onDelete` receives the ids.
const bulkBar = (kind, allIds, onDelete, extraActions) => {
  const bar = el("div", { class: "bulk-bar" });
  const left = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } });
  left.appendChild(el("span", { id: "bulk-count", style: { fontSize: "12.5px", fontWeight: 700, color: "var(--primary)" } },
    `${bulkSel.ids.size} selected`));
  left.appendChild(el("button", { class: "btn btn-secondary bulk-mini", onclick: () => {
    const visible = allIds();
    const allOn = visible.every(id => bulkSel.ids.has(id));
    visible.forEach(id => allOn ? bulkSel.ids.delete(id) : bulkSel.ids.add(id));
    render();
  }}, "Select all"));
  bar.appendChild(left);
  const right = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } });
  (extraActions || []).forEach(b => right.appendChild(b));
  const del = el("button", { class: "btn btn-danger bulk-mini", id: "bulk-delete",
    onclick: () => onDelete([...bulkSel.ids]) }, ic("trash", "Delete"));
  del.disabled = bulkSel.ids.size === 0;
  right.appendChild(del);
  right.appendChild(el("button", { class: "btn btn-secondary bulk-mini", onclick: () => bulkToggleMode(kind) }, "Done"));
  bar.appendChild(right);
  return bar;
};

// Copy text to clipboard (so it can be pasted anywhere), then also open the
// device share sheet if available.
const shareText = async (text, title) => {
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; }
  catch (e) {
    // Fallback copy for browsers without clipboard API / non-secure contexts.
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove(); copied = true;
    } catch (_) {}
  }
  if (copied) toast("Copied — paste anywhere");
  try { if (navigator.share) await navigator.share({ text, title: title || "" }); }
  catch (e) { /* user dismissed share sheet — copy already done */ }
};
// Bulk-paste-compatible line formats (match the Bulk add parsers exactly).
const productToLine = (p) => [p.description, p.unit || "pcs", p.rate || 0, (Array.isArray(p.path) && p.path[0]) || p.category || "", p.partNumber || "", p.hsn || "", p.weight || "", "", p.notes || ""].join(", ");
const customerToLine = (c) => [c.companyName, c.contactName || "", c.phone || "", c.addr1 || c.address1 || "", c.addr2 || c.address2 || "", c.vatNo || "", c.email || "", c.regNo || "", c.eximCode || "", c.country || ""].join(", ");

const toast = (msg, kind = "ok", ms = 1800) => {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = el("div", { class: `toast ${kind}` }, msg);
  document.body.appendChild(t);
  setTimeout(() => {
    t.style.transition = "opacity .25s ease, transform .25s ease";
    t.style.opacity = "0";
    t.style.transform = "translate(-50%, 8px)";
    setTimeout(() => t.remove(), 250);
  }, ms);
};

const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Convert a number to words using the Indian numbering system (Lakh / Crore).
// Used for the "In words" line on documents.
const numToWordsIN = (num) => {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n) => n < 20 ? ones[n] : (tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : ""));
  const three = (n) => {
    const h = Math.floor(n / 100), r = n % 100;
    return (h ? ones[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : "");
  };
  if (num === 0) return "Zero";
  let words = "";
  const crore = Math.floor(num / 10000000); num %= 10000000;
  const lakh = Math.floor(num / 100000); num %= 100000;
  const thousand = Math.floor(num / 1000); num %= 1000;
  const hundred = num;
  // Above 999 crore the crore count is itself a full Indian-system number
  // ("One Lakh Crore"), so recurse instead of reading it as hundreds.
  if (crore) words += (crore > 999 ? numToWordsIN(crore) : three(crore)) + " Crore ";
  if (lakh) words += two(lakh) + " Lakh ";
  if (thousand) words += two(thousand) + " Thousand ";
  if (hundred) words += three(hundred);
  return words.trim();
};
// Full currency amount in words, incl. paisa/cents. e.g. "Nepalese Rupees One Thousand Only"
const amountToWords = (amount, currency) => {
  const names = { NPR: ["Nepalese Rupees", "Paisa"], INR: ["Indian Rupees", "Paisa"], USD: ["US Dollars", "Cents"], EUR: ["Euros", "Cents"] };
  const [main, sub] = names[currency] || [currency, "Cents"];
  const n = Math.round((Number(amount) || 0) * 100) / 100;
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 100);
  let out = `${main} ${numToWordsIN(whole)}`;
  if (frac > 0) out += ` and ${numToWordsIN(frac)} ${sub}`;
  return out + " Only";
};

// Nepali bank codes (SWIFT/BIC) used by the payment-QR format. Matches the
// bank-QR generator these QRs are scanned by, so wallets recognise the account.
const NEPAL_BANK_CODES = [
  ["ADBLNPKA", "AGRICULTURAL DEVELOPMENT BANK LTD"],
  ["CTZNNPKA", "CITIZENS BANK INTERNATIONAL LIMITED"],
  ["EVBLNPKA", "EVEREST BANK LTD."],
  ["GLBBNPKA", "GLOBAL IME BANK LIMITED"],
  ["HIMANPKA", "HIMALAYAN BANK LTD."],
  ["KMBLNPKA", "KUMARI BANK LTD"],
  ["LXBLNPKA", "LAXMI SUNRISE BANK LIMITED"],
  ["MBLNNPKA", "MACHHAPUCHCHHRE BANK LIMITED"],
  ["NARBNPKA", "NABIL BANK LIMITED"],
  ["NEBLNPKA", "NEPAL BANK LIMITED"],
  ["NINFNPKA", "NEPAL INFRASTRUCTURE BANK LTD"],
  ["NIBLNPKT", "NEPAL INVESTMENT MEGA BANK LTD."],
  ["NRBLNPKA", "NEPAL RASTRA BANK"],
  ["NSBINPKA", "NEPAL SBI BANK LTD"],
  ["BOALNPKA", "NIC ASIA BANK LIMITED"],
  ["NMBBNPKA", "NMB BANK LTD"],
  ["PRVUNPKA", "PRABHU BANK LTD"],
  ["PCBLNPKA", "PRIME COMMERCIAL BANK LTD"],
  ["RBBANPKA", "RASTRIYA BANIJYA BANK LTD."],
  ["SNMANPKA", "SANIMA BANK LIMITED"],
  ["SIDDNPKA", "SIDDHARTHA BANK LIMITED"],
  ["SCBLNPKA", "STANDARD CHARTERED BANK NEPAL LIMITED"],
  ["SRDBNPKA", "Shine Resunga Development Bank Limited"]
];
const bankNameFromCode = (code) => (NEPAL_BANK_CODES.find(([c]) => c === code) || [])[1] || "";

// Build a QR-code <img> (data URL) for the given text. Uses the bundled
// qrcode-generator, so it works fully offline and renders into the PDF canvas.
// ecLevel matches the source generator ("L" for the bank payment format).
// `alt` describes what scanning the code actually does — a screen reader user
// gets no information at all from the image itself.
//
// With opts.logo (an image data URL) the logo sits in the middle on a white
// tile. That covers some of the code, so the code is made with the highest
// error correction ("H", which survives about 30% damage) and the tile is kept
// to 20% of the width — 4% of the area — well inside that. Checked with a
// decoder at print size: reads down to about 3 pixels per module.
const makeQRImg = (text, px = 96, ecLevel = "L", alt = "QR code", opts = {}) => {
  try {
    const logo = opts.logo || "";
    const qr = window.__qrcode(0, logo ? (opts.ec || "H") : ecLevel);
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), quiet = 2;
    // Drawn at 4× the shown size so it stays sharp in the PDF and on paper.
    const cell = Math.max(2, Math.ceil(px * 4 / (n + quiet * 2)));
    const size = cell * (n + quiet * 2);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
    g.fillStyle = "#000";
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
      if (qr.isDark(r, k)) g.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
    }
    const img = el("img", { src: c.toDataURL("image/png"), alt, style: { width: px + "px", height: px + "px", display: "block" } });
    if (logo) {
      const li = new Image();
      li.onload = () => {
        const tile = Math.round(size * (opts.tile || 0.2)), pad = Math.round(tile * 0.1);
        const x = Math.round((size - tile) / 2);
        g.fillStyle = "#fff";
        const r = Math.round(tile * 0.18);
        g.beginPath();
        g.moveTo(x + r, x); g.arcTo(x + tile, x, x + tile, x + tile, r); g.arcTo(x + tile, x + tile, x, x + tile, r);
        g.arcTo(x, x + tile, x, x, r); g.arcTo(x, x, x + tile, x, r); g.closePath(); g.fill();
        // Fit the logo inside the tile, keeping its shape.
        const inner = tile - pad * 2;
        // An SVG without width/height reports 0×0: treat it as square.
        const lw = li.naturalWidth || li.width || inner, lh = li.naturalHeight || li.height || inner;
        const ratio = Math.min(inner / lw, inner / lh);
        const w = lw * ratio, h = lh * ratio;
        g.drawImage(li, x + pad + (inner - w) / 2, x + pad + (inner - h) / 2, w, h);
        img.src = c.toDataURL("image/png");
      };
      li.src = logo;
    }
    return img;
  } catch (e) { return null; }
};
// Payload encoded into a bank's payment QR. Exact JSON shape the wallet scanner
// expects: {accountNumber, accountName, bankCode}. bankCode is the SWIFT/BIC.
// Returns "" when the required fields aren't present, so no QR is drawn.
//
// Static (the default): the account only — the same code on every document.
// Dynamic: this document's amount and number are added as "amount" and
// "remarks". Banking apps that read those fill them in for the customer; an
// app that doesn't still opens the account. Only for documents that ask to be
// paid (tax invoices and proformas) and that have a total.
const DYNAMIC_QR_TYPES = ["INV", "PI"];
const bankQRText = (b, d, biz) => {
  // A merchant QR scanned in Settings (19b-qr-scan.js) prints as the bank
  // issued it; with dynamic QRs on, the same code also asks for the amount.
  if (b.merchantQR) {
    const amt = qrAmountFor(d, biz);
    return (amt && typeof emvWithAmount === "function" && emvWithAmount(b.merchantQR, amt, d && d.number)) || b.merchantQR;
  }
  const bankCode = (b.bankCode || b.swift || "").trim();
  if (!b.accountNumber || !b.accountName || !bankCode) return "";
  const payload = {
    accountNumber: b.accountNumber,
    accountName: b.accountName,
    bankCode: bankCode
  };
  const amt = qrAmountFor(d, biz);
  if (amt) {
    payload.amount = amt;
    // The number already says what it is when it starts with letters (INV-2026-0001).
    payload.remarks = (/^[A-Za-z]/.test(d.number || "") ? String(d.number) : `${d.type} ${d.number}`).slice(0, 30);
  }
  return JSON.stringify(payload);
};
// The amount a dynamic QR carries for this document, or 0 for none. Rupees
// only: a bank app reads the amount as NPR, so a USD invoice keeps a static QR.
const qrAmountFor = (d, biz) => {
  if (!d || !biz || biz.qrMode !== "dynamic" || !DYNAMIC_QR_TYPES.includes(d.type)) return 0;
  if ((d.currency || biz.currency || "NPR") !== "NPR") return 0;
  let t = Number(d.totals && d.totals.total) || 0;
  // A saved tax invoice asks for what is still owed, after payments and
  // credit notes — never the full total once part of it has been paid.
  if (d.id && d.type === "INV" && typeof balanceDue === "function") t = balanceDue(d);
  return t > 0 ? Math.round(t * 100) / 100 : 0;
};
