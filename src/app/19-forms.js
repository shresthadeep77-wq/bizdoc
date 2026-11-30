// ==================== FORMS ====================
// Every field gets a unique id so its <label> can point at it. Without the
// link, tapping the label doesn't focus the box and screen readers announce
// the input as unlabelled.
let fieldIdCounter = 0;
const nextFieldId = (key) => `f-${String(key).replace(/[^a-z0-9]/gi, "")}-${fieldIdCounter++}`;

// How wide a field should be: as wide as what goes in it, not the whole row.
// A PAN is 9 digits and a tax rate is 2, so they get small boxes; addresses,
// names and descriptions still take the full width. "xs" ≈ a short number,
// "s" ≈ a code, date or phone, "m" ≈ an email or a person's name.
const FIELD_SIZE = {
  taxRate: "xs", piValidityDays: "xs", qtValidityDays: "xs", poValidityDays: "xs", packQty: "xs", totalPackages: "xs",
  nextPi: "xs", nextPo: "xs", nextQt: "xs", nextInv: "xs", nextDn: "xs",
  date: "s", expiryDate: "s", pan: "s", vatNo: "s", shortCode: "s", phone: "s", driverPhone: "s", currency: "s",
  freightType: "s", packUnit: "s", hsn: "s", partNumber: "s", number: "s", rate: "s", kgRate: "s", weight: "s",
  regNo: "s", eximCode: "s", shipDate: "s", origin: "s", unit: "s",
  email: "m", website: "m", contactName: "m", signatory: "m", country: "m", driverName: "m", vehicleNo: "m",
  accountNumber: "m", accountName: "m", branch: "m", transportCompany: "m", embarkation: "m", discharge: "m",
  piFormat: "m", poFormat: "m", qtFormat: "m", defaultShipNote: "m", swift: "s", bankName: "m",
  // Added with payments, receipts, purchases, wallets and branch addresses.
  nextCn: "xs", nextRcpt: "xs", invDueDays: "xs", invFormat: "m", dnFormat: "m", cnFormat: "m", rcptFormat: "m",
  billNo: "s", supplierPan: "s", supplier: "m", note: "m", method: "s", grossWeight: "s",
  no: "s", bank: "m", provider: "s", label: "m", saveFolder: "m",
  category: "m", subCategory1: "m", subCategory2: "m", subCategory3: "m",
  companyName: "l", addr1: "l", addr2: "l", shipAddr1: "l", shipAddr2: "l", address1: "l", address2: "l",
  deliveryLocation: "l", description: "l",
};
const fieldSize = (key, opts = {}) => opts.size || FIELD_SIZE[key] ||
  (opts.type === "number" ? "xs" : opts.type === "date" ? "s" : undefined);

const inputField = (label, key, obj, opts = {}) => {
  const size = opts.textarea ? undefined : fieldSize(key, opts);
  const f = el("div", { class: "field", "data-size": size });
  const id = nextFieldId(key);
  const hintId = opts.hint ? id + "-hint" : undefined;
  f.appendChild(el("label", { for: id }, label));
  const inp = el(opts.textarea ? "textarea" : "input", {
    id,
    type: opts.textarea ? undefined : (opts.type || "text"),
    inputmode: opts.type === "number" ? "decimal" : undefined,
    "aria-describedby": hintId,
    value: obj[key] ?? "",
    placeholder: opts.placeholder || "",
    oninput: (e) => { obj[key] = opts.type === "number" ? parseFloat(e.target.value) || 0 : e.target.value; if (opts.onInput) opts.onInput(obj[key]); },
  });
  if (opts.rows) inp.rows = opts.rows;
  f.appendChild(inp);
  if (opts.hint) f.appendChild(el("div", { id: hintId, style: { fontSize: "11px", color: "var(--muted)", marginTop: "4px" } }, opts.hint));
  return f;
};

const selectField = (label, key, obj, options, opts = {}) => {
  // Short choices (units, currencies, "land/sea/air") get a short box.
  const size = opts.size || FIELD_SIZE[key] || (options.every(o => String(o).length <= 10) ? "s" : undefined);
  const f = el("div", { class: "field", "data-size": size });
  const id = nextFieldId(key);
  f.appendChild(el("label", { for: id }, label));
  const s = el("select", { id, onchange: (e) => { obj[key] = e.target.value; if (opts.onChange) opts.onChange(obj[key]); } });
  options.forEach(o => {
    const opt = el("option", { value: o }, o);
    if (obj[key] === o) opt.selected = true;
    s.appendChild(opt);
  });
  if (!obj[key]) obj[key] = options[0];
  f.appendChild(s);
  return f;
};

let comboIdCounter = 0;
const comboField = (label, key, obj, suggestions = [], opts = {}) => {
  const f = el("div", { class: "field", "data-size": fieldSize(key, opts) });
  const id = nextFieldId(key);
  f.appendChild(el("label", { for: id }, label));
  const listId = `dl-${key}-${comboIdCounter++}`;
  const inp = el("input", {
    id,
    value: obj[key] ?? "",
    list: listId,
    placeholder: opts.placeholder || "",
    oninput: (e) => { obj[key] = e.target.value; if (opts.onChange) opts.onChange(obj[key]); },
  });
  f.appendChild(inp);
  const dl = el("datalist", { id: listId });
  Array.from(new Set(suggestions.filter(Boolean))).forEach(s => dl.appendChild(el("option", { value: s })));
  f.appendChild(dl);
  return f;
};

const checkboxField = (label, key, obj, onChange) => {
  const f = el("label", { class: "toggle-row", style: { cursor: "pointer" } });
  const cb = el("input", { type: "checkbox", onchange: (e) => { obj[key] = e.target.checked; if (onChange) onChange(); } });
  if (obj[key]) cb.checked = true;
  f.appendChild(cb);
  f.appendChild(el("span", { style: { marginBottom: 0 } }, label));
  return f;
};

// Logo, signature and stamp are stored inside the saved data (localStorage,
// about 5 MB for everything). A phone photo straight off the camera is several
// MB on its own and made every later save fail, so images are scaled down to
// what an A4 page can actually print before they are kept. Transparent formats
// stay PNG so a stamp keeps its see-through background.
const readImageForPrint = (file, maxPx = 900) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onerror = () => reject(r.error || new Error("Couldn't read that file"));
  r.onload = () => {
    const src = r.result;
    if (file.type === "image/svg+xml") { resolve(src); return; }
    const img = new Image();
    img.onerror = () => reject(new Error("That file isn't an image this browser can open"));
    img.onload = () => {
      const scale = Math.min(1, maxPx / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const keepAlpha = /png|gif|webp/i.test(file.type);
      if (scale === 1 && src.length < 400 * 1024) { resolve(src); return; }
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d");
      if (!keepAlpha) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(keepAlpha ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.88));
    };
    img.src = src;
  };
  r.readAsDataURL(file);
});
const pickImage = (e, apply) => {
  const f = e.target.files[0]; if (!f) return;
  readImageForPrint(f).then(apply).catch((err) => toast(err.message || "Couldn't use that image", "err"));
};

