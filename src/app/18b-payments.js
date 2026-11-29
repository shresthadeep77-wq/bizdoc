// ==================== PAYMENTS, STATEMENTS, MONEY OWED ====================
// Payments are recorded against tax invoices: part or whole, with the date and
// how they came in. A credit note made from an invoice also brings its balance
// down. Everything else — the Paid status, overdue, the customer statement,
// "money owed" in Reports — is worked out from these, never typed twice.

const PAYMENT_METHODS = ["Cash", "Bank transfer", "Cheque", "eSewa", "Khalti", "Fonepay", "Other"];
const docPayments = (d) => (Array.isArray(d.payments) ? d.payments : []);
const paidOn = (d) => round2(docPayments(d).reduce((s, p) => s + (Number(p.amount) || 0), 0));
// Credit notes made from this invoice that have been issued. A draft or
// cancelled one does not change what is owed — the same rule as invoices,
// the statement and the registers.
const liveCreditNotesFor = (d) => db.documents.filter(x => x.type === "CN" && x.fromDoc && x.fromDoc.id === d.id && x.status !== "Cancelled");
const allCreditNotesFor = (d) => db.documents.filter(x => x.type === "CN" && x.fromDoc && x.fromDoc.id === d.id);
const creditNotesFor = (d) => allCreditNotesFor(d).filter(x => x.status !== "Cancelled" && x.status !== "Draft");
const creditedOn = (d) => round2(creditNotesFor(d).reduce((s, x) => s + (Number(x.totals && x.totals.total) || 0), 0));
const balanceDue = (d) => d.type !== "INV" ? 0 : Math.max(0, round2((Number(d.totals && d.totals.total) || 0) - paidOn(d) - creditedOn(d)));
// "unpaid" | "part" | "paid" for a tax invoice, null for anything else.
const payState = (d) => {
  if (d.type !== "INV") return null;
  if (balanceDue(d) <= 0.005) return "paid";
  return paidOn(d) + creditedOn(d) > 0 ? "part" : "unpaid";
};
// Keep the status in step with the money: fully paid → Paid; a payment
// removed again → back to Sent.
const syncPaidStatus = (d) => {
  if (d.type !== "INV" || d.status === "Cancelled") return;
  if (payState(d) === "paid") d.status = "Paid";
  else if (d.status === "Paid") d.status = "Sent";
};

// ---- record a payment ----------------------------------------------------------
const openRecordPayment = (d, done) => {
  const cur = d.currency || activeBiz().currency || "NPR";
  const bal = balanceDue(d);
  const st = { amount: bal, date: today(), method: "Bank transfer", note: "" };
  const w = el("form", { autocomplete: "off" });
  w.appendChild(el("div", { class: "hint", style: { marginBottom: "10px" } }, `${docLabel(d)} · balance due ${cur} ${fmt(bal)}`));
  w.appendChild(el("div", { class: "row pair" }, [
    inputField(`Amount (${cur})`, "amount", st, { type: "number" }),
    inputField("Date received", "date", st, { type: "date" }),
  ]));
  const chq = chequeFields(st);
  w.appendChild(selectField("How it was paid", "method", st, PAYMENT_METHODS, { size: "m", onChange: () => chq.sync() }));
  w.appendChild(chq.el);
  w.appendChild(inputField("Reference (optional)", "note", st, { placeholder: "Transaction ID, remarks…" }));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Record payment"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    const amt = round2(Number(st.amount) || 0);
    if (amt <= 0) { toast("Enter the amount received", "err"); return; }
    if (amt > bal + 0.005) { toast(`That's more than the balance due (${cur} ${fmt(bal)})`, "err"); return; }
    if (!st.date) { toast("Enter the date it was received", "err"); return; }
    if (st.method === "Cheque" && !String(st.cheque.no || "").trim()) { toast("Enter the cheque number", "err"); return; }
    const receiptId = uid("rcpt");
    d.payments = docPayments(d).concat([{ id: uid("pay"), amount: amt, date: st.date, method: st.method, note: String(st.note || "").trim(),
      receiptId, receiptNo: nextReceiptNo(activeBiz()), cheque: st.method === "Cheque" ? { ...st.cheque } : undefined }]);
    if (d.status === "Draft") d.status = "Sent"; // paid against, so it has been issued
    syncPaidStatus(d);
    saveDB(); closeModal();
    setTimeout(() => openReceipt(receiptId), 0);
    toast(payState(d) === "paid" ? `${docLabel(d)} is now paid in full` : `Recorded ${cur} ${fmt(amt)} · ${cur} ${fmt(balanceDue(d))} still due`);
    if (done) done();
  });
  openModal("Record a payment", w, { guard: false });
};

// The payments box under an invoice's preview.
const renderPaymentsPanel = (d) => {
  const box = el("section", { class: "pay-panel no-print", "aria-label": "Payments" });
  const draw = () => {
    box.innerHTML = "";
    const cur = d.currency || "NPR";
    const total = Number(d.totals && d.totals.total) || 0;
    const head = el("div", { class: "pay-head" });
    head.appendChild(el("h3", { class: "form-section-title", style: { margin: 0 } }, "Payments"));
    const state = payState(d);
    head.appendChild(el("span", { class: "status-badge st-" + (state === "paid" ? "Paid" : state === "part" ? "Part" : invoiceOverdueDays(d) ? "Overdue" : "Unpaid") },
      state === "paid" ? "Paid" : state === "part" ? "Part paid" : invoiceOverdueDays(d) ? "Overdue" : "Unpaid"));
    box.appendChild(head);
    const sums = el("dl", { class: "pay-sums" });
    const sum = (k, v, cls) => { sums.appendChild(el("dt", {}, k)); sums.appendChild(el("dd", { class: cls || "" }, v)); };
    sum("Invoice total", `${cur} ${fmt(total)}`);
    if (paidOn(d)) sum("Received", `− ${cur} ${fmt(paidOn(d))}`);
    if (creditedOn(d)) sum("Credit notes", `− ${cur} ${fmt(creditedOn(d))}`);
    sum("Balance due", `${cur} ${fmt(balanceDue(d))}`, "strong");
    if (d.dueDate) sum("Due", docDate(d.dueDate, activeBiz()) + (invoiceOverdueDays(d) ? ` · ${invoiceOverdueDays(d)} days late` : ""));
    box.appendChild(sums);
    const list = docPayments(d).slice().sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    if (list.length) {
      const ul = el("ul", { class: "pay-list" });
      list.forEach(p => {
        const li = el("li");
        li.appendChild(el("span", { class: "pay-when" }, p.date));
        li.appendChild(el("span", { class: "pay-how" }, [p.receiptNo, chequeText(p) || p.method, p.note].filter(Boolean).join(" · ")));
        if (!p.fromCredit) li.appendChild(el("button", { type: "button", class: "btn-icon", title: "Receipt", "aria-label": `Receipt for ${fmt(p.amount)} on ${p.date}`,
          onclick: () => openReceipt(p.receiptId || p.id) }, ic("receipt")));
        li.appendChild(el("span", { class: "pay-amt" }, `${cur} ${fmt(p.amount)}`));
        li.appendChild(el("button", { type: "button", class: "btn-icon danger", title: "Remove this payment", "aria-label": `Remove payment of ${fmt(p.amount)} on ${p.date}`,
          onclick: () => confirmModal(`Remove the payment of ${cur} ${fmt(p.amount)} received on ${p.date}?`, () => {
            removeInvoicePayment(d, p); saveDB(); draw();
            toast("Payment removed");
          }, { title: "Remove payment?", confirmLabel: "Remove" }) }, ic("trash")));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    allCreditNotesFor(d).filter(cn => cn.status !== "Cancelled").forEach(cn => box.appendChild(el("div", { class: "hint" },
      `Credit note ${docLabel(cn)} on ${cn.date}: ${cur} ${fmt(cn.totals?.total || 0)}` + (cn.status === "Draft" ? " — still a draft, so not taken off yet. Mark it Sent once you give it to the customer." : ""))));
    const acts = el("div", { class: "list-tools", style: { marginTop: "10px", flexWrap: "wrap" } });
    if (balanceDue(d) > 0 && d.status !== "Cancelled") {
      acts.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: () => openRecordPayment(d, draw) }, ic("plusCircle", "Record payment")));
      const cust = db.customers.find(c => c.id === d.customerId);
      if (cust && creditLeft(cust) > 0 && d.status !== "Draft") acts.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => {
        const used = applyCreditToInvoice(cust, d); saveDB(); draw();
        toast(`Used ${cur} ${fmt(used)} of ${cust.companyName}'s advance`);
      } }, `Use advance (${cur} ${fmt(creditLeft(cust))})`));
      if (cust && cust.phone) acts.appendChild(el("button", { type: "button", class: "btn btn-green", onclick: () => sendPaymentReminder(d, cust) }, ic("whatsapp", "Send reminder")));
    }
    if (acts.childNodes.length) box.appendChild(acts);
  };
  draw();
  return box;
};

