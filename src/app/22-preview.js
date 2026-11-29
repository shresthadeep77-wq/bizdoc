// ==================== PREVIEW ====================
// Print via an isolated window holding ONLY the document pages — instead of
// relying on @media print to hide the whole app shell around a fixed-position
// modal, which some mobile browsers/webviews don't reflow reliably (that path
// was producing blank pages). This window has nothing else in it to hide.
const printDoc = (pv) => {
  const w = window.open("", "_blank");
  if (!w) { track("export.failed", { format: "print", reason: "popup-blocked" });
    toast("Popup blocked — allow popups for this page, then tap Print again", "err"); return; }
  track("document.printed");
  const mainStyle = document.querySelector("style");
  w.document.open();
  w.document.write("<!DOCTYPE html><html><head><meta charset='UTF-8'><title>Print</title></head><body></body></html>");
  w.document.close();
  const style = w.document.createElement("style");
  style.textContent = (mainStyle ? mainStyle.textContent : "") + `
    html, body { margin: 0; padding: 0; background: #fff; }
    .pv-scaler { transform: none !important; height: auto !important; }
    .pv-book { display: flex; flex-direction: column; gap: 0; align-items: center; }
    .pv-page { box-shadow: none !important; page-break-after: always; break-after: page; overflow: visible !important; }
    .pv-page:last-child { page-break-after: auto; break-after: auto; }
    @page { size: A4; margin: 0; }
  `;
  w.document.head.appendChild(style);
  w.document.body.appendChild(pv.cloneNode(true));
  const doPrint = () => { w.focus(); w.print(); };
  // Give fonts/layout a moment to settle before printing.
  if (w.document.readyState === "complete") setTimeout(doPrint, 200);
  else w.addEventListener("load", () => setTimeout(doPrint, 200));
};

// The few facts you look for before sending: what, to whom, when, how much.
const previewSummary = (d, cust) => {
  const box = el("div", { class: "pv-summary" });
  const top = el("div", { class: "pv-sum-top" });
  top.appendChild(el("span", { class: "pv-sum-type" }, (DOC_TYPES[d.type] || {}).label || d.type));
  const late = typeof invoiceOverdueDays === "function" ? invoiceOverdueDays(d) : 0;
  const ps = typeof payState === "function" ? payState(d) : "";
  const badge = late > 0 ? el("span", { class: "status-badge st-Overdue" }, "Overdue")
    : ps === "part" && d.status !== "Draft" && d.status !== "Cancelled" ? el("span", { class: "status-badge st-Part" }, "Part paid")
    : d.status ? el("span", { class: `status-badge st-${d.status}` }, d.status) : null;
  if (badge) top.appendChild(badge);
  box.appendChild(top);
  box.appendChild(el("div", { class: "pv-sum-no" }, d.number || "Not numbered yet"));
  if (cust) box.appendChild(el("div", { class: "pv-sum-cust" }, cust.companyName || cust.contactName || ""));
  if (d.date) box.appendChild(el("div", { class: "pv-sum-date" }, d.dueDate && d.type === "INV" ? `${d.date} · due ${d.dueDate}` : d.date));
  if (!(DOC_TYPES[d.type] || {}).hidePrices && d.totals) box.appendChild(el("div", { class: "pv-sum-total" }, `${d.currency || "NPR"} ${fmt(d.totals.total || 0)}`));
  return box;
};