const renderBusinessForm = (existing, onSave) => {
  // A deep copy: banks, units and terms presets are arrays of objects, and a
  // shallow copy let edits to them reach the saved business even when the user
  // closed Settings without saving.
  const data = existing ? JSON.parse(JSON.stringify(existing)) : {
    name: "", address1: "", address2: "", phone: "", pan: "", website: "", email: "",
    signatory: "", logo: "", signature: "", stamp: "",
    piFormat: "PI-{YYYY}-{####}", poFormat: "PO-{YYYY}-{####}", qtFormat: "QT-{YYYY}-{####}",
    nextPi: 1, nextPo: 1, nextQt: 1, nextInv: 1, nextDn: 1, currency: "NPR", taxRate: 13, terms: "1. Payment Terms: 20% advance, 80% after production.\n2. The above rates include VAT and discount.",
    shortCode: "", banks: [], termsPresets: [], saveFolder: "", piValidityDays: 5, poValidityDays: 30, qtValidityDays: 15, defaultShipNote: "to be discussed",
    // Pre-selected on every new document; both can be overridden in the builder.
    // defaultBankId: the account new documents show ("" = the first one;
    // "__all__" = every account).
    defaultBankId: "", defaultTermsPresetId: "",
    units: ["pcs", "kg", "set", "box", "m", "ft", "litre", "bundle"]
  };
  // Migrate legacy single "bank" text field into the new banks array, once.
  if (!Array.isArray(data.banks)) data.banks = [];
  if (data.bank && data.bank.trim() && data.banks.length === 0) {
    data.banks.push({ id: uid("bank"), bankName: "", accountName: "", accountNumber: "", branch: "", swift: "", notes: data.bank });
  }
  // Each section is a standalone builder, so Settings can present them as cards
  // that open focused editors while "new business" still shows one long form.
  const sections = {};
  sections.identity = () => {
    const wrap = el("div");
  wrap.appendChild(inputField("Business Name *", "name", data));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Address Line 1", "address1", data),
    inputField("Address Line 2", "address2", data),
  ]));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Phone", "phone", data),
    inputField("PAN", "pan", data),
    inputField("Website", "website", data),
  ]));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Email", "email", data),
    inputField("Authorized Signatory", "signatory", data),
    inputField("Short code", "shortCode", data, { hint: "Fills {BIZ} in document number patterns (Numbering & tax), e.g. DPI" }),
  ]));
  // VAT registration decides whether documents carry VAT at all.
  if (data.vatRegistered === undefined) data.vatRegistered = true;
  wrap.appendChild(checkboxField("VAT-registered business", "vatRegistered", data));
  wrap.appendChild(el("div", { class: "hint", style: { margin: "-4px 0 10px" } },
    "Untick if you have a PAN but no VAT registration: new documents carry no VAT, and invoices are titled INVOICE instead of TAX INVOICE. Documents already saved don't change."));

  // Other addresses: a branch, a factory, a second shop. Each document can
  // pick which one it shows.
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "16px" } }, "Other addresses"));
  if (!Array.isArray(data.locations)) data.locations = [];
  const locList = el("div");
  const drawLocs = () => {
    locList.innerHTML = "";
    if (!data.locations.length) locList.appendChild(el("div", { class: "hint", style: { marginBottom: "8px" } }, "Only the main address above. Add another if you trade from more than one place."));
    data.locations.forEach((l, i) => {
      const card = el("div", { class: "loc-card" });
      const head = el("div", { class: "loc-card-head" });
      head.appendChild(el("strong", {}, l.label || `Address ${i + 2}`));
      head.appendChild(el("button", { type: "button", class: "btn-icon danger", title: "Remove this address", "aria-label": "Remove this address",
        onclick: () => { data.locations.splice(i, 1); if (data.defaultLocationId === l.id) data.defaultLocationId = ""; drawLocs(); } }, ic("trash")));
      card.appendChild(head);
      card.appendChild(inputField("Name", "label", l, { placeholder: "e.g. Factory, Pokhara branch" }));
      card.appendChild(el("div", { class: "row" }, [inputField("Address line 1", "address1", l), inputField("Address line 2", "address2", l)]));
      card.appendChild(inputField("Phone", "phone", l, { hint: "Blank to use the main phone" }));
      locList.appendChild(card);
    });
  };
  drawLocs();
  wrap.appendChild(locList);
  wrap.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => {
    data.locations.push({ id: uid("loc"), label: "", address1: "", address2: "", phone: "" });
    drawLocs();
  } }, ic("plusCircle", "Add another address")));
    return wrap;
  };
  sections.branding = () => {
    const wrap = el("div");
  // Logo upload
  const logoField = el("div", { class: "field" });
  logoField.appendChild(el("label", {}, "Logo (image)"));
  const logoInp = el("input", { type: "file", accept: "image/*", onchange: (e) => {
    pickImage(e, (url) => { data.logo = url; logoPrev.src = url; logoPrev.style.display = "block"; });
  }});
  const logoPrev = el("img", { alt: "Preview of the business logo that prints on your documents", style: { maxHeight: "60px", marginTop: "6px", display: data.logo ? "block" : "none" }, src: data.logo || "" });
  logoField.appendChild(logoInp);
  logoField.appendChild(logoPrev);
  wrap.appendChild(logoField);

  // Signature upload
  const sigField = el("div", { class: "field" });
  sigField.appendChild(el("label", {}, "Signature (image, optional)"));
  const sigInp = el("input", { type: "file", accept: "image/*", onchange: (e) => {
    pickImage(e, (url) => { data.signature = url; sigPrev.src = url; sigPrev.style.display = "block"; });
  }});
  const sigPrev = el("img", { alt: "Preview of the authorised signature that prints on your documents", style: { maxHeight: "50px", marginTop: "6px", display: data.signature ? "block" : "none" }, src: data.signature || "" });
  sigField.appendChild(sigInp);
  sigField.appendChild(sigPrev);
  wrap.appendChild(sigField);

  // Company stamp / seal — printed on documents for official use.
  const stampField = el("div", { class: "field" });
  stampField.appendChild(el("label", {}, "Official stamp / seal (image, optional)"));
  stampField.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginBottom: "6px" } }, "A transparent PNG works best — it prints near the signature on documents."));
  const stampInp = el("input", { type: "file", accept: "image/*", onchange: (e) => {
    pickImage(e, (url) => { data.stamp = url; stampPrev.src = url; stampPrev.style.display = "block"; stampClear.style.display = "inline-flex"; });
  }});
  const stampPrev = el("img", { alt: "Preview of the official stamp or seal that prints on your documents", style: { maxHeight: "70px", marginTop: "6px", display: data.stamp ? "block" : "none" }, src: data.stamp || "" });
  const stampClear = el("button", { class: "btn btn-secondary", type: "button", style: { marginTop: "6px", display: data.stamp ? "inline-flex" : "none" }, onclick: () => { data.stamp = ""; stampPrev.src = ""; stampPrev.style.display = "none"; stampClear.style.display = "none"; stampInp.value = ""; } }, "Remove stamp");
  stampField.appendChild(stampInp);
  stampField.appendChild(stampPrev);
  stampField.appendChild(stampClear);
  wrap.appendChild(stampField);

  // Size & position controls for printed images.
  const sliderRow = (label, key, def, min, max) => {
    if (data[key] === undefined) data[key] = def;
    const f = el("div", { class: "field" });
    const head = el("div", { style: { display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 600, color: "var(--text)" } });
    head.appendChild(el("span", {}, label));
    const val = el("span", { style: { color: "var(--muted)" } }, Math.round(data[key] * 100) + "%");
    head.appendChild(val);
    f.appendChild(head);
    const s = el("input", { type: "range", min: String(min), max: String(max), step: "0.05", value: String(data[key]),
      style: { boxShadow: "none", padding: "0" },
      oninput: (e) => { data[key] = parseFloat(e.target.value); val.textContent = Math.round(data[key] * 100) + "%"; } });
    f.appendChild(s);
    return f;
  };
  wrap.appendChild(el("div", { class: "card-title", style: { marginTop: "8px" } }, "Print sizes & position"));
  wrap.appendChild(sliderRow("Logo size", "logoScale", 1, 0.5, 2));
  wrap.appendChild(sliderRow("Signature size", "signScale", 1, 0.5, 2));
  wrap.appendChild(sliderRow("Stamp size", "stampScale", 1, 0.5, 2));
  // How documents look: one of three designs, in a colour of your own.
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "18px" } }, "Document design"));
  const DESIGNS = [["classic", "Classic", "Coloured bars and boxed sections"], ["modern", "Modern", "Light lines, coloured headings"], ["compact", "Compact", "Smaller text, more rows per page"]];
  const designRow = el("div", { class: "design-choices", role: "radiogroup", "aria-label": "Document design" });
  const drawDesigns = () => {
    designRow.innerHTML = "";
    DESIGNS.forEach(([k, l, sub]) => {
      const on = (data.docDesign || "classic") === k;
      designRow.appendChild(el("button", { type: "button", role: "radio", "aria-checked": on ? "true" : "false", class: "design-choice" + (on ? " is-on" : ""),
        onclick: () => { data.docDesign = k; drawDesigns(); } }, [el("span", { class: "design-sample design-sample-" + k }), el("strong", {}, l), el("span", {}, sub)]));
    });
  };
  drawDesigns();
  wrap.appendChild(designRow);
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "14px" } }, "Document colour"));
  const SWATCHES = [["#1F4E79", "Navy"], ["#166534", "Green"], ["#7F1D1D", "Maroon"], ["#0F766E", "Teal"], ["#1F2937", "Charcoal"], ["#C2410C", "Orange"]];
  const swRow = el("div", { class: "swatch-row" });
  const custom = el("input", { type: "color", "aria-label": "Pick any colour", value: data.docColor || "#1F4E79", oninput: (e) => { data.docColor = e.target.value; drawSw(); } });
  const drawSw = () => {
    swRow.innerHTML = "";
    const cur = (data.docColor || "#1F4E79").toLowerCase();
    SWATCHES.forEach(([c, n]) => swRow.appendChild(el("button", { type: "button", class: "swatch" + (cur === c.toLowerCase() ? " is-on" : ""), title: n, "aria-label": n,
      style: { background: c }, onclick: () => { data.docColor = c; custom.value = c; drawSw(); } })));
    swRow.appendChild(custom);
    if (data.logo) swRow.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: async () => {
      const c = await colourFromImage(data.logo);
      if (!c) { toast("Couldn't find a strong colour in the logo", "err"); return; }
      data.docColor = c; custom.value = c; drawSw(); toast("Colour taken from your logo");
    } }, "Use my logo's colour"));
  };
  drawSw();
  wrap.appendChild(swRow);
  wrap.appendChild(el("div", { class: "hint" }, "Applies to every document's preview, PDF and image, including ones already saved. Save, then open any document to see it."));
    return wrap;
  };
  sections.numbering = () => {
    const wrap = el("div");
  wrap.appendChild(el("div", { class: "row" }, [
    selectField("Currency", "currency", data, ["NPR", "USD", "INR", "EUR"]),
    data.vatRegistered === false ? el("div") : inputField("Standard VAT rate %", "taxRate", data, { type: "number", hint: "Same as Products → Standard VAT. Categories can set exceptions." }),
  ]));
  // Document numbers. Each type shows the number its next document will get,
  // worked out live from the pattern, so nobody has to decode {YYYY}{####}.
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "16px" } }, "Document numbers"));
  const tokenHelp = el("div", { class: "fmt-tokens" });
  tokenHelp.appendChild(el("span", {}, "Build a pattern from:"));
  [["{YYYY}", String(new Date().getFullYear())], ["{YY}", String(new Date().getFullYear()).slice(-2)],
   ["{MM}", String(new Date().getMonth() + 1).padStart(2, "0")], ["{FY}", fiscalYearOf(today()) || "fiscal year"], ["{####}", "0001"], ["{BIZ}", "your short code"]]
    .forEach(([t, ex]) => tokenHelp.appendChild(el("span", { class: "fmt-token" }, [el("code", {}, t), ` = ${ex}`])));
  wrap.appendChild(tokenHelp);
  wrap.appendChild(el("div", { class: "hint", style: { margin: "-6px 0 12px" } },
    "A pattern with {FY} (Nepali fiscal year, from 1 Shrawan) starts again at 1 each new fiscal year — e.g. INV-{FY}-{####} gives INV-83/84-0001."));
  const NUMBERED = [["PI", "Proforma invoice"], ["QT", "Quotation"], ["INV", "Tax invoice"], ["CN", "Credit note"], ["PO", "Purchase order"], ["DN", "Delivery note"], ["RCPT", "Payment receipt"], ["RFND", "Refund voucher"]];
  NUMBERED.forEach(([type, label]) => {
    const cfg = numberingCfg(type);
    if (!data[cfg.fmtKey]) data[cfg.fmtKey] = cfg.defaultFmt;
    if (!data[cfg.seqKey]) data[cfg.seqKey] = 1;
    const example = el("div", { class: "fmt-example", "aria-live": "polite" });
    const draw = () => {
      const n = formatDocNumber(data[cfg.fmtKey] || cfg.defaultFmt, nextSeqFor({ ...data, [cfg.seqKey]: Math.max(1, parseInt(data[cfg.seqKey], 10) || 1) }, type), today(), data.shortCode || "");
      example.textContent = "";
      example.appendChild(document.createTextNode("Next: "));
      example.appendChild(el("strong", {}, n));
    };
    const fmtF = inputField(`${label} pattern`, cfg.fmtKey, data, { placeholder: cfg.defaultFmt, onInput: draw });
    fmtF.appendChild(example);
    const nextF = inputField("Next number", cfg.seqKey, data, { type: "number", onInput: draw });
    wrap.appendChild(el("div", { class: "row pair fmt-row" }, [fmtF, nextF]));
    draw();
    // The short code changes {BIZ}; redraw when it does.
    wrap.addEventListener("focusin", draw);
  });
    return wrap;
  };
  sections.terms = () => {
    const wrap = el("div");
  // Default Terms of Sale — a compact insert-a-line dropdown (was 13 always-
  // visible checkboxes) plus named, saveable presets for whole term blocks.
  const stripNum = (s) => s.replace(/^\d+\.\s*/, "").trim();
  const composeTerms = (lines) => lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  const termsBox = el("div", { class: "field" });
  termsBox.appendChild(el("label", {}, "Default Terms of Sale"));
  termsBox.appendChild(el("div", { style: { fontSize: "11.5px", color: "var(--muted)", marginBottom: "6px" } },
    "Insert a common line, edit freely below, or apply a saved preset."));

  const termsTa = el("textarea", { rows: 5, value: data.terms || "", oninput: (e) => data.terms = e.target.value });

  const insertRow = el("div", { style: { display: "flex", gap: "6px", marginBottom: "8px" } });
  const presetSel = el("select", { "aria-label": "Insert a common line", style: { flex: "0 1 auto", width: "auto", maxWidth: "100%", minWidth: "0" } });
  presetSel.appendChild(el("option", { value: "" }, "+ Insert a common line..."));
  TERM_PRESETS.forEach((p, i) => presetSel.appendChild(el("option", { value: String(i) }, p)));
  insertRow.appendChild(presetSel);
  insertRow.appendChild(el("button", { class: "btn btn-secondary", type: "button", style: { flex: "none" }, onclick: () => {
    if (presetSel.value === "") { toast("Pick a line first", "err"); return; }
    const line = TERM_PRESETS[Number(presetSel.value)];
    const lines = (data.terms || "").split("\n").map(stripNum).filter(Boolean);
    if (!lines.includes(line)) lines.push(line);
    data.terms = composeTerms(lines);
    termsTa.value = data.terms;
    presetSel.value = "";
  } }, "Add"));
  termsBox.appendChild(insertRow);
  termsBox.appendChild(termsTa);

  // Named presets — save the whole textarea as a reusable, named block.
  if (!Array.isArray(data.termsPresets)) data.termsPresets = [];
  const namedBox = el("div", { style: { marginTop: "12px" } });
  namedBox.appendChild(el("div", { style: { fontSize: "11px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".03em", marginBottom: "6px" } }, "Saved presets"));
  const namedList = el("div");
  const drawNamed = () => {
    namedList.innerHTML = "";
    if (!data.termsPresets.length) {
      namedList.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "6px" } }, "No saved presets yet — write your terms above, then save them with a name."));
    }
    data.termsPresets.forEach((p, i) => {
      const isDefault = data.defaultTermsPresetId === p.id;
      const row = el("div", { class: "list-item", style: { padding: "9px 12px" } });
      const info = el("div", { class: "info", style: { cursor: "pointer" }, onclick: () => {
        data.terms = p.text; termsTa.value = p.text; toast(`Applied "${p.name}"`);
      } });
      const nameRow = el("div", { class: "name" }, p.name);
      if (isDefault) nameRow.appendChild(el("span", { style: { marginLeft: "6px", fontSize: "10px", fontWeight: 700, color: "var(--primary)", letterSpacing: ".03em" } }, "DEFAULT"));
      info.appendChild(nameRow);
      info.appendChild(el("div", { class: "sub" }, `${p.text.split("\n").filter(Boolean).length} line${p.text.split("\n").filter(Boolean).length === 1 ? "" : "s"}`));
      row.appendChild(info);
      const actions = el("div", { class: "actions" });
      // Star chooses which preset pre-fills new documents. Tapping the current
      // default clears it, falling back to the "Default Terms of Sale" text above.
      actions.appendChild(el("button", { class: "btn-icon", type: "button", title: isDefault ? "Remove as default" : "Use as default on new documents", onclick: () => {
        data.defaultTermsPresetId = isDefault ? "" : p.id;
        if (!isDefault) { data.terms = p.text; termsTa.value = p.text; }
        drawNamed();
        toast(isDefault ? "Default cleared" : `"${p.name}" is now the default`);
      } }, isDefault ? ic("starFilled") : ic("star")));
      actions.appendChild(el("button", { class: "btn-icon", type: "button", title: "Apply", onclick: () => { data.terms = p.text; termsTa.value = p.text; toast(`Applied "${p.name}"`); } }, ic("checkCircle")));
      actions.appendChild(el("button", { class: "btn-icon danger", type: "button", title: "Delete preset", onclick: () => {
        if (data.defaultTermsPresetId === p.id) data.defaultTermsPresetId = "";
        data.termsPresets.splice(i, 1);
        drawNamed();
      } }, ic("trash")));
      row.appendChild(actions);
      namedList.appendChild(row);
    });
  };
  drawNamed();
  namedBox.appendChild(namedList);
  const saveRow = el("div", { style: { display: "flex", gap: "6px", marginTop: "6px" } });
  const nameInp = el("input", { placeholder: "Name this set of terms, e.g. \"Export terms\"", style: { flex: "1" } });
  saveRow.appendChild(nameInp);
  saveRow.appendChild(el("button", { class: "btn btn-secondary", type: "button", style: { flex: "none" }, onclick: () => {
    const nm = nameInp.value.trim();
    if (!nm) { toast("Name it first", "err"); return; }
    if (!String(data.terms || "").trim()) { toast("Nothing in the terms box to save yet", "err"); return; }
    data.termsPresets.push({ id: uid("tp"), name: nm, text: data.terms });
    nameInp.value = "";
    drawNamed();
    toast("Preset saved");
  } }, ic("save", "Save as preset")));
  namedBox.appendChild(saveRow);
  termsBox.appendChild(namedBox);
  wrap.appendChild(termsBox);
  // Different terms for one kind of document (quotations, say).
  if (!data.typeTerms || typeof data.typeTerms !== "object") data.typeTerms = {};
  const perType = el("details", { class: "type-terms" });
  const filledTypes = Object.keys(data.typeTerms).filter(k => String(data.typeTerms[k] || "").trim());
  if (filledTypes.length) perType.open = true;
  perType.appendChild(el("summary", {}, "Different terms for one document type" + (filledTypes.length ? ` (${filledTypes.length} set)` : "")));
  perType.appendChild(el("div", { class: "hint", style: { margin: "6px 0 8px" } }, "Leave a box empty to use the default terms above."));
  [["PI", "Proforma invoice"], ["QT", "Quotation"], ["INV", "Tax invoice"], ["PO", "Purchase order"], ["DN", "Delivery note"]]
    .forEach(([t, l]) => perType.appendChild(inputField(l, t, data.typeTerms, { textarea: true, rows: 3, placeholder: "Default terms" })));
  wrap.appendChild(perType);
    return wrap;
  };
  sections.units = () => {
    const wrap = el("div");
    if (!Array.isArray(data.units) || !data.units.length) {
      data.units = ["pcs", "kg", "set", "box", "m", "ft", "litre", "bundle"];
    }
    wrap.appendChild(el("div", { style: { fontSize: "12.5px", color: "var(--muted)", marginBottom: "10px" } },
      "Add, rename, or reorder the units your products come in. These appear in every product form and pack-unit selector."));
    const listBox = el("div", { class: "field" });
    listBox.appendChild(el("label", {}, "Your units"));
    const list = el("div", { class: "units-list" });
    const draw = () => {
      list.innerHTML = "";
      if (data.units.length === 0) {
        list.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "10px 4px" } },
          "No units yet. Add one below."));
      }
      data.units.forEach((u, i) => {
        const row = el("div", { class: "unit-row" });
        row.appendChild(el("span", { class: "unit-drag", title: "Drag to reorder" }, "\u22EE\u22EE"));
        const inp = el("input", { value: u, oninput: (e) => { data.units[i] = e.target.value.trim(); } });
        inp.style.flex = "1";
        row.appendChild(inp);
        const up = el("button", { class: "btn-icon", title: "Move up", onclick: () => {
          if (i === 0) return;
          [data.units[i-1], data.units[i]] = [data.units[i], data.units[i-1]];
          draw();
        }}, "\u2191");
        const down = el("button", { class: "btn-icon", title: "Move down", onclick: () => {
          if (i === data.units.length - 1) return;
          [data.units[i+1], data.units[i]] = [data.units[i], data.units[i+1]];
          draw();
        }}, "\u2193");
        const del = el("button", { class: "btn-icon danger", title: "Delete unit", onclick: () => {
          // Warn if any product uses this unit
          const used = bizProducts().some(p => p.unit === u || p.packUnit === u);
          const confirmDelete = () => { data.units.splice(i, 1); draw(); };
          if (used) {
            confirmModal(`"${u}" is used by one or more products. Delete anyway?`,
              confirmDelete, { title: "Delete unit?", confirmLabel: "Delete", danger: true });
          } else {
            confirmDelete();
          }
        }}, ic("trash"));
        row.appendChild(up); row.appendChild(down); row.appendChild(del);
        list.appendChild(row);
      });
    };
    draw();
    listBox.appendChild(list);
    // Add new unit
    const addBox = el("div", { style: { display: "flex", gap: "6px", marginTop: "10px" } });
    const newInp = el("input", { "aria-label": "New unit name", placeholder: "e.g. carton, bag, pallet", style: { flex: "1" } });
    const addBtn = el("button", { class: "btn btn-secondary", onclick: () => {
      const v = newInp.value.trim();
      if (!v) { toast("Type a unit name first", "err"); return; }
      if (data.units.includes(v)) { toast("Already in the list", "err"); return; }
      data.units.push(v);
      newInp.value = "";
      draw();
    }}, "+ Add");
    newInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBtn.click(); } });
    addBox.appendChild(newInp);
    addBox.appendChild(addBtn);
    listBox.appendChild(addBox);
    wrap.appendChild(listBox);
    return wrap;
  };
  sections.banks = () => {
    const wrap = el("div");
  // Bank accounts — repeatable list (a business can have several accounts across banks).
  // A filled-in account collapses into a compact row; only one expands at a time.
  const banksBox = el("div", { class: "field" });
  const banksList = el("div");
  const isBankFilled = (b) => !!(String(b.bankName || "").trim() || String(b.accountNumber || "").trim() || b.merchantQR);
  const maskAcct = (n) => { const s = String(n || "").trim(); return s.length > 4 ? "•••• " + s.slice(-4) : s; };
  let expandedId = null;
  // Accounts with a merchant QR whose bank fields have been opened anyway.
  const showBankFields = new Set();

  // Which account is pre-selected on new documents. Redrawn alongside the list
  // so adding or removing an account keeps the options in sync.
  const defaultBankBox = el("div", { style: { marginTop: "10px" } });
  const renderDefaultBank = () => {
    defaultBankBox.innerHTML = "";
    const filled = data.banks.filter(isBankFilled);
    if (!filled.length) return;
    // No choice yet (or the chosen account was removed): the first account.
    if (data.defaultBankId !== ALL_BANKS && !filled.some(b => b.id === data.defaultBankId)) data.defaultBankId = filled[0].id;
    defaultBankBox.appendChild(el("label", { for: "default-bank" }, "Account shown on documents"));
    const sel = el("select", { id: "default-bank", onchange: (e) => data.defaultBankId = e.target.value });
    filled.forEach(b => {
      const o = el("option", { value: b.id }, [b.bankName, maskAcct(b.accountNumber)].filter(Boolean).join(" — ") || "Bank account");
      if (data.defaultBankId === b.id) o.selected = true;
      sel.appendChild(o);
    });
    if (filled.length > 1) sel.appendChild(el("option", { value: ALL_BANKS, selected: data.defaultBankId === ALL_BANKS }, "All accounts"));
    defaultBankBox.appendChild(sel);
    defaultBankBox.appendChild(el("div", { class: "hint" },
      "Every document shows this account unless you pick another one on that document."));
  };

  const renderBanksList = () => {
    banksList.innerHTML = "";
    if (data.banks.length === 0) {
      banksList.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "8px" } }, "No bank accounts added yet."));
    }
    data.banks.forEach((b, idx) => {
      const expanded = expandedId === b.id;
      if (!expanded) {
        // Collapsed summary row.
        const row = el("div", { class: "list-item" });
        const info = el("div", { class: "info", style: { cursor: "pointer" }, onclick: () => { expandedId = b.id; renderBanksList(); } });
        info.appendChild(el("div", { class: "name" }, b.bankName || "Bank account (not filled in)"));
        info.appendChild(el("div", { class: "sub" }, [b.merchantQR ? (b.merchantNetwork || "Merchant") + " QR" : "", maskAcct(b.accountNumber), b.accountName].filter(Boolean).join(" • ") || "Tap to edit"));
        row.appendChild(info);
        const move = (to) => { const [x] = data.banks.splice(idx, 1); data.banks.splice(to, 0, x); renderBanksList(); };
        const more = [{ label: "Show payment QR", icon: "eye", onclick: () => openBankQRTest(b, data) }];
        if (idx > 0) more.push({ label: "Move up", icon: "upload", onclick: () => move(idx - 1) });
        if (idx < data.banks.length - 1) more.push({ label: "Move down", icon: "download", onclick: () => move(idx + 1) });
        more.push({ label: "Remove", icon: "trash", danger: true, onclick: () => { data.banks.splice(idx, 1); renderBanksList(); } });
        row.appendChild(rowActions(b.bankName || "bank account", { label: "Edit", icon: "edit", onclick: () => { expandedId = b.id; renderBanksList(); } }, more));
        banksList.appendChild(row);
        return;
      }
      const card = el("div", { style: { border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "10px", marginBottom: "8px", background: "var(--surface-2)", boxShadow: "var(--shadow-inset)" } });
      const hdr = el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" } });
      hdr.appendChild(el("div", { style: { fontSize: "12px", fontWeight: 700, color: "var(--primary)" } }, `Bank account ${idx + 1}`));
      const hdrActions = el("div", { style: { display: "flex", gap: "4px" } });
      hdrActions.appendChild(el("button", { class: "btn-icon danger", type: "button", title: "Remove this account", "aria-label": "Remove this account",
        onclick: () => { data.banks.splice(idx, 1); expandedId = null; renderBanksList(); } }, ic("trash")));
      hdr.appendChild(hdrActions);
      card.appendChild(hdr);
      card.appendChild(el("button", { type: "button", class: "btn btn-secondary btn-full qr-scan-btn",
        onclick: () => scanIntoBank(b) }, ic("search", "Scan the bank's QR to fill this in")));
      if (b.merchantQR) {
        const mq = el("div", { class: "merchant-qr" });
        const img = makeQRImg(b.merchantQR, 72, "M", "Saved merchant QR");
        if (img) mq.appendChild(img);
        const txt = el("div", { class: "merchant-qr-text" });
        txt.appendChild(el("strong", {}, `${b.merchantNetwork || "Merchant"} QR saved`));
        txt.appendChild(el("span", {}, "Documents print this QR instead of making one from the account number."));
        // Whether invoices put the amount in it: only with Dynamic on.
        const dyn = data.qrMode === "dynamic";
        txt.appendChild(el("span", { class: "merchant-amt " + (dyn ? "on" : "off") }, dyn
          ? "Amount: added to invoices and proformas (Dynamic is on)."
          : "Amount: not added — Payment QR below is set to Static, so the payer types the amount."));
        const links = el("div", { class: "merchant-qr-links" });
        if (!dyn) links.appendChild(el("button", { type: "button", class: "dash-link", onclick: () => {
          const opt = [...document.querySelectorAll(".qr-mode")].find(x => /Dynamic/.test(x.textContent));
          if (opt) opt.click(); else data.qrMode = "dynamic";
          renderBanksList();
        } }, "Add the amount"));
        links.appendChild(el("button", { type: "button", class: "dash-link", onclick: () => openMerchantQRTest(b) }, "Test with my bank app"));
        links.appendChild(el("button", { type: "button", class: "dash-link", onclick: () => { delete b.merchantQR; delete b.merchantNetwork; renderBanksList(); } }, "Remove"));
        txt.appendChild(links);
        mq.appendChild(txt);
        card.appendChild(mq);
        // What the QR holds: a merchant QR has no account number or bank name
        // in it, which is why only the name fills in.
        const det = emvDetails(b.merchantQR);
        if (det.length) {
          const dl = el("dl", { class: "merchant-qr-details" });
          det.forEach(([k, v]) => { dl.appendChild(el("dt", {}, k)); dl.appendChild(el("dd", {}, v)); });
          card.appendChild(dl);
          card.appendChild(el("p", { class: "hint", style: { margin: "4px 0 10px" } },
            "That's everything in this QR — nothing else is needed. Documents print it as issued, under the merchant name."));
        }
      }
      const fieldsBox = el("div");
      const bankNameField = inputField("Bank Name", "bankName", b);
      fieldsBox.appendChild(el("div", { class: "row" }, [
        bankNameField,
        inputField("Account Name", "accountName", b),
      ]));
      fieldsBox.appendChild(el("div", { class: "row" }, [
        inputField("Account Number", "accountNumber", b),
        inputField("Branch", "branch", b),
      ]));
      // Bank (for payment QR) — sets the SWIFT/BIC bank code the wallet scanner needs.
      const codeField = el("div", { class: "field" });
      codeField.appendChild(el("label", {}, "Bank (for payment QR)"));
      const codeSel = el("select", { onchange: (e) => {
        b.bankCode = e.target.value;
        b.swift = e.target.value; // keep legacy field in sync
        const nm = bankNameFromCode(e.target.value);
        if (nm && !b.bankName) { b.bankName = nm; const inp = bankNameField.querySelector("input"); if (inp) inp.value = nm; }
      }});
      codeSel.appendChild(el("option", { value: "" }, "-- select bank --"));
      NEPAL_BANK_CODES.forEach(([code, nm]) => {
        const o = el("option", { value: code }, `${nm} (${code})`);
        if ((b.bankCode || b.swift) === code) o.selected = true;
        codeSel.appendChild(o);
      });
      codeField.appendChild(codeSel);
      codeField.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginTop: "4px" } }, b.merchantQR ? "Optional: documents print the saved merchant QR instead." : "Required for a scannable payment QR. Encodes account number, name & bank code."));
      fieldsBox.appendChild(codeField);
      fieldsBox.appendChild(inputField("Notes (optional)", "notes", b, { textarea: true, rows: 2 }));
      const qrChip = el("label", { class: "chip-check", style: { width: "auto" } });
      const qrCb = el("input", { type: "checkbox" });
      qrCb.checked = b.showQR !== false;
      b.showQR = qrCb.checked;
      qrCb.addEventListener("change", (e) => b.showQR = e.target.checked);
      qrChip.appendChild(qrCb);
      qrChip.appendChild(el("span", {}, "Show QR code for this account on documents"));
      fieldsBox.appendChild(qrChip);
      // A merchant QR needs none of these: it prints as issued, with the
      // merchant name from the QR. They stay a tap away for anyone who also
      // wants the bank name and account number printed beside it.
      if (b.merchantQR && !showBankFields.has(b.id)) {
        b.showQR = true;
        card.appendChild(el("button", { type: "button", class: "dash-link", onclick: () => { showBankFields.add(b.id); renderBanksList(); } },
          b.accountNumber || b.bankName ? "Edit bank name and account number" : "Also print a bank name and account number"));
      } else card.appendChild(fieldsBox);
      // Done folds the account back into its one-line summary. One left
      // completely empty isn't kept.
      const doneBar = el("div", { class: "bank-done-bar" });
      doneBar.appendChild(el("button", { class: "btn btn-primary", type: "button", onclick: () => {
        if (!isBankFilled(b)) {
          data.banks.splice(data.banks.indexOf(b), 1);
          toast("Empty account removed");
        }
        expandedId = null;
        renderBanksList();
      } }, "Done"));
      card.appendChild(doneBar);
      banksList.appendChild(card);
    });
    renderDefaultBank();
  };
  renderBanksList();
  banksBox.appendChild(banksList);
  banksBox.appendChild(defaultBankBox);
  const newBank = () => ({ id: uid("bank"), bankName: "", accountName: "", accountNumber: "", branch: "", swift: "", bankCode: "", notes: "", showQR: true });
  const addByHand = () => {
    const b = newBank();
    data.banks.push(b);
    expandedId = b.id;
    renderBanksList();
  };
  // Scan into an account (new or open): fill it, open it for checking.
  const scanIntoBank = (existing) => openQRScanner({ onText: (text) => {
    const r = parsePaymentQR(text);
    if (r.kind === "unknown") { showUnknownQR(r.raw, existing ? null : addByHand); return; }
    const b = existing || newBank();
    const msg = applyScannedQR(b, r);
    if (!existing) data.banks.push(b);
    expandedId = b.id;
    renderBanksList();
    toast(msg, "ok", 6000);
  }});
  // Two ways in: read the bank's QR, or type the details.
  const addRow = el("div", { class: "bank-add-row" });
  addRow.appendChild(el("button", { class: "btn btn-primary", type: "button", onclick: () => scanIntoBank(null) }, ic("search", "Scan the bank's QR")));
  addRow.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: addByHand }, "+ Fill in by hand"));
  banksBox.appendChild(addRow);
  banksBox.appendChild(el("div", { class: "hint" }, "Scanning reads the QR from your bank or wallet app (\u201cMy QR\u201d) or your printed merchant QR, from the camera or a screenshot."));
  wrap.appendChild(banksBox);
  wrap.appendChild(renderWalletSettings(data));
  wrap.appendChild(renderQRSettings(data));
    return wrap;
  };
  sections.printing = () => {
    const wrap = el("div");
  const cp = el("div", { class: "field" });
  cp.appendChild(el("label", { for: "print-copies" }, "Copies of a tax invoice or credit note"));
  const cpSel = el("select", { id: "print-copies", onchange: (e) => data.printCopies = Number(e.target.value) });
  [[1, "1 — Original only"], [2, "2 — Original (buyer) and Duplicate (seller)"], [3, "3 — Original, Duplicate and Triplicate (office)"]]
    .forEach(([v, l]) => cpSel.appendChild(el("option", { value: v, selected: copiesFor(data) === v }, l)));
  cp.appendChild(cpSel);
  wrap.appendChild(cp);
  if (data.markReprints === undefined) data.markReprints = true;
  wrap.appendChild(checkboxField('Mark every later print "Copy of original — print 2, 3…"', "markReprints", data));
  wrap.appendChild(el("div", { class: "hint", style: { margin: "-4px 0 10px" } },
    "The first print of each tax invoice or credit note gives the set of copies above, each labelled. Prints are counted on the document. PDFs and WhatsApp images aren't marked. Check your tax office's rules for how many copies you must keep."));
  const tw = el("div", { class: "field" });
  tw.appendChild(el("label", { for: "thermal-width" }, "Receipt (roll) printer"));
  const twSel = el("select", { id: "thermal-width", onchange: (e) => data.thermalWidth = e.target.value });
  [["", "None"], ["80", "80 mm roll"], ["58", "58 mm roll"]].forEach(([v, l]) => twSel.appendChild(el("option", { value: v, selected: (thermalWidth(data) || "") === v }, l)));
  tw.appendChild(twSel);
  tw.appendChild(el("div", { class: "hint" }, "Adds a \"Receipt printer\" button to payment receipts and documents. Pick the receipt printer in the print window that opens."));
  wrap.appendChild(tw);
    return wrap;
  };
  sections.docdefaults = () => {
    const wrap = el("div");
  wrap.appendChild(inputField("Folder inside Downloads (optional)", "saveFolder", data, { placeholder: "e.g. Invoices", hint: "Used when no Save location is chosen: files go to Downloads/[this folder]/. Leave blank to save straight into Downloads." }));
  wrap.appendChild(el("div", { style: { fontWeight: 600, fontSize: "13px", margin: "12px 0 6px", color: "var(--primary)" } }, "Validity / expiry defaults"));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("PI Validity (days)", "piValidityDays", data, { type: "number", hint: "Expiration Date on new PIs" }),
    inputField("Quotation Validity (days)", "qtValidityDays", data, { type: "number", hint: "Valid Until on new quotations" }),
    inputField("PO Delivery (days)", "poValidityDays", data, { type: "number", hint: "Delivery By on new POs" }),
  ]));
  wrap.appendChild(inputField("Default Ship Date text", "defaultShipNote", data, { hint: "Pre-filled on new documents" }));
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "16px" } }, "Payment"));
  wrap.appendChild(inputField("Tax invoices due after (days)", "invDueDays", data, { type: "number", placeholder: "0" }));
  wrap.appendChild(el("div", { class: "hint", style: { margin: "-6px 0 10px" } }, "Sets a payment due date on new tax invoices. 0 for none. Unpaid invoices past it show on the Dashboard."));
  wrap.appendChild(el("h3", { class: "form-section-title", style: { marginTop: "16px" } }, "Dates on documents"));
  const ds = el("div", { class: "field" });
  ds.appendChild(el("label", { for: "date-style" }, "Show dates as"));
  const dsSel = el("select", { id: "date-style", onchange: (e) => data.dateStyle = e.target.value });
  const sample = today();
  [["ad", `A.D. only — ${docDate(sample, { dateStyle: "ad" })}`], ["bs", `B.S. only — ${docDate(sample, { dateStyle: "bs" })}`], ["both", `Both — ${docDate(sample, { dateStyle: "both" })}`]]
    .forEach(([v, l]) => dsSel.appendChild(el("option", { value: v, selected: (data.dateStyle || "ad") === v }, l)));
  ds.appendChild(dsSel);
  ds.appendChild(el("div", { class: "hint" }, "B.S. dates are worked out up to 2088 B.S. (April 2032); after that documents show the A.D. date."));
  wrap.appendChild(ds);
    return wrap;
  };

  const wrap = el("div");
  if (existing) {
    ["identity", "branding", "numbering", "terms", "banks", "docdefaults"].forEach(k => wrap.appendChild(sections[k]()));
    const btn = el("button", { class: "btn btn-primary btn-full", style: { marginTop: "12px" }, onclick: () => {
      if (!data.name.trim()) { toast("Business name required", "err"); return; }
      onSave(data);
    }}, "Save changes");
    wrap.appendChild(btn);
  } else {
    // New business: one long form was too much to fill in one go — step
    // through each section instead, one at a time.
    const STEPS = ["identity", "branding", "numbering", "terms", "banks", "docdefaults"];
    const STEP_TITLES = {
      identity: "Business identity", branding: "Logo & signature", numbering: "Numbering & tax",
      terms: "Terms of sale", banks: "Bank accounts", docdefaults: "Document defaults",
    };
    let step = 0;
    const progress = el("div", { style: { fontSize: "11.5px", color: "var(--muted)", fontWeight: 600, marginBottom: "10px", letterSpacing: ".02em" } });
    const stepTitle = el("div", { class: "card-title" });
    const stepBody = el("div");
    const nav = el("div", { style: { display: "flex", gap: "8px", marginTop: "16px" } });

    const draw = () => {
      progress.textContent = `STEP ${step + 1} OF ${STEPS.length}`;
      stepTitle.textContent = STEP_TITLES[STEPS[step]];
      stepBody.innerHTML = "";
      stepBody.appendChild(sections[STEPS[step]]());
      nav.innerHTML = "";
      if (step > 0) {
        nav.appendChild(el("button", { class: "btn btn-secondary", style: { flex: "1" }, onclick: () => { step--; draw(); } }, "\u2190 Back"));
      }
      if (step < STEPS.length - 1) {
        nav.appendChild(el("button", { class: "btn btn-primary", style: { flex: "1" }, onclick: () => {
          if (STEPS[step] === "identity" && !data.name.trim()) { toast("Business name required", "err"); return; }
          step++; draw();
        } }, "Next \u2192"));
      } else {
        nav.appendChild(el("button", { class: "btn btn-primary", style: { flex: "1" }, onclick: () => {
          if (!data.name.trim()) { toast("Business name required", "err"); return; }
          onSave(data);
        } }, "\u2713 Create business"));
      }
    };
    draw();
    wrap.appendChild(progress);
    wrap.appendChild(stepTitle);
    wrap.appendChild(stepBody);
    wrap.appendChild(nav);
  }
  wrap._sections = sections;
  wrap._data = data;
  return wrap;
};

