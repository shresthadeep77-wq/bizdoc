// ==================== REFUNDS, SUPPLIER PAYMENTS, RECURRING, DAYBOOK ====================

// ---- refunds of a customer's advance ------------------------------------------------
// Money held as a customer's advance can be paid back. The refund takes the
// amount off their advances (oldest first, remembered so it can be undone),
// shows on their statement as money paid out, and has a numbered voucher.
const REFUND_CFG = { label: "Refund voucher", shortLabel: "RFND", seqKey: "nextRfnd", fmtKey: "rfndFormat", defaultFmt: "RFND-{YYYY}-{####}" };
const customerRefunds = (c) => (Array.isArray(c.refunds) ? c.refunds : []);
const nextRefundNo = (biz) => {
  const seq = nextSeqFor(biz, "RFND");
  const no = formatDocNumber(biz[REFUND_CFG.fmtKey] || REFUND_CFG.defaultFmt, seq, today());
  biz[REFUND_CFG.seqKey] = seq + 1;
  recordSeqFY(biz, "RFND");
  return no;
};

const openRefundAdvance = (c, done) => {
  const cur = activeBiz().currency || "NPR";
  const max = creditLeft(c);
  if (max <= 0) { toast(`${c.companyName} has no advance to refund`, "err"); return; }
  const st = { amount: max, date: today(), method: "Cash", note: "" };
  const w = el("form", { autocomplete: "off" });
  w.appendChild(el("div", { class: "hint", style: { marginBottom: "10px" } }, `${c.companyName} has ${cur} ${fmt(max)} in advance. A refund pays some or all of it back.`));
  w.appendChild(el("div", { class: "row pair" }, [inputField(`Amount (${cur})`, "amount", st, { type: "number" }), inputField("Date paid", "date", st, { type: "date" })]));
  const chq = chequeFields(st);
  w.appendChild(selectField("Paid by", "method", st, PAYMENT_METHODS, { size: "m", onChange: () => chq.sync() }));
  w.appendChild(chq.el);
  w.appendChild(inputField("Reason (optional)", "note", st, { placeholder: "e.g. order cancelled" }));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Pay refund"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    const amt = round2(Number(st.amount) || 0);
    if (amt <= 0) { toast("Enter the amount to refund", "err"); return; }
    if (amt > max + 0.005) { toast(`That's more than the advance (${cur} ${fmt(max)})`, "err"); return; }
    if (st.method === "Cheque" && !String(st.cheque.no || "").trim()) { toast("Enter the cheque number", "err"); return; }
    let left = amt;
    const from = [];
    customerCredits(c).filter(x => x.remaining > 0).sort((a, b) => (a.date || "").localeCompare(b.date || "")).forEach(x => {
      if (left <= 0) return;
      const take = round2(Math.min(left, x.remaining));
      x.remaining = round2(x.remaining - take);
      from.push({ creditId: x.id, amount: take });
      left = round2(left - take);
    });
    const refund = { id: uid("rfnd"), date: st.date, amount: amt, method: st.method, note: String(st.note || "").trim(),
      cheque: st.method === "Cheque" ? { ...st.cheque } : undefined, refundNo: nextRefundNo(activeBiz()), from };
    c.refunds = customerRefunds(c).concat([refund]);
    saveDB(); closeModal();
    toast(`Refund ${refund.refundNo}: ${cur} ${fmt(amt)} paid to ${c.companyName}`);
    if (done) done(); else render();
    setTimeout(() => openRefundVoucher(c, refund), 0);
  });
  openModal("Refund advance — " + c.companyName, w, { guard: false });
};
// Undo a refund entered by mistake: the money goes back into the advances it came from.
const cancelRefund = (c, refund) => {
  (refund.from || []).forEach(f => { const x = customerCredits(c).find(y => y.id === f.creditId); if (x) x.remaining = round2((Number(x.remaining) || 0) + f.amount); });
  c.refunds = customerRefunds(c).filter(r => r.id !== refund.id);
};

