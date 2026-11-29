// ==================== REPORTS ====================
// The numbers an owner asks about: how much did I sell, how much VAT do I owe,
// who buys the most, what sells, and how many quotations turn into sales.
// The Reports tab (#/reports) shows all of it; the dashboard shows this
// month's headline figures and links here.
//
// Rules, so the figures can be trusted:
// - Sales means tax invoices only. A quotation and the proforma it became are
//   offers, not sales, and counting them would count one sale two or three times.
// - Cancelled documents are left out everywhere.
// - Each period is compared with the period of the same length just before it,
//   so a half-finished month is never compared with a whole one.

let reportPeriod = "month";

const REPORT_PERIODS = [
  ["month", "This month"],
  ["lastmonth", "Last month"],
  ["90d", "Last 90 days"],
  ["year", "This year"],
  ["12m", "Last 12 months"],
  ["all", "All time"],
];

// [from, to] as YYYY-MM-DD, inclusive, plus the period just before it.
const reportRange = (key) => {
  const t = parseLocalDate(today());
  const iso = localISODate;
  const y = t.getFullYear(), m = t.getMonth(), day = t.getDate();
  if (key === "month") {
    // 1st to today, against the 1st to the same day of last month.
    const lastDayPrev = new Date(y, m, 0).getDate();
    return {
      from: iso(new Date(y, m, 1)), to: iso(t),
      prevFrom: iso(new Date(y, m - 1, 1)), prevTo: iso(new Date(y, m - 1, Math.min(day, lastDayPrev))),
      prevLabel: "the same days last month",
    };
  }
  if (key === "lastmonth") {
    return {
      from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)),
      prevFrom: iso(new Date(y, m - 2, 1)), prevTo: iso(new Date(y, m - 1, 0)),
      prevLabel: "the month before",
    };
  }
  if (key === "year") {
    // 1 January to today, against the same days last year.
    return {
      from: iso(new Date(y, 0, 1)), to: iso(t),
      prevFrom: iso(new Date(y - 1, 0, 1)), prevTo: iso(new Date(y - 1, m, Math.min(day, new Date(y - 1, m + 1, 0).getDate()))),
      prevLabel: "the same days last year",
    };
  }
  if (key === "all") return { from: "0000-01-01", to: "9999-12-31", prevFrom: null, prevTo: null, prevLabel: "" };
  const days = key === "90d" ? 90 : 365;
  const from = addDays(iso(t), -(days - 1));
  return { from, to: iso(t), prevFrom: addDays(from, -days), prevTo: addDays(from, -1), prevLabel: `the ${days} days before` };
};

const inRange = (d, from, to) => !!from && !!d.date && d.date >= from && d.date <= to;
const liveDocs = () => bizDocs().filter(d => d.status !== "Cancelled");
// A credit note takes its amount off sales.
const docSign = (d) => d.type === "CN" ? -1 : 1;
const isSale = (d) => d.type === "INV" || d.type === "CN";
const docTotal = (d) => docSign(d) * (Number(d.totals?.total) || 0);
const docVat = (d) => docSign(d) * (Number(d.totals?.tax) || 0);
const sumBy = (list, f) => list.reduce((s, x) => s + f(x), 0);
const custName = (id) => { const c = db.customers.find(x => x.id === id); return c ? c.companyName : "Unknown customer"; };

// Was this quotation/proforma turned into another document?
const wasConverted = (d, all) => all.some(x => x.fromDoc && x.fromDoc.id === d.id && x.status !== "Cancelled");

