// ==================== APP LOCK ====================
// A PIN asked for when the app opens, and again after a quiet spell, so
// someone else at a shared shop computer can't browse the customers and prices.
//
// It is a lock on the screen, not on the data: the documents stay in this
// browser's storage unencrypted, and someone who knows their way around a
// browser can still read them. Settings says so plainly.
//
// Kept on this device only (localStorage): the PIN itself is never stored, only
// a salted SHA-256 of it.
const LOCK_KEY = "pipomaker_lock";
const LOCK_SESSION_KEY = "pipomaker_unlocked";
const LOCK_IDLE_OPTIONS = [[5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"], [0, "Only when the app opens"]];

const lockSupported = () => !!(window.crypto && crypto.subtle && window.isSecureContext);
const readLock = () => { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || null; } catch (e) { return null; } };
const lockEnabled = () => { const l = readLock(); return !!(l && l.hash && l.salt); };
const hashPin = async (salt, pin) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
};
const validPin = (pin) => /^\d{4,8}$/.test(pin || "");
const setPin = async (pin, idle) => {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, "0")).join("");
  const old = readLock() || {};
  localStorage.setItem(LOCK_KEY, JSON.stringify({ salt, hash: await hashPin(salt, pin), idle: idle ?? old.idle ?? 15 }));
  sessionStorage.setItem(LOCK_SESSION_KEY, "1");
};
const checkPin = async (pin) => {
  const l = readLock();
  return !!l && (await hashPin(l.salt, pin)) === l.hash;
};
const removeLock = () => { localStorage.removeItem(LOCK_KEY); sessionStorage.removeItem(LOCK_SESSION_KEY); };

// ---- the lock screen ----------------------------------------------------------
let _lockShown = false;
let _wrongTries = 0, _waitUntil = 0;
const showLockScreen = () => new Promise((resolve) => {
  if (_lockShown) return;
  _lockShown = true;
  sessionStorage.removeItem(LOCK_SESSION_KEY);
  const screen = el("div", { class: "lock-screen", role: "dialog", "aria-modal": "true", "aria-labelledby": "lock-title" });
  const box = el("form", { class: "lock-box", autocomplete: "off" });
  box.appendChild(el("img", { src: "../icon.svg", alt: "", width: "48", height: "48" }));
  box.appendChild(el("h2", { id: "lock-title" }, "Enter your PIN"));
  const inp = el("input", { type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "8", "aria-label": "PIN", autocomplete: "off", class: "lock-pin" });
  const msg = el("div", { class: "lock-msg", role: "alert" });
  const btn = el("button", { type: "submit", class: "btn btn-primary btn-full" }, "Unlock");
  box.appendChild(inp);
  box.appendChild(msg);
  box.appendChild(btn);
  box.appendChild(el("button", { type: "button", class: "lock-forgot", onclick: () => forgotPin(screen, resolve) }, "Forgot PIN?"));
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (Date.now() < _waitUntil) { msg.textContent = `Too many tries. Wait ${Math.ceil((_waitUntil - Date.now()) / 1000)} seconds.`; return; }
    if (await checkPin(inp.value)) {
      _wrongTries = 0;
      sessionStorage.setItem(LOCK_SESSION_KEY, "1");
      screen.remove(); _lockShown = false; noteActivity();
      resolve();
    } else {
      _wrongTries++;
      inp.value = "";
      if (_wrongTries >= 5) { _waitUntil = Date.now() + 30000; _wrongTries = 0; msg.textContent = "Wrong PIN 5 times. Wait 30 seconds."; }
      else msg.textContent = "That PIN isn't right.";
      inp.focus();
    }
  });
  screen.appendChild(box);
  document.body.appendChild(screen);
  setTimeout(() => inp.focus(), 50);
});
// Without the PIN the lock can still be removed, by typing the business name —
// honest about what this lock is: a screen for casual eyes, not encryption.
const forgotPin = (screen, resolve) => {
  const box = screen.querySelector(".lock-box");
  box.innerHTML = "";
  box.appendChild(el("h2", {}, "Remove the lock"));
  box.appendChild(el("p", {}, "Type the name of one of your businesses exactly as it is in Settings. The lock is removed and you can set a new PIN."));
  const inp = el("input", { type: "text", "aria-label": "Business name", autocomplete: "off" });
  const msg = el("div", { class: "lock-msg", role: "alert" });
  box.appendChild(inp);
  box.appendChild(msg);
  box.appendChild(el("button", { type: "button", class: "btn btn-primary btn-full", onclick: () => {
    const names = ((typeof db !== "undefined" && db.businesses) || []).map(b => String(b.name || "").trim().toLowerCase()).filter(Boolean);
    if (names.includes(inp.value.trim().toLowerCase())) {
      removeLock();
      screen.remove(); _lockShown = false;
      resolve();
      toast("Lock removed. Set a new PIN in Settings → App lock.");
    } else msg.textContent = "That doesn't match a business name.";
  } }, "Remove the lock"));
  box.appendChild(el("button", { type: "button", class: "lock-forgot", onclick: () => { screen.remove(); _lockShown = false; showLockScreen().then(resolve); } }, "Back to PIN"));
  setTimeout(() => inp.focus(), 50);
};

