// ==================== SCAN A BANK'S QR ====================
// Fills in a bank account from the QR the bank already gave you, instead of
// typing it. Two kinds are understood:
//
// - An account QR: the small JSON block Nepali banking apps show under "My QR"
//   ({accountName, accountNumber, bankCode}). Its details fill the form.
// - A merchant QR (Fonepay, NepalPay and other EMVCo codes, starting
//   "000201"). These don't carry an account number — they point at a
//   merchant account the bank set up — so the code itself is kept and printed
//   on documents exactly as the bank issued it.
//
// Reading the picture uses the browser's own QR reader where there is one
// (Chrome on Android, Safari) and jsQR otherwise (Chrome on Windows), which is
// fetched from lib/ only the first time someone scans.

let _jsqrPromise = null;
const qrReader = async () => {
  if (typeof BarcodeDetector !== "undefined") {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.includes("qr_code")) return { native: new BarcodeDetector({ formats: ["qr_code"] }) };
    } catch (e) { /* fall through to jsQR */ }
  }
  if (!window.jsQR) {
    if (!_jsqrPromise) {
      _jsqrPromise = loadScriptOnce("../lib/jsqr.js");
      _jsqrPromise.catch(() => { _jsqrPromise = null; }); // retry next time (may have been offline)
    }
    try { await _jsqrPromise; } catch (e) { return null; }
  }
  return window.jsQR ? { native: null } : null;
};