const openRefundVoucher = (c, refund) => {
  const biz = activeBiz(), cur = biz.currency || "NPR";
  const ink = /^#[0-9a-f]{6}$/i.test(biz.docColor || "") ? biz.docColor : "";
  const book = el("div", { class: "pv-book rc-book" });
  const page = el("div", { class: "rc-page" });
  if (ink) page.style.setProperty("--pv-ink", ink);
  const head = el("div", { class: "rc-head" });
  const left = el("div", { class: "rc-biz" });
  if (biz.logo) left.appendChild(el("img", { src: biz.logo, class: "rc-logo", alt: "" }));
  const bt = el("div");
  bt.appendChild(el("div", { class: "rc-bizname" }, biz.name || ""));
  [biz.address1, biz.phone ? "Phone: " + biz.phone : "", biz.pan ? "PAN: " + biz.pan : ""].filter(Boolean).forEach(l => bt.appendChild(el("div", {}, l)));
  left.appendChild(bt);
  head.appendChild(left);
  const right = el("div", { class: "rc-meta" });
  right.appendChild(el("div", { class: "rc-title" }, "REFUND VOUCHER"));
  right.appendChild(el("div", {}, ["Voucher no. ", el("strong", {}, refund.refundNo)]));
  right.appendChild(el("div", {}, "Date: " + docDate(refund.date, biz)));
  head.appendChild(right);
  page.appendChild(head);
  const body = el("div", { class: "rc-body" });
  body.appendChild(el("div", { class: "rc-from" }, ["Paid to ", el("strong", {}, c.companyName), c.vatNo ? ` (VAT/PAN ${c.vatNo})` : ""]));
  const amt = el("div", { class: "rc-amount" });
  amt.appendChild(el("div", { class: "rc-amount-v" }, `${cur} ${fmt(refund.amount)}`));
  amt.appendChild(el("div", { class: "rc-words" }, amountToWords(refund.amount, cur)));
  body.appendChild(amt);
  body.appendChild(el("div", { class: "rc-line" }, ["By: ", el("strong", {}, chequeText(refund) || refund.method)]));
  body.appendChild(el("div", { class: "rc-line" }, "Refund of advance held" + (refund.note ? " — " + refund.note : "") + "."));
  page.appendChild(body);
  const note = el("div", { class: "rc-foot-l" });
  const owes = customerOwes(c);
  note.appendChild(el("div", {}, owes < 0 ? `Advance still held: ${cur} ${fmt(-owes)}` : owes > 0 ? `Balance due: ${cur} ${fmt(owes)}` : "Account settled."));
  page.appendChild(note);
  const foot = el("div", { class: "rc-foot" });
  const rcv = el("div", { class: "rc-sig rc-sig-payer" }); rcv.appendChild(el("div", { class: "rc-sig-space" })); rcv.appendChild(el("div", { class: "rc-sig-line" }, "Received by (signature and name)"));
  foot.appendChild(rcv);
  const sig = el("div", { class: "rc-sig" });
  if (biz.signature) sig.appendChild(el("img", { src: biz.signature, class: "rc-sig-img", alt: "Signature" })); else sig.appendChild(el("div", { class: "rc-sig-space" }));
  sig.appendChild(el("div", { class: "rc-sig-line" }, "Paid by: " + (biz.signatory || "authorised signature")));
  foot.appendChild(sig);
  page.appendChild(foot);
  page.appendChild(appCredit("rc-credit"));
  book.appendChild(page);

  const wrap = el("div");
  const pw = el("div", { class: "preview-wrap" }), scaler = el("div", { class: "pv-scaler" });
  scaler.appendChild(book); pw.appendChild(scaler); wrap.appendChild(pw);
  attachPreviewScaler(pw, scaler, book);
  const bar = el("div", { class: "action-bar no-print" });
  const pdfB = iconLabelBtn({ class: "btn btn-primary", icon: "download", label: "PDF" });
  pdfB.addEventListener("click", async () => {
    const done = busyBtn(pdfB, "Generating…");
    try { if (!(await ensurePdfLibs())) return; const { pdf, blob } = await receiptPdfBlob(page); const name = `${safeFilePart(refund.refundNo, 30)}_${safeFilePart(c.companyName, 40)}.pdf`; const saved = await writeToFolder(blob, name); if (saved) toast(`Saved to "${saved.name}"`); else { pdf.save(name); toast("Voucher downloaded"); } }
    catch (e) { console.error(e); toast("Couldn't make the PDF", "err"); } finally { done(); }
  });
  bar.appendChild(pdfB);
  bar.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => confirmModal(`Cancel refund ${refund.refundNo} of ${cur} ${fmt(refund.amount)}? The money goes back to ${c.companyName}'s advance.`, () => {
    cancelRefund(c, refund); saveDB(); closeModal(); render(); toast("Refund cancelled");
  }, { title: "Cancel refund?", confirmLabel: "Cancel refund" }) }, "Cancel refund"));
  bar.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: closeModal }, "Close"));
  wrap.appendChild(bar);
  openModal(`Refund ${refund.refundNo}`, wrap, { page: true, wide: true, guard: false });
};

