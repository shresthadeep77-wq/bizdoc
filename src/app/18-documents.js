// ==================== DOCUMENTS ====================
// Days a tax invoice is past its due date (0 when not due, paid or cancelled).
const invoiceOverdueDays = (d) => {
  if (!d || d.type !== "INV" || !d.dueDate || d.status === "Cancelled" || d.status === "Draft" || balanceDue(d) <= 0) return 0;
  const days = Math.floor((parseLocalDate(today()) - parseLocalDate(d.dueDate)) / 86400000);
  return days > 0 ? days : 0;
};
// The five kinds of document, in the order people make them most, with a
// one-line hint. Shared by the Dashboard grid and the "New document" chooser.
const NEW_DOC_CHOICES = [
  ["PI", "Proforma invoice", "Quote to pay against"],
  ["QT", "Quotation", "Valid for set days"],
  ["INV", "Tax invoice", "With VAT"],
  ["PO", "Purchase order", "To a supplier"],
  ["DN", "Delivery note", "Prices hidden"],
];
const openNewDocChooser = () => {
  const list = el("div", { class: "newdoc-list" });
  NEW_DOC_CHOICES.forEach(([type, label, hint]) => {
    const b = el("button", { class: "newdoc-opt", type: "button", onclick: () => { closeModal(); startNewDoc(type); } });
    b.appendChild(el("span", { class: "newdoc-art" }, icon3d(DOC_TYPE_ICON3D[type], 36)));
    const t = el("span", { class: "newdoc-text" });
    t.appendChild(el("span", { class: "newdoc-label" }, label));
    t.appendChild(el("span", { class: "newdoc-hint" }, hint));
    b.appendChild(t);
    list.appendChild(b);
  });
  openModal("New document", list, { guard: false });
};

const renderDocuments = () => {
  const wrap = el("div");
  const anyDocs = bizDocs().length > 0;
  if (anyDocs) {
    const search = el("div", { class: "search" });
    search.appendChild(el("input", { type: "search", "aria-label": "Search documents", placeholder: "Search documents…", oninput: (e) => filterList("doc", e.target.value) }));
    wrap.appendChild(search);
  }

  // New documents start from the round + button, like customers and products:
  // it offers all five kinds by their full names.
  wrap.appendChild(el("button", { class: "fab", type: "button", "aria-label": "New document", title: "New document", onclick: openNewDocChooser }, "+"));

  const list = bizDocs().filter(d => docTypeFilter === "All" || d.type === docTypeFilter).slice().reverse();
  // The type filter and Select share one line.
  const tools = el("div", { class: "list-tools" });
  if (anyDocs) {
    const typeF = el("select", { "aria-label": "Filter by document type", onchange: (e) => { docTypeFilter = e.target.value; render(); } });
    ["All", ...Object.keys(DOC_TYPES)].forEach(t => typeF.appendChild(el("option", { value: t, selected: t === docTypeFilter }, t === "All" ? "All types" : DOC_TYPES[t].label)));
    typeF.value = docTypeFilter;
    tools.appendChild(typeF);
  }
  if (!bulkActive("doc") && list.length) {
    tools.appendChild(el("button", { class: "btn btn-secondary", onclick: () => bulkToggleMode("doc") }, ic("checkSquare", "Select")));
  }
  if (tools.childNodes.length) wrap.appendChild(tools);
  if (bulkActive("doc")) {
    wrap.appendChild(bulkBar("doc",
      () => [...document.querySelectorAll("#doc-list .list-item")]
        .filter(i => i.style.display !== "none")
        .map(i => i.dataset.id).filter(Boolean),
      (ids) => {
        const snapshot = db.documents.filter(x => ids.includes(String(x.id)) || ids.includes(x.id));
        const picked = new Set(snapshot.map(x => x.id));
        const blocked = snapshot.filter(x => x.type === "INV" && liveCreditNotesFor(x).some(cn => !picked.has(cn.id)));
        if (blocked.length) { toast(`${blocked.map(docLabel).join(", ")} still ${blocked.length === 1 ? "has a credit note" : "have credit notes"}: select ${blocked.length === 1 ? "it" : "them"} too, or cancel the invoice instead`, "err", 6000); return; }
        let rels = [];
        deleteWithUndo(`${ids.length} document${ids.length === 1 ? "" : "s"}`,
          () => {
            // Payments on deleted invoices become advances (undone in reverse).
            rels = snapshot.filter(x => x.type === "INV").map(x => [x, releaseInvoicePayments(x, "from deleted " + docLabel(x))]).filter(([, r]) => r);
            db.documents = db.documents.filter(x => !(ids.includes(String(x.id)) || ids.includes(x.id)));
            bulkSel.ids.clear();
          },
          () => { rels.slice().reverse().forEach(([x, r]) => undoRelease(x, r)); db.documents.push(...snapshot); });
      }));
  }

  const listCt = el("div", { id: "doc-list", class: list.length ? "list-table" : "" });
  if (list.length) listCt.appendChild(listHead("Document", [["Customer", "d-cust"], ["Date", "d-date"], ["Total", "d-total num"]], "doc"));
  if (list.length === 0) {
    if (!anyDocs) {
      listCt.appendChild(emptyState("document", "No documents yet",
        "Pick what you want to create. A quotation can be converted into an invoice later without retyping it.",
        { label: "+ New document", onclick: openNewDocChooser }));
    } else {
      listCt.appendChild(emptyState(DOC_TYPE_ICON3D[docTypeFilter] || "search", `No ${DOC_TYPES[docTypeFilter].label.toLowerCase()}s yet`,
        "Nothing of this type. Switch the filter back to All types, or create one now.",
        { label: `+ New ${DOC_TYPES[docTypeFilter].label}`, onclick: () => startNewDoc(docTypeFilter) }));
    }
  } else {
    list.forEach(d => listCt.appendChild(renderDocListItem(d)));
  }
  wrap.appendChild(listCt);
  return wrap;
};