// Text of the first QR in an image, video frame or canvas source, or "".
// Photos are tried at a few sizes: a QR that is small in a big screenshot reads
// better scaled down, a blurry one better at full size.
const _qrCanvas = document.createElement ? document.createElement("canvas") : null;
const readQRFrom = async (reader, src, w, h, sizes = [1000, 700, 1500]) => {
  if (reader.native) {
    try { const r = await reader.native.detect(src); if (r && r[0] && r[0].rawValue) return r[0].rawValue; } catch (e) { /* try jsQR below if loaded */ }
    if (!window.jsQR) return "";
  }
  if (!w || !h) return "";
  const g = _qrCanvas.getContext("2d", { willReadFrequently: true });
  for (const max of sizes) {
    const sc = Math.min(1, max / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
    _qrCanvas.width = cw; _qrCanvas.height = ch;
    g.drawImage(src, 0, 0, cw, ch);
    const img = g.getImageData(0, 0, cw, ch);
    const r = window.jsQR(img.data, cw, ch, { inversionAttempts: sizes.length > 1 ? "attemptBoth" : "dontInvert" });
    if (r && r.data) return r.data;
  }
  return "";
};

// ---- What a scanned QR says -------------------------------------------------
// EMVCo merchant QR: a run of ID(2) LENGTH(2) VALUE fields ending in a CRC
// (field 63). Returns the fields in order, or null if it isn't one.
const parseEMVFields = (t) => {
  const s = String(t || "");
  if (!/^000201/.test(s)) return null;
  return parseTLV(s);
};
// ID(2) LENGTH(2) VALUE runs, used for the whole code and for the sub-fields
// inside a template (26–51, 62). null if the lengths don't add up.
const parseTLV = (t) => {
  const s = String(t || "");
  const out = [];
  let i = 0;
  while (i < s.length) {
    const id = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4));
    if (!/^\d\d$/.test(id) || !/^\d\d$/.test(s.slice(i + 2, i + 4))) return null;
    const val = s.slice(i + 4, i + 4 + len);
    if (val.length !== len) return null;
    out.push([id, val]);
    i += 4 + len;
  }
  return out;
};
// CRC-16/CCITT-FALSE over the UTF-8 bytes, as EMVCo field 63 uses.
const emvCRC = (s) => {
  const bytes = new TextEncoder().encode(s);
  let crc = 0xFFFF;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let k = 0; k < 8; k++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
};
const emvCRCOk = (s) => {
  const m = /6304([0-9A-Fa-f]{4})$/.exec(String(s || ""));
  return !!m && emvCRC(s.slice(0, -4)) === m[1].toUpperCase();
};
const emvTLV = (id, v) => id + String(v.length).padStart(2, "0") + v;
// The same merchant QR asking for one payment: the amount (field 54), the
// document number as the bill number (field 62, sub-field 01), and marked as a
// one-time QR (field 01 = "12"). Bank apps generally only take the amount
// from a QR marked one-time; one marked "11" (a shop's reusable QR) has the
// amount typed by the payer, which is why only the name showed before.
// Everything identifying the merchant is left exactly as issued, and the CRC
// is worked out again. Returns "" if the code isn't a valid merchant QR, so
// callers keep the original.
const emvWithAmount = (raw, amount, ref) => {
  const fields = parseEMVFields(raw);
  if (!fields || !emvCRCOk(raw) || !(amount > 0)) return "";
  const amt = (Math.round(amount * 100) / 100).toFixed(2);
  if (amt.length > 13) return "";
  const kept = fields.filter(([id]) => id !== "63" && id !== "54");
  const put = (id, v) => {
    const i = kept.findIndex(([x]) => x === id);
    if (i >= 0) { kept[i] = [id, v]; return; }
    const at = kept.findIndex(([x]) => Number(x) > Number(id));
    kept.splice(at < 0 ? kept.length : at, 0, [id, v]);
  };
  put("01", "12");
  put("54", amt);
  // Bill number inside field 62, keeping any sub-fields the bank put there.
  const bill = String(ref || "").replace(/[^\x20-\x7E]/g, "").trim().slice(0, 25);
  if (bill) {
    const old = (kept.find(([x]) => x === "62") || [])[1] || "";
    const subs = parseTLV(old) || [];
    const rest = subs.filter(([x]) => x !== "01").map(([x, v]) => emvTLV(x, v)).join("");
    const v62 = emvTLV("01", bill) + rest;
    if (v62.length <= 99) put("62", v62);
  }
  const body = kept.map(([id, v]) => emvTLV(id, v)).join("") + "6304";
  return body + emvCRC(body);
};
// What a merchant QR holds, as label/value pairs for showing the owner.
const emvDetails = (raw) => {
  const fields = parseEMVFields(raw);
  if (!fields) return [];
  const f = (id) => (fields.find(([x]) => x === id) || [])[1] || "";
  const out = [];
  if (f("59")) out.push(["Merchant name", f("59")]);
  if (f("60")) out.push(["City", f("60")]);
  const net = emvNetwork(fields);
  if (net) out.push(["Network", net]);
  // The merchant's own ID inside its account template (sub-fields other than
  // the network identifier 00).
  fields.filter(([id]) => Number(id) >= 26 && Number(id) <= 51).forEach(([, v]) => {
    (parseTLV(v) || []).filter(([x]) => x !== "00").forEach(([, sv]) => out.push(["Merchant ID", sv]));
  });
  if (f("53")) out.push(["Currency", f("53") === "524" ? "NPR (524)" : f("53")]);
  out.push(["Type", f("01") === "12" ? "One-time QR (amount inside)" : "Shop QR (reusable, payer types the amount)"]);
  if (f("54")) out.push(["Amount", f("54")]);
  return out;
};
// Which network issued a merchant QR, from the identifiers in its account
// templates (fields 26–51), for showing the person what they scanned.
const emvNetwork = (fields) => {
  const ids = fields.filter(([id]) => Number(id) >= 26 && Number(id) <= 51).map(([, v]) => v.toLowerCase()).join(" ");
  if (/fonepay/.test(ids)) return "Fonepay";
  if (/nepalpay|nchl/.test(ids)) return "NepalPay";
  if (/esewa/.test(ids)) return "eSewa";
  if (/khalti/.test(ids)) return "Khalti";
  return "";
};