const BIZ_SECTIONS = [
  { key: "identity",    icon: "building",  title: "Business identity", desc: "Name, address, phone, PAN, short code" },
  { key: "branding",    icon: "image",     title: "Logo & signature",  desc: "Images printed on your documents" },
  { key: "numbering",   icon: "hash",      title: "Numbering & tax",   desc: "Currency, tax rate, number formats" },
  { key: "terms",       icon: "doc",       title: "Terms of sale",     desc: "Default terms printed on documents" },
  { key: "banks",       icon: "bank",      title: "Bank accounts",     desc: "Accounts and payment QR codes" },
  { key: "printing",    icon: "print",     title: "Printing", desc: "Copies, reprint marks, receipt printer" },
  { key: "docdefaults", icon: "settings",  title: "Document defaults", desc: "Validity, due days, dates, save folder" },
];

// Full Settings popup — sidebar of every settings section on the left,
// selected section's form on the right. Saves the whole business on Save.
const SETTINGS_NAV = [
  { group: "Business", items: BIZ_SECTIONS },
  { group: "This device", items: [
    { key: "appearance", icon: "moon", title: "Appearance", desc: "Light or dark, text size, app colour" },
    { key: "savefolder", icon: "folder", title: "Save location", desc: "Where PDFs and backups land" },
    { key: "data",       icon: "save",   title: "Data & backup", desc: "CSV export, JSON backup, delete business" },
    { key: "applock",    icon: "lock",   title: "App lock", desc: "A PIN when the app opens" },
  ]},
];