// ---- payment reminder ------------------------------------------------------------
// A polite WhatsApp message with what's due and how to pay.
const paymentDetailsText = (biz) => {
  const lines = [];
  const bank = banksForDoc({}, biz)[0];
  if (bank) {
    lines.push("Bank: " + [bank.bankName, bank.branch].filter(Boolean).join(", "));
    if (bank.accountName) lines.push("A/C name: " + bank.accountName);
    if (bank.accountNumber) lines.push("A/C no: " + bank.accountNumber);
  }
  shownWallets(biz).forEach(w => { if (w.number) lines.push(`${w.provider || "Wallet"}: ${w.number}`); });
  return lines;
};
const sendPaymentReminder = (d, cust) => {
  const biz = activeBiz();
  const cur = d.currency || "NPR";
  const late = invoiceOverdueDays(d);
  const lines = [
    `Dear ${cust.contactName || cust.companyName},`,
    "",
    `A friendly reminder about invoice ${docLabel(d)} dated ${d.date}.`,
    `Balance due: ${cur} ${fmt(balanceDue(d))}` + (d.dueDate ? (late ? ` (was due on ${d.dueDate})` : ` (due on ${d.dueDate})`) : ""),
  ];
  const pay = paymentDetailsText(biz);
  if (pay.length) lines.push("", "You can pay to:", ...pay);
  lines.push("", "If you have already paid, please ignore this message. Thank you!", biz.name || "");
  if (biz.phone) lines.push(biz.phone);
  const phone = String(cust.phone || "").replace(/[^0-9]/g, "");
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
  d.lastReminder = today(); saveDB();
  track("payment.reminder", {});
};

// ---- customer account ------------------------------------------------------------
// What a customer owes is: their opening balance (from before the app), plus
// sent tax invoices, less payments, credit notes and advances received.
//
// - Opening balance: c.opening = { amount, date, payments: [] }. It takes
//   payments like an invoice.
// - Advances: c.credits = [{ id, date, amount, remaining, method, note }] —
//   money received with nothing (left) to pay. Applying one to an invoice adds
//   a payment there marked fromCredit; the statement counts the money once,
//   on the day it was received.
const openingOf = (c) => (c && c.opening && Number(c.opening.amount) > 0 ? c.opening : null);
const openingDue = (c) => { const o = openingOf(c); return o ? Math.max(0, round2(Number(o.amount) - (o.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0))) : 0; };
const customerCredits = (c) => (Array.isArray(c.credits) ? c.credits : []);
const creditLeft = (c) => round2(customerCredits(c).reduce((s, x) => s + (Number(x.remaining) || 0), 0));
// Sent, unpaid tax invoices for a customer, oldest first.
const openInvoicesOf = (c) => bizDocs()
  .filter(d => d.customerId === c.id && d.type === "INV" && d.status !== "Draft" && d.status !== "Cancelled" && balanceDue(d) > 0)
  .sort((a, b) => (a.date || "").localeCompare(b.date || "") || String(a.number).localeCompare(String(b.number)));
// What a customer owes is exactly their statement's balance — one source, so
// the customer page, the statement and money owed can never disagree.
const customerOwes = (c) => customerLedger(c).balance;

// One payment from a customer, spread over what they owe: the opening balance
// first, then invoices oldest first. Anything left over is kept as an advance.
const receiveCustomerPayment = (c, { amount, date, method, note, cheque }) => {
  let left = round2(amount);
  const receiptId = uid("rcpt");
  const receiptNo = nextReceiptNo(activeBiz());
  const applied = [];
  applied.receiptId = receiptId;
  const piece = (amt) => ({ id: uid("pay"), amount: amt, date, method, note, receiptId, receiptNo, cheque: cheque || undefined });
  if (openingDue(c) > 0 && left > 0) {
    const amt = Math.min(left, openingDue(c));
    c.opening.payments = (c.opening.payments || []).concat([piece(amt)]);
    applied.push(["Opening balance", amt]); left = round2(left - amt);
  }
  for (const d of openInvoicesOf(c)) {
    if (left <= 0) break;
    const amt = Math.min(left, balanceDue(d));
    d.payments = docPayments(d).concat([piece(amt)]);
    syncPaidStatus(d);
    applied.push([docLabel(d), amt]); left = round2(left - amt);
  }
  if (left > 0) {
    c.credits = customerCredits(c).concat([{ id: uid("adv"), date, amount: left, remaining: left, method, note, receiptId, receiptNo, cheque: cheque || undefined }]);
    applied.push(["Kept as advance", left]);
  }
  return applied;
};

