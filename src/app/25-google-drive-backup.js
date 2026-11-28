// ==================== GOOGLE DRIVE BACKUP ====================
const GDRIVE_CLIENT_ID = "875334449474-2uqcceb5134tbpbk0e2spv67c5ah4muh.apps.googleusercontent.com";
const GDRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const GDRIVE_FILENAME = "pipomaker_backup.json";
let _gdriveToken = null;

// Google's sign-in script used to sit in the page <head>, which meant every
// visit hit accounts.google.com whether or not Drive was ever used — a wasted
// third-party request online, and a console error every time the app opened
// offline. It is fetched here instead, the first time someone asks for Drive.
let _gsiPromise = null;
const loadGoogleSignIn = () => {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if (!_gsiPromise) {
    _gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Google sign-in couldn't be reached — check your connection"));
      document.head.appendChild(s);
    });
    _gsiPromise.catch(() => { _gsiPromise = null; }); // let a later attempt retry
  }
  return _gsiPromise;
};

// Get an access token (opens Google's consent popup the first time).
const gdriveAuth = () => loadGoogleSignIn().then(() => new Promise((resolve, reject) => {
  if (!window.google || !google.accounts || !google.accounts.oauth2) {
    reject(new Error("Google sign-in not loaded — check your connection")); return;
  }
  const client = google.accounts.oauth2.initTokenClient({
    client_id: GDRIVE_CLIENT_ID, scope: GDRIVE_SCOPE,
    callback: (resp) => { if (resp && resp.access_token) { _gdriveToken = resp.access_token; resolve(resp.access_token); } else reject(new Error("Authorization failed")); },
    error_callback: () => reject(new Error("Authorization cancelled")),
  });
  client.requestAccessToken({ prompt: _gdriveToken ? "" : "consent" });
}));

// Find our existing backup file (drive.file only sees files we created). Its
// size lets the download show a percentage even when Google sends no length.
const gdriveFindFileInfo = async (token) => {
  const q = encodeURIComponent(`name='${GDRIVE_FILENAME}' and trashed=false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,size,modifiedTime)`, { headers: { Authorization: "Bearer " + token } });
  // A failed lookup must not read as "no backup yet": that path would upload a
  // second file, or tell the user there is nothing to restore.
  if (!res.ok) throw new Error("Couldn't reach Google Drive (" + res.status + ")");
  const data = await res.json();
  return (data.files && data.files[0]) || null;
};
const gdriveFindFile = async (token) => { const f = await gdriveFindFileInfo(token); return f ? f.id : null; };

// fetch() can't report upload progress, so transfers go through XHR, which can.
const xhrTransfer = ({ method, url, headers, body, expectedSize, onProgress }) => new Promise((resolve, reject) => {
  const x = new XMLHttpRequest();
  x.open(method, url);
  Object.entries(headers || {}).forEach(([k, v]) => x.setRequestHeader(k, v));
  if (body != null && x.upload) x.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(e.loaded / e.total); };
  if (body == null) x.onprogress = (e) => {
    const total = e.lengthComputable && e.total ? e.total : expectedSize;
    if (total) onProgress(Math.min(1, e.loaded / total));
  };
  x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x.responseText) : reject(new Error(`Google Drive refused the request (${x.status})`)));
  x.onerror = () => reject(new Error("The connection dropped — check your internet and try again"));
  x.send(body == null ? null : body);
});

const gdriveBackup = async (btn) => {
  const orig = btn ? btn.innerHTML : null;
  if (btn) { btn.disabled = true; btn.textContent = "Connecting…"; }
  const progress = transferProgress("Backing up to Google Drive");
  try {
    progress.step("Signing in to Google…");
    const token = await gdriveAuth();
    progress.step("Finding your backup in Drive…");
    const content = JSON.stringify(db);
    const existingId = await gdriveFindFile(token);
    const metadata = { name: GDRIVE_FILENAME, mimeType: "application/json" };
    const boundary = "-------pipo" + Date.now();
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
    const url = existingId
      ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart`
      : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
    progress.set(0, `Uploading ${formatBytes(body.length)}`);
    await xhrTransfer({
      method: existingId ? "PATCH" : "POST", url,
      headers: { Authorization: "Bearer " + token, "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
      onProgress: (f) => { progress.set(f, "Uploading"); if (btn) btn.textContent = `Uploading ${Math.round(f * 100)}%`; },
    });
    progress.done("Backed up to Google Drive");
    recordBackup("drive");
    track("drive.backup");
    toast("Backed up to Google Drive", "ok", 5000);
    if (typeof currentTab !== "undefined" && currentTab === "dashboard" && !modalStack.length) render();
  } catch (e) {
    progress.fail(e.message || "Drive backup failed");
    track("drive.failed", { op: "backup" });
    toast(e.message || "Drive backup failed", "err", 5000);
  } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = orig; }
  }
};

const gdriveRestore = async (btn) => {
  const orig = btn ? btn.innerHTML : null;
  if (btn) { btn.disabled = true; btn.textContent = "Connecting…"; }
  const progress = transferProgress("Restoring from Google Drive");
  try {
    progress.step("Signing in to Google…");
    const token = await gdriveAuth();
    progress.step("Finding your backup in Drive…");
    const info = await gdriveFindFileInfo(token);
    if (!info) { progress.fail("No backup found in this Google account's Drive"); toast("No backup found in Drive", "err"); return; }
    const size = Number(info.size) || 0;
    progress.set(0, size ? `Downloading ${formatBytes(size)}` : "Downloading");
    const text = await xhrTransfer({
      method: "GET", url: `https://www.googleapis.com/drive/v3/files/${info.id}?alt=media`,
      headers: { Authorization: "Bearer " + token }, expectedSize: size,
      onProgress: (f) => { progress.set(f, "Downloading"); if (btn) btn.textContent = `Downloading ${Math.round(f * 100)}%`; },
    });
    const imported = JSON.parse(text);
    if (!imported.businesses) throw new Error("That backup file isn't a PI & PO Maker backup");
    progress.done("Downloaded — check it, then replace");
    const when = info.modifiedTime ? new Date(info.modifiedTime).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    confirmModal(
      `This replaces all current data with the Google Drive backup${when ? " saved " + when : ""} (${(imported.documents || []).length} documents, ${(imported.customers || []).length} customers, ${(imported.products || []).length} products). Your current data will be lost.`,
      () => { replaceDB(imported); render(); toast("Restored from Google Drive"); },
      { title: "Replace all data?", confirmLabel: "Replace data" }
    );
  } catch (e) {
    progress.fail(e.message || "Drive restore failed");
    track("drive.failed", { op: "restore" });
    toast(e.message || "Drive restore failed", "err", 5000);
  } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = orig; }
  }
};