let settingsActiveKey = "identity";
// Opens one settings section as its own popup on top of the Settings modal —
// used on mobile so picking a section doesn't mean scrolling down to it.
// On a phone each section is its own page. Business details (name, banks,
// numbering…) save from there with "Save"; the device sections (appearance,
// save folder, data) apply as you change them, so they only need "Done".
// The QR exactly as documents print it (without an amount), big enough to
// scan from the screen with your own banking app.
const openBankQRTest = (b, biz) => {
  const wrap = el("div", { class: "qr-test" });
  const text = bankQRText(b, {}, biz);
  if (!text) {
    wrap.appendChild(el("p", {}, "This account can't make a payment QR yet. It needs the account name, the account number, and the bank chosen under \"Bank (for payment QR)\"."));
  } else {
    const logo = biz.qrLogo !== false ? (biz.logo || "") : "";
    wrap.appendChild(makeQRImg(text, 260, logo ? "Q" : "M", "Payment QR for " + (b.bankName || "this account"), { logo }));
    wrap.appendChild(el("p", {}, "Scan it with your own banking or wallet app. Before paying, it should show:"));
    const ul = el("ul", { class: "qr-test-list" });
    (b.merchantQR
      ? [["Merchant", (parsePaymentQR(b.merchantQR).merchantName) || b.accountName], ["Network", b.merchantNetwork || "Merchant QR"]]
      : [["Name", b.accountName], ["Account", b.accountNumber], ["Bank", bankNameFromCode(b.bankCode || b.swift) || b.bankName]])
      .forEach(([k, v]) => ul.appendChild(el("li", {}, [el("span", {}, k), el("strong", {}, v || "—")])));
    wrap.appendChild(ul);
    wrap.appendChild(el("p", { class: "hint" }, "If anything differs, fix the account before sending documents. Save first if you just changed it."));
  }
  openModal("Payment QR — " + (b.bankName || "bank account"), wrap, { guard: false });
};