// ---- supplier payments -----------------------------------------------------------------
const purchasePayments = (p) => (Array.isArray(p.payments) ? p.payments : []);
const purchasePaid = (p) => round2(purchasePayments(p).reduce((s, x) => s + (Number(x.amount) || 0), 0));
const purchaseDue = (p) => Math.max(0, round2(purchaseTotal(p) - purchasePaid(p)));
const purchaseState = (p) => purchaseDue(p) <= 0.005 ? "paid" : purchasePaid(p) > 0 ? "part" : "unpaid";
// What you owe each supplier: name, bills, due, and the oldest unpaid bill's date.
const supplierBalances = () => {
  const by = new Map();
  bizPurchases().forEach(p => {
    const k = (p.supplier || "").trim() || "(no name)";
    const r = by.get(k) || { name: k, bills: 0, total: 0, due: 0, oldest: "" };
    r.bills++; r.total = round2(r.total + purchaseTotal(p)); r.due = round2(r.due + purchaseDue(p));
    if (purchaseDue(p) > 0 && (!r.oldest || p.date < r.oldest)) r.oldest = p.date;
    by.set(k, r);
  });
  return [...by.values()].sort((a, b) => b.due - a.due);
};
// Pay one bill, or (with no bill) a supplier's bills oldest first.
const openPaySupplier = (supplier, bill, done) => {
  const cur = activeBiz().currency || "NPR";
  const bills = bill ? [bill] : bizPurchases().filter(p => (p.supplier || "").trim() === supplier && purchaseDue(p) > 0).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const due = round2(bills.reduce((s, p) => s + purchaseDue(p), 0));
  if (due <= 0) { toast(`Nothing is owed to ${supplier}`, "err"); return; }
  const st = { amount: due, date: today(), method: "Bank transfer", note: "" };
  const w = el("form", { autocomplete: "off" });
  w.appendChild(el("div", { class: "hint", style: { marginBottom: "10px" } }, bill
    ? `Bill ${bill.billNo || ""} of ${bill.date} from ${supplier}: ${cur} ${fmt(due)} still to pay.`
    : `You owe ${supplier} ${cur} ${fmt(due)} on ${bills.length} bill${bills.length === 1 ? "" : "s"}. The payment pays the oldest first.`));
  w.appendChild(el("div", { class: "row pair" }, [inputField(`Amount (${cur})`, "amount", st, { type: "number" }), inputField("Date paid", "date", st, { type: "date" })]));
  const chq = chequeFields(st);
  w.appendChild(selectField("Paid by", "method", st, PAYMENT_METHODS, { size: "m", onChange: () => chq.sync() }));
  w.appendChild(chq.el);
  w.appendChild(inputField("Reference (optional)", "note", st));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Record payment"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    const amt = round2(Number(st.amount) || 0);
    if (amt <= 0) { toast("Enter the amount paid", "err"); return; }
    if (amt > due + 0.005) { toast(`That's more than you owe (${cur} ${fmt(due)})`, "err"); return; }
    if (st.method === "Cheque" && !String(st.cheque.no || "").trim()) { toast("Enter the cheque number", "err"); return; }
    let left = amt;
    const voucher = uid("spay");
    bills.forEach(p => {
      if (left <= 0) return;
      const take = round2(Math.min(left, purchaseDue(p)));
      p.payments = purchasePayments(p).concat([{ id: uid("pp"), date: st.date, amount: take, method: st.method, note: String(st.note || "").trim(), cheque: st.method === "Cheque" ? { ...st.cheque } : undefined, voucher }]);
      left = round2(left - take);
    });
    saveDB(); closeModal();
    toast(`Paid ${supplier} ${cur} ${fmt(amt)}`);
    if (done) done(); else render();
  });
  openModal("Pay supplier — " + supplier, w, { guard: false });
};