// Everything the reports show for one period, worked out once.
const computeReport = (periodKey) => {
  const r = reportRange(periodKey);
  const all = liveDocs();
  const inv = all.filter(d => isSale(d) && inRange(d, r.from, r.to));
  const invPrev = all.filter(d => isSale(d) && inRange(d, r.prevFrom, r.prevTo));
  const offers = all.filter(d => (d.type === "QT" || d.type === "PI") && inRange(d, r.from, r.to));
  const won = offers.filter(d => wasConverted(d, all));
  const pos = all.filter(d => d.type === "PO" && inRange(d, r.from, r.to));
  const sales = sumBy(inv, docTotal);

  // VAT per rate. Older documents carry one rate for the whole document.
  const vatGroups = new Map();
  inv.forEach(d => {
    const tg = d.totals?.taxGroups;
    const add = (rate, taxable, tax) => { const x = vatGroups.get(rate) || { taxable: 0, tax: 0 }; x.taxable += taxable; x.tax += tax; vatGroups.set(rate, x); };
    if (Array.isArray(tg) && tg.length) tg.forEach(g => add(g.rate, docSign(d) * g.taxable, docSign(d) * g.tax));
    else add(Number(d.totals?.taxRate) || 0, Number(d.totals?.subtotal) || 0, docVat(d));
  });

  // Sales per customer.
  const cust = new Map();
  inv.forEach(d => {
    const x = cust.get(d.customerId) || { id: d.customerId, name: custName(d.customerId), invoices: 0, value: 0, vat: 0, last: "" };
    x.invoices++; x.value += docTotal(d); x.vat += docVat(d); if (d.date > x.last) x.last = d.date;
    cust.set(d.customerId, x);
  });
  const custRows = [...cust.values()].sort((a, b) => b.value - a.value);

  // Sales per product (line amounts before VAT and charges).
  const prod = new Map();
  inv.forEach(d => (d.lineItems || []).forEach(li => {
    const key = li.productId != null ? "p" + li.productId : "d" + (li.description || "").trim().toLowerCase();
    if (key === "d") return;
    const x = prod.get(key) || { name: li.description || "Item", part: li.partNumber || "", unit: li.unit || "", qty: 0, value: 0, invoices: new Set() };
    x.qty += Number(li.qty) || 0;
    x.value += Number(li.lineTotal) || (Number(li.discountedRate || li.rate) || 0) * (Number(li.qty) || 0);
    x.invoices.add(d.id);
    prod.set(key, x);
  }));
  const prodRows = [...prod.values()].map(p => Object.assign(p, { invoiceCount: p.invoices.size })).sort((a, b) => b.value - a.value);

  // Quotations and proformas still waiting for an answer, from any date,
  // as long as they have not expired or been turned into an order.
  const td = today();
  const open = all.filter(d => (d.type === "QT" || d.type === "PI") && !wasConverted(d, all) && (!d.expiryDate || d.expiryDate >= td))
    .sort((a, b) => (a.expiryDate || "9999").localeCompare(b.expiryDate || "9999"));

  // Every document in the period, by type, cancelled ones counted apart.
  const periodAll = bizDocs().filter(d => inRange(d, r.from, r.to));
  const byType = ["INV", "CN", "PI", "QT", "PO", "DN"].map(t => {
    const list = periodAll.filter(d => d.type === t);
    const live = list.filter(d => d.status !== "Cancelled");
    return { type: t, count: live.length, value: t === "DN" ? null : sumBy(live, docTotal),
      drafts: live.filter(d => d.status === "Draft").length, cancelled: list.length - live.length };
  }).filter(x => x.count || x.cancelled);

  return {
    r, inv, invPrev, offers, won, pos, sales, salesPrev: sumBy(invPrev, docTotal),
    vat: sumBy(inv, docVat), vatPrev: sumBy(invPrev, docVat), vatGroups, custRows, prodRows, open, byType,
    purchases: sumBy(pos, docTotal),
  };
};

// "▲ 12% vs ..." — or nothing when there is no earlier figure to compare with.
const changeNote = (now, before, prevLabel) => {
  if (!prevLabel) return "";
  if (!before) return now ? "Nothing in " + prevLabel + " to compare" : "";
  const pct = Math.round((now - before) / before * 100);
  if (pct === 0) return "Same as " + prevLabel;
  return `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs ${prevLabel}`;
};
const toneOf = (now, before) => !before || now === before ? "" : now > before ? "up" : "down";