// Wallets (eSewa, Khalti, Fonepay…): number and name print under Banking
// details, with the wallet's own QR picture. The picture is the one the wallet
// app gives you — the app doesn't make wallet QRs itself, since each wallet's
// format is its own.
const WALLET_PROVIDERS = ["eSewa", "Khalti", "Fonepay", "IME Pay", "Other"];
const renderWalletSettings = (data) => {
  if (!Array.isArray(data.wallets)) data.wallets = [];
  const box = el("section", { class: "form-section" });
  box.appendChild(el("h3", { class: "form-section-title" }, "Wallets"));
  box.appendChild(el("div", { class: "hint", style: { marginBottom: "8px" } },
    "eSewa, Khalti, Fonepay and the like. Upload the QR from your wallet app (screenshot of “My QR”), and it prints next to the wallet number."));
  const list = el("div");
  const draw = () => {
    list.innerHTML = "";
    data.wallets.forEach((w, i) => {
      const card = el("div", { class: "loc-card" });
      const head = el("div", { class: "loc-card-head" });
      head.appendChild(el("strong", {}, w.provider || "Wallet"));
      head.appendChild(el("button", { type: "button", class: "btn-icon danger", title: "Remove this wallet", "aria-label": "Remove this wallet",
        onclick: () => { data.wallets.splice(i, 1); draw(); } }, ic("trash")));
      card.appendChild(head);
      card.appendChild(el("div", { class: "row pair" }, [
        selectField("Wallet", "provider", w, WALLET_PROVIDERS, { onChange: () => draw() }),
        inputField("Wallet ID / number", "number", w, { placeholder: "e.g. 98XXXXXXXX" }),
      ]));
      card.appendChild(inputField("Name on the wallet", "name", w));
      const qf = el("div", { class: "field" });
      qf.appendChild(el("label", {}, "Wallet QR (picture)"));
      const prev = el("img", { class: "wallet-qr-prev", alt: "Wallet QR", src: w.qr || "", style: { display: w.qr ? "block" : "none" } });
      qf.appendChild(el("input", { type: "file", accept: "image/*", onchange: (e) => pickImage(e, (url) => { w.qr = url; prev.src = url; prev.style.display = "block"; }) }));
      qf.appendChild(prev);
      if (w.qr) qf.appendChild(el("button", { type: "button", class: "li-note-reset", onclick: () => { w.qr = ""; draw(); } }, "Remove picture"));
      card.appendChild(qf);
      if (w.show === undefined) w.show = true;
      card.appendChild(checkboxField("Show this wallet on documents", "show", w));
      list.appendChild(card);
    });
  };
  draw();
  box.appendChild(list);
  box.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => {
    data.wallets.push({ id: uid("wallet"), provider: "eSewa", number: "", name: "", qr: "", show: true });
    draw();
  } }, ic("plusCircle", "Add a wallet")));
  return box;
};

