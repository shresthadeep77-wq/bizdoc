// ==================== PAYMENT RECEIPTS ====================
// Every payment received gets a numbered receipt (RCPT-2026-0001), whether it
// was recorded on one invoice or received on the customer's account and spread
// over several. The receipt is built from the payment records themselves —
// nothing is stored twice — and keyed by the payment's receiptId.
//
// A cheque carries its number, bank and date. If it bounces, "Cheque bounced"
// takes the payment back off everything it paid, and the statement says so.

const nextReceiptNo = (biz) => {
  const seq = nextSeqFor(biz, "RCPT");
  const no = formatDocNumber(biz[RECEIPT_CFG.fmtKey] || RECEIPT_CFG.defaultFmt, seq, today());
  biz[RECEIPT_CFG.seqKey] = seq + 1;
  recordSeqFY(biz, "RCPT");
  return no;
};
const chequeText = (p) => p && p.cheque && (p.cheque.no || p.cheque.bank)
  ? ["Cheque no. " + (p.cheque.no || "—"), p.cheque.bank, p.cheque.date ? "dated " + p.cheque.date : ""].filter(Boolean).join(", ")
  : "";

// Every piece of one receipt, wherever it was recorded.
const collectReceipt = (key) => {
  const pieces = [];
  let meta = null, customerId = null;
  const take = (p, label, amount, cid) => { pieces.push({ label, amount: Number(amount) || 0, p }); if (!meta) meta = p; if (cid != null) customerId = cid; };
  bizDocs().forEach(d => docPayments(d).forEach(p => {
    if (!p.fromCredit && (p.receiptId || p.id) === key) take(p, docLabel(d), p.amount, d.customerId);
  }));
  bizCustomers().forEach(c => {
    ((c.opening && c.opening.payments) || []).forEach(p => { if ((p.receiptId || p.id) === key) take(p, "Opening balance", p.amount, c.id); });
    customerCredits(c).forEach(x => { if ((x.receiptId || x.id) === key) take(x, "Advance (kept for later invoices)", x.amount, c.id); });
  });
  if (!pieces.length) return null;
  // Receipts made before numbering existed get their number the first time
  // they are opened.
  if (!pieces.some(x => x.p.receiptNo)) {
    const no = nextReceiptNo(activeBiz());
    pieces.forEach(x => { x.p.receiptNo = no; });
    saveDB();
  }
  const no = (pieces.find(x => x.p.receiptNo) || {}).p.receiptNo;
  return {
    key, receiptNo: no, date: meta.date, method: meta.method || "", note: meta.note || "", cheque: meta.cheque || null,
    customer: db.customers.find(c => c.id === customerId) || null, pieces,
    total: round2(pieces.reduce((s, x) => s + x.amount, 0)),
  };
};

// Every receipt for a customer, newest first.
const receiptsOf = (c) => {
  const keys = new Map();
  const note = (p, amt) => { const k = p.receiptId || p.id; const r = keys.get(k) || { key: k, date: p.date, method: p.method, no: p.receiptNo, total: 0, cheque: p.cheque }; r.total = round2(r.total + (Number(amt) || 0)); if (p.receiptNo) r.no = p.receiptNo; keys.set(k, r); };
  bizDocs().filter(d => d.customerId === c.id).forEach(d => docPayments(d).filter(p => !p.fromCredit).forEach(p => note(p, p.amount)));
  ((c.opening && c.opening.payments) || []).forEach(p => note(p, p.amount));
  customerCredits(c).forEach(x => note(x, x.amount));
  return [...keys.values()].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
};

// Take a bounced cheque's payment back off everything it paid.
const bounceReceipt = (r) => {
  const c = r.customer;
  bizDocs().forEach(d => {
    const before = docPayments(d).length;
    d.payments = docPayments(d).filter(p => p.fromCredit ? !customerCredits(c || {}).some(x => (x.receiptId || x.id) === r.key && x.id === p.fromCredit) : (p.receiptId || p.id) !== r.key);
    if (d.payments.length !== before) syncPaidStatus(d);
  });
  if (c) {
    if (c.opening && c.opening.payments) c.opening.payments = c.opening.payments.filter(p => (p.receiptId || p.id) !== r.key);
    c.credits = customerCredits(c).filter(x => (x.receiptId || x.id) !== r.key);
    c.bounced = (Array.isArray(c.bounced) ? c.bounced : []).concat([{ date: today(), receiptNo: r.receiptNo, amount: r.total, cheque: r.cheque, received: r.date }]);
  }
};