const openDocPreview = (d) => {
  const biz = activeBiz();
  const cust = db.customers.find(c => c.id === d.customerId);
  const cfg = DOC_TYPES[d.type];
  const wrap = el("div");

  let pv;
  try {
    pv = renderPreview(d, biz, cust);
  } catch (e) {
    console.error("Preview failed for", d.type, d.number, e);
    const errBox = el("div", { style: { padding: "24px" } });
    errBox.appendChild(el("div", { style: { fontWeight: 700, color: "var(--danger)", marginBottom: "8px" } }, "Couldn't build the preview."));
    errBox.appendChild(el("div", { style: { fontSize: "13px", color: "var(--muted)" } },
      `Something in this document is missing or damaged (${e.message}). Open it with Edit, check the customer and line items, and save again.`));
    const fix = el("div", { class: "action-bar" });
    fix.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Close"));
    fix.appendChild(el("button", { class: "btn btn-primary", onclick: () => { closeModal(); editDoc(d); } }, "Edit this document"));
    errBox.appendChild(fix);
    openModal(docLabel(d), errBox, { wide: true });
    return;
  }

  // Chain link — if this doc was converted from another, show the source and
  // let the user jump to it.
  if (d.fromDoc) {
    const link = el("div", { class: "doc-chain-link", onclick: () => {
      const srcDoc = db.documents.find(x => x.id === d.fromDoc.id);
      if (srcDoc) { closeModal(); openDocPreview(srcDoc); }
      else toast("Source document no longer exists", "err");
    }});
    link.appendChild(el("span", {}, `\u21B3 Converted from ${docLabel(d.fromDoc)}`));
    link.appendChild(el("span", { class: "doc-chain-go" }, "View \u2192"));
    wrap.appendChild(link);
  }
  // Documents converted FROM this one.
  const children = db.documents.filter(x => x.fromDoc && x.fromDoc.id === d.id);
  if (children.length) {
    const kids = el("div", { class: "doc-chain-link kids" });
    kids.appendChild(el("span", {}, "Converted into: " + children.map(k => `${docLabel(k)}`).join(", ")));
    wrap.appendChild(kids);
  }

  // Preview — the page element keeps its true A4 width; a scaler shrinks it
  // to fit the viewport so phones show the whole document, not a slice.
  const pw = el("div", { class: "preview-wrap" });
  const scaler = el("div", { class: "pv-scaler" });
  scaler.appendChild(pv);
  pw.appendChild(scaler);
  wrap.appendChild(pw);
  attachPreviewScaler(pw, scaler, pv);

  // Actions — SVG icons, labels hide on narrow screens; WhatsApp keeps label
  const actions = el("div", { class: "action-bar no-print" });
  actions.appendChild(iconLabelBtn({ class: "btn btn-secondary", icon: "edit", label: "Edit", onclick: () => { closeModal(); editDoc(d); } }));
  const pdfBtn = iconLabelBtn({ class: "btn btn-primary", icon: "download", label: "PDF" });
  pdfBtn.addEventListener("click", () => downloadPDF(pv, d, pdfBtn));
  actions.appendChild(pdfBtn);
  // Tax invoices and credit notes print as a set of copies the first time,
  // then as marked reprints (22b-printing.js).
  const copyLabels = nextPrintLabels(d, biz);
  actions.appendChild(iconLabelBtn({ class: "btn btn-secondary icon-only", icon: "print", label: "Print",
    title: copyLabels.length > 1 ? `Print ${copyLabels.length} copies (${copyLabels.map(l => l.split(" — ")[0]).join(", ")})` : copyLabels.length ? `Print, marked "${copyLabels[0]}"` : "Print this document",
    onclick: () => { printDocument(d, pv); if (COPY_TYPES.includes(d.type)) { closeModal(); openDocPreview(d); } } }));
  if (thermalWidth(biz)) actions.appendChild(iconLabelBtn({ class: "btn btn-secondary", icon: "receipt", label: "Receipt printer", title: `Print on the ${thermalWidth(biz)} mm receipt printer`,
    onclick: () => { printDocThermal(d); if (COPY_TYPES.includes(d.type)) { closeModal(); openDocPreview(d); } } }));
  const pngBtn = iconLabelBtn({ class: "btn btn-secondary", icon: "image", label: "PNG" });
  pngBtn.addEventListener("click", () => downloadPNG(pv, d, pngBtn));
  actions.appendChild(pngBtn);
  const waBtn = iconLabelBtn({ class: "btn btn-green keep-label", icon: "whatsapp", label: "WhatsApp", title: "Send the document image with details" });
  waBtn.addEventListener("click", () => shareWhatsAppImage(pv, d, cust, biz, waBtn));
  actions.appendChild(waBtn);
  const mailBtn = iconLabelBtn({ class: "btn btn-secondary", icon: "message", label: "Email", title: "Email the PDF" });
  mailBtn.addEventListener("click", () => emailDocument(pv, d, cust, biz, mailBtn));
  actions.appendChild(mailBtn);
  // Convert buttons live inside the same bar (full-width row) so they're never
  // hidden behind the sticky action bar.
  // Old documents keep their TAX column; offer the way onto category VAT.
  if (d.id && !isCalcV2(d) && !cfg.hidePrices) {
    actions.appendChild(el("button", { class: "btn btn-secondary keep-label convert-btn",
      onclick: () => { closeModal(); editDoc(d, { offerSwitch: true }); } }, ic("receipt", "Switch to category VAT…")));
  }
  const convertTargets = (cfg.convertsTo || []);
  if (d.id && convertTargets.length) {
    convertTargets.forEach(tt => {
      actions.appendChild(el("button", { class: "btn btn-secondary keep-label convert-btn", onclick: () => { closeModal(); convertDoc(d, tt); } },
        tt === "CN" ? "Make a credit note" : `Convert to ${DOC_TYPES[tt].shortLabel}`));
    });
  }
  // Everything you do with the document sits in one panel. On a wide screen
  // it stands beside the page, so Print and PDF are in reach without
  // scrolling past the whole sheet; on a phone it follows the page as before.
  const side = el("aside", { class: "pv-side no-print", "aria-label": "Document actions" });
  side.appendChild(previewSummary(d, cust));
  side.appendChild(actions);
  const rp = renderRepeatPanel(d, () => { closeModal(); openDocPreview(d); });
  if (rp) side.appendChild(rp);
  const ph = printHistoryNote(d);
  if (ph) side.appendChild(ph);
  if (d.id && d.type === "INV") side.appendChild(renderPaymentsPanel(d));
  const main = el("div", { class: "pv-main" });
  [...wrap.childNodes].forEach(n => main.appendChild(n));
  wrap.classList.add("pv-layout");
  wrap.appendChild(main);
  wrap.appendChild(side);

  openModal(docLabel(d), wrap, { page: true, wide: true, cls: "preview-page" });
};