// The strongest colour in an image (the logo): its most common saturated,
// mid-dark colour. Pale and grey pixels are ignored; null if there is none.
const colourFromImage = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 48;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0, 48, 48);
      const px = x.getImageData(0, 0, 48, 48).data, counts = new Map();
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (a < 200 || mx - mn < 50 || mx > 235 || mx < 40) continue;
        const key = [r, g, b].map(v => Math.round(v / 24) * 24).join(",");
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      if (!best) { resolve(null); return; }
      // Darken a little so white text on it stays readable.
      const [r, g, b] = best[0].split(",").map(v => Math.min(255, Math.round(Number(v) * 0.78)));
      resolve("#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join(""));
    } catch (e) { resolve(null); }
  };
  img.onerror = () => resolve(null);
  img.src = src;
});

const openSettingsSectionPopup = (it, sections, biz, save) => {
  const wrap = el("div");
  const isBusiness = !!sections[it.key];
  if (isBusiness) wrap.appendChild(sections[it.key]());
  else if (it.key === "appearance") wrap.appendChild(renderSettingsAppearance());
  else if (it.key === "savefolder") wrap.appendChild(renderSettingsSaveFolder(biz));
  else if (it.key === "data") wrap.appendChild(renderSettingsData(biz));
  else if (it.key === "applock") wrap.appendChild(renderSettingsAppLock());
  const bar = el("div", { class: "modal-footer-bar" });
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    if (isBusiness) { if (save()) closeModal(); }
    else closeModal();
  } }, isBusiness ? "Save" : "Done"));
  openModal(it.title, wrap, { page: true, guard: false, footer: bar });
};

