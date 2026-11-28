// ==================== PRINTING: COPIES, REPRINT MARKS, RECEIPT PRINTERS ====================
// Tax invoices and credit notes print as a set the first time — Original
// (buyer's copy), Duplicate (seller's copy), Triplicate (office copy), as
// many as Settings asks for — and every later print is marked "Copy of
// original" with its print number. Each print is logged on the document.
//
// The PDF, image and WhatsApp versions are not marked: they are the electronic
// document itself, not a paper copy of it.
//
// Shops with an 80 mm or 58 mm roll printer can print receipts and short
// documents on it.

const COPY_TYPES = ["INV", "CN"];
const COPY_LABELS = ["Original — Buyer's copy", "Duplicate — Seller's copy", "Triplicate — Office copy"];
const copiesFor = (biz) => Math.min(3, Math.max(1, Number(biz.printCopies) || 2));
const printLogOf = (d) => (Array.isArray(d.printLog) ? d.printLog : []);

// The labels the next print of this document gets.
const nextPrintLabels = (d, biz) => {
  if (!COPY_TYPES.includes(d.type) || !d.id) return [];
  const prints = printLogOf(d).length;
  if (!prints) return COPY_LABELS.slice(0, copiesFor(biz));
  return biz.markReprints === false ? [] : [`Copy of original — print ${prints + 1}`];
};

// Print a document, as a labelled set of copies where that applies.
const printDocument = (d, pv) => {
  const biz = activeBiz();
  const labels = nextPrintLabels(d, biz);
  if (!labels.length) { printDoc(pv); return; }
  const set = el("div", { class: "pv-book" });
  labels.forEach(label => {
    const copy = pv.cloneNode(true);
    copy.querySelectorAll(".pv-page").forEach(page => {
      page.appendChild(el("div", { class: "pv-copy-label" + (/^Copy of/.test(label) ? " reprint" : "") }, label));
      set.appendChild(page);
    });
  });
  d.printLog = printLogOf(d).concat([{ at: new Date().toISOString(), copies: labels.length, label: labels.length > 1 ? "original set" : labels[0] }]);
  saveDB();
  printDoc(set);
  toast(labels.length > 1 ? `Printing ${labels.length} copies: ${labels.map(l => l.split(" — ")[0]).join(", ")}` : `Printing, marked "${labels[0]}"`, "ok", 4000);
};

// A short line under the document saying how often it has been printed.
const printHistoryNote = (d) => {
  const log = printLogOf(d);
  if (!COPY_TYPES.includes(d.type) || !log.length) return null;
  const first = new Date(log[0].at);
  return el("div", { class: "hint print-history no-print" },
    `Printed ${log.length} time${log.length === 1 ? "" : "s"}; first on ${localISODate(first)}. The next print is marked "Copy of original — print ${log.length + 1}".`);
};

// ---- roll (thermal) printers ------------------------------------------------------------
const thermalWidth = (biz) => (biz.thermalWidth === "58" || biz.thermalWidth === "80" ? biz.thermalWidth : "");

// Print some content on roll paper: a hidden frame sized to the roll.
const printThermal = (content, width, title) => {
  const paper = width === "58" ? 58 : 80;
  const printable = paper === 58 ? 48 : 72; // what the head reaches
  const frame = el("iframe", { title: "Receipt printer", "aria-hidden": "true", style: { position: "fixed", left: "-200mm", top: "0", width: paper + "mm", height: "20mm", border: "0", visibility: "hidden" } });
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write("<!DOCTYPE html><html><head><meta charset='UTF-8'><title></title></head><body></body></html>");
  doc.close();
  doc.title = title || "Receipt";
  const style = doc.createElement("style");
  style.textContent = `
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { width: ${printable}mm; margin: 0 auto; padding: 3mm 0 6mm; font: ${paper === 58 ? 10 : 11.5}px/1.35 Arial, Helvetica, sans-serif; }
    .t-c { text-align: center; } .t-b { font-weight: 700; } .t-big { font-size: 1.45em; font-weight: 700; }
    .t-name { font-size: 1.3em; font-weight: 700; text-align: center; }
    .t-rule { border-top: 1px dashed #000; margin: 5px 0; }
    .t-row { display: flex; justify-content: space-between; gap: 6px; } .t-row > span:last-child { text-align: right; white-space: nowrap; }
    .t-item { margin: 3px 0; } .t-item .t-row { font-size: .95em; }
    .t-small { font-size: .85em; } .t-qr { display: block; margin: 6px auto 0; width: ${paper === 58 ? 34 : 40}mm; height: auto; }
    .t-logo { display: block; margin: 0 auto 3px; max-height: 14mm; max-width: 40mm; }
    .t-credit { font-size: .75em; color: #333; margin-top: 4px; }
    .t-sig { margin-top: 10mm; border-top: 1px solid #000; text-align: center; font-size: .85em; padding-top: 2px; }
  `;
  doc.head.appendChild(style);
  doc.body.innerHTML = content.innerHTML;
  const go = () => {
    const mm = Math.ceil(doc.documentElement.scrollHeight * 25.4 / 96) + 4;
    const page = doc.createElement("style");
    page.textContent = `@page { size: ${paper}mm ${mm}mm; margin: 0; }`;
    doc.head.appendChild(page);
    frame.dataset.paper = `${paper}x${mm}mm`;
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  // Images (logo, QR) must be loaded before printing.
  const imgs = [...doc.images];
  Promise.all(imgs.map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r; }))).then(() => setTimeout(go, 150));
  track("document.printed", { format: "thermal" + paper });
};