const renderPayablesSection = (cur) => {
  const s = repSection("Money you owe suppliers");
  const rows = supplierBalances().filter(r => r.due > 0);
  if (!rows.length) { s.appendChild(el("p", { class: "dash-empty" }, bizPurchases().length ? "Nothing owed: every purchase bill is paid." : "Add purchase bills (VAT registers → Purchase bills) to track what you owe.")); return s; }
  const total = round2(rows.reduce((a, r) => a + r.due, 0));
  s.appendChild(repTable(rows, [
    ["Supplier", r => r.name, { cls: "strong" }],
    ["Bills", r => r.bills, { num: true }],
    ["Oldest unpaid", r => r.oldest || "—"],
    ["Owed", r => fmt(r.due), { num: true, cls: "strong" }],
  ], (r) => openPaySupplier(r.name, null)));
  s.appendChild(el("p", { class: "dash-note" }, `${cur} ${fmt(total)} owed to suppliers in all. Tap a supplier to record a payment.`));
  return s;
};

// ---- recurring invoices --------------------------------------------------------------
// An invoice set to repeat makes a fresh copy (new number, dated the day it is
// due) each period — monthly rent, an annual service. Copies are made when the
// app is opened on or after that day, as drafts to check and send.
const REPEAT_EVERY = { month: ["Every month", 1], quarter: ["Every 3 months", 3], half: ["Every 6 months", 6], year: ["Every year", 12] };
const addMonthsIso = (iso, n) => {
  const d = parseLocalDate(iso), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return localISODate(d);
};
const nextRepeatDate = (iso, every) => addMonthsIso(iso, (REPEAT_EVERY[every] || REPEAT_EVERY.month)[1]);
const REPEATABLE = ["INV", "PI", "QT"];

const makeRepeatCopy = (src, date) => {
  const biz = db.businesses.find(b => b.id === src.businessId) || activeBiz();
  const cfg = DOC_TYPES[src.type];
  let seq = nextSeqFor(biz, src.type, date);
  // Never reuse a number already on another document of this business.
  const taken = new Set(db.documents.filter(x => x.businessId === src.businessId).map(x => x.number));
  const fmtStr = biz[cfg.fmtKey] || cfg.defaultFmt;
  while (taken.has(formatDocNumber(fmtStr, seq, date, biz.shortCode || ""))) seq++;
  const copy = JSON.parse(JSON.stringify(src));
  ["payments", "printLog", "repeat", "lastReminder", "fromDoc", "_editing"].forEach(k => delete copy[k]);
  copy.id = uid("doc");
  copy.number = formatDocNumber(fmtStr, seq, date, biz.shortCode || "");
  copy.date = date;
  copy.dueDate = typeof dueDateFor === "function" ? dueDateFor(biz, src.type, date) : "";
  if (cfg.hasExpiry) copy.expiryDate = addDays(date, Number(biz[cfg.validityKey] ?? cfg.defaultValidity) || cfg.defaultValidity);
  copy.status = "Draft";
  copy.fromRepeat = { id: src.id, number: src.number };
  copy.createdAt = copy.updatedAt = new Date().toISOString();
  computeDocTotals(copy);
  biz[cfg.seqKey] = seq + 1;
  recordSeqFY(biz, src.type, date);
  db.documents.push(copy);
  return copy;
};
// Make every copy that has come due. At most a year's worth per document at
// once, so an app left closed for long doesn't flood the list.
const runRecurring = () => {
  const made = [];
  const t = today();
  db.documents.filter(d => d.repeat && d.repeat.on && d.status !== "Cancelled").forEach(src => {
    let guard = 0;
    while (src.repeat.on && src.repeat.next && src.repeat.next <= t && guard < 12) {
      made.push(makeRepeatCopy(src, src.repeat.next));
      src.repeat.next = nextRepeatDate(src.repeat.next, src.repeat.every);
      if (src.repeat.left != null) { src.repeat.left--; if (src.repeat.left <= 0) src.repeat.on = false; }
      guard++;
    }
  });
  return made;
};
const openRepeatSettings = (d, done) => {
  const r = d.repeat && d.repeat.on ? { ...d.repeat } : { every: "month", next: nextRepeatDate(d.date || today(), "month"), times: "" };
  const st = { every: r.every, next: r.next, times: r.left != null ? String(r.left) : "" };
  const w = el("form", { autocomplete: "off" });
  w.appendChild(el("div", { class: "hint", style: { marginBottom: "10px" } }, `A new copy of ${docLabel(d)} — same customer, items and prices, its own number — is made as a draft on each date. You check it and send it.`));
  const ev = el("div", { class: "field" });
  ev.appendChild(el("label", { for: "rep-every" }, "Repeat"));
  const sel = el("select", { id: "rep-every", onchange: (e) => { st.every = e.target.value; } });
  Object.entries(REPEAT_EVERY).forEach(([k, [l]]) => sel.appendChild(el("option", { value: k, selected: st.every === k }, l)));
  ev.appendChild(sel);
  w.appendChild(el("div", { class: "row pair" }, [ev, inputField("Next copy on", "next", st, { type: "date" })]));
  w.appendChild(inputField("Stop after (copies)", "times", st, { type: "number", placeholder: "No end" }));
  w.appendChild(el("div", { class: "hint", style: { margin: "-4px 0 8px" } }, "Leave empty to keep repeating until you stop it."));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  if (d.repeat && d.repeat.on) bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => { d.repeat.on = false; saveDB(); closeModal(); toast("Stopped repeating"); if (done) done(); } }, "Stop repeating"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Save"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!st.next) { toast("Pick the date of the next copy", "err"); return; }
    const times = parseInt(st.times, 10);
    d.repeat = { on: true, every: st.every, next: st.next, left: times > 0 ? times : null };
    saveDB(); closeModal();
    toast(`${docLabel(d)} repeats ${REPEAT_EVERY[st.every][0].toLowerCase()}; next copy on ${st.next}`);
    const made = runRecurring(); if (made.length) { saveDB(); toast(`${made.length} cop${made.length === 1 ? "y" : "ies"} made now (${made.map(docLabel).join(", ")})`, "ok", 6000); }
    if (done) done();
  });
  openModal("Repeat " + docLabel(d), w, { guard: false });
};
// The line under a document saying whether it repeats.
const renderRepeatPanel = (d, redraw) => {
  if (!REPEATABLE.includes(d.type) || !d.id) return null;
  const box = el("div", { class: "repeat-panel no-print" });
  if (d.repeat && d.repeat.on) {
    box.appendChild(el("span", {}, `↻ Repeats ${REPEAT_EVERY[d.repeat.every][0].toLowerCase()} · next copy on ${d.repeat.next}` + (d.repeat.left != null ? ` · ${d.repeat.left} left` : "")));
    box.appendChild(el("button", { type: "button", class: "li-note-reset", onclick: () => openRepeatSettings(d, redraw) }, "Change"));
  } else {
    box.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => openRepeatSettings(d, redraw) }, "↻ Repeat this " + DOC_TYPES[d.type].label.toLowerCase() + "…"));
  }
  if (d.fromRepeat) box.appendChild(el("span", { class: "hint" }, `Made automatically from ${d.fromRepeat.number}.`));
  return box;
};