const openSettingsModal = () => {
  const biz = activeBiz();
  if (!biz) return;
  const form = renderBusinessForm(biz, () => {});
  const sections = form._sections, data = form._data;
  // What was last saved, so Close can tell whether anything changed — an
  // account added or removed counts, not only typing.
  const settingsPrint = (d) => { const { saveFolderDisplayName, ...rest } = d; return JSON.stringify(rest); };
  let savedPrint = settingsPrint(data);
  const saveSettings = () => {
    if (!String(data.name || "").trim()) { toast("Business name required", "err"); return false; }
    // The save folder is set and cleared live from its own section, so the copy
    // taken when Settings opened is stale for it — never write it back.
    const { saveFolderDisplayName, ...changes } = data;
    // A copy, so later edits in the still-open form (removing an account,
    // say) do not reach the saved business until Save is pressed again.
    Object.assign(biz, JSON.parse(JSON.stringify(changes)));
    saveDB();
    savedPrint = settingsPrint(data);
    toast("Settings saved");
    return true;
  };

  const shell = el("div", { class: "settings-shell" });

  // Sidebar
  const side = el("div", { class: "settings-sidebar" });
  side.appendChild(el("div", { class: "settings-side-hdr" }, biz.name));
  SETTINGS_NAV.forEach(group => {
    side.appendChild(el("div", { class: "settings-side-group" }, group.group));
    group.items.forEach(it => {
      const btn = el("button", {
        class: "settings-side-item" + (it.key === settingsActiveKey ? " active" : ""),
        onclick: () => {
          if (window.matchMedia && window.matchMedia("(max-width: 720px)").matches) {
            openSettingsSectionPopup(it, sections, biz, saveSettings);
          } else {
            settingsActiveKey = it.key; drawContent(); refreshSidebar();
          }
        }
      });
      btn.appendChild(el("span", { class: "settings-side-icon" }, svgIcon(it.icon)));
      const t = el("div", { style: { flex: "1", minWidth: "0", textAlign: "left" } });
      t.appendChild(el("div", { class: "settings-side-title" }, it.title));
      t.appendChild(el("div", { class: "settings-side-sub" }, it.desc));
      btn.appendChild(t);
      btn.appendChild(el("span", { class: "settings-side-chev" }, "\u203A"));
      side.appendChild(btn);
    });
  });

  const refreshSidebar = () => {
    side.querySelectorAll(".settings-side-item").forEach((el, idx) => {
      const flat = SETTINGS_NAV.flatMap(g => g.items);
      el.classList.toggle("active", flat[idx].key === settingsActiveKey);
    });
  };

  const content = el("div", { class: "settings-content" });
  const drawContent = () => {
    content.innerHTML = "";
    const meta = SETTINGS_NAV.flatMap(g => g.items).find(s => s.key === settingsActiveKey) || {};
    content.appendChild(el("div", { class: "settings-content-hdr" }, meta.title || "Settings"));
    if (sections[settingsActiveKey]) {
      // A business-profile section
      content.appendChild(sections[settingsActiveKey]());
    } else if (settingsActiveKey === "appearance") {
      content.appendChild(renderSettingsAppearance());
    } else if (settingsActiveKey === "savefolder") {
      content.appendChild(renderSettingsSaveFolder(biz));
    } else if (settingsActiveKey === "data") {
      content.appendChild(renderSettingsData(biz));
    } else if (settingsActiveKey === "applock") {
      content.appendChild(renderSettingsAppLock());
    }
  };
  drawContent();

  shell.appendChild(side);
  shell.appendChild(content);

  const wrap = el("div", { class: "settings-wrap" });
  wrap.appendChild(shell);
  const bar = el("div", { class: "modal-footer-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: () => attemptClose() }, "Close"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    if (!saveSettings()) return;
    closeModal(); render();
  } }, "Save changes"));

  // Its own address, so a refresh or a shared link reopens Settings.
  openModal("Settings", wrap, { page: true, settings: true, footer: bar, hash: "#/settings",
    isDirty: () => settingsPrint(data) !== savedPrint });
  document.title = "Settings — PI & PO Maker";
};

// Payment QR: static or dynamic, and the logo in the middle. Kept on the
// business, so every document from it follows the same choice.
const renderQRSettings = (data) => {
  if (!data.qrMode) data.qrMode = "static";
  if (data.qrLogo === undefined) data.qrLogo = true;
  const box = el("div", { class: "qr-settings" });
  box.appendChild(el("h3", { class: "look-h" }, "Payment QR"));
  const sample = el("div", { class: "qr-sample" });
  const draw = () => {
    group.innerHTML = "";
    [["static", "Static", "Account only. The same QR on every document; the customer types the amount."],
     ["dynamic", "Dynamic", "Adds each invoice's and proforma's amount and number. Bank apps that support it fill them in."]]
      .forEach(([value, label, hint]) => {
        const on = data.qrMode === value;
        const b = el("button", { type: "button", role: "radio", "aria-checked": on ? "true" : "false", class: "qr-mode" + (on ? " active" : ""),
          onclick: () => { data.qrMode = value; draw(); } });
        b.appendChild(el("strong", {}, label));
        b.appendChild(el("span", {}, hint));
        group.appendChild(b);
      });
    // A sample built from the first account that can make a QR.
    sample.innerHTML = "";
    const acct = (data.banks || []).find(b => bankQRText(b));
    if (!acct) { sample.appendChild(el("p", { class: "look-hint" }, "Add an account with its bank selected to see the QR here.")); return; }
    const demo = { type: "INV", number: "SAMPLE-0001", totals: { total: 12345 } };
    const text = bankQRText(acct, demo, data);
    const img = makeQRImg(text, 128, data.qrLogo !== false && data.logo ? "Q" : "M", "Sample payment QR", { logo: data.qrLogo !== false ? data.logo : "" });
    if (img) sample.appendChild(img);
    sample.appendChild(el("span", { class: "look-hint" }, data.qrMode === "dynamic"
      ? ((data.currency || "NPR") === "NPR"
        ? `Sample for an invoice of NPR ${fmt(12345)}. Test it with your own banking app before relying on it.`
        : "Dynamic QRs carry rupee amounts only, so documents in other currencies keep the static QR.")
      : "Same code on every document."));
  };
  const group = el("div", { class: "qr-modes", role: "radiogroup", "aria-label": "Payment QR type" });
  box.appendChild(group);
  const logoRow = el("label", { class: "chip-check", style: { width: "auto", marginTop: "10px" } });
  const cb = el("input", { type: "checkbox" });
  cb.checked = data.qrLogo !== false;
  cb.disabled = !data.logo;
  cb.addEventListener("change", (e) => { data.qrLogo = e.target.checked; draw(); });
  logoRow.appendChild(cb);
  logoRow.appendChild(el("span", {}, data.logo ? "Put our logo in the middle of the QR" : "Put our logo in the middle of the QR (add a logo first, under Logo & signature)"));
  box.appendChild(logoRow);
  box.appendChild(sample);
  draw();
  return box;
};