// Ask for the PIN when the app opens, unless it was already unlocked in this tab.
const ensureUnlocked = async () => {
  if (!lockSupported() || !lockEnabled()) return;
  if (sessionStorage.getItem(LOCK_SESSION_KEY) === "1") return;
  await showLockScreen();
};

// ---- lock after a quiet spell -----------------------------------------------
let _lastActivity = Date.now();
const noteActivity = () => { _lastActivity = Date.now(); };
["pointerdown", "keydown", "wheel", "touchstart"].forEach(t => window.addEventListener(t, noteActivity, { passive: true, capture: true }));
setInterval(() => {
  if (_lockShown || !lockSupported() || !lockEnabled()) return;
  const idle = Number((readLock() || {}).idle) || 0;
  if (idle > 0 && Date.now() - _lastActivity > idle * 60000) showLockScreen();
}, 20000);
// Coming back to a tab that sat hidden for longer than the idle time.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || _lockShown || !lockSupported() || !lockEnabled()) return;
  const idle = Number((readLock() || {}).idle) || 0;
  if (idle > 0 && Date.now() - _lastActivity > idle * 60000) showLockScreen();
});

// ---- Settings → App lock --------------------------------------------------------
const renderSettingsAppLock = () => {
  const wrap = el("div");
  if (!lockSupported()) {
    wrap.appendChild(el("p", {}, "App lock needs the app opened from its web address (https). It isn't available when the file is opened straight from disk."));
    return wrap;
  }
  const draw = () => {
    wrap.innerHTML = "";
    wrap.appendChild(el("p", { class: "hint", style: { marginBottom: "12px" } },
      "Asks for a PIN when the app opens on this device, so others at a shared computer can't look through your customers and prices. It locks the screen only: your data isn't encrypted, so keep backups and a device password too."));
    if (!lockEnabled()) {
      wrap.appendChild(el("button", { class: "btn btn-primary", type: "button", onclick: () => pinDialog("Set a PIN", false, draw) }, ic("lock", "Set a PIN")));
      return;
    }
    wrap.appendChild(el("div", { class: "vat-here", style: { marginBottom: "12px" } }, "App lock is on for this device."));
    const idleF = el("div", { class: "field" });
    idleF.appendChild(el("label", { for: "lock-idle" }, "Lock again after"));
    const sel = el("select", { id: "lock-idle", onchange: (e) => {
      const l = readLock(); l.idle = Number(e.target.value); localStorage.setItem(LOCK_KEY, JSON.stringify(l)); toast("Saved");
    } });
    const cur = Number((readLock() || {}).idle ?? 15);
    LOCK_IDLE_OPTIONS.forEach(([v, l]) => sel.appendChild(el("option", { value: v, selected: v === cur }, v ? `${l} without use` : l)));
    idleF.appendChild(sel);
    wrap.appendChild(idleF);
    const row = el("div", { class: "list-tools", style: { flexWrap: "wrap" } });
    row.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => { closeModal(); showLockScreen(); } }, ic("lock", "Lock now")));
    row.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => pinDialog("Change PIN", true, draw) }, "Change PIN"));
    row.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: () => offDialog(draw) }, "Turn off"));
    wrap.appendChild(row);
  };
  draw();
  return wrap;
};
const pinDialog = (title, needOld, done) => {
  const st = { old: "", pin: "", again: "" };
  const w = el("form", { autocomplete: "off" });
  const pinInput = (label, key) => {
    const f = el("div", { class: "field" });
    const id = "pin-" + key;
    f.appendChild(el("label", { for: id }, label));
    f.appendChild(el("input", { id, type: "password", inputmode: "numeric", maxlength: "8", autocomplete: "off", oninput: (e) => st[key] = e.target.value }));
    return f;
  };
  if (needOld) w.appendChild(pinInput("Current PIN", "old"));
  w.appendChild(pinInput("New PIN (4 to 8 digits)", "pin"));
  w.appendChild(pinInput("New PIN again", "again"));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-primary" }, "Save PIN"));
  w.appendChild(bar);
  w.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (needOld && !(await checkPin(st.old))) { toast("The current PIN isn't right", "err"); return; }
    if (!validPin(st.pin)) { toast("Use 4 to 8 digits", "err"); return; }
    if (st.pin !== st.again) { toast("The two PINs don't match", "err"); return; }
    await setPin(st.pin);
    closeModal(); done();
    toast(needOld ? "PIN changed" : "App lock is on");
  });
  openModal(title, w, { guard: false });
};
const offDialog = (done) => {
  const st = { old: "" };
  const w = el("form", { autocomplete: "off" });
  const f = el("div", { class: "field" });
  f.appendChild(el("label", { for: "pin-off" }, "Current PIN"));
  f.appendChild(el("input", { id: "pin-off", type: "password", inputmode: "numeric", maxlength: "8", autocomplete: "off", oninput: (e) => st.old = e.target.value }));
  w.appendChild(f);
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { type: "submit", class: "btn btn-danger" }, "Turn off app lock"));
  w.appendChild(bar);
  w.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!(await checkPin(st.old))) { toast("That PIN isn't right", "err"); return; }
    removeLock(); closeModal(); done(); toast("App lock is off");
  });
  openModal("Turn off app lock", w, { guard: false });
};