// ---- Building blocks -------------------------------------------------------
const renderKpis = (rep, cur) => {
  const kpis = el("div", { class: "rep-kpis" });
  const kpi = (label, value, note, tone) => {
    const k = el("div", { class: "rep-kpi" });
    k.appendChild(el("span", { class: "rep-kpi-label" }, label));
    k.appendChild(el("span", { class: "rep-kpi-value" }, value));
    if (note) k.appendChild(el("span", { class: "rep-kpi-note" + (tone ? " " + tone : "") }, note));
    kpis.appendChild(k);
  };
  const n = rep.inv.length;
  const winRate = rep.offers.length ? Math.round(rep.won.length / rep.offers.length * 100) : null;
  kpi("Sales", `${cur} ${fmt(rep.sales)}`, [`${n} invoice${n === 1 ? "" : "s"}`, changeNote(rep.sales, rep.salesPrev, rep.r.prevLabel)].filter(Boolean).join(" · "), toneOf(rep.sales, rep.salesPrev));
  kpi("VAT collected", `${cur} ${fmt(rep.vat)}`, changeNote(rep.vat, rep.vatPrev, rep.r.prevLabel), "");
  kpi("Average invoice", n ? `${cur} ${fmt(rep.sales / n)}` : "—", n ? "Sales ÷ invoices" : "No invoices yet", "");
  kpi("Quotations won", winRate == null ? "—" : `${winRate}%`,
    rep.offers.length ? `${rep.won.length} of ${rep.offers.length} quotations and proformas became orders` : "No quotations or proformas in this period", "");
  return kpis;
};

// Bars for the last `n` calendar months of invoiced sales, this month last.
const renderMonthBars = (n, cur) => {
  const all = liveDocs();
  const t = parseLocalDate(today());
  const months = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    const key = localISODate(d).slice(0, 7);
    const list = all.filter(x => isSale(x) && (x.date || "").slice(0, 7) === key);
    months.push({ label: d.toLocaleDateString(undefined, { month: "short" }), year: d.getFullYear(), value: sumBy(list, docTotal), count: list.length });
  }
  const max = Math.max(...months.map(m => m.value));
  if (!max) return el("p", { class: "dash-empty" }, `Tax invoices from the last ${n} months will show here as bars.`);
  const bars = el("div", { class: "rep-bars", role: "list", "aria-label": `Sales by month, last ${n} months`, style: { gridTemplateColumns: `repeat(${n}, 1fr)` } });
  months.forEach((m, i) => {
    const tip = `${m.label} ${m.year}: ${cur} ${fmt(m.value)}, ${m.count} invoice${m.count === 1 ? "" : "s"}`;
    const col = el("div", { class: "rep-bar-col" + (i === months.length - 1 ? " current" : ""), role: "listitem", "aria-label": tip, title: tip });
    col.appendChild(el("span", { class: "rep-bar-val", "aria-hidden": "true" }, m.value ? shortMoney(m.value) : ""));
    const track = el("div", { class: "rep-bar-track", "aria-hidden": "true" });
    track.appendChild(el("span", { class: "rep-bar", style: { height: (m.value / max * 100) + "%" } }));
    col.appendChild(track);
    col.appendChild(el("span", { class: "rep-bar-label", "aria-hidden": "true" }, m.label));
    bars.appendChild(col);
  });
  return bars;
};

const renderVatRows = (rep, cur) => {
  if (!rep.inv.length) return el("p", { class: "dash-empty" }, "No tax invoices in this period.");
  const rows = el("div", { class: "rep-rows" });
  [...rep.vatGroups.entries()].sort((a, b) => b[0] - a[0]).forEach(([rate, g]) => {
    rows.appendChild(repRow(rate > 0 ? `Taxable at ${rate}%` : "Exempt / 0%", `${cur} ${fmt(g.taxable)}`, rate > 0 ? `VAT ${fmt(g.tax)}` : ""));
  });
  rows.appendChild(repRow("Total VAT collected", `${cur} ${fmt(rep.vat)}`, "", "total"));
  return rows;
};

const repRow = (label, value, sub, cls) => {
  const row = el("div", { class: "rep-row" + (cls ? " " + cls : "") });
  const l = el("span", { class: "rep-row-label" }, label);
  if (sub) l.appendChild(el("span", { class: "rep-row-sub" }, sub));
  row.appendChild(l);
  row.appendChild(el("span", { class: "rep-row-v" }, value));
  return row;
};