// Light, dark, or the device's own setting. Applies at once; it is a choice for
// this device, so it is not part of the business or of backups.
const renderSettingsAppearance = () => {
  const box = el("div", { class: "look" });
  const draw = () => {
    box.innerHTML = "";
    // A radio group drawn as buttons; redraws itself after every choice.
    const section = (title, hint) => {
      const s = el("div", { class: "look-section" });
      s.appendChild(el("h3", { class: "look-h" }, title));
      if (hint) s.appendChild(el("p", { class: "look-hint" }, hint));
      box.appendChild(s);
      return s;
    };
    const radio = (on, label, onClick, extra = {}) => el("button", Object.assign({ type: "button", role: "radio",
      "aria-checked": on ? "true" : "false", onclick: () => { onClick(); draw(); } }, extra), label);

    const mode = section("Light or dark", "Dark is easier on the eyes at night. Documents and PDFs always stay white, like paper.");
    const g1 = el("div", { class: "theme-choices", role: "radiogroup", "aria-label": "Light or dark" });
    [["system", "Same as this device", "phone"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].forEach(([value, label, icon]) => {
      const on = themeChoice() === value;
      g1.appendChild(radio(on, ic(icon, label), () => setTheme(value), { class: "theme-choice" + (on ? " active" : "") }));
    });
    mode.appendChild(g1);

    const size = section("Text size", "Makes everything in the app bigger or smaller. Your documents are not affected.");
    const g2 = el("div", { class: "look-sizes", role: "radiogroup", "aria-label": "Text size" });
    TEXT_SIZES.forEach(([value, label], i) => {
      const on = textSize() === value;
      const b = radio(on, [el("span", { class: "look-aa", style: { fontSize: (13 + i * 3) + "px" }, "aria-hidden": "true" }, "Aa"), el("span", {}, label)],
        () => setTextSize(value), { class: "look-choice" + (on ? " active" : "") });
      g2.appendChild(b);
    });
    size.appendChild(g2);

    const colour = section("App colour", "The colour of the top bar, buttons and highlights. Your documents keep their own colours.");
    const g3 = el("div", { class: "look-colours", role: "radiogroup", "aria-label": "App colour" });
    ACCENTS.forEach(([value, label, hex]) => {
      const on = accentChoice() === value;
      g3.appendChild(radio(on, [el("span", { class: "look-swatch", style: { background: hex }, "aria-hidden": "true" }, on ? "✓" : ""), el("span", {}, label)],
        () => setAccent(value), { class: "look-choice" + (on ? " active" : "") }));
    });
    colour.appendChild(g3);

    const foot = el("div", { class: "look-foot" });
    foot.appendChild(el("span", { class: "look-hint" }, "These choices are kept on this device only."));
    foot.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: () => { resetLook(); draw(); render(); } }, "Reset to default"));
    box.appendChild(foot);
  };
  draw();
  return box;
};

// Helpers extracted from the old renderSettings so they can be reused in the modal.
const renderSettingsSaveFolder = (biz) => {
  const sf = el("div");
  if (supportsFSA()) {
    sf.appendChild(el("div", { style: { fontSize: "12.5px", color: "var(--muted)", marginBottom: "10px" } },
      "Pick a real folder on this device. PDFs, PNGs and backups will save straight there — no download prompts, no picking a folder every time."));
    if (biz.saveFolderDisplayName) {
      const row = el("div", { class: "list-item" });
      const info = el("div", { class: "info" });
      info.appendChild(el("div", { class: "name" }, ic("folder", biz.saveFolderDisplayName)));
      info.appendChild(el("div", { class: "sub" }, "All downloads for this business go here"));
      row.appendChild(info);
      const actions = el("div", { class: "actions" });
      actions.appendChild(el("button", { class: "btn-icon", title: "Change folder", onclick: chooseSaveFolder }, ic("refresh")));
      actions.appendChild(el("button", { class: "btn-icon danger", title: "Stop using this folder", onclick: clearSaveFolder }, ic("x")));
      row.appendChild(actions);
      sf.appendChild(row);
    } else {
      sf.appendChild(el("button", { class: "btn btn-primary btn-full", onclick: chooseSaveFolder }, ic("folder", "Choose or create a folder")));
    }
  } else {
    sf.appendChild(el("div", { style: { fontSize: "12.5px", color: "var(--muted)" } },
      "Direct folder picking needs Chrome or Edge. In this browser, use \"Save folder name\" under Document defaults — downloads will land in a subfolder inside your normal Downloads folder."));
  }
  return sf;
};

const renderSettingsData = (biz) => {
  const dc = el("div");
  const rf = el("div", { class: "field" });
  rf.appendChild(el("label", { for: "backup-every" }, "Remind me to back up"));
  const rs = el("select", { id: "backup-every", onchange: (e) => { setBackupReminderDays(Number(e.target.value)); toast("Saved"); } });
  const curDays = backupReminderDays();
  [[3, "Every 3 days"], [7, "Every week"], [14, "Every 2 weeks"], [30, "Every month"], [0, "Never"]]
    .forEach(([v, l]) => rs.appendChild(el("option", { value: v, selected: v === curDays }, l)));
  rf.appendChild(rs);
  rf.appendChild(el("div", { class: "hint" }, "The Dashboard reminds you after this long, or after 10 new documents, since the last backup. Kept on this device."));
  dc.appendChild(rf);
  dc.appendChild(el("div", { style: { fontSize: "12px", fontWeight: 600, color: "var(--muted)", margin: "2px 0 6px" } }, "Spreadsheets (CSV)"));
  const csvGrid = el("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", marginBottom: "10px" } });
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: exportProductsCSV }, ic("download", "Export products")));
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: () => importCSV("products") }, ic("upload", "Import products")));
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: exportCustomersCSV }, ic("download", "Export customers")));
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: () => importCSV("customers") }, ic("upload", "Import customers")));
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: exportDocumentsCSV }, ic("download", "Export documents")));
  csvGrid.appendChild(el("button", { class: "btn btn-secondary", style: { fontSize: "12px" }, onclick: () => {
    const w = el("div");
    w.appendChild(el("div", { style: { fontSize: "12.5px", marginBottom: "10px" } }, "Blank CSV files with the right column headers — fill them in Excel, then import."));
    w.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "6px" }, onclick: () => { downloadTemplate("products"); closeModal(); } }, "Products template"));
    w.appendChild(el("button", { class: "btn btn-secondary btn-full", onclick: () => { downloadTemplate("customers"); closeModal(); } }, "Customers template"));
    openModal("CSV templates", w);
  }}, ic("doc", "Templates")));
  dc.appendChild(csvGrid);
  const meta = readBackupMeta();
  const last = el("div", { class: "backup-when" });
  last.appendChild(el("div", {}, [el("strong", {}, "Google Drive: "), meta.drive ? `backed up ${timeAgo(meta.drive)}` : "never backed up"]));
  last.appendChild(el("div", {}, [el("strong", {}, "Backup file: "), meta.file ? `saved ${timeAgo(meta.file)}` : "never saved"]));
  dc.appendChild(last);
  dc.appendChild(el("div", { style: { fontSize: "12px", fontWeight: 600, color: "var(--muted)", margin: "10px 0 6px" } }, "Full backup"));
  dc.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "8px" }, onclick: exportBackup }, ic("download", "Export backup (JSON)")));
  dc.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "8px" }, onclick: importBackup }, ic("upload", "Import backup (JSON)")));
  dc.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "16px" }, onclick: openDeviceRestoreModal }, ic("undo", "Data saved on this device")));
  dc.appendChild(el("div", { style: { fontSize: "12px", fontWeight: 600, color: "var(--muted)", margin: "10px 0 6px" } }, "Google Drive"));
  dc.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "8px" }, onclick: (e) => gdriveBackup(e.currentTarget) }, ic("cloud", "Back up to Google Drive")));
  dc.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "16px" }, onclick: (e) => gdriveRestore(e.currentTarget) }, ic("cloud", "Restore from Google Drive")));
  dc.appendChild(el("div", { style: { fontSize: "12px", fontWeight: 600, color: "var(--danger, #dc2626)", margin: "10px 0 6px" } }, "Danger zone"));
  dc.appendChild(el("button", { class: "btn btn-danger btn-full", onclick: () => {
    confirmModal(
      `This permanently deletes "${biz.name}" and every customer, product, and document under it. This cannot be undone.`,
      () => {
        const name = biz.name;
        db.customers = db.customers.filter(c => c.businessId !== biz.id);
        db.products = db.products.filter(p => p.businessId !== biz.id);
        db.documents = db.documents.filter(d => d.businessId !== biz.id);
        db.purchases = (db.purchases || []).filter(p => p.businessId !== biz.id);
        db.businesses = db.businesses.filter(b => b.id !== biz.id);
        db.activeBusinessId = db.businesses[0]?.id || null;
        saveDB(); closeModal(); render();
        toast(`"${name}" and all its data deleted`);
      },
      { title: "Delete this business?", confirmLabel: "Delete everything", typeToConfirm: biz.name }
    );
  }}, ic("trash", "Delete this business")));
  return dc;
};