const tRow = (l, v, cls) => el("div", { class: "t-row" + (cls ? " " + cls : "") }, [el("span", {}, l), el("span", {}, v)]);
const tRule = () => el("div", { class: "t-rule" });
const thermalHeader = (biz, title) => {
  const box = el("div");
  if (biz.logo) box.appendChild(el("img", { class: "t-logo", src: biz.logo, alt: "" }));
  box.appendChild(el("div", { class: "t-name" }, biz.name || ""));
  [biz.address1, biz.address2, biz.phone ? "Ph: " + biz.phone : "", biz.pan ? "PAN: " + biz.pan : ""].filter(Boolean)
    .forEach(l => box.appendChild(el("div", { class: "t-c t-small" }, l)));
  box.appendChild(tRule());
  box.appendChild(el("div", { class: "t-c t-b" }, title));
  return box;
};

// A payment receipt on roll paper.
const printReceiptThermal = (r) => {
  const biz = activeBiz(), cur = biz.currency || "NPR", c = r.customer;
  const out = el("div");
  out.appendChild(thermalHeader(biz, "PAYMENT RECEIPT"));
  out.appendChild(tRow("No.", r.receiptNo));
  out.appendChild(tRow("Date", docDate(r.date, biz)));
  if (c) out.appendChild(el("div", {}, ["From: ", el("span", { class: "t-b" }, c.companyName)]));
  if (c && c.vatNo) out.appendChild(el("div", { class: "t-small" }, "VAT/PAN: " + c.vatNo));
  out.appendChild(tRule());
  out.appendChild(el("div", { class: "t-c t-big" }, `${cur} ${fmt(r.total)}`));
  out.appendChild(el("div", { class: "t-c t-small" }, amountToWords(r.total, cur)));
  out.appendChild(el("div", { class: "t-small", style: { marginTop: "3px" } }, "By: " + (chequeText(r) || r.method || "—")));
  out.appendChild(tRule());
  r.pieces.forEach(x => out.appendChild(tRow(x.label, fmt(x.amount))));
  out.appendChild(tRule());
  if (c) { const owes = customerOwes(c); out.appendChild(tRow(owes > 0 ? "Balance due" : owes < 0 ? "Advance held" : "Balance", `${cur} ${fmt(Math.abs(owes))}`, "t-b")); }
  if (chequeText(r)) out.appendChild(el("div", { class: "t-small" }, "Subject to the cheque being cleared."));
  out.appendChild(el("div", { class: "t-sig" }, "Paid by (signature and name)"));
  out.appendChild(el("div", { class: "t-sig" }, "Received by: " + (biz.signatory || "authorised signature")));
  out.appendChild(el("div", { class: "t-c t-small", style: { marginTop: "4px" } }, "Thank you!"));
  out.appendChild(el("div", { class: "t-c t-credit" }, appCreditText()));
  printThermal(out, thermalWidth(biz), r.receiptNo);
};