// { kind: "account", accountName, accountNumber, bankCode, bankName }
// { kind: "merchant", raw, merchantName, city, network }
// { kind: "unknown", raw }
const parsePaymentQR = (text) => {
  const t = String(text || "").trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t);
      const keys = Object.keys(j || {});
      const pick = (...names) => {
        for (const n of names) {
          const k = keys.find(x => x.toLowerCase() === n.toLowerCase());
          if (k && j[k] != null && String(j[k]).trim()) return String(j[k]).trim();
        }
        return "";
      };
      const r = {
        kind: "account",
        accountNumber: pick("accountNumber", "accountNo", "account_number", "acNo", "account"),
        accountName: pick("accountName", "account_name", "acName", "name"),
        bankCode: pick("bankCode", "bank_code", "swift", "swiftCode", "bic"),
        bankName: pick("bankName", "bank_name", "bank"),
      };
      if (r.accountNumber || r.accountName) return r;
    } catch (e) { /* not JSON after all */ }
  }
  const fields = parseEMVFields(t);
  if (fields && emvCRCOk(t)) {
    const f = (id) => (fields.find(([x]) => x === id) || [])[1] || "";
    return { kind: "merchant", raw: t, merchantName: f("59"), city: f("60"), network: emvNetwork(fields) };
  }
  return { kind: "unknown", raw: t };
};

// Put what a QR says into a bank account. Returns a sentence saying what was
// filled in, for the toast.
const applyScannedQR = (b, r) => {
  if (r.kind === "account") {
    if (r.accountName) b.accountName = r.accountName;
    if (r.accountNumber) b.accountNumber = r.accountNumber;
    const known = r.bankCode && NEPAL_BANK_CODES.some(([c]) => c === r.bankCode);
    if (known) { b.bankCode = r.bankCode; b.swift = r.bankCode; }
    if (!b.bankName) b.bankName = (known && bankNameFromCode(r.bankCode)) || r.bankName || "";
    delete b.merchantQR; delete b.merchantNetwork;
    return known || !r.bankCode
      ? "Account details filled in from the QR. Check them, then press Done."
      : `Filled in. The QR's bank code (${r.bankCode}) isn't in the list, so choose the bank yourself.`;
  }
  if (r.kind === "merchant") {
    b.merchantQR = r.raw;
    b.merchantNetwork = r.network || "";
    if (!b.accountName && r.merchantName) b.accountName = r.merchantName;
    return `${r.network || "Merchant"} QR saved: documents will print it as your bank issued it. Add the bank name and account number if you want them printed too.`;
  }
  return "";
};

// ---- The scanner -------------------------------------------------------------
// Camera when there is one (it asks permission the first time), and a button to
// read a photo or screenshot of the QR instead. Calls onText with the first QR
// it reads and closes.
const openQRScanner = ({ title = "Scan the bank's QR", onText }) => {
  const wrap = el("div", { class: "qr-scan" });
  const view = el("div", { class: "qr-scan-view" });
  const video = el("video", { playsinline: "", muted: "", autoplay: "", "aria-label": "Camera view" });
  video.muted = true;
  view.appendChild(video);
  view.appendChild(el("div", { class: "qr-scan-frame", "aria-hidden": "true" }));
  wrap.appendChild(view);
  const status = el("p", { class: "qr-scan-status", role: "status", "aria-live": "polite" }, "Starting the camera…");
  wrap.appendChild(status);
  const file = el("input", { type: "file", accept: "image/*", hidden: "", style: { display: "none" } });
  const pickBtn = el("button", { type: "button", class: "btn btn-secondary btn-full", onclick: () => file.click() }, ic("image", "Choose a photo or screenshot of the QR"));
  wrap.appendChild(pickBtn);
  wrap.appendChild(file);
  wrap.appendChild(el("p", { class: "hint" }, "Use the QR your bank or wallet app shows under “My QR”, or the printed merchant QR from your counter. Nothing leaves this device."));

  let stream = null, done = false, reader = null;
  const stop = () => { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } };
  const finish = (text) => {
    if (done) return;
    done = true; stop();
    closeModal();
    setTimeout(() => onText(text), 0);
  };

  // A photo or screenshot.
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (!f) return;
    status.textContent = "Reading the picture…";
    reader = reader || await qrReader();
    if (!reader) { status.textContent = "Couldn't load the QR reader. Connect to the internet once, then try again — or fill in the details by hand."; return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = async () => {
      let text = await readQRFrom(reader, img, img.naturalWidth, img.naturalHeight);
      // The browser's reader sometimes misses a QR in a large screenshot;
      // jsQR gets a second go before giving up.
      if (!text && reader.native) {
        reader = await qrReader.jsOnly();
        if (reader) text = await readQRFrom(reader, img, img.naturalWidth, img.naturalHeight);
      }
      URL.revokeObjectURL(url);
      if (text) finish(text);
      else status.textContent = "No QR found in that picture. Crop it closer to the QR, or try a sharper photo.";
    };
    img.onerror = () => { URL.revokeObjectURL(url); status.textContent = "That file isn't a picture this browser can open."; };
    img.src = url;
  });

  openModal(title, wrap, { guard: false });

  // The camera, read a few times a second until a QR turns up or the
  // scanner is closed (any way: Back, Esc, the close button).
  (async () => {
    reader = await qrReader();
    if (!reader) { view.remove(); status.textContent = "Couldn't load the QR reader. Connect to the internet once, then try again — or fill in the details by hand."; return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      view.remove(); status.textContent = "This browser can't use the camera here. Choose a photo or screenshot of the QR instead.";
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch (e) {
      view.remove();
      status.textContent = e && e.name === "NotAllowedError"
        ? "Camera permission was refused. Allow it in the browser's site settings, or choose a photo or screenshot of the QR instead."
        : "No camera found. Choose a photo or screenshot of the QR instead.";
      return;
    }
    if (!document.contains(video)) { stop(); return; } // closed while asking
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* autoplay attribute covers it */ }
    status.textContent = "Hold the QR inside the square.";
    const tick = async () => {
      if (done) return;
      if (!document.contains(video)) { stop(); return; }
      if (video.readyState >= 2 && video.videoWidth) {
        const text = await readQRFrom(reader, video, video.videoWidth, video.videoHeight, [720]);
        if (text) { finish(text); return; }
      }
      setTimeout(tick, 220);
    };
    tick();
  })();
};
// jsQR on its own, for a second try when the browser's reader found nothing.
qrReader.jsOnly = async () => {
  if (!window.jsQR) {
    if (!_jsqrPromise) { _jsqrPromise = loadScriptOnce("../lib/jsqr.js"); _jsqrPromise.catch(() => { _jsqrPromise = null; }); }
    try { await _jsqrPromise; } catch (e) { return null; }
  }
  return window.jsQR ? { native: null } : null;
};