// Use a customer's advance on one invoice.
const applyCreditToInvoice = (c, d) => {
  let need = balanceDue(d);
  const used = [];
  customerCredits(c).filter(x => x.remaining > 0).sort((a, b) => (a.date || "").localeCompare(b.date || "")).forEach(x => {
    if (need <= 0) return;
    const amt = round2(Math.min(need, x.remaining));
    x.remaining = round2(x.remaining - amt);
    d.payments = docPayments(d).concat([{ id: uid("pay"), amount: amt, date: today(), method: "Advance", note: `advance of ${x.date}`, fromCredit: x.id }]);
    need = round2(need - amt);
    used.push(amt);
  });
  syncPaidStatus(d);
  return round2(used.reduce((a, b) => a + b, 0));
};
// Taking a payment off an invoice: one that came from an advance goes back to it.
const removeInvoicePayment = (d, p) => {
  d.payments = docPayments(d).filter(x => x.id !== p.id);
  if (p.fromCredit) {
    const c = db.customers.find(x => x.id === d.customerId);
    const cr = c && customerCredits(c).find(x => x.id === p.fromCredit);
    if (cr) cr.remaining = round2((Number(cr.remaining) || 0) + (Number(p.amount) || 0));
  }
  syncPaidStatus(d);
};

// ---- customer statement --------------------------------------------------------------
// Opening balance, invoices, credit notes, payments and advances, oldest first,
// with the running balance. A start date folds everything before it into one
// "balance brought forward" line.
const customerLedger = (c, from) => {
  const rows = [];
  const o = openingOf(c);
  if (o) {
    rows.push({ date: o.date || "", what: "Opening balance", debit: Number(o.amount) || 0, credit: 0 });
    (o.payments || []).forEach(p => rows.push({ date: p.date, what: "Payment" + (p.method ? ` · ${p.method}` : "") + (p.note ? ` · ${p.note}` : ""), debit: 0, credit: Number(p.amount) || 0, receiptId: p.receiptId }));
  }
  bizDocs().filter(d => d.customerId === c.id && d.status !== "Cancelled" && d.status !== "Draft" && (d.type === "INV" || d.type === "CN")).forEach(d => {
    const total = Number(d.totals && d.totals.total) || 0;
    if (d.type === "INV") {
      rows.push({ date: d.date, what: `Invoice ${docLabel(d)}`, debit: total, credit: 0, doc: d });
      // Payments from an advance were counted when the advance came in.
      docPayments(d).filter(p => !p.fromCredit).forEach(p => rows.push({ date: p.date, what: `Payment · ${docLabel(d)}` + (p.method ? ` · ${p.method}` : "") + (p.note ? ` · ${p.note}` : ""), debit: 0, credit: Number(p.amount) || 0, doc: d, receiptId: p.receiptId }));
    } else {
      rows.push({ date: d.date, what: `Credit note ${docLabel(d)}` + (d.fromDoc ? ` for ${d.fromDoc.number}` : ""), debit: 0, credit: total, doc: d });
    }
  });
  (Array.isArray(c.bounced) ? c.bounced : []).forEach(b => rows.push({ date: b.date, what: `Cheque bounced: ${chequeText(b) || "cheque"} for ${fmt(b.amount)} (receipt ${b.receiptNo || "—"} of ${b.received || "—"}) — the payment is cancelled`, debit: 0, credit: 0 }));
  customerRefunds(c).forEach(r => rows.push({ date: r.date, what: `Refund paid · ${r.refundNo}${chequeText(r) ? " · " + chequeText(r) : r.method ? " · " + r.method : ""}${r.note ? " · " + r.note : ""}`, debit: Number(r.amount) || 0, credit: 0, refund: true }));
  customerCredits(c).forEach(x => rows.push({ date: x.date, what: "Advance received" + (x.method ? ` · ${x.method}` : "") + (x.note ? ` · ${x.note}` : ""), debit: 0, credit: Number(x.amount) || 0, receiptId: x.receiptId }));
  // One payment spread over several invoices is one line, as the customer
  // sees it: "Payment 6,000 (opening balance 5,000; INV-… 1,000)".
  const groups = new Map();
  const merged = [];
  rows.forEach(r => {
    if (!r.receiptId) { merged.push(r); return; }
    const g = groups.get(r.receiptId);
    const part = r.what.startsWith("Advance") ? "advance" : r.doc ? docLabel(r.doc) : "opening balance";
    if (!g) {
      const row = { ...r, parts: [[part, r.credit]] };
      groups.set(r.receiptId, row); merged.push(row);
    } else { g.credit = round2(g.credit + r.credit); g.parts.push([part, r.credit]); }
  });
  merged.forEach(r => {
    if (!r.parts || r.parts.length < 2) return;
    const how = r.what.split(" · ").filter(x => !/^(Payment|Advance received|INV|CN)/.test(x) && x !== (r.doc ? docLabel(r.doc) : "")).join(" · ");
    r.what = "Payment" + (how ? " · " + how : "") + " (" + r.parts.map(([l, v]) => l + " " + fmt(v)).join("; ") + ")";
  });
  rows.length = 0; rows.push(...merged);
  // Same day: invoices first, then money received, then refunds paid out.
  const rank = (r) => r.refund ? 2 : r.debit > 0 ? 0 : 1;
  rows.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (rank(a) - rank(b)));
  let bal = 0;
  rows.forEach(r => { bal = round2(bal + r.debit - r.credit); r.balance = bal; });
  if (!from) return { rows, balance: bal };
  const before = rows.filter(r => (r.date || "") < from), after = rows.filter(r => (r.date || "") >= from);
  const bf = before.length ? before[before.length - 1].balance : 0;
  const out = [{ date: from, what: "Balance brought forward", debit: bf > 0 ? bf : 0, credit: bf < 0 ? -bf : 0, balance: bf, carried: true }].concat(after);
  return { rows: out, balance: bal };
};
const openCustomerStatement = (c, from = "") => {
  const biz = activeBiz();
  const cur = biz.currency || "NPR";
  const { rows, balance } = customerLedger(c, from);
  const wrap = el("div");
  // The period: everything, or from a date (with the balance brought forward).
  const range = el("div", { class: "list-tools no-print", style: { flexWrap: "wrap" } });
  const fy = adToBs(today()) ? bsToAd(adToBs(today()).m >= 4 ? adToBs(today()).y : adToBs(today()).y - 1, 4, 1) : "";
  const fromSel = el("select", { "aria-label": "Statement period", onchange: (e) => { closeModal(); openCustomerStatement(c, e.target.value); } });
  const monthStart = today().slice(0, 8) + "01";
  const opts = [["", "Everything to date"]];
  if (fy) opts.push([fy, "This fiscal year (from " + fy + ")"]);
  opts.push([monthStart, "This month"]);
  if (from && !opts.some(([v]) => v === from)) opts.push([from, "From " + from]);
  opts.forEach(([v, l]) => fromSel.appendChild(el("option", { value: v, selected: v === from }, l)));
  range.appendChild(fromSel);
  const fromInp = el("input", { type: "date", value: from || "", "aria-label": "From date", onchange: (e) => { closeModal(); openCustomerStatement(c, e.target.value); } });
  range.appendChild(el("label", { class: "hint", style: { display: "flex", alignItems: "center", gap: "6px" } }, ["or from", fromInp]));
  wrap.appendChild(range);

  const rpt = el("div", { class: "report-doc" });
  const head = el("div", { class: "rpt-head" });
  head.appendChild(el("div", { class: "rpt-biz" }, biz.name || ""));
  head.appendChild(el("div", { class: "rpt-title" }, "Statement of account"));
  head.appendChild(el("div", { class: "rpt-date" }, (from ? `${docDate(from, biz)} to ` : "As of ") + docDate(today(), biz)));
  rpt.appendChild(head);
  const who = el("div", { class: "rpt-section" });
  who.appendChild(el("div", { class: "rpt-h" }, c.companyName));
  who.appendChild(el("div", {}, [c.contactName, c.phone, c.vatNo ? "VAT/PAN " + c.vatNo : ""].filter(Boolean).join(" · ")));
  rpt.appendChild(who);
  const sec = el("div", { class: "rpt-section" });
  if (!rows.length) sec.appendChild(el("p", {}, "Nothing yet: no opening balance, sent invoices or payments for this customer."));
  else {
    const t = el("table", { class: "rpt-tbl stmt-tbl" });
    const hr = el("tr");
    [["Date"], ["Details"], ["Invoiced", "num"], ["Paid / credited", "num"], ["Balance", "num"]].forEach(([h, cls]) => hr.appendChild(el("th", { class: cls || "" }, h)));
    t.appendChild(hr);
    rows.forEach(r => {
      const tr = el("tr", r.carried ? { class: "stmt-bf" } : {});
      tr.appendChild(el("td", {}, r.date ? docDate(r.date, biz) : "—"));
      tr.appendChild(el("td", {}, r.what));
      tr.appendChild(el("td", { class: "num" }, r.debit ? fmt(r.debit) : ""));
      tr.appendChild(el("td", { class: "num" }, r.credit ? fmt(r.credit) : ""));
      tr.appendChild(el("td", { class: "num" }, fmt(r.balance)));
      t.appendChild(tr);
    });
    sec.appendChild(t);
  }
  sec.appendChild(el("div", { class: "stmt-total" }, [el("span", {}, balance > 0 ? "Balance due" : balance < 0 ? "In advance (credit)" : "Settled"), el("strong", {}, `${cur} ${fmt(Math.abs(balance))}`)]));
  rpt.appendChild(sec);
  rpt.appendChild(appCredit("rpt-credit"));
  wrap.appendChild(rpt);
  const bar = el("div", { class: "action-bar no-print" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Close"));
  const pdfB = el("button", { class: "btn btn-primary" }, ic("download", "PDF"));
  pdfB.addEventListener("click", () => downloadReportPDF(rpt, `statement_${safeFilePart(c.companyName, 40)}_${today()}.pdf`, pdfB));
  bar.appendChild(pdfB);
  if (c.phone) bar.appendChild(el("button", { class: "btn btn-green keep-label", onclick: () => {
    const lines = [`Dear ${c.contactName || c.companyName},`, "", `Your account with ${biz.name} as of ${today()}:`, ""];
    if (openingDue(c) > 0) lines.push(`Opening balance: ${cur} ${fmt(openingDue(c))} due`);
    openInvoicesOf(c).forEach(d => lines.push(`${docLabel(d)} (${d.date}): ${cur} ${fmt(balanceDue(d))} due`));
    if (creditLeft(c) > 0) lines.push(`Advance with us: ${cur} ${fmt(creditLeft(c))}`);
    lines.push("", balance > 0 ? `Total balance due: ${cur} ${fmt(balance)}` : balance < 0 ? `You have ${cur} ${fmt(-balance)} in advance with us.` : "Your account is settled. Thank you!");
    const pay = paymentDetailsText(biz);
    if (balance > 0 && pay.length) lines.push("", "You can pay to:", ...pay);
    lines.push("", "Thank you!", biz.name || "");
    window.open(`https://wa.me/${String(c.phone).replace(/[^0-9]/g, "")}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
  } }, ic("whatsapp", "WhatsApp")));
  wrap.appendChild(bar);
  openModal(`Statement — ${c.companyName}`, wrap, { page: true, wide: true, guard: false });
};

// ---- money owed, by age (Reports) --------------------------------------------------
const AGE_BUCKETS = [["notdue", "Not yet due"], ["d30", "1–30 days late"], ["d60", "31–60"], ["d90", "61–90"], ["d90p", "Over 90"]];
const computeReceivables = () => {
  const byCust = new Map();
  const totals = { notdue: 0, d30: 0, d60: 0, d90: 0, d90p: 0, all: 0 };
  const add = (cid, amount, dueIso) => {
    if (amount <= 0) return;
    const late = Math.floor((parseLocalDate(today()) - parseLocalDate(dueIso || today())) / 86400000);
    const key = late <= 0 ? "notdue" : late <= 30 ? "d30" : late <= 60 ? "d60" : late <= 90 ? "d90" : "d90p";
    const row = byCust.get(cid) || { id: cid, name: custName(cid), notdue: 0, d30: 0, d60: 0, d90: 0, d90p: 0, all: 0, invoices: 0 };
    row[key] += amount; row.all += amount; row.invoices++;
    totals[key] += amount; totals.all += amount;
    byCust.set(cid, row);
  };
  bizCustomers().forEach(c => { if (openingDue(c) > 0) add(c.id, openingDue(c), c.opening.date); });
  bizDocs().filter(d => d.type === "INV" && d.status !== "Cancelled" && d.status !== "Draft").forEach(d => add(d.customerId, balanceDue(d), d.dueDate || d.date));
  // Each customer's total is their statement balance; advances and other
  // credits in their favour show as the difference.
  byCust.forEach(row => {
    const c = db.customers.find(x => x.id === row.id);
    if (!c) return;
    const owed = customerOwes(c);
    const cr = round2(row.all - owed);
    if (cr > 0.005) { row.credit = cr; totals.all = round2(totals.all - cr); row.all = owed; }
  });
  return { rows: [...byCust.values()].filter(r => r.all > 0.005).sort((a, b) => b.all - a.all), totals };
};
const renderReceivablesSection = (cur) => {
  const s = repSection("Money owed to you");
  const { rows, totals } = computeReceivables();
  if (!rows.length) { s.appendChild(el("p", { class: "dash-empty" }, "Nothing owed: every sent tax invoice and opening balance is paid.")); return s; }
  const kp = el("div", { class: "aging-strip" });
  AGE_BUCKETS.forEach(([k, l]) => {
    const b = el("div", { class: "aging-cell" + (k !== "notdue" && totals[k] ? " late" : "") });
    b.appendChild(el("div", { class: "aging-v" }, `${cur} ${shortMoney(totals[k])}`));
    b.appendChild(el("div", { class: "aging-l" }, l));
    kp.appendChild(b);
  });
  s.appendChild(kp);
  s.appendChild(repTable(rows, [
    ["Customer", r => r.name, { cls: "strong" }],
    ["Not due", r => r.notdue ? fmt(r.notdue) : "—", { num: true }],
    ["1–30", r => r.d30 ? fmt(r.d30) : "—", { num: true }],
    ["31–60", r => r.d60 ? fmt(r.d60) : "—", { num: true }],
    ["61–90", r => r.d90 ? fmt(r.d90) : "—", { num: true }],
    ["90+", r => r.d90p ? fmt(r.d90p) : "—", { num: true }],
    ["Advance", r => r.credit ? "− " + fmt(r.credit) : "—", { num: true }],
    ["Owed", r => fmt(r.all), { num: true, cls: "strong" }],
  ], (r) => { const c = db.customers.find(x => x.id === r.id); if (c) openCustomerStatement(c); }));
  s.appendChild(el("p", { class: "dash-note" }, `${cur} ${fmt(totals.all)} owed in all, after advances. Days late count from the due date (or the invoice date when there is none; the opening balance from its date). Tap a customer for their statement.`));
  return s;
};

// ==================== PURCHASES AND VAT REGISTERS ====================
// Supplier bills, kept so the purchase register (and the VAT you can claim
// back) can be made. Stored in db.purchases, per business.
const bizPurchases = () => (db.purchases || []).filter(p => p.businessId === db.activeBusinessId);
const purchaseTotal = (p) => round2((Number(p.taxable) || 0) + (Number(p.vat) || 0) + (Number(p.nonTaxable) || 0));

const openPurchaseForm = (existing, done) => {
  const biz = activeBiz();
  const rate = validTaxRate(biz.taxRate) ?? 13;
  const st = existing ? { ...existing } : { date: today(), billNo: "", supplier: "", supplierPan: "", taxable: 0, vat: 0, nonTaxable: 0, note: "" };
  let vatTouched = !!existing;
  const w = el("form", { autocomplete: "off" });
  const suppliers = [...new Set(bizPurchases().map(p => p.supplier).filter(Boolean))];
  w.appendChild(el("div", { class: "row pair" }, [inputField("Bill date", "date", st, { type: "date" }), inputField("Supplier's bill no.", "billNo", st)]));
  const supF = comboField("Supplier", "supplier", st, suppliers, { onChange: (v) => {
    const last = bizPurchases().slice().reverse().find(p => p.supplier === v && p.supplierPan);
    if (last && !st.supplierPan) { st.supplierPan = last.supplierPan; panInp.value = last.supplierPan; }
  } });
  const panF = inputField("Supplier PAN / VAT no.", "supplierPan", st);
  const panInp = panF.querySelector("input");
  w.appendChild(el("div", { class: "row pair" }, [supF, panF]));
  const totalLine = el("div", { class: "vat-here" });
  const vatF = inputField(`VAT`, "vat", st, { type: "number", onInput: () => { vatTouched = true; drawTotal(); } });
  const vatInp = vatF.querySelector("input");
  const taxF = inputField("Taxable amount (before VAT)", "taxable", st, { type: "number", onInput: () => {
    if (!vatTouched) { st.vat = round2((Number(st.taxable) || 0) * rate / 100); vatInp.value = st.vat; }
    drawTotal();
  } });
  w.appendChild(el("div", { class: "row pair" }, [taxF, vatF]));
  w.appendChild(inputField("Non-taxable amount (VAT-exempt items)", "nonTaxable", st, { type: "number", onInput: () => drawTotal() }));
  const drawTotal = () => { totalLine.textContent = `Bill total: ${biz.currency || "NPR"} ${fmt(purchaseTotal(st))}. VAT is filled in at ${rate}% of the taxable amount; change it to match the bill.`; };
  drawTotal();
  w.appendChild(totalLine);
  w.appendChild(inputField("Note (optional)", "note", st));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, existing ? "Save bill" : "Add bill"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!st.date) { toast("Enter the bill date", "err"); return; }
    if (!String(st.supplier || "").trim()) { toast("Enter the supplier", "err"); return; }
    if (purchaseTotal(st) <= 0) { toast("Enter the bill's amounts", "err"); return; }
    ["taxable", "vat", "nonTaxable"].forEach(k => st[k] = round2(Number(st[k]) || 0));
    if (!Array.isArray(db.purchases)) db.purchases = [];
    if (existing) Object.assign(existing, st);
    else db.purchases.push({ ...st, id: uid("pur"), businessId: db.activeBusinessId });
    saveDB(); closeModal();
    toast(existing ? "Bill saved" : "Purchase bill added");
    if (done) done();
  });
  openModal(existing ? "Edit purchase bill" : "Add a purchase bill", w);
};

// The B.S. months to choose from: this one and the 11 before it.
const recentBsMonths = () => {
  const now = adToBs(today());
  const out = [];
  if (!now) return out;
  let y = now.y, m = now.m;
  for (let i = 0; i < 12; i++) {
    const r = bsMonthRange(y, m);
    if (r.from) out.push({ key: `${y}-${pad2(m)}`, label: `${BS_MONTH_NAMES[m - 1]} ${y}`, ...r });
    m--; if (m < 1) { m = 12; y--; }
  }
  return out;
};
let registerMonth = null;

// A sales document's figures for the register. Credit notes count negative.
const salesRegisterRow = (d) => {
  const sign = d.type === "CN" ? -1 : 1;
  const t = d.totals || {};
  const groups = Array.isArray(t.taxGroups) ? t.taxGroups : null;
  const taxable = groups ? groups.filter(g => g.rate > 0).reduce((s, g) => s + (Number(g.taxable) || 0), 0) : (Number(t.tax) ? Number(t.taxable) || 0 : 0);
  const vat = Number(t.tax) || 0;
  const total = Number(t.total) || 0;
  const cust = db.customers.find(c => c.id === d.customerId);
  return {
    dateBs: bsIso(adToBs(d.date)) || "", date: d.date, number: d.number, type: d.type === "CN" ? "Credit note" : "Invoice",
    buyer: cust ? cust.companyName : "", buyerPan: cust ? cust.vatNo || "" : "",
    total: round2(sign * total), nonTaxable: round2(sign * (total - taxable - vat)), taxable: round2(sign * taxable), vat: round2(sign * vat), doc: d,
  };
};
const purchaseRegisterRow = (p) => ({
  dateBs: bsIso(adToBs(p.date)) || "", date: p.date, billNo: p.billNo, supplier: p.supplier, supplierPan: p.supplierPan,
  total: purchaseTotal(p), nonTaxable: Number(p.nonTaxable) || 0, taxable: Number(p.taxable) || 0, vat: Number(p.vat) || 0, p,
});

const renderRegistersSection = (cur) => {
  const s = repSection("VAT registers (sales and purchase books)");
  const months = recentBsMonths();
  if (!months.length) { s.appendChild(el("p", { class: "dash-empty" }, "Registers use Nepali (B.S.) months, which this app knows up to 2088 B.S.")); return s; }
  if (!registerMonth || !months.some(m => m.key === registerMonth)) registerMonth = months[0].key;
  const m = months.find(x => x.key === registerMonth);
  const pick = el("div", { class: "list-tools" });
  const sel = el("select", { "aria-label": "Month", onchange: (e) => { registerMonth = e.target.value; render(); } });
  months.forEach(x => sel.appendChild(el("option", { value: x.key, selected: x.key === registerMonth }, x.label)));
  pick.appendChild(sel);
  pick.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => openPurchasesPage() }, ic("receipt", "Purchase bills")));
  s.appendChild(pick);
  s.appendChild(el("p", { class: "rep-span" }, `${m.label}: ${m.from} to ${m.to}`));

  const sales = bizDocs().filter(d => (d.type === "INV" || d.type === "CN") && d.status !== "Cancelled" && d.status !== "Draft" && d.date >= m.from && d.date <= m.to)
    .sort((a, b) => (a.date || "").localeCompare(b.date || "")).map(salesRegisterRow);
  const purch = bizPurchases().filter(p => p.date >= m.from && p.date <= m.to).sort((a, b) => (a.date || "").localeCompare(b.date || "")).map(purchaseRegisterRow);
  const sumOf = (rows, k) => round2(rows.reduce((a, r) => a + r[k], 0));
  const salesVat = sumOf(sales, "vat"), purchVat = sumOf(purch, "vat");

  const kp = el("div", { class: "aging-strip" });
  [[`${cur} ${fmt(sumOf(sales, "total"))}`, "Sales"], [`${cur} ${fmt(salesVat)}`, "VAT on sales"], [`${cur} ${fmt(purchVat)}`, "VAT on purchases"],
   [`${cur} ${fmt(Math.abs(salesVat - purchVat))}`, salesVat - purchVat >= 0 ? "VAT payable" : "VAT to carry forward"]]
    .forEach(([v, l]) => { const b = el("div", { class: "aging-cell" }); b.appendChild(el("div", { class: "aging-v" }, v)); b.appendChild(el("div", { class: "aging-l" }, l)); kp.appendChild(b); });
  s.appendChild(kp);

  const COLS_S = ["dateBs", "date", "number", "type", "buyer", "buyerPan", "total", "nonTaxable", "taxable", "vat"];
  const COLS_P = ["dateBs", "date", "billNo", "supplier", "supplierPan", "total", "nonTaxable", "taxable", "vat"];
  s.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "14px" } }, `Sales book · ${sales.length}`));
  if (sales.length) s.appendChild(repTable(sales, [
    ["Date (B.S.)", r => r.dateBs || r.date], ["Invoice", r => r.number, { cls: "strong" }], ["Buyer", r => r.buyer], ["PAN", r => r.buyerPan || "—"],
    ["Total", r => fmt(r.total), { num: true }], ["Non-taxable", r => fmt(r.nonTaxable), { num: true }], ["Taxable", r => fmt(r.taxable), { num: true }], ["VAT", r => fmt(r.vat), { num: true }],
  ], (r) => openDocPreview(r.doc)));
  else s.appendChild(el("p", { class: "dash-empty" }, "No tax invoices or credit notes sent this month."));
  s.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "14px" } }, `Purchase book · ${purch.length}`));
  if (purch.length) s.appendChild(repTable(purch, [
    ["Date (B.S.)", r => r.dateBs || r.date], ["Bill", r => r.billNo || "—", { cls: "strong" }], ["Supplier", r => r.supplier], ["PAN", r => r.supplierPan || "—"],
    ["Total", r => fmt(r.total), { num: true }], ["Non-taxable", r => fmt(r.nonTaxable), { num: true }], ["Taxable", r => fmt(r.taxable), { num: true }], ["VAT", r => fmt(r.vat), { num: true }],
  ], (r) => openPurchaseForm(r.p, render)));
  else s.appendChild(el("p", { class: "dash-empty" }, "No purchase bills this month. Add them under Purchase bills."));

  const ex = el("div", { class: "list-tools", style: { marginTop: "10px", flexWrap: "wrap" } });
  const csv = (name, rows, cols) => {
    const clean = rows.map(r => Object.fromEntries(cols.map(k => [k, r[k]])));
    downloadTextFile("﻿" + toCSV(clean, cols), `${name}_${m.key}.csv`);
    toast("Saved — opens in Excel");
  };
  ex.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => csv("sales-book", sales, COLS_S) }, ic("download", "Sales book (Excel)")));
  ex.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => csv("purchase-book", purch, COLS_P) }, ic("download", "Purchase book (Excel)")));
  s.appendChild(ex);
  s.appendChild(el("p", { class: "dash-note" }, "Sent tax invoices and credit notes (credit notes count negative), by Nepali month. Drafts and cancelled documents are left out. Check the figures against your books before filing."));
  return s;
};

// All purchase bills, newest first.
const openPurchasesPage = () => {
  const wrap = el("div");
  const draw = () => {
    wrap.innerHTML = "";
    const cur = activeBiz().currency || "NPR";
    wrap.appendChild(el("p", { class: "hint", style: { marginBottom: "12px" } }, "Bills from your suppliers. They make the purchase book, and their VAT is what you can claim back."));
    const list = bizPurchases().slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    if (!list.length) wrap.appendChild(emptyState("receipt", "No purchase bills yet", "Add the bills you get from suppliers, with their VAT.", { label: "+ Add a purchase bill", onclick: () => openPurchaseForm(null, draw) }));
    else {
      wrap.appendChild(el("button", { class: "btn btn-primary", type: "button", style: { marginBottom: "12px" }, onclick: () => openPurchaseForm(null, draw) }, ic("plusCircle", "Add a purchase bill")));
      // What you owe each supplier, with a Pay button.
      const owed = supplierBalances().filter(r => r.due > 0);
      if (owed.length) {
        const sb = el("section", { class: "acct-box" });
        sb.appendChild(el("div", { class: "acct-head" }, [el("div", {}, [el("div", { class: "acct-l" }, "You owe suppliers"), el("div", { class: "acct-v due" }, `${cur} ${fmt(owed.reduce((a, r) => a + r.due, 0))}`)])]));
        const ul = el("ul", { class: "pay-list" });
        owed.forEach(r => {
          const li = el("li");
          li.appendChild(el("span", { class: "pay-how" }, `${r.name} · oldest unpaid ${r.oldest}`));
          li.appendChild(el("span", { class: "pay-amt" }, `${cur} ${fmt(r.due)}`));
          li.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => openPaySupplier(r.name, null, draw) }, "Pay"));
          ul.appendChild(li);
        });
        sb.appendChild(ul);
        wrap.appendChild(sb);
      }
      const box = el("div", { class: "list-table" });
      box.appendChild(listHead("Supplier", [["Date", "d-date"], ["VAT", "p-rate num"], ["Total", "d-total num"], ["To pay", "d-total num"]]));
      list.forEach(p => {
        const item = el("div", { class: "list-item" });
        const info = el("div", { class: "info", style: { cursor: "pointer" }, onclick: () => openPurchaseForm(p, draw) });
        info.appendChild(el("div", { class: "name" }, p.supplier + (p.billNo ? ` · bill ${p.billNo}` : "")));
        info.appendChild(el("div", { class: "sub li-sub" }, `${p.date} · VAT ${fmt(p.vat)} · ${cur} ${fmt(purchaseTotal(p))}`));
        item.appendChild(info);
        item.appendChild(liCol(p.date, "d-date"));
        item.appendChild(liCol(fmt(p.vat), "p-rate num"));
        item.appendChild(liCol(`${cur} ${fmt(purchaseTotal(p))}`, "d-total num"));
        const ps = purchaseState(p);
        item.appendChild(el("div", { class: "li-col d-total num" }, ps === "paid" ? "Paid" : fmt(purchaseDue(p))));
        info.querySelector(".name").appendChild(el("span", { class: "status-badge st-" + (ps === "paid" ? "Paid" : ps === "part" ? "Part" : "Unpaid") }, ps === "paid" ? "Paid" : ps === "part" ? "Part paid" : "Unpaid"));
        item.appendChild(rowActions(p.supplier, { label: "Edit", icon: "edit", onclick: () => openPurchaseForm(p, draw) }, [
          ...(ps !== "paid" ? [{ label: "Record payment", icon: "plusCircle", onclick: () => openPaySupplier((p.supplier || "").trim(), p, draw) }] : []),
          { label: "Delete", icon: "trash", danger: true, onclick: () => confirmModal(`Delete the bill from ${p.supplier} dated ${p.date}?${purchasePaid(p) ? ` Its payments (${cur} ${fmt(purchasePaid(p))}) are deleted with it.` : ""}`, () => {
            db.purchases = db.purchases.filter(x => x.id !== p.id); saveDB(); draw(); toast("Bill deleted");
          }, { title: "Delete bill?", confirmLabel: "Delete" }) },
        ]));
        box.appendChild(item);
      });
      wrap.appendChild(box);
    }
  };
  draw();
  openModal("Purchase bills", wrap, { page: true, guard: false });
};

// ---- receive a payment from a customer -------------------------------------------
const openReceivePayment = (c, done) => {
  const cur = activeBiz().currency || "NPR";
  const owes = Math.max(0, customerOwes(c));
  const st = { amount: owes || 0, date: today(), method: "Bank transfer", note: "" };
  const w = el("form", { autocomplete: "off" });
  const info = el("div", { class: "hint", style: { marginBottom: "10px" } },
    owes > 0 ? `${c.companyName} owes ${cur} ${fmt(owes)}. The payment pays off the opening balance first, then invoices from the oldest. Anything extra is kept as an advance.`
      : `${c.companyName} owes nothing right now, so this is kept as an advance and can be used on a later invoice.`);
  w.appendChild(info);
  w.appendChild(el("div", { class: "row pair" }, [inputField(`Amount (${cur})`, "amount", st, { type: "number", onInput: () => drawPlan() }), inputField("Date received", "date", st, { type: "date" })]));
  const chq = chequeFields(st);
  w.appendChild(selectField("How it was paid", "method", st, PAYMENT_METHODS, { size: "m", onChange: () => chq.sync() }));
  w.appendChild(chq.el);
  w.appendChild(inputField("Reference (optional)", "note", st, { placeholder: "Transaction ID, remarks…" }));
  // What the amount will pay, before it's saved.
  const plan = el("ul", { class: "alloc-plan" });
  const drawPlan = () => {
    plan.innerHTML = "";
    let left = round2(Number(st.amount) || 0);
    if (left <= 0) return;
    const line = (l, v) => plan.appendChild(el("li", {}, [el("span", {}, l), el("strong", {}, `${cur} ${fmt(v)}`)]));
    if (openingDue(c) > 0) { const a = Math.min(left, openingDue(c)); line("Opening balance", a); left = round2(left - a); }
    openInvoicesOf(c).forEach(d => { if (left <= 0) return; const a = Math.min(left, balanceDue(d)); line(docLabel(d) + (a < balanceDue(d) ? " (part)" : ""), a); left = round2(left - a); });
    if (left > 0) line("Kept as advance", left);
  };
  drawPlan();
  w.appendChild(el("div", { class: "form-section-title", style: { margin: "6px 0 4px", fontSize: "13px" } }, "This pays"));
  w.appendChild(plan);
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Receive payment"));
  w.appendChild(bar);
  w.addEventListener("submit", (e) => {
    e.preventDefault();
    const amt = round2(Number(st.amount) || 0);
    if (amt <= 0) { toast("Enter the amount received", "err"); return; }
    if (!st.date) { toast("Enter the date it was received", "err"); return; }
    if (st.method === "Cheque" && !String(st.cheque.no || "").trim()) { toast("Enter the cheque number", "err"); return; }
    const applied = receiveCustomerPayment(c, { amount: amt, date: st.date, method: st.method, note: String(st.note || "").trim(), cheque: st.method === "Cheque" ? { ...st.cheque } : null });
    saveDB(); closeModal();
    toast(`Received ${cur} ${fmt(amt)}: ` + applied.map(([l, v]) => `${l} ${fmt(v)}`).join(", "), "ok", 6000);
    if (done) done(); else render();
    setTimeout(() => openReceipt(applied.receiptId), 0);
  });
  openModal("Receive payment — " + c.companyName, w, { guard: false });
};

// The account box at the top of a customer's page.
const renderCustomerAccount = (c, redraw) => {
  const cur = activeBiz().currency || "NPR";
  const box = el("section", { class: "acct-box" });
  const owes = customerOwes(c), adv = creditLeft(c);
  const head = el("div", { class: "acct-head" });
  head.appendChild(el("div", {}, [el("div", { class: "acct-l" }, owes > 0 ? "Balance due" : owes < 0 ? "In advance" : "Account"),
    el("div", { class: "acct-v" + (owes > 0 ? " due" : "") }, owes === 0 ? "Settled" : `${cur} ${fmt(Math.abs(owes))}`)]));
  const late = openInvoicesOf(c).filter(d => invoiceOverdueDays(d) > 0);
  if (late.length) head.appendChild(el("span", { class: "status-badge st-Overdue" }, `${late.length} overdue`));
  box.appendChild(head);
  const bits = [];
  if (openingDue(c) > 0) bits.push(`Opening balance ${cur} ${fmt(openingDue(c))}`);
  const open = openInvoicesOf(c);
  if (open.length) bits.push(`${open.length} unpaid invoice${open.length === 1 ? "" : "s"}`);
  if (adv > 0) bits.push(`advance ${cur} ${fmt(adv)} not used yet`);
  if (bits.length) box.appendChild(el("div", { class: "hint" }, bits.join(" · ")));
  const acts = el("div", { class: "list-tools", style: { marginTop: "10px", flexWrap: "wrap" } });
  acts.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: () => openReceivePayment(c, redraw) }, ic("plusCircle", "Receive payment")));
  acts.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => { closeModal(); openCustomerStatement(c); } }, ic("file", "Statement")));
  if (creditLeft(c) > 0) acts.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => openRefundAdvance(c, redraw) }, "Refund advance"));
  box.appendChild(acts);
  // Receipts for this customer, newest first.
  const rcpts = receiptsOf(c);
  if (rcpts.length) {
    box.appendChild(el("div", { class: "form-section-title", style: { margin: "12px 0 2px", fontSize: "13px" } }, "Payments received"));
    const rl = el("ul", { class: "pay-list" });
    rcpts.slice(0, 8).forEach(x => {
      const li = el("li", { class: "clickable", tabindex: "0", onclick: () => openReceipt(x.key), onkeydown: (e) => { if (e.key === "Enter") openReceipt(x.key); } });
      li.appendChild(el("span", { class: "pay-when" }, x.date));
      li.appendChild(el("span", { class: "pay-how" }, [x.no || "Receipt", chequeText(x) || x.method].filter(Boolean).join(" · ")));
      li.appendChild(el("span", { class: "pay-amt" }, `${cur} ${fmt(x.total)}`));
      li.appendChild(el("span", { class: "btn-icon", "aria-hidden": "true" }, ic("receipt")));
      rl.appendChild(li);
    });
    box.appendChild(rl);
    if (rcpts.length > 8) box.appendChild(el("div", { class: "hint" }, `and ${rcpts.length - 8} older — see the statement`));
  }
  const refunds = customerRefunds(c).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (refunds.length) {
    box.appendChild(el("div", { class: "form-section-title", style: { margin: "12px 0 2px", fontSize: "13px" } }, "Refunds paid"));
    const fl = el("ul", { class: "pay-list" });
    refunds.slice(0, 5).forEach(r => {
      const li = el("li", { class: "clickable", tabindex: "0", onclick: () => openRefundVoucher(c, r), onkeydown: (e) => { if (e.key === "Enter") openRefundVoucher(c, r); } });
      li.appendChild(el("span", { class: "pay-when" }, r.date));
      li.appendChild(el("span", { class: "pay-how" }, [r.refundNo, chequeText(r) || r.method].filter(Boolean).join(" · ")));
      li.appendChild(el("span", { class: "pay-amt" }, `${cur} ${fmt(r.amount)}`));
      fl.appendChild(li);
    });
    box.appendChild(fl);
  }
  // Advances not used yet can be removed if entered by mistake.
  const unused = customerCredits(c).filter(x => x.remaining > 0);
  if (unused.length) {
    const ul = el("ul", { class: "pay-list" });
    unused.forEach(x => {
      const li = el("li");
      li.appendChild(el("span", { class: "pay-when" }, x.date));
      li.appendChild(el("span", { class: "pay-how" }, ["Advance", x.method, x.note].filter(Boolean).join(" · ") + (x.remaining < x.amount ? ` (${fmt(x.amount - x.remaining)} used)` : "")));
      li.appendChild(el("span", { class: "pay-amt" }, `${cur} ${fmt(x.remaining)}`));
      if (x.remaining === x.amount) li.appendChild(el("button", { type: "button", class: "btn-icon danger", title: "Remove this advance", "aria-label": `Remove advance of ${fmt(x.amount)}`,
        onclick: () => confirmModal(`Remove the advance of ${cur} ${fmt(x.amount)} received on ${x.date}?`, () => {
          c.credits = customerCredits(c).filter(y => y.id !== x.id); saveDB(); redraw(); toast("Advance removed");
        }, { title: "Remove advance?", confirmLabel: "Remove" }) }, ic("trash")));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  return box;
};

// ---- money an invoice can no longer hold --------------------------------------------
// Money received is never lost. When an invoice is cancelled or deleted, or a
// credit note or an edit leaves it paid more than its total, the money it can
// no longer hold becomes the customer's advance — with its original date,
// method and receipt number, so the receipt still adds up and the statement,
// the customer page and money owed keep agreeing.
const paymentToAdvance = (c, p, amount, why) => {
  c.credits = customerCredits(c).concat([{
    id: uid("adv"), date: p.date, amount: round2(amount), remaining: round2(amount), method: p.method,
    note: [p.note, why].filter(Boolean).join(" · "), receiptId: p.receiptId || p.id, receiptNo: p.receiptNo, cheque: p.cheque,
  }]);
};
// Take one payment (or part of it) off an invoice and keep the money.
const takeBackPayment = (c, p, amount, why) => {
  if (p.fromCredit) {
    const cr = customerCredits(c).find(x => x.id === p.fromCredit);
    if (cr) { cr.remaining = round2((Number(cr.remaining) || 0) + amount); return; }
  }
  paymentToAdvance(c, p, amount, why);
};
// Every payment off an invoice (it is being cancelled or deleted). Returns
// what is needed to undo it exactly.
const releaseInvoicePayments = (d, why) => {
  const c = db.customers.find(x => x.id === d.customerId);
  if (!c || !docPayments(d).length) return null;
  const before = { payments: JSON.parse(JSON.stringify(docPayments(d))), credits: JSON.parse(JSON.stringify(customerCredits(c))) };
  docPayments(d).forEach(p => takeBackPayment(c, p, Number(p.amount) || 0, why));
  const moved = round2(before.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  d.payments = [];
  return { c, before, moved };
};
const undoRelease = (d, rel) => { if (!rel) return; d.payments = rel.before.payments; rel.c.credits = rel.before.credits; };
// An invoice paid more than its total (after a credit note, or edited down):
// the extra comes off its newest payments and becomes an advance.
const settleInvoiceExcess = (d) => {
  if (!d || d.type !== "INV" || d.status === "Cancelled") return 0;
  let excess = round2(paidOn(d) + creditedOn(d) - (Number(d.totals && d.totals.total) || 0));
  if (excess <= 0.005) return 0;
  const c = db.customers.find(x => x.id === d.customerId);
  if (!c) return 0;
  const moved = excess;
  const pays = docPayments(d);
  for (let i = pays.length - 1; i >= 0 && excess > 0.005; i--) {
    const p = pays[i];
    const take = round2(Math.min(Number(p.amount) || 0, excess));
    takeBackPayment(c, p, take, "overpaid on " + docLabel(d));
    p.amount = round2((Number(p.amount) || 0) - take);
    excess = round2(excess - take);
  }
  d.payments = pays.filter(p => Number(p.amount) > 0.005);
  syncPaidStatus(d);
  return round2(moved - Math.max(0, excess));
};