// ---- the receipt itself ------------------------------------------------------------
const renderReceipt = (r, opts = {}) => {
  const biz = activeBiz();
  const cur = biz.currency || "NPR";
  const c = r.customer;
  const ink = /^#[0-9a-f]{6}$/i.test(biz.docColor || "") ? biz.docColor : "";
  const book = el("div", { class: "pv-book rc-book" });
  const page = el("div", { class: "rc-page" });
  if (ink) page.style.setProperty("--pv-ink", ink);
  const head = el("div", { class: "rc-head" });
  const left = el("div", { class: "rc-biz" });
  if (biz.logo) left.appendChild(el("img", { src: biz.logo, class: "rc-logo", alt: (biz.name || "Business") + " logo" }));
  const bt = el("div");
  bt.appendChild(el("div", { class: "rc-bizname" }, biz.name || ""));
  [biz.address1, biz.address2, biz.phone ? "Phone: " + biz.phone : "", biz.pan ? "PAN: " + biz.pan : ""].filter(Boolean).forEach(l => bt.appendChild(el("div", {}, l)));
  left.appendChild(bt);
  head.appendChild(left);
  const right = el("div", { class: "rc-meta" });
  right.appendChild(el("div", { class: "rc-title" }, "PAYMENT RECEIPT"));
  right.appendChild(el("div", {}, ["Receipt no. ", el("strong", {}, r.receiptNo)]));
  right.appendChild(el("div", {}, "Date: " + docDate(r.date, biz)));
  head.appendChild(right);
  page.appendChild(head);

  const body = el("div", { class: "rc-body" });
  body.appendChild(el("div", { class: "rc-from" }, ["Received with thanks from ", el("strong", {}, c ? c.companyName : "—"), c && c.vatNo ? ` (VAT/PAN ${c.vatNo})` : ""]));
  const amt = el("div", { class: "rc-amount" });
  amt.appendChild(el("div", { class: "rc-amount-v" }, `${cur} ${fmt(r.total)}`));
  amt.appendChild(el("div", { class: "rc-words" }, amountToWords(r.total, cur)));
  body.appendChild(amt);
  const how = chequeText(r) || r.method;
  body.appendChild(el("div", { class: "rc-line" }, ["By: ", el("strong", {}, how || "—"), r.note && !chequeText(r) ? ` · ${r.note}` : ""]));
  const t = el("table", { class: "rc-tbl" });
  const hr = el("tr"); hr.appendChild(el("th", {}, "Paid against")); hr.appendChild(el("th", { class: "num" }, "Amount")); t.appendChild(hr);
  r.pieces.forEach(x => { const tr = el("tr"); tr.appendChild(el("td", {}, x.label)); tr.appendChild(el("td", { class: "num" }, fmt(x.amount))); t.appendChild(tr); });
  body.appendChild(t);
  page.appendChild(body);

  // The balance, then two signatures: whoever paid, and whoever received it.
  const note = el("div", { class: "rc-foot-l" });
  if (c && !opts.bounced) {
    const owes = customerOwes(c);
    note.appendChild(el("div", {}, owes > 0 ? `Balance due as of ${docDate(today(), biz)}: ${cur} ${fmt(owes)}` : owes < 0 ? `Advance held as of ${docDate(today(), biz)}: ${cur} ${fmt(-owes)}` : "Account settled. Thank you!"));
  }
  if (chequeText(r)) note.appendChild(el("div", { class: "rc-small" }, "Subject to the cheque being cleared."));
  page.appendChild(note);
  const foot = el("div", { class: "rc-foot" });
  const payer = el("div", { class: "rc-sig rc-sig-payer" });
  payer.appendChild(el("div", { class: "rc-sig-space" }));
  payer.appendChild(el("div", { class: "rc-sig-line" }, "Paid by (signature and name)"));
  foot.appendChild(payer);
  const sig = el("div", { class: "rc-sig" });
  if (biz.stamp) sig.appendChild(el("img", { src: biz.stamp, class: "rc-stamp", alt: "Official stamp" }));
  if (biz.signature) sig.appendChild(el("img", { src: biz.signature, class: "rc-sig-img", alt: "Signature" }));
  else sig.appendChild(el("div", { class: "rc-sig-space" }));
  sig.appendChild(el("div", { class: "rc-sig-line" }, "Received by: " + (biz.signatory || "authorised signature")));
  foot.appendChild(sig);
  page.appendChild(foot);
  page.appendChild(appCredit("rc-credit"));
  if (opts.bounced) page.appendChild(el("div", { class: "rc-void" }, "CANCELLED — CHEQUE BOUNCED"));
  book.appendChild(page);
  return book;
};