const rankRow = (name, value, share, onClick, sub) => {
  const li = el("li", { class: "rep-rank-row" });
  const inner = el(onClick ? "button" : "div", onClick ? { type: "button", class: "rep-rank-btn", onclick: onClick } : { class: "rep-rank-btn" });
  const top = el("span", { class: "rep-rank-top" });
  const n = el("span", { class: "rep-rank-name" }, name);
  if (sub) n.appendChild(el("span", { class: "rep-row-sub" }, sub));
  top.appendChild(n);
  top.appendChild(el("span", { class: "rep-rank-v" }, value));
  inner.appendChild(top);
  inner.appendChild(shareBar(share));
  li.appendChild(inner);
  return li;
};
const shareBar = (share) => {
  const bar = el("span", { class: "rep-share", "aria-hidden": "true" });
  bar.appendChild(el("span", { style: { width: Math.max(2, Math.round(share * 100)) + "%" } }));
  return bar;
};

// A section of the Reports page: heading, optional CSV download, content.
const repSection = (title, csv) => {
  const s = el("section", { class: "card rep-section", "aria-label": title });
  const head = el("div", { class: "dash-section-head" });
  head.appendChild(el("h2", { class: "card-title", style: { margin: 0 } }, title));
  if (csv) head.appendChild(el("button", { class: "btn btn-secondary rep-csv", type: "button", onclick: csv }, ic("download", "CSV")));
  s.appendChild(head);
  return s;
};

// A plain table: columns are [label, value(row), { num, cls }].
const repTable = (rows, cols, onRow) => {
  const wrap = el("div", { class: "rep-tbl-wrap" });
  const t = el("table", { class: "rep-tbl" });
  const thead = el("thead"), hr = el("tr");
  cols.forEach(([label, , o = {}]) => hr.appendChild(el("th", { class: o.num ? "num" : "", scope: "col" }, label)));
  thead.appendChild(hr); t.appendChild(thead);
  const tb = el("tbody");
  rows.forEach(r => {
    const tr = el("tr", onRow ? { class: "clickable", tabindex: "0", onclick: () => onRow(r), onkeydown: (e) => { if (e.key === "Enter") onRow(r); } } : {});
    cols.forEach(([, f, o = {}]) => { const v = f(r); tr.appendChild(el("td", { class: (o.num ? "num" : "") + (o.cls ? " " + o.cls : "") }, v instanceof Node ? v : String(v))); });
    tb.appendChild(tr);
  });
  t.appendChild(tb);
  wrap.appendChild(t);
  return wrap;
};

const reportCSV = (name, rows, cols) => {
  const r = reportRange(reportPeriod);
  const span = reportPeriod === "all" ? "all-time" : `${r.from}_to_${r.to}`;
  downloadTextFile("﻿" + toCSV(rows, cols), `${name}_${span}.csv`);
  track("reports.csv", { report: name, period: reportPeriod });
};

const periodPicker = () => {
  const seg = el("div", { class: "rep-periods", role: "radiogroup", "aria-label": "Report period" });
  REPORT_PERIODS.forEach(([key, label]) => {
    const on = reportPeriod === key;
    seg.appendChild(el("button", { type: "button", role: "radio", "aria-checked": on ? "true" : "false", class: "rep-period" + (on ? " active" : ""),
      onclick: () => { reportPeriod = key; track("reports.period", { period: key }); render(); } }, label));
  });
  return seg;
};

// ---- Dashboard: this month at a glance --------------------------------------
const renderDashReports = () => {
  const cur = activeBiz().currency || "NPR";
  const rep = computeReport("month");
  const card = el("section", { class: "card dash-reports", "aria-labelledby": "dash-reports" });
  const head = el("div", { class: "dash-section-head" });
  head.appendChild(el("h2", { class: "card-title", id: "dash-reports", style: { margin: 0 } }, "Sales this month"));
  head.appendChild(el("span", { class: "dash-links" }, [
    el("button", { class: "dash-link", type: "button", onclick: () => openDaybook() }, "Today's daybook"),
    el("button", { class: "dash-link", type: "button", onclick: () => navigateTo("reports") }, "All reports →")]));
  card.appendChild(head);
  card.appendChild(renderKpis(rep, cur));
  card.appendChild(el("h3", { class: "rep-h" }, "Sales by month"));
  card.appendChild(renderMonthBars(6, cur));
  return card;
};

