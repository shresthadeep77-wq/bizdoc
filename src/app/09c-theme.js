// ==================== THEME (LIGHT / DARK) ====================
// The choice is "system", "light" or "dark", kept under one key that the
// website shares (same site, same storage), so switching in one switches both.
// An inline script in the page <head> applies it before the first paint; this
// file handles changing it, and following the phone when set to "system".
const THEME_KEY = "pipomaker_theme";
const themeChoice = () => { try { return localStorage.getItem(THEME_KEY) || "system"; } catch (e) { return "system"; } };
const systemDark = () => !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
const resolvedTheme = () => { const c = themeChoice(); return c === "system" ? (systemDark() ? "dark" : "light") : c; };
const applyTheme = () => {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  const acc = ACCENTS.find(a => a[0] === accentChoice());
  if (meta) meta.content = t === "dark" ? "#10142e" : (acc ? acc[2] : "#2a3590");
};
// Text size and app colour: also choices for this device, applied as
// attributes on <html> (the head script sets them before the first paint).
const TEXT_KEY = "pipomaker_textsize", ACCENT_KEY = "pipomaker_accent";
const TEXT_SIZES = [["s", "Small"], ["m", "Normal"], ["l", "Large"], ["xl", "Extra large"]];
const ACCENTS = [["ink", "Carbon blue", "#2a3590"], ["green", "Green", "#1f6b4a"], ["maroon", "Maroon", "#8a2432"], ["teal", "Teal", "#0f6470"], ["charcoal", "Charcoal", "#2e3440"]];
const readPref = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; } };
const textSize = () => readPref(TEXT_KEY, "m");
const accentChoice = () => readPref(ACCENT_KEY, "ink");
const applyLook = () => {
  const r = document.documentElement;
  r.dataset.text = textSize();
  r.dataset.accent = accentChoice();
  applyTheme(); // the browser bar follows the colour
};
const setPref = (key, value, event) => {
  try { localStorage.setItem(key, value); } catch (e) {}
  applyLook();
  track(event, { value });
};
const setTextSize = (v) => setPref(TEXT_KEY, v, "settings.text_size");
const setAccent = (v) => setPref(ACCENT_KEY, v, "settings.accent");
const resetLook = () => {
  try { [THEME_KEY, TEXT_KEY, ACCENT_KEY].forEach(k => localStorage.removeItem(k)); } catch (e) {}
  applyLook();
  track("settings.look_reset");
};

const setTheme = (choice) => {
  try { localStorage.setItem(THEME_KEY, choice); } catch (e) {}
  applyTheme();
  track("settings.theme", { theme: choice });
};
// Following the phone: when it switches at sunset, so does the app.
if (window.matchMedia) {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => { if (themeChoice() === "system") applyTheme(); };
  if (mq.addEventListener) mq.addEventListener("change", onChange); else if (mq.addListener) mq.addListener(onChange);
}
applyLook();