const renderDocListItem = (d) => {
  const cust = db.customers.find(c => c.id === d.customerId);
  const item = el("div", { class: "list-item" + (bulkSel.ids.has(d.id) && bulkActive("doc") ? " row-selected" : ""), "data-search": (d.number + " " + (cust?.companyName || "") + " " + d.type + " " + (d.status || "") + " " + (d.date || "")).toLowerCase(), "data-id": d.id });
  const cbD = bulkCheckbox("doc", d.id);
  if (cbD) item.appendChild(cbD);
  const info = el("div", { class: "info", onclick: () => openDocPreview(d), style: { cursor: "pointer" } });
  const name = el("div", { class: "name" });
  name.appendChild(document.createTextNode(`${docLabel(d)}`));
  if (d.repeat && d.repeat.on) name.appendChild(el("span", { class: "repeat-mark", title: `Repeats ${REPEAT_EVERY[d.repeat.every][0].toLowerCase()}; next ${d.repeat.next}` }, "↻"));
  const late = invoiceOverdueDays(d);
  const ps = payState(d);
  const badge = late > 0 ? el("span", { class: "status-badge st-Overdue" }, "Overdue")
    : ps === "part" && d.status !== "Draft" && d.status !== "Cancelled" ? el("span", { class: "status-badge st-Part" }, "Part paid")
    : el("span", { class: `status-badge st-${d.status}` }, d.status);
  name.appendChild(badge);
  if (!DOC_TYPES[d.type].hidePrices) name.appendChild(el("span", { class: "li-amt" }, `${d.currency} ${fmt(d.totals?.total || 0)}`));
  info.appendChild(name);
  info.appendChild(el("div", { class: "sub li-sub" }, `${cust?.companyName || "—"} • ${d.date}`));
  item.appendChild(info);
  item.appendChild(liCol(cust?.companyName, "d-cust"));
  item.appendChild(liCol(d.date, "d-date"));
  item.appendChild(liCol(DOC_TYPES[d.type].hidePrices ? "" : `${d.currency} ${fmt(d.totals?.total || 0)}`, "d-total num"));
  const label = docLabel(d);
  item.appendChild(rowActions(label,
    { label: "Edit", icon: "edit", onclick: () => editDoc(d) },
    [
      { label: "Preview", icon: "eye", onclick: () => openDocPreview(d) },
      { label: "Delete", icon: "trash", danger: true, onclick: () => {
        const cns = d.type === "INV" ? liveCreditNotesFor(d) : [];
        if (cns.length) {
          confirmModal(`${label} has credit note ${cns.map(docLabel).join(", ")}. Delete or cancel the credit note first — or cancel the invoice instead (Edit → Status: Cancelled), which cancels both and keeps any payment as the customer's advance.`, () => {}, { title: "Can't delete yet", confirmLabel: "OK" });
          return;
        }
        const paid = d.type === "INV" ? paidOn(d) : 0;
        const cust = db.customers.find(c => c.id === d.customerId);
        let rel = null;
        confirmModal(paid > 0
          ? `Delete ${label}? ${d.currency || "NPR"} ${fmt(paid)} was received on it — that money is kept as ${cust ? cust.companyName : "the customer"}'s advance, and its receipts stay. You will have a few seconds to undo.`
          : `Delete ${label}? You will have a few seconds to undo.`,
          () => deleteWithUndo(label,
            () => { track("document.deleted", { type: d.type }); rel = d.type === "INV" ? releaseInvoicePayments(d, "from deleted " + label) : null; db.documents = db.documents.filter(x => x.id !== d.id); },
            () => { track("document.delete_undone", { type: d.type }); undoRelease(d, rel); db.documents.push(d); }),
          { title: `Delete ${DOC_TYPES[d.type].label}?`, confirmLabel: "Delete" });
      } },
    ]));
  return item;
};