// A test code to scan from the screen: the saved merchant QR asking for
// NPR 10, exactly as an invoice would print it. Scanning it and stopping at
// the confirm screen shows whether the bank app takes the amount.
const openMerchantQRTest = (b) => {
  const wrap = el("div", { class: "qr-test" });
  const text = emvWithAmount(b.merchantQR, 10, "TEST-0001");
  if (!text) {
    wrap.appendChild(el("p", {}, "This saved QR can't take an amount (it isn't a standard merchant QR). Documents print it as it is."));
  } else {
    wrap.appendChild(makeQRImg(text, 260, "M", "Test merchant QR asking for NPR 10"));
    wrap.appendChild(el("p", {}, "Scan this with your bank or wallet app and stop at the confirm screen — don't pay. It asks for NPR 10.00 with bill number TEST-0001."));
    const ul = el("ul", { class: "qr-test-list" });
    [["If the amount shows 10.00", "Amounts work: keep Payment QR on Dynamic."],
     ["If the amount is empty", "Your app ignores amounts in merchant QRs: set Payment QR to Static."],
     ["If it says invalid QR", "Your app refuses edited merchant QRs: set Payment QR to Static."]]
      .forEach(([k, v]) => ul.appendChild(el("li", {}, [el("span", {}, k), el("strong", {}, v)])));
    wrap.appendChild(ul);
  }
  openModal("Test the amount", wrap, { guard: false });
};

// What the person sees after a scan that isn't a bank or merchant QR.
const showUnknownQR = (raw, onManual) => {
  const wrap = el("div");
  wrap.appendChild(el("p", {}, "This QR isn't a bank account or merchant payment QR, so nothing was filled in. It says:"));
  wrap.appendChild(el("pre", { class: "qr-raw" }, String(raw).slice(0, 400)));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Close"));
  if (onManual) bar.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: () => { closeModal(); onManual(); } }, "Fill in by hand"));
  wrap.appendChild(bar);
  openModal("Not a payment QR", wrap, { guard: false });
};