// ---- The Reports page ---------------------------------------------------------
const renderReportsPage = () => {
  const biz = activeBiz();
  const cur = biz.currency || "NPR";
  const wrap = el("div", { class: "reports" });
  if (!bizDocs().length) {
    const empty = el("section", { class: "card" });
    empty.appendChild(el("p", { class: "dash-empty" }, "Reports fill in as you make documents. Start with a quotation or a tax invoice."));
    empty.appendChild(el("button", { class: "btn btn-primary", type: "button", style: { marginTop: "10px" }, onclick: () => startNewDoc("INV") }, "New tax invoice"));
    wrap.appendChild(empty);
    return wrap;
  }
  const rep = computeReport(reportPeriod);
  const periodName = REPORT_PERIODS.find(p => p[0] === reportPeriod)[1];

  // Period and headline figures.
  const top = el("section", { class: "card rep-top" });
  top.appendChild(el("div", { class: "list-tools", style: { justifyContent: "flex-end", marginBottom: "6px" } },
    el("button", { class: "btn btn-secondary", type: "button", onclick: () => openDaybook() }, ic("file", "Daybook — today's money in and out"))));
  top.appendChild(periodPicker());
  top.appendChild(el("p", { class: "rep-span" }, reportPeriod === "all" ? "Every document so far" : `${periodName}: ${rep.r.from} to ${rep.r.to}`));
  top.appendChild(renderKpis(rep, cur));
  wrap.appendChild(top);

  // Trend and VAT side by side.
  const pair = el("div", { class: "rep-page-pair" });
  const trend = repSection("Sales by month");
  trend.appendChild(renderMonthBars(12, cur));
  trend.appendChild(el("p", { class: "dash-note" }, "The last 12 months of tax invoices, whatever period is picked above."));
  pair.appendChild(trend);
  const vat = repSection("VAT on sales", rep.inv.length ? () => reportCSV("vat-on-sales",
    [...rep.vatGroups.entries()].map(([rate, g]) => ({ rate: rate + "%", taxable: g.taxable.toFixed(2), vat: g.tax.toFixed(2) })),
    ["rate", "taxable", "vat"]) : null);
  vat.appendChild(renderVatRows(rep, cur));
  if (rep.inv.length) vat.appendChild(el("p", { class: "dash-note" }, "From your tax invoices dated in this period. Check it against your books before filing."));
  pair.appendChild(vat);
  wrap.appendChild(pair);

  // Sales by customer: everyone, not just the top five.
  const cs = repSection("Sales by customer", rep.custRows.length ? () => reportCSV("sales-by-customer",
    rep.custRows.map(x => ({ customer: x.name, invoices: x.invoices, sales: x.value.toFixed(2), vat: x.vat.toFixed(2), share: rep.sales ? (x.value / rep.sales * 100).toFixed(1) + "%" : "", last_invoice: x.last })),
    ["customer", "invoices", "sales", "vat", "share", "last_invoice"]) : null);
  if (!rep.custRows.length) cs.appendChild(el("p", { class: "dash-empty" }, "No tax invoices in this period."));
  else cs.appendChild(repTable(rep.custRows, [
    ["Customer", x => x.name, { cls: "strong" }],
    ["Invoices", x => x.invoices, { num: true }],
    ["Sales", x => `${cur} ${fmt(x.value)}`, { num: true }],
    ["Share", x => { const s = el("span", { class: "rep-share-cell" }); s.appendChild(el("span", {}, rep.sales ? Math.round(x.value / rep.sales * 100) + "%" : "—")); s.appendChild(shareBar(rep.sales ? x.value / rep.sales : 0)); return s; }],
    ["Last invoice", x => x.last || "—", { num: true }],
  ], (x) => { const c = db.customers.find(y => y.id === x.id); if (c) openCustomerReport(c); }));
  wrap.appendChild(cs);

  // Sales by product.
  const prodSum = sumBy(rep.prodRows, x => x.value);
  const ps = repSection("Sales by product", rep.prodRows.length ? () => reportCSV("sales-by-product",
    rep.prodRows.map(x => ({ product: x.name, part_number: x.part, quantity: x.qty, unit: x.unit, amount_before_vat: x.value.toFixed(2), invoices: x.invoiceCount })),
    ["product", "part_number", "quantity", "unit", "amount_before_vat", "invoices"]) : null);
  if (!rep.prodRows.length) ps.appendChild(el("p", { class: "dash-empty" }, "No products invoiced in this period."));
  else {
    ps.appendChild(repTable(rep.prodRows, [
      ["Product", x => x.name, { cls: "strong" }],
      ["Quantity", x => `${fmtQty(x.qty)} ${x.unit}`.trim(), { num: true }],
      ["Amount", x => `${cur} ${fmt(x.value)}`, { num: true }],
      ["Share", x => { const s = el("span", { class: "rep-share-cell" }); s.appendChild(el("span", {}, prodSum ? Math.round(x.value / prodSum * 100) + "%" : "—")); s.appendChild(shareBar(prodSum ? x.value / prodSum : 0)); return s; }],
    ]));
    ps.appendChild(el("p", { class: "dash-note" }, "Line amounts before VAT and charges."));
  }
  wrap.appendChild(ps);

  // Open quotations and proformas: money that could still come in.
  const os = repSection(`Waiting for an answer — ${cur} ${fmt(sumBy(rep.open, docTotal))}`, rep.open.length ? () => reportCSV("open-quotations",
    rep.open.map(d => ({ document: `${d.type} ${d.number}`, customer: custName(d.customerId), date: d.date, expires: d.expiryDate || "", total: docTotal(d).toFixed(2) })),
    ["document", "customer", "date", "expires", "total"]) : null);
  if (!rep.open.length) os.appendChild(el("p", { class: "dash-empty" }, "No open quotations or proformas. Ones that are not yet converted or expired show here, from any date."));
  else os.appendChild(repTable(rep.open, [
    ["Document", d => `${docLabel(d)}`, { cls: "strong" }],
    ["Customer", d => custName(d.customerId)],
    ["Expires", d => { const x = docExpiryState(d); return x ? x.label : (d.expiryDate || "—"); }],
    ["Total", d => `${cur} ${fmt(docTotal(d))}`, { num: true }],
  ], (d) => openDocPreview(d)));
  wrap.appendChild(os);

  // Documents made in the period.
  const ds = repSection("Documents made");
  if (!rep.byType.length) ds.appendChild(el("p", { class: "dash-empty" }, "No documents dated in this period."));
  else {
    ds.appendChild(repTable(rep.byType, [
      ["Type", x => DOC_TYPES[x.type].label, { cls: "strong" }],
      ["Count", x => x.count, { num: true }],
      ["Value", x => x.value == null ? "—" : `${cur} ${fmt(x.value)}`, { num: true }],
      ["Drafts", x => x.drafts || "—", { num: true }],
      ["Cancelled", x => x.cancelled || "—", { num: true }],
    ]));
    ds.appendChild(el("p", { class: "dash-note" }, `Purchase orders placed: ${cur} ${fmt(rep.purchases)}. Each type is totalled on its own — a quotation and the invoice it became are the same sale.`));
  }
  wrap.appendChild(ds);
  wrap.appendChild(renderReceivablesSection(cur));
  wrap.appendChild(renderPayablesSection(cur));
  wrap.appendChild(renderRegistersSection(cur));
  return wrap;
};

// 1,25,000 → "1.3L", 25,00,000 → "25L", 1,20,00,000 → "1.2Cr": how Nepal reads money.
const shortMoney = (n) => {
  const a = Math.abs(n);
  const trim = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10).toString();
  if (a >= 1e7) return trim(n / 1e7) + "Cr";
  if (a >= 1e5) return trim(n / 1e5) + "L";
  if (a >= 1e3) return trim(n / 1e3) + "K";
  return String(Math.round(n));
};
const fmtQty = (q) => Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100);