// A document (invoice, quotation…) on roll paper: one line per item.
const printDocThermal = (d) => {
  const biz = activeBiz(), cur = d.currency || biz.currency || "NPR";
  const cfg = DOC_TYPES[d.type];
  const cust = db.customers.find(c => c.id === d.customerId);
  const title = d.noVat && d.type === "INV" ? "INVOICE" : cfg.title;
  const labels = nextPrintLabels(d, biz);
  const out = el("div");
  out.appendChild(thermalHeader(biz, title));
  if (labels.length) out.appendChild(el("div", { class: "t-c t-small" }, labels[0]));
  out.appendChild(tRow(cfg.numLabel.replace("#", "no."), d.number));
  out.appendChild(tRow("Date", docDate(d.date, biz)));
  if (cust) out.appendChild(el("div", {}, [cfg.partyLabel + ": ", el("span", { class: "t-b" }, cust.companyName)]));
  if (cust && cust.vatNo) out.appendChild(el("div", { class: "t-small" }, "VAT/PAN: " + cust.vatNo));
  out.appendChild(tRule());
  const v2 = isCalcV2(d);
  const incl = v2 && d.separateVat === false && !d.noVat;
  (d.lineItems || []).forEach((li, i) => {
    const item = el("div", { class: "t-item" });
    item.appendChild(el("div", {}, `${i + 1}. ${li.description}`));
    if (cfg.hidePrices) item.appendChild(tRow("", `${fmtQty(Number(li.qty) || 0)} ${li.unit || ""}`));
    else {
      const vf = incl ? 1 + (Number(li.taxRate) || 0) / 100 : 1;
      const rate = v2 ? li.discountedRate * vf : Number(li.rate) || 0;
      const amt = v2 ? li.lineTotal * vf : (Number(li.qty) || 0) * (Number(li.rate) || 0);
      item.appendChild(tRow(`${fmtQty(Number(li.qty) || 0)} ${li.unit || ""} × ${money(rate)}`, money(amt)));
    }
    out.appendChild(item);
  });
  if (!cfg.hidePrices) {
    out.appendChild(tRule());
    const t = d.totals || {};
    if (v2) {
      const s = docSummaryRows(d);
      s.rows.forEach(r => out.appendChild(tRow(r.label, fmt(r.value))));
      [["delivery", "Delivery"], ["freight", "Freight"], ["insurance", "Insurance"], ["legal", "Legal/Consular"], ["inspection", "Inspection"]]
        .forEach(([k, l]) => { if (Number(t[k]) > 0) out.appendChild(tRow(l, fmt(t[k]))); });
      out.appendChild(tRow(s.grandLabel, `${cur} ${fmt(t.total)}`, "t-b"));
      if (s.note) out.appendChild(el("div", { class: "t-small" }, s.note));
    } else {
      out.appendChild(tRow("Total", `${cur} ${fmt(t.total)}`, "t-b"));
    }
    out.appendChild(el("div", { class: "t-small", style: { marginTop: "3px" } }, amountToWords(t.total, cur)));
    // A saved invoice with money received says what's left, or that it's paid.
    const settled = d.type === "INV" && d.id && typeof balanceDue === "function" && balanceDue(d) <= 0;
    if (d.type === "INV" && d.id && typeof balanceDue === "function" && paidOn(d) + creditedOn(d) > 0)
      out.appendChild(settled ? el("div", { class: "t-c t-b", style: { marginTop: "3px" } }, "PAID — thank you") : tRow("Balance due", `${cur} ${fmt(balanceDue(d))}`, "t-b"));
    // The payment QR, when the document shows bank details and money is still owed.
    if (d.showBanks && !settled) {
      const b = banksForDoc(d, biz)[0];
      const text = b && b.showQR !== false ? bankQRText(b, d, biz) : "";
      if (text) {
        const qr = makeQRImg(text, 160, "M", "Payment QR");
        if (qr && qr.src) { out.appendChild(el("img", { class: "t-qr", src: qr.src, alt: "Payment QR" })); out.appendChild(el("div", { class: "t-c t-small" }, qrAmountFor(d, biz) ? `Scan to pay ${cur} ${fmt(qrAmountFor(d, biz))}` : "Scan to pay")); }
      }
    }
  }
  out.appendChild(el("div", { class: "t-c t-small", style: { marginTop: "6px" } }, "Thank you!"));
  out.appendChild(el("div", { class: "t-c t-credit" }, appCreditText()));
  if (labels.length) { d.printLog = printLogOf(d).concat([{ at: new Date().toISOString(), copies: 1, label: labels[0] + " (receipt printer)" }]); saveDB(); }
  printThermal(out, thermalWidth(biz), docLabel(d));
};