// Receipts print on half an A4 sheet: A5 landscape.
const receiptCanvas = async (page) => snapshot(page, { scale: 2, backgroundColor: "#fff", useCORS: true });
const receiptPdfBlob = async (page) => {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a5", orientation: "landscape" });
  const canvas = await receiptCanvas(page);
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  return { pdf, blob: pdf.output("blob") };
};
const receiptFileName = (r, ext) => `${safeFilePart(r.receiptNo, 30)}_${safeFilePart(r.customer ? r.customer.companyName : "", 40)}.${ext}`;
const busyBtn = (btn, label) => { const o = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${label}`; return () => { btn.disabled = false; btn.innerHTML = o; }; };

const openReceipt = (key) => {
  const r = collectReceipt(key);
  if (!r) { toast("That payment no longer exists", "err"); return; }
  const biz = activeBiz();
  const wrap = el("div");
  const book = renderReceipt(r);
  const page = book.querySelector(".rc-page");
  const pw = el("div", { class: "preview-wrap" });
  const scaler = el("div", { class: "pv-scaler" });
  scaler.appendChild(book);
  pw.appendChild(scaler);
  wrap.appendChild(pw);
  attachPreviewScaler(pw, scaler, book);
  const bar = el("div", { class: "action-bar no-print" });
  const pdfB = iconLabelBtn({ class: "btn btn-primary", icon: "download", label: "PDF" });
  pdfB.addEventListener("click", async () => {
    const done = busyBtn(pdfB, "Generating…");
    try {
      if (!(await ensurePdfLibs())) return;
      const { pdf, blob } = await receiptPdfBlob(page);
      const saved = await writeToFolder(blob, receiptFileName(r, "pdf"));
      if (saved) toast(`Saved to "${saved.name}" — ${receiptFileName(r, "pdf")}`, "ok", 6000);
      else { pdf.save(receiptFileName(r, "pdf")); toast("Receipt downloaded"); }
    } catch (e) { console.error(e); toast("Couldn't make the PDF — " + (e.message || "try again"), "err"); }
    finally { done(); }
  });
  bar.appendChild(pdfB);
  const printB = iconLabelBtn({ class: "btn btn-secondary", icon: "print", label: "Print" });
  printB.addEventListener("click", async () => {
    const done = busyBtn(printB, "Preparing…");
    try {
      if (!(await ensurePdfLibs())) return;
      const { blob } = await receiptPdfBlob(page);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      if (!win) toast("Allow pop-ups to print, or use PDF", "err");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { console.error(e); toast("Couldn't prepare it for printing", "err"); }
    finally { done(); }
  });
  bar.appendChild(printB);
  if (thermalWidth(biz)) bar.appendChild(iconLabelBtn({ class: "btn btn-secondary", icon: "receipt", label: "Receipt printer", title: `Print on the ${thermalWidth(biz)} mm receipt printer`, onclick: () => printReceiptThermal(r) }));
  const c = r.customer;
  if (c && c.phone) {
    const waB = iconLabelBtn({ class: "btn btn-green keep-label", icon: "whatsapp", label: "WhatsApp" });
    waB.addEventListener("click", async () => {
      const done = busyBtn(waB, "Preparing…");
      try {
        if (!(await ensurePdfLibs())) return;
        const canvas = await receiptCanvas(page);
        const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
        const cur = biz.currency || "NPR";
        const msg = [`Dear ${c.contactName || c.companyName},`, "", `Thank you for your payment of ${cur} ${fmt(r.total)} received on ${r.date}.`, `Receipt no. ${r.receiptNo}.`,
          customerOwes(c) > 0 ? `Balance due: ${cur} ${fmt(customerOwes(c))}.` : "", "", biz.name || ""].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
        const file = blob ? new File([blob], receiptFileName(r, "png"), { type: "image/png" }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text: msg, title: r.receiptNo });
          return;
        }
        if (blob) {
          const saved = await writeToFolder(blob, receiptFileName(r, "png"));
          if (!saved) { const u = URL.createObjectURL(blob); const a = el("a", { href: u, download: receiptFileName(r, "png") }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
        }
        await new Promise(res => setTimeout(res, 400));
        window.open(`https://wa.me/${String(c.phone).replace(/[^0-9]/g, "")}?text=${encodeURIComponent(msg)}`, "_blank");
        toast("Receipt image saved — attach it in the chat that just opened", "ok", 7000);
      } catch (e) { if (!(e && e.name === "AbortError")) { console.error(e); toast("Couldn't share the receipt", "err"); } }
      finally { done(); }
    });
    bar.appendChild(waB);
  }
  if (r.cheque) bar.appendChild(el("button", { class: "btn btn-secondary keep-label", type: "button", onclick: () => {
    confirmModal(`Cheque ${r.cheque.no || ""} for ${biz.currency || "NPR"} ${fmt(r.total)} bounced? The payment is taken off everything it paid (${r.pieces.map(x => x.label).join(", ")}), so they show as owed again. The statement notes the bounced cheque.`, () => {
      bounceReceipt(r); saveDB(); closeModal(); render();
      toast(`Cheque bounced: ${biz.currency || "NPR"} ${fmt(r.total)} is owed again`, "ok", 6000);
    }, { title: "Cheque bounced?", confirmLabel: "Yes, it bounced" });
  } }, "Cheque bounced"));
  bar.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: closeModal }, "Close"));
  wrap.appendChild(bar);
  openModal(`Receipt ${r.receiptNo}`, wrap, { page: true, wide: true, guard: false });
};

// Cheque details in a payment form, shown only when "Cheque" is picked.
const chequeFields = (st) => {
  if (!st.cheque) st.cheque = { no: "", bank: "", date: today() };
  const box = el("div", { class: "cheque-fields" });
  box.appendChild(el("div", { class: "row pair" }, [inputField("Cheque no.", "no", st.cheque), inputField("Cheque date", "date", st.cheque, { type: "date" })]));
  box.appendChild(comboField("Bank", "bank", st.cheque, NEPAL_BANK_CODES.map(([, n]) => n)));
  const sync = () => { box.style.display = st.method === "Cheque" ? "" : "none"; };
  sync();
  return { el: box, sync };
};
