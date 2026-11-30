// ==================== PREVIEW (paginated A4 book) ====================
// Builds a stack of A4 pages (.pv-book) so long documents don't get cut mid-row
// during PDF export. Short documents produce a single-page book that looks
// exactly like the old preview. Every page has a footer with "Page X of N".
const renderPreview = (d, biz, cust) => {
  const PAGE_W = 794, PAGE_H = 1123;
  const PAD_TOP = 28, PAD_BOTTOM = 46, PAD_X = 30;
  const CONTENT_H = PAGE_H - PAD_TOP - PAD_BOTTOM;
  const isQuote = d.type === "QT";
  const cfg = DOC_TYPES[d.type];
  // The business's document design and colour (Settings → Logo & signature).
  // The design class sits on every page, including the hidden ones used to
  // measure rows, so page breaks are worked out with the right sizes.
  const design = ["modern", "compact"].includes(biz.docDesign) ? biz.docDesign : "classic";
  const pageCls = "pv-page pv-design-" + design;
  const ink = /^#[0-9a-f]{6}$/i.test(biz.docColor || "") ? biz.docColor : "";
  // Only a VAT-registered business issues a "tax" invoice.
  const docTitle = d.noVat && d.type === "INV" ? "INVOICE" : cfg.title;
  // The address this document shows: a branch, or the main one.
  const loc = (biz.locations || []).find(l => l.id === d.locationId) || null;
  const addr = loc ? { address1: loc.address1, address2: loc.address2, phone: loc.phone || biz.phone } : biz;

  // -------- Section builders --------
  const buildLetterhead = () => {
    const wrap = el("div");
    // Head
    const head = el("div", { class: "pv-head" });
    const left = el("div", { class: "pv-logo-area", style: { position: "relative" } });
    if (biz.logo) left.appendChild(el("img", { src: biz.logo, class: "pv-logo", alt: (biz.name || "Business") + " logo", style: { maxHeight: (60 * (biz.logoScale || 1)) + "px" } }));
    left.appendChild(el("div", { class: "pv-bizname" }, biz.name));
    head.appendChild(left);
    head.appendChild(el("div", { class: "pv-title" }, docTitle));
    wrap.appendChild(head);
    // Meta
    const meta = el("div", { class: "pv-meta" });
    const metaL = el("div");
    if (addr.address1) metaL.appendChild(el("div", {}, addr.address1));
    if (addr.address2) metaL.appendChild(el("div", {}, addr.address2));
    if (addr.phone) metaL.appendChild(el("div", {}, "Phone: " + addr.phone));
    if (biz.pan) metaL.appendChild(el("div", {}, "PAN: " + biz.pan));
    if (biz.website) metaL.appendChild(el("div", {}, "Website: " + biz.website));
    meta.appendChild(metaL);
    const metaR = el("div", { class: "pv-meta-r" });
    const metaTbl = el("table");
    const metaRow = (l, v) => { const r = el("tr"); r.appendChild(el("td", {}, l)); r.appendChild(el("td", {}, v || "-")); metaTbl.appendChild(r); };
    metaRow("Date", docDate(d.date, biz));
    if (d.expiryDate) metaRow(cfg.expiryLabel || "Expiration Date", docDate(d.expiryDate, biz));
    if (d.dueDate && d.type === "INV") metaRow("Payment due", docDate(d.dueDate, biz));
    metaRow(cfg.numLabel, d.number);
    if (cust) metaRow(`${cfg.partyLabel} ID`, String(cust.id));
    metaR.appendChild(metaTbl);
    meta.appendChild(metaR);
    wrap.appendChild(meta);
    // 3-col boxes
    const shipping = d.shipping || {};
    // Ship-to and shipping details print only when there is something in
    // them — a column of dashes is noise on paper. A delivery note keeps the
    // shipping box, blank lines and all, for the driver to fill in by hand.
    // "land" is the default freight type, so only a chosen sea or air counts
    // as filled in on its own; land still prints beside other shipping lines.
    const freightChosen = !!shipping.freightType && shipping.freightType !== "land";
    const shipFilled = !!(shipping.deliveryLocation || shipping.shipDate || shipping.grossWeight || shipping.cubicWeight || shipping.totalPackages || freightChosen);
    const showDetails = d.type === "DN" || shipFilled;
    const shipBox = el("div");
    if (shipping.deliveryLocation) shipBox.appendChild(el("div", { style: { fontWeight: 600 } }, shipping.deliveryLocation));
    // Only the delivery address goes here; the customer's email, registration
    // and EXIM code belong to the customer box.
    if (cust) {
      const sa1 = cust.sameAsBill ? cust.addr1 : cust.shipAddr1;
      const sa2 = cust.sameAsBill ? cust.addr2 : cust.shipAddr2;
      if (sa1) shipBox.appendChild(el("div", {}, sa1));
      if (sa2) shipBox.appendChild(el("div", {}, sa2));
    }
    // A quotation names a delivery address only once shipping is being
    // discussed (as before); other documents show it whenever there is one.
    const showShipTo = shipBox.children.length > 0 && (!isQuote || shipFilled);
    const nCols = 1 + (showShipTo ? 1 : 0) + (showDetails ? 1 : 0);
    const gridCols = nCols === 3 ? "1fr 1fr 1fr" : nCols === 2 ? "1fr 1fr" : "1fr";
    const c3wrap = el("div");
    const hdrRow = el("div", { style: { display: "grid", gridTemplateColumns: gridCols } });
    hdrRow.appendChild(el("div", { class: "pv-section-hdr" }, cfg.partyLabel.toUpperCase()));
    if (showShipTo) hdrRow.appendChild(el("div", { class: "pv-section-hdr" }, "SHIP TO"));
    if (showDetails) hdrRow.appendChild(el("div", { class: "pv-section-hdr" }, "SHIPPING DETAILS"));
    c3wrap.appendChild(hdrRow);
    const c3 = el("div", { class: "pv-3col", style: { gridTemplateColumns: gridCols } });
    const custBox = el("div");
    if (cust) {
      custBox.appendChild(el("div", {}, cust.contactName));
      custBox.appendChild(el("div", {}, cust.companyName));
      if (cust.addr1) custBox.appendChild(el("div", {}, cust.addr1));
      if (cust.addr2) custBox.appendChild(el("div", {}, cust.addr2));
      custBox.appendChild(el("div", {}, cust.phone));
      if (cust.vatNo) custBox.appendChild(el("div", {}, "VAT/PAN: " + cust.vatNo));
      if (cust.email) custBox.appendChild(el("div", {}, cust.email));
      if (cust.regNo) custBox.appendChild(el("div", {}, "REGISTRATION NO. " + cust.regNo));
      if (cust.eximCode) custBox.appendChild(el("div", {}, "EXIM CODE - " + cust.eximCode));
    }
    c3.appendChild(custBox);
    if (showShipTo) c3.appendChild(shipBox);
    if (showDetails) {
      const detailBox = el("div");
      const dRow = (l, v) => { const r = el("div", { style: { display: "table", width: "100%" } }); r.appendChild(el("span", { style: { display: "table-cell", fontWeight: 600 } }, l)); r.appendChild(el("span", { style: { display: "table-cell", textAlign: "right" } }, v || "-")); return r; };
      // A delivery note prints every line (blanks are filled in by hand);
      // other documents print only the lines that have a value.
      const all = d.type === "DN";
      [["Freight Type", shipFilled || all ? shipping.freightType : ""], ["Est Ship Date", shipping.shipDate], ["Est Gross Weight", shipping.grossWeight],
       ["Est Cubic Weight", shipping.cubicWeight], ["Total Packages", shipping.totalPackages]]
        .forEach(([l, v]) => { if (v || all) detailBox.appendChild(dRow(l, v)); });
      c3.appendChild(detailBox);
    }
    c3wrap.appendChild(c3);
    wrap.appendChild(c3wrap);
    return wrap;
  };

  const buildContHeader = (pageNum, totalPages) => {
    const h = el("div", { class: "pv-cont-hdr" });
    h.appendChild(el("div", { class: "biz" }, biz.name));
    const right = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
    right.appendChild(el("span", { class: "cont-badge" }, "CONTINUED"));
    right.appendChild(el("span", { class: "doc" }, `${docTitle} · #${d.number}`));
    h.appendChild(right);
    return h;
  };

  // Sort line items by their existing per-row category tag (catPath[0]) so
  // same-category rows sit together, alphabetically, "Uncategorized" last.
  // Ties keep their original relative order. No separate header row —
  // the existing pv-cat-chip on each row is what shows the category.
  const buildDisplayRows = () => {
    const withIdx = (d.lineItems || []).map((li, i) => ({ li, origIdx: i }));
    const catOf = (li) => (Array.isArray(li.catPath) && li.catPath[0]) ? li.catPath[0] : "";
    withIdx.sort((a, b) => {
      const ca = catOf(a.li), cb = catOf(b.li);
      if (ca === cb) return a.origIdx - b.origIdx;
      if (!ca) return 1;
      if (!cb) return -1;
      return ca.localeCompare(cb);
    });
    return withIdx;
  };
  const displayRows = buildDisplayRows();

  const hidePrices = !!cfg.hidePrices;
  // Category-VAT documents print unit rate, discounted rate and line total —
  // all excluding VAT, with VAT only in the summary. Older documents keep the
  // columns they were issued with.
  const v2 = isCalcV2(d);
  if (v2) computeDocTotals(d);
  // "Show discounted rate column" (Charges step). Off: one UNIT RATE column
  // holding the rate actually charged, so quantity × rate = amount on paper.
  // The column also drops out when no line has a discount: a second column
  // repeating the unit rate only makes the reader compare two equal numbers.
  const anyDiscount = (d.lineItems || []).some(li => Math.abs((Number(li.unitRate) || 0) - (Number(li.discountedRate) || 0)) > 0.005);
  const showDisc = v2 && d.showDiscountedRate !== false && anyDiscount;
  // Prices printed including VAT ("Show VAT as a separate line" unticked).
  const inclVat = v2 && d.separateVat === false && !d.noVat;
  const buildItemsTable = () => {
    const items = el("div", { class: "pv-items" });
    const table = el("table");
    const thead = el("thead");
    const trH = el("tr");
    const cols = hidePrices
      ? ["S.N.", "DESCRIPTION", "QTY", "UNIT"]
      : v2
        ? (showDisc
          ? ["S.N.", "DESCRIPTION", "QTY", "UNIT", "UNIT RATE", "DISCOUNTED RATE", "TOTAL AMOUNT"]
          : ["S.N.", "DESCRIPTION", "QTY", "UNIT", "UNIT RATE", "TOTAL AMOUNT"])
        : ["S.N.", "DESCRIPTION", "QTY", "UNIT", "UNIT PRICE", "TAX", "TOTAL AMOUNT"];
    cols.forEach((h, i) => trH.appendChild(el("th", { class: i >= 2 && h !== "UNIT" ? "num" : "" }, h)));
    thead.appendChild(trH);
    table.appendChild(thead);
    table.appendChild(el("tbody"));
    items.appendChild(table);
    return items;
  };

  const buildItemRow = (li, serial) => {
    if (!li) return el("tr");
    const r = el("tr");
    r.appendChild(el("td", {}, String(serial)));
    // Description cell: category tag (if any) on top, then description text
    const descCell = el("td");
    const cat = Array.isArray(li.catPath) && li.catPath.length ? li.catPath[0] : "";
    if (cat) descCell.appendChild(el("span", { class: "pv-cat-chip" }, cat));
    descCell.appendChild(el("span", { class: "pv-desc-text" }, li.description));
    r.appendChild(descCell);
    r.appendChild(el("td", { class: "num" }, String(li.qty)));
    r.appendChild(el("td", {}, li.unit));
    if (!hidePrices && v2) {
      // Shown to the paisa; the line total uses the unrounded rates. With
      // "Show VAT as a separate line" off, each figure includes its VAT.
      const vf = inclVat ? 1 + (Number(li.taxRate) || 0) / 100 : 1;
      if (showDisc) {
        r.appendChild(el("td", { class: "num" }, money(li.unitRate * vf)));
        r.appendChild(el("td", { class: "num" }, money(li.discountedRate * vf)));
      } else {
        r.appendChild(el("td", { class: "num" }, money(li.discountedRate * vf)));
      }
      r.appendChild(el("td", { class: "num" }, money(li.lineTotal * vf)));
    } else if (!hidePrices) {
      r.appendChild(el("td", { class: "num" }, fmt(li.rate)));
      const sep = !!d.separateVat;
      const tr = (d.totals && d.totals.taxRate || 0) / 100;
      let taxCell = li.taxable ? "X" : "";
      if (sep && li.taxable && tr > 0) {
        const perUnit = li.rateIncludesVat ? (li.rate - li.rate / (1 + tr)) : (li.rate * tr);
        taxCell = fmt(perUnit);
      }
      r.appendChild(el("td", { class: sep ? "num" : "", style: sep ? {} : { textAlign: "center" } }, taxCell));
      r.appendChild(el("td", { class: "num" }, fmt(li.qty * li.rate)));
    }
    return r;
  };

  const buildDisplayRow = (entry, serial) => buildItemRow(entry.li, serial);

  // Extra charges print only when filled in — a column of "-" rows for
  // freight, insurance and the rest was noise on most documents.
  const printCharges = (trAdd) => {
    const t = d.totals || {};
    [["delivery", "Delivery"], ["freight", "Freight"], ["insurance", "Insurance"], ["legal", "Legal/Consular"],
      ["inspection", "Inspection/Cert."], ["other1", t.other1Label || "Other"], ["other2", t.other2Label || "Other"]]
      .forEach(([k, label]) => { if (Number(t[k]) > 0) trAdd(label, fmt(t[k])); });
  };

  const buildTotalsBlock = () => {
    const t = d.totals;
    const wrap = el("div", { class: "pv-totals-wide" });
    if (v2) {
      const s = docSummaryRows(d);
      const note = el("div", { class: "side-note" });
      note.appendChild(el("div", { style: { fontWeight: 700, color: "var(--pv-ink, #1F4E79)", marginBottom: "3px" } }, "Amount payable"));
      note.appendChild(el("div", {}, `Total items: ${d.lineItems.length}`));
      note.appendChild(el("div", {}, d.noVat ? "No VAT charged." : inclVat ? "Rates and amounts include VAT." : "Unit rates exclude VAT."));
      if (s.note) note.appendChild(el("div", {}, s.note));
      // Each line is printed rounded to the paisa but the subtotal is worked
      // from the exact values, so the printed lines can be a paisa off it.
      const lineVf = (li) => inclVat ? 1 + (Number(li.taxRate) || 0) / 100 : 1;
      const printedLines = round2(d.lineItems.reduce((sum, li) => sum + round2(li.lineTotal * lineVf(li)), 0));
      const shownItems = inclVat ? round2(t.subtotal + t.tax) : t.subtotal;
      if (printedLines !== shownItems) {
        note.appendChild(el("div", {}, `Line amounts are rounded to the paisa; the subtotal is worked from exact values (${fmt(Math.abs(shownItems - printedLines))} difference).`));
      }
      wrap.appendChild(note);
      const tbl = el("table");
      const trAdd = (l, v, cls) => { const r = el("tr", cls ? { class: cls } : {}); r.appendChild(el("td", {}, l)); r.appendChild(el("td", {}, v)); tbl.appendChild(r); };
      s.rows.forEach(r => trAdd(r.label, fmt(r.value), r.sub ? "sub" : ""));
      printCharges(trAdd);
      const grand = el("tr", { class: "grand" });
      grand.appendChild(el("td", {}, s.grandLabel));
      grand.appendChild(el("td", {}, `${d.currency} ${fmt(t.total)}`));
      tbl.appendChild(grand);
      wrap.appendChild(tbl);
      return wrap;
    }
    const note = el("div", { class: "side-note" });
    note.appendChild(el("div", { style: { fontWeight: 700, color: "var(--pv-ink, #1F4E79)", marginBottom: "3px" } }, "Amount payable"));
    note.appendChild(el("div", {}, `Total items: ${d.lineItems.length}`));
    if (t.taxable > 0) note.appendChild(el("div", {}, `Taxable amount: ${d.currency} ${fmt(t.taxable)}`));
    wrap.appendChild(note);
    const tbl = el("table");
    const trAdd = (l, v) => { const r = el("tr"); r.appendChild(el("td", {}, l)); r.appendChild(el("td", {}, v)); tbl.appendChild(r); };
    trAdd("Subtotal", fmt(t.subtotal));
    trAdd("Taxable", fmt(t.taxable));
    trAdd("Tax rate", (Number(t.taxRate) || 0).toFixed(3) + "%");
    trAdd("Tax", t.tax > 0 ? fmt(t.tax) : "-");
    printCharges(trAdd);
    const grand = el("tr", { class: "grand" });
    grand.appendChild(el("td", {}, "TOTAL"));
    grand.appendChild(el("td", {}, `${d.currency} ${fmt(t.total)}`));
    tbl.appendChild(grand);
    wrap.appendChild(tbl);
    return wrap;
  };

  const buildWordsBlock = () => {
    const words = el("div", { class: "pv-words" });
    words.appendChild(el("span", { class: "pv-words-label" }, "In words: "));
    words.appendChild(el("span", {}, amountToWords(d.totals.total, d.currency)));
    return words;
  };

  const buildTermsBlock = () => {
    if (d.showTerms === false) return null;
    if (!d.terms || !d.terms.trim()) return null;
    const terms = el("div", { class: "pv-terms" });
    terms.appendChild(el("div", { class: "pv-terms-hdr" }, "TERMS OF SALE AND OTHER COMMENTS"));
    const tb = el("div", { class: "pv-terms-body" });
    d.terms.split("\n").forEach(line => { if (line.trim()) tb.appendChild(el("div", {}, line)); });
    terms.appendChild(tb);
    return terms;
  };

  const buildBanksBlock = () => {
    if (!d.showBanks) return null;
    const banksToShow = banksForDoc(d, biz);
    const wallets = shownWallets(biz);
    if (banksToShow.length || wallets.length) {
      const bank = el("div", { class: "pv-terms", style: { marginTop: "4px" } });
      bank.appendChild(el("div", { class: "pv-terms-hdr" }, "BANKING DETAILS"));
      const bb = el("div", { class: "pv-terms-body" });
      banksToShow.forEach((b, idx) => {
        const showQR = b.showQR !== false;
        const bankRow = el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", marginTop: idx ? "8px" : "0", paddingTop: idx ? "6px" : "0", borderTop: idx ? "1px dashed #cbd5e1" : "none" } });
        const details = el("div", { style: { flex: "1" } });
        // A merchant-QR account with no bank typed in is headed by its network.
        const line1 = [b.bankName, b.branch].filter(Boolean).join(" — ") || (b.merchantQR ? `${b.merchantNetwork || "Merchant"} QR` : "");
        if (line1) details.appendChild(el("div", { style: { fontWeight: 700 } }, line1));
        if (b.accountName) details.appendChild(el("div", {}, `A/C Name: ${b.accountName}`));
        if (b.accountNumber) details.appendChild(el("div", {}, `A/C No: ${b.accountNumber}`));
        if (b.swift || b.bankCode) details.appendChild(el("div", {}, `SWIFT/BIC: ${b.bankCode || b.swift}`));
        if (b.notes) b.notes.split("\n").forEach(line => { if (line.trim()) details.appendChild(el("div", {}, line)); });
        bankRow.appendChild(details);
        if (showQR) {
          const qrText = bankQRText(b, d, biz);
          const qrAmt = qrAmountFor(d, biz);
          const qrLogo = biz.qrLogo !== false ? (biz.logo || "") : "";
          const qrLabel = "Scan-to-pay QR code for "
            + [b.bankName, b.accountName, b.accountNumber ? "account " + b.accountNumber : "", qrAmt ? `amount ${d.currency || biz.currency || "NPR"} ${fmt(qrAmt)}` : ""]
              .filter(Boolean).join(", ");
          const qrImg = qrText ? makeQRImg(qrText, qrLogo ? 104 : 96, qrLogo ? "Q" : "M", qrLabel, { logo: qrLogo }) : null;
          if (qrImg) {
            const qrBox = el("div", { style: { textAlign: "center", flexShrink: "0" } });
            qrBox.appendChild(qrImg);
            qrBox.appendChild(el("div", { style: { fontSize: "8px", color: "#555", marginTop: "2px" } },
              qrAmt ? `Scan to pay ${d.currency || biz.currency || "NPR"} ${fmt(qrAmt)}` : "Scan to pay"));
            bankRow.appendChild(qrBox);
          }
        }
        bb.appendChild(bankRow);
      });
      wallets.forEach((w, i) => {
        const first = !banksToShow.length && i === 0;
        const row = el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", marginTop: first ? "0" : "8px", paddingTop: first ? "0" : "6px", borderTop: first ? "none" : "1px dashed #cbd5e1" } });
        const det = el("div", { style: { flex: "1" } });
        det.appendChild(el("div", { style: { fontWeight: 700 } }, w.provider || "Wallet"));
        if (w.number) det.appendChild(el("div", {}, `ID: ${w.number}`));
        if (w.name) det.appendChild(el("div", {}, `Name: ${w.name}`));
        row.appendChild(det);
        if (w.qr) {
          const qb = el("div", { style: { textAlign: "center", flexShrink: "0" } });
          qb.appendChild(el("img", { src: w.qr, alt: `${w.provider || "Wallet"} QR`, style: { width: "96px", height: "96px", objectFit: "contain" } }));
          qb.appendChild(el("div", { style: { fontSize: "8px", color: "#555", marginTop: "2px" } }, `Scan with ${w.provider || "wallet"}`));
          row.appendChild(qb);
        }
        bb.appendChild(row);
      });
      bank.appendChild(bb);
      return bank;
    } else if (biz.bank && biz.bank.trim()) {
      const bank = el("div", { class: "pv-terms", style: { marginTop: "4px" } });
      bank.appendChild(el("div", { class: "pv-terms-hdr" }, "BANKING DETAILS"));
      const bb = el("div", { class: "pv-terms-body" });
      biz.bank.split("\n").forEach(line => { if (line.trim()) bb.appendChild(el("div", {}, line)); });
      bank.appendChild(bb);
      return bank;
    }
    return null;
  };

  const buildAdditionalBlock = () => {
    if (!d.showExport) return null;
    const additional = d.additional || {};
    const addl = el("div", { class: "pv-addl" });
    addl.appendChild(el("div", { class: "pv-addl-hdr" }, "ADDITIONAL DETAILS"));
    const ab = el("div", { class: "pv-addl-body" });
    const at = el("table");
    const ar = (l, v) => { const r = el("tr"); r.appendChild(el("td", {}, l)); r.appendChild(el("td", {}, v || "-")); at.appendChild(r); };
    ar("Country of Origin", additional.origin);
    ar("Port of Embarkation", additional.embarkation);
    ar("Port of Discharge", additional.discharge);
    ab.appendChild(at);
    ab.appendChild(el("div", { style: { marginTop: 8 } }, "Reason for Export: " + (additional.reason || "-")));
    addl.appendChild(ab);
    return addl;
  };

  const buildSignatureFooter = () => {
    const foot = el("div", { class: "pv-footer", style: { position: "relative" } });
    foot.appendChild(el("div", { style: { marginTop: 8 } }, "I certify the above to be true and correct to the best of my knowledge."));
    const sig = el("div", { class: "pv-sig" });
    if (biz.signature) sig.appendChild(el("img", { src: biz.signature, class: "pv-sig-img", alt: "Signature of " + (biz.signatory || "the authorised signatory"), style: { maxHeight: (40 * (biz.signScale || 1)) + "px" } }));
    sig.appendChild(el("div", { class: "pv-sigline" }));
    foot.appendChild(sig);
    if (biz.stamp) foot.appendChild(el("img", { src: biz.stamp, class: "pv-stamp-img", alt: "Official stamp of " + (biz.name || "the business"), style: { maxHeight: (90 * (biz.stampScale || 1)) + "px", maxWidth: (130 * (biz.stampScale || 1)) + "px" } }));
    const fr = el("div", { style: { marginTop: 4, display: "flex", justifyContent: "space-between" } });
    const fl = el("div");
    fl.appendChild(el("div", {}, biz.signatory || ""));
    fl.appendChild(el("div", {}, biz.name));
    fr.appendChild(fl);
    fr.appendChild(el("div", {}, "Date: " + d.date));
    foot.appendChild(fr);
    return foot;
  };

  const buildPageFooter = (pageNum, totalPages) => {
    const f = el("div", { class: "pv-page-footer" });
    f.appendChild(el("span", {}, `${docTitle} · ${d.number}${cust ? " · " + cust.companyName : ""}`));
    f.appendChild(el("span", { class: "pv-credit" }, appCreditText()));
    f.appendChild(el("span", { class: "page-num" }, `Page ${pageNum} of ${totalPages}`));
    return f;
  };

  // Delivery-details block — only on delivery notes.
  const buildDeliveryBlock = () => {
    const dl = d.delivery || {};
    const box = el("div", { class: "pv-terms", style: { marginTop: "8px" } });
    box.appendChild(el("div", { class: "pv-terms-hdr" }, "DELIVERY DETAILS"));
    const body = el("div", { class: "pv-terms-body" });
    const row = (k, v) => { if (!v) return; body.appendChild(el("div", {}, `${k}: ${v}`)); };
    if (dl.mode === "transport") {
      row("Transport company", dl.transportCompany);
      row("Driver", dl.driverName);
      row("Driver phone", dl.driverPhone);
    } else {
      row("Driver", dl.driverName);
      row("Driver phone", dl.driverPhone);
    }
    row("Vehicle no.", dl.vehicleNo);
    if (!body.childNodes.length) body.appendChild(el("div", {}, "—"));
    box.appendChild(body);
    return box;
  };

  // -------- Assemble finish sections (they go on the last page in order) --------
  const finishSectionsBuilder = () => {
    const out = [];
    if (hidePrices) {
      // Delivery note: no prices, no totals/words/banks.
      out.push(buildDeliveryBlock());
      const t = buildTermsBlock(); if (t) out.push(t);
      out.push(buildSignatureFooter());
      return out;
    }
    out.push(buildTotalsBlock());
    out.push(buildWordsBlock());
    const t = buildTermsBlock(); if (t) out.push(t);
    const b = buildBanksBlock(); if (b) out.push(b);
    const a = buildAdditionalBlock(); if (a) out.push(a);
    out.push(buildSignatureFooter());
    return out;
  };

  // -------- Measure heights offscreen --------
  const measureHeight = (nodes) => {
    const holder = el("div", {
      class: pageCls,
      style: { position: "absolute", left: "-99999px", top: "0", visibility: "hidden", height: "auto" }
    });
    nodes.forEach(n => holder.appendChild(n));
    document.body.appendChild(holder);
    // Subtract the page's own vertical padding since we want the *content* height
    const h = holder.scrollHeight - PAD_TOP - PAD_BOTTOM;
    holder.remove();
    return Math.max(0, h);
  };

  const letterheadH = measureHeight([buildLetterhead()]);
  const contHdrH = measureHeight([buildContHeader(2, 3)]);
  const emptyItemsH = measureHeight([buildItemsTable()]);
  const finishH = measureHeight(finishSectionsBuilder());

  // Measure every row's real height, not just the first one. A description that
  // wraps onto three lines is three times as tall, and pricing every row like
  // the first pushed whole rows past the bottom of the A4 page, where they were
  // clipped out of the PDF and the printout.
  const rowHeights = (() => {
    const table = buildItemsTable();
    const tbody = table.querySelector("tbody");
    const rows = displayRows.map((entry, i) => tbody.appendChild(buildDisplayRow(entry, i + 1)));
    const holder = el("div", { class: pageCls, style: { position: "absolute", left: "-99999px", top: "0", visibility: "hidden", height: "auto" } });
    holder.appendChild(table);
    document.body.appendChild(holder);
    const hs = rows.map(r => Math.max(20, r.getBoundingClientRect().height));
    holder.remove();
    return hs;
  })();

  const SAFETY = 40; // buffer against sub-pixel & border/margin drift + page footer breathing room
  const CONT_NOTE_H = 20; // "…continued on page N" under a page's table
  const p1Cap = CONTENT_H - letterheadH - emptyItemsH - SAFETY;
  const contCap = CONTENT_H - contHdrH - emptyItemsH - SAFETY;

  // -------- Distribute items across pages --------
  // Fill each page with as many rows as truly fit. The finish block (totals,
  // terms, banks, signature) goes on the last page with rows if there is room,
  // otherwise on a page of its own.
  const nItems = displayRows.length;
  const distribution = []; // items per page
  const layouts = [];      // "p1_full" | "p1_with_finish" | "cont" | "cont_with_finish" | "finish_only"
  let i = 0;
  for (;;) {
    const first = distribution.length === 0;
    const cap = first ? p1Cap : contCap;
    let used = 0, n = 0;
    while (i + n < nItems && (n === 0 || used + rowHeights[i + n] <= cap - CONT_NOTE_H)) { used += rowHeights[i + n]; n++; }
    if (n === 0 && i >= nItems) {
      // Nothing left but the finish block.
      distribution.push(0); layouts.push(first ? "p1_with_finish" : "finish_only");
      break;
    }
    const allPlaced = i + n >= nItems;
    if (allPlaced && used + finishH <= cap) {
      distribution.push(n); layouts.push(first ? "p1_with_finish" : "cont_with_finish");
      break;
    }
    if (allPlaced) {
      // The rows fit but the finish block doesn't. Rather than a page holding
      // nothing but totals and a signature, carry the last few rows over with it.
      let k = 0, tail = 0;
      while (k < n - 1 && tail + rowHeights[i + n - 1 - k] + finishH <= contCap) { tail += rowHeights[i + n - 1 - k]; k++; }
      // Split the rows evenly rather than stranding one row on its own page.
      k = Math.min(k, Math.floor(n / 2));
      distribution.push(n - k); layouts.push(first ? "p1_full" : "cont");
      if (k > 0) { distribution.push(k); layouts.push("cont_with_finish"); }
      else { distribution.push(0); layouts.push("finish_only"); }
      break;
    }
    distribution.push(n); layouts.push(first ? "p1_full" : "cont");
    i += n;
  }

  // -------- Build the book --------
  const book = el("div", { class: "pv-book", id: "preview-doc" });
  if (ink) book.style.setProperty("--pv-ink", ink);
  const totalPages = distribution.length;
  let itemStart = 0;

  distribution.forEach((rowCount, pageIdx) => {
    const layout = layouts[pageIdx];
    const isFirst = pageIdx === 0;
    const hasFinish = layout.endsWith("with_finish") || layout === "finish_only";

    const page = el("div", { class: pageCls });
    // On the page itself too: the PDF export copies pages out on their own.
    if (ink) page.style.setProperty("--pv-ink", ink);

    if (isFirst) {
      page.appendChild(buildLetterhead());
    } else {
      page.appendChild(buildContHeader(pageIdx + 1, totalPages));
    }

    if (layout !== "finish_only") {
      const itemsTable = buildItemsTable();
      const tbody = itemsTable.querySelector("tbody");
      const cap = Math.min(rowCount, displayRows.length - itemStart);
      for (let i = 0; i < cap; i++) {
        tbody.appendChild(buildDisplayRow(displayRows[itemStart + i], itemStart + i + 1));
      }
      // For visual weight, pad short last pages so the table doesn't look sparse.
      // Only pad if we're on a page WITH finish sections (i.e. the last one) AND
      // the item count is small enough that padding won't push finish sections
      // off the page.
      page.appendChild(itemsTable);
      itemStart += rowCount;

      // "…continued" marker on non-final pages
      if (!hasFinish) {
        page.appendChild(el("div", { class: "pv-items-cont-note" }, `…continued on page ${pageIdx + 2}`));
      }
    }

    if (hasFinish) {
      finishSectionsBuilder().forEach(sec => page.appendChild(sec));
    }

    page.appendChild(buildPageFooter(pageIdx + 1, totalPages));
    book.appendChild(page);
  });

  return book;
};