// ---- daybook ----------------------------------------------------------------------------
// One day on a page: documents made, money in (by how it came), money out
// (refunds, supplier payments), purchase bills — and what's left in cash.
const daybookData = (day) => {
  const docs = bizDocs().filter(d => d.date === day && d.status !== "Draft");
  const moneyIn = [], moneyOut = [];
  bizCustomers().forEach(c => {
    receiptsOf(c).filter(r => r.date === day).forEach(r => moneyIn.push({ what: `${r.no || "Receipt"} · ${c.companyName}`, method: r.method || "Other", amount: r.total, key: r.key }));
    customerRefunds(c).filter(r => r.date === day).forEach(r => moneyOut.push({ what: `${r.refundNo} · refund to ${c.companyName}`, method: r.method || "Other", amount: r.amount }));
  });
  bizPurchases().forEach(p => purchasePayments(p).filter(x => x.date === day).forEach(x => moneyOut.push({ what: `${p.supplier}${p.billNo ? " · bill " + p.billNo : ""}`, method: x.method || "Other", amount: Number(x.amount) || 0 })));
  const bills = bizPurchases().filter(p => p.date === day);
  const byMethod = new Map();
  moneyIn.forEach(x => { const m = byMethod.get(x.method) || { in: 0, out: 0 }; m.in = round2(m.in + x.amount); byMethod.set(x.method, m); });
  moneyOut.forEach(x => { const m = byMethod.get(x.method) || { in: 0, out: 0 }; m.out = round2(m.out + x.amount); byMethod.set(x.method, m); });
  return { docs, moneyIn, moneyOut, bills, byMethod };
};
const openDaybook = (day = today()) => {
  const biz = activeBiz(), cur = biz.currency || "NPR";
  const dd = daybookData(day);
  const wrap = el("div");
  const nav = el("div", { class: "list-tools no-print", style: { flexWrap: "wrap" } });
  const go = (iso) => { closeModal(); openDaybook(iso); };
  nav.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => go(addDays(day, -1)) }, "‹ Previous day"));
  nav.appendChild(el("input", { type: "date", value: day, "aria-label": "Day", onchange: (e) => e.target.value && go(e.target.value) }));
  if (day < today()) nav.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => go(addDays(day, 1)) }, "Next day ›"));
  if (day !== today()) nav.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => go(today()) }, "Today"));
  wrap.appendChild(nav);
  const rpt = el("div", { class: "report-doc" });
  const head = el("div", { class: "rpt-head" });
  head.appendChild(el("div", { class: "rpt-biz" }, biz.name || ""));
  head.appendChild(el("div", { class: "rpt-title" }, "Daybook"));
  head.appendChild(el("div", { class: "rpt-date" }, docDate(day, biz)));
  rpt.appendChild(head);
  const sec = (title, rows, cols, empty) => {
    const s = el("div", { class: "rpt-section" });
    s.appendChild(el("div", { class: "rpt-h" }, title));
    if (!rows.length) { s.appendChild(el("p", { class: "rpt-empty" }, empty)); rpt.appendChild(s); return; }
    const t = el("table", { class: "rpt-tbl stmt-tbl" });
    const hr = el("tr"); cols.forEach(([h, , num]) => hr.appendChild(el("th", { class: num ? "num" : "" }, h))); t.appendChild(hr);
    rows.forEach(r => { const tr = el("tr"); cols.forEach(([, f, num]) => tr.appendChild(el("td", { class: num ? "num" : "" }, String(f(r))))); t.appendChild(tr); });
    s.appendChild(t);
    rpt.appendChild(s);
  };
  const sumIn = round2(dd.moneyIn.reduce((a, x) => a + x.amount, 0)), sumOut = round2(dd.moneyOut.reduce((a, x) => a + x.amount, 0));
  const methods = [...dd.byMethod.entries()].map(([m, v]) => ({ m, in: v.in, out: v.out, net: round2(v.in - v.out) }));
  sec("Money in and out, by how it was paid", methods.concat(methods.length ? [{ m: "Total", in: sumIn, out: sumOut, net: round2(sumIn - sumOut) }] : []),
    [["How", r => r.m], ["In", r => r.in ? fmt(r.in) : "", 1], ["Out", r => r.out ? fmt(r.out) : "", 1], ["Net", r => fmt(r.net), 1]], "No money in or out recorded on this day.");
  sec(`Money received · ${cur} ${fmt(sumIn)}`, dd.moneyIn, [["Receipt", r => r.what], ["How", r => r.method], ["Amount", r => fmt(r.amount), 1]], "None.");
  sec(`Money paid out · ${cur} ${fmt(sumOut)}`, dd.moneyOut, [["To", r => r.what], ["How", r => r.method], ["Amount", r => fmt(r.amount), 1]], "None.");
  sec(`Documents · ${dd.docs.length}`, dd.docs, [["Document", d => docLabel(d)], ["Customer", d => custName(d.customerId)], ["Status", d => d.status], ["Total", d => DOC_TYPES[d.type].hidePrices ? "" : fmt(d.totals?.total || 0), 1]], "No documents dated this day (drafts are left out).");
  if (dd.bills.length) sec(`Purchase bills · ${dd.bills.length}`, dd.bills, [["Supplier", p => p.supplier + (p.billNo ? " · " + p.billNo : "")], ["VAT", p => fmt(p.vat), 1], ["Total", p => fmt(purchaseTotal(p)), 1]], "");
  const cash = dd.byMethod.get("Cash");
  rpt.appendChild(el("div", { class: "stmt-total" }, [el("span", {}, "Cash in hand from today's entries"), el("strong", {}, `${cur} ${fmt(cash ? round2(cash.in - cash.out) : 0)}`)]));
  rpt.appendChild(appCredit("rpt-credit"));
  wrap.appendChild(rpt);
  const bar = el("div", { class: "action-bar no-print" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Close"));
  const pdfB = el("button", { class: "btn btn-primary" }, ic("download", "PDF"));
  pdfB.addEventListener("click", () => downloadReportPDF(rpt, `daybook_${day}.pdf`, pdfB));
  bar.appendChild(pdfB);
  wrap.appendChild(bar);
  openModal("Daybook — " + day, wrap, { page: true, wide: true, guard: false });
};
