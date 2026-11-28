// ==================== 3D ICONS ====================
// Larger, illustrative icons for the places that are meant to be looked at:
// the landing page, the dashboard's "create" tiles, empty screens and the
// welcome screen. Small controls keep the flat line icons in 09-icons-svg.js —
// at 16px this much detail turns to mush.
//
// Drawn as SVG on a 64×64 grid: a soft shadow, an extruded edge offset down
// and right, a gradient face lit from the top-left, and a gloss highlight. A
// few hundred bytes each, sharp at any size, and they work offline. build.js
// also reads this file to put the same icons into the static pages, so the
// site and the app share one drawing of each.

// Gradients every icon can use. Ids are suffixed per instance (u), so two
// icons on one page never share — or break — each other's definitions.
const ICON3D_DEFS = (u) => `<defs>
<linearGradient id="${u}nv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5d6ad2"/><stop offset="1" stop-color="#1c2468"/></linearGradient>
<linearGradient id="${u}nvl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b4bcef"/><stop offset="1" stop-color="#6e7bcc"/></linearGradient>
<linearGradient id="${u}pp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dde1f4"/></linearGradient>
<linearGradient id="${u}ed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#aeb6df"/><stop offset="1" stop-color="#717db7"/></linearGradient>
<linearGradient id="${u}gr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fe39a"/><stop offset="1" stop-color="#138a49"/></linearGradient>
<linearGradient id="${u}am" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#e0901a"/></linearGradient>
<linearGradient id="${u}amd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d98a1e"/><stop offset="1" stop-color="#9c5a08"/></linearGradient>
<linearGradient id="${u}mt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef2f6"/><stop offset="1" stop-color="#8e9bab"/></linearGradient>
<linearGradient id="${u}gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="${u}sh"><stop offset="0" stop-color="#173f66" stop-opacity=".32"/><stop offset="1" stop-color="#173f66" stop-opacity="0"/></radialGradient>
<radialGradient id="${u}sp" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#909be6"/><stop offset="1" stop-color="#1c2468"/></radialGradient>
</defs>`;

const shadow3d = (u, cx = 32, rx = 20) => `<ellipse cx="${cx}" cy="58" rx="${rx}" ry="4.5" fill="url(#${u}sh)"/>`;

// A sheet of paper with a folded corner, its edge, and lines of text. Shared
// by the document-shaped icons below.
const paper3d = (u, x = 14, y = 6, w = 32, h = 44) => {
  const f = 10, r = 3;
  const d = `M${x + r} ${y}H${x + w - f}L${x + w} ${y + f}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
  return `<path d="${d}" transform="translate(2.6 2.6)" fill="url(#${u}ed)"/>
<path d="${d}" fill="url(#${u}pp)"/>
<path d="M${x + w - f} ${y}V${y + f - 3}Q${x + w - f} ${y + f} ${x + w - f + 3} ${y + f}H${x + w}Z" fill="url(#${u}nvl)"/>
<rect x="${x + 5}" y="${y + 9}" width="11" height="4" rx="2" fill="url(#${u}nv)"/>
<rect x="${x + 5}" y="${y + 18}" width="${w - 12}" height="3" rx="1.5" fill="#c3d4e7"/>
<rect x="${x + 5}" y="${y + 24}" width="${w - 9}" height="3" rx="1.5" fill="#c3d4e7"/>
<rect x="${x + 5}" y="${y + 30}" width="${w - 16}" height="3" rx="1.5" fill="#c3d4e7"/>
<rect x="${x + 1.5}" y="${y + 3}" width="2.2" height="${h - 8}" rx="1.1" fill="url(#${u}gl)"/>`;
};

// A round badge in front of a shape: rim, face, gloss, then whatever sits on it.
const badge3d = (u, cx, cy, r, fill, inner) => `<circle cx="${cx + 1.6}" cy="${cy + 2}" r="${r}" fill="#0d2a44" opacity=".35"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${u}${fill})"/>
<ellipse cx="${cx - r * .25}" cy="${cy - r * .45}" rx="${r * .55}" ry="${r * .28}" fill="url(#${u}gl)"/>${inner}`;

const tick3d = (cx, cy, s = 1) => `<path d="M${cx - 5 * s} ${cy}l${3.6 * s} ${3.6 * s}L${cx + 5.6 * s} ${cy - 4.2 * s}" fill="none" stroke="#fff" stroke-width="${2.8 * s}" stroke-linecap="round" stroke-linejoin="round"/>`;

const ICONS_3D = {
  // A page — documents in general.
  document: (u) => shadow3d(u) + paper3d(u, 15, 6, 32, 46),

  // Proforma invoice: a page with a coin — a price to pay before shipping.
  proforma: (u) => shadow3d(u) + paper3d(u, 10, 5, 31, 44)
    + badge3d(u, 44, 44, 11, "am", `<circle cx="44" cy="44" r="7.6" fill="none" stroke="#b86e0c" stroke-width="1.4" opacity=".7"/><text x="44" y="47.6" text-anchor="middle" font-family="Arial,sans-serif" font-size="9.5" font-weight="800" fill="#8a4f06">Rs</text>`),

  // Quotation: a page with a price tag.
  quotation: (u) => shadow3d(u) + paper3d(u, 10, 5, 31, 44)
    + `<g transform="rotate(-20 45 44)">
<path d="M37 35h14a3 3 0 013 3v12a3 3 0 01-3 3H37l-6-9z" transform="translate(1.6 2)" fill="#0d2a44" opacity=".35"/>
<path d="M37 35h14a3 3 0 013 3v12a3 3 0 01-3 3H37l-6-9z" fill="url(#${u}gr)"/>
<path d="M38 36.5h12a2 2 0 012 2v3H33.5z" fill="url(#${u}gl)"/>
<circle cx="37.5" cy="44" r="2.2" fill="#0f5c33"/>
<rect x="42" y="42.6" width="8" height="2.8" rx="1.4" fill="#fff" opacity=".9"/></g>`,

  // Tax invoice: a receipt with a torn edge and a tick.
  invoice: (u) => {
    const d = "M14 5h28a3 3 0 013 3v41l-3.5-2.5-3.5 2.5-3.5-2.5-3.5 2.5-3.5-2.5-3.5 2.5-3.5-2.5-3.5 2.5V8a3 3 0 013-3z";
    return shadow3d(u) + `<path d="${d}" transform="translate(2.6 2.6)" fill="url(#${u}ed)"/><path d="${d}" fill="url(#${u}pp)"/>
<rect x="17" y="11" width="12" height="4" rx="2" fill="url(#${u}nv)"/>
<rect x="17" y="20" width="22" height="3" rx="1.5" fill="#c3d4e7"/><rect x="17" y="26" width="18" height="3" rx="1.5" fill="#c3d4e7"/>
<rect x="17" y="34" width="22" height="4" rx="2" fill="url(#${u}nvl)"/>
<rect x="12.6" y="8" width="2.2" height="36" rx="1.1" fill="url(#${u}gl)"/>`
      + badge3d(u, 45, 45, 10.5, "gr", tick3d(45, 45.5, 1));
  },

  // Purchase order: a clipboard with ticked lines.
  purchase: (u) => shadow3d(u) + `<rect x="13" y="9" width="36" height="46" rx="5" transform="translate(2.6 2.6)" fill="#0d2a44" opacity=".45"/>
<rect x="13" y="9" width="36" height="46" rx="5" fill="url(#${u}nv)"/>
<rect x="17.5" y="14" width="27" height="37" rx="2.5" fill="url(#${u}pp)"/>
<rect x="23" y="5" width="16" height="9" rx="3" fill="url(#${u}mt)"/><rect x="27.5" y="7" width="7" height="2.6" rx="1.3" fill="#6b7a8c"/>
${[23, 31, 39].map(y => `<circle cx="23" cy="${y + 1.5}" r="3" fill="url(#${u}gr)"/><path d="M21.4 ${y + 1.6}l1.2 1.2 2.1-2.4" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="28.5" y="${y}" width="${y === 39 ? 9 : 12}" height="3" rx="1.5" fill="#c3d4e7"/>`).join("")}
<rect x="15" y="11" width="2.2" height="40" rx="1.1" fill="url(#${u}gl)"/>`,

  // Delivery note: a truck.
  delivery: (u) => shadow3d(u, 32, 24) + `<rect x="5" y="17" width="33" height="25" rx="3" transform="translate(2.4 2.4)" fill="#0d2a44" opacity=".4"/>
<rect x="5" y="17" width="33" height="25" rx="3" fill="url(#${u}nv)"/>
<rect x="7" y="19" width="29" height="5" rx="2.5" fill="url(#${u}gl)"/>
<path d="M38 24h10l8 9v9H38z" transform="translate(2.4 2.4)" fill="#0d2a44" opacity=".4"/>
<path d="M38 24h10l8 9v9H38z" fill="url(#${u}nvl)"/>
<path d="M41 27h6l5 6H41z" fill="#e7f1fb"/>
<rect x="12" y="25" width="17" height="10" rx="2" fill="url(#${u}am)"/><path d="M20.5 25v10" stroke="#b86e0c" stroke-width="1.5" opacity=".6"/>
${[[15, 44], [47, 44]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="6.5" fill="#1d2833"/><circle cx="${cx}" cy="${cy}" r="3.2" fill="url(#${u}mt)"/>`).join("")}`,

  // Customers: two people.
  people: (u) => shadow3d(u, 32, 22) + `
<circle cx="41" cy="20" r="8" fill="url(#${u}nvl)"/><path d="M27 48c0-9 6.3-15 14-15s14 6 14 15a3 3 0 01-3 3H30a3 3 0 01-3-3z" fill="url(#${u}nvl)"/>
<circle cx="24" cy="22" r="9.5" fill="url(#${u}sp)"/><ellipse cx="21" cy="18" rx="4" ry="2.6" fill="url(#${u}gl)"/>
<path d="M7 52c0-10.5 7.6-17.5 17-17.5S41 41.5 41 52a3 3 0 01-3 3H10a3 3 0 01-3-3z" fill="url(#${u}nv)"/>
<path d="M11 47c1-5.5 5-9.5 10.5-10.5" stroke="#fff" stroke-opacity=".45" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,

  // Products: a cardboard box, taped.
  box: (u) => shadow3d(u, 32, 22) + `<path d="M32 8l22 10-22 10-22-10z" fill="#ffe1a3"/>
<path d="M10 18l22 10v27L10 45z" fill="url(#${u}am)"/>
<path d="M54 18L32 28v27l22-10z" fill="url(#${u}amd)"/>
<path d="M21 13l22 10v7l-5-2v-6.6L16 11.3z" fill="#f7f1e6"/>
<path d="M43 23v7l-5-2v-6.6z" fill="#d9cdb8"/>
<path d="M13 21.5l3 1.4v6l-3-1.4z" fill="#fff" opacity=".5"/>`,

  // Works offline: a phone with a tick on its screen.
  offline: (u) => shadow3d(u, 32, 16) + `<rect x="18" y="5" width="28" height="50" rx="6" transform="translate(2.4 2.4)" fill="#0d2a44" opacity=".45"/>
<rect x="18" y="5" width="28" height="50" rx="6" fill="url(#${u}nv)"/>
<rect x="21" y="10" width="22" height="38" rx="3" fill="url(#${u}pp)"/>
<rect x="28" y="7" width="8" height="1.6" rx=".8" fill="#0d2a44" opacity=".5"/>
<path d="M25 20a10 10 0 0114 0M28 24a5.5 5.5 0 018 0" stroke="#9db5cf" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
    + badge3d(u, 32, 37, 7.5, "gr", tick3d(32, 37.4, .75))
    + `<rect x="20" y="8" width="2" height="40" rx="1" fill="url(#${u}gl)"/>`,

  // Sharing: a speech bubble.
  chat: (u) => shadow3d(u, 30, 20) + `<path d="M31 8c12.7 0 23 8.3 23 18.5S43.7 45 31 45c-2.6 0-5.1-.3-7.4-1L12 50l3.2-10.2C10.7 36.4 8 31.7 8 26.5 8 16.3 18.3 8 31 8z" transform="translate(2.4 2.4)" fill="#0b5a32" opacity=".45"/>
<path d="M31 8c12.7 0 23 8.3 23 18.5S43.7 45 31 45c-2.6 0-5.1-.3-7.4-1L12 50l3.2-10.2C10.7 36.4 8 31.7 8 26.5 8 16.3 18.3 8 31 8z" fill="url(#${u}gr)"/>
<ellipse cx="25" cy="15" rx="11" ry="4" fill="url(#${u}gl)"/>
${[21, 31, 41].map(x => `<circle cx="${x}" cy="27" r="3.2" fill="#fff"/>`).join("")}`,

  // Privacy: a padlock.
  lock: (u) => shadow3d(u, 32, 18) + `<path d="M21 28v-7a11 11 0 0122 0v7" fill="none" stroke="url(#${u}mt)" stroke-width="6" stroke-linecap="round"/>
<rect x="13" y="27" width="38" height="28" rx="6" transform="translate(2.4 2.4)" fill="#7a4704" opacity=".45"/>
<rect x="13" y="27" width="38" height="28" rx="6" fill="url(#${u}am)"/>
<rect x="16" y="29.5" width="32" height="6" rx="3" fill="url(#${u}gl)"/>
<circle cx="32" cy="40" r="4" fill="#7a4704"/><rect x="30.4" y="41" width="3.2" height="8" rx="1.6" fill="#7a4704"/>`,

  // Home: a house.
  reports: (u) => shadow3d(u, 32, 22) + `<rect x="9" y="10" width="46" height="42" rx="5" transform="translate(2.4 2.4)" fill="url(#${u}ed)"/>
<rect x="9" y="10" width="46" height="42" rx="5" fill="url(#${u}pp)"/>
<path d="M15 44h34" stroke="#b9c1e6" stroke-width="1.6" stroke-linecap="round"/>
<rect x="17" y="30" width="7" height="14" rx="1.6" fill="url(#${u}nvl)"/>
<rect x="28.5" y="23" width="7" height="21" rx="1.6" fill="url(#${u}nv)"/>
<rect x="40" y="16" width="7" height="28" rx="1.6" fill="url(#${u}gr)"/>
<path d="M17 25l11.5-7 11.5-5" stroke="url(#${u}am)" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="40" cy="13" r="2.6" fill="url(#${u}am)"/>
<rect x="11" y="12" width="42" height="6" rx="3" fill="url(#${u}gl)" opacity=".5"/>`,

  home: (u) => shadow3d(u, 32, 22) + `<path d="M14 30h36v22a3 3 0 01-3 3H17a3 3 0 01-3-3z" transform="translate(2.4 2.4)" fill="#0d2a44" opacity=".35"/>
<path d="M14 30h36v22a3 3 0 01-3 3H17a3 3 0 01-3-3z" fill="url(#${u}pp)"/>
<rect x="41" y="12" width="6" height="12" rx="1.5" fill="url(#${u}nv)"/>
<path d="M32 9L7 31.5a2.4 2.4 0 003.2 3.6L32 15.7l21.8 19.4a2.4 2.4 0 003.2-3.6z" transform="translate(1.6 2)" fill="#0d2a44" opacity=".35"/>
<path d="M32 9L7 31.5a2.4 2.4 0 003.2 3.6L32 15.7l21.8 19.4a2.4 2.4 0 003.2-3.6z" fill="url(#${u}nv)"/>
<path d="M12 30L32 12" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>
<rect x="27" y="38" width="10" height="17" rx="2" fill="url(#${u}am)"/><circle cx="34.3" cy="47" r="1.1" fill="#7a4704"/>
<rect x="17.5" y="36" width="7" height="7" rx="1.5" fill="url(#${u}nvl)"/><rect x="39.5" y="36" width="7" height="7" rx="1.5" fill="url(#${u}nvl)"/>`,

  // Settings: a gear.
  settings: (u) => {
    // Eight teeth around a ring, built from the angles rather than hand-placed.
    const teeth = Array.from({ length: 8 }, (_, i) => `<rect x="28" y="7" width="8" height="12" rx="2" transform="rotate(${i * 45} 32 31)"/>`).join("");
    return shadow3d(u, 32, 18) + `<g transform="translate(2.2 2.4)" fill="#0d2a44" opacity=".35">${teeth}<circle cx="32" cy="31" r="17"/></g>
<g fill="url(#${u}mt)">${teeth}<circle cx="32" cy="31" r="17"/></g>
<circle cx="32" cy="31" r="8.5" fill="url(#${u}nv)"/><circle cx="32" cy="31" r="4" fill="#e7f1fb"/>
<path d="M19 24a14 14 0 018-8" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".8"/>`;
  },

  // Search: a magnifying glass.
  search: (u) => shadow3d(u, 30, 18) + `<rect x="35" y="36" width="9" height="22" rx="4.5" transform="rotate(-45 39.5 47) translate(2 2)" fill="#0d2a44" opacity=".4"/>
<rect x="35" y="36" width="9" height="22" rx="4.5" transform="rotate(-45 39.5 47)" fill="url(#${u}nv)"/>
<circle cx="27" cy="26" r="17" fill="url(#${u}nv)"/>
<circle cx="27" cy="26" r="12" fill="#e7f1fb"/>
<circle cx="27" cy="26" r="12" fill="url(#${u}nvl)" opacity=".35"/>
<path d="M19 22a9 9 0 017.5-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>`,
};

// Which 3D icon belongs to each document type.
const DOC_TYPE_ICON3D = { PI: "proforma", PO: "purchase", QT: "quotation", INV: "invoice", DN: "delivery", CN: "invoice" };

let _icon3dSeq = 0;
// Markup, for static pages and for innerHTML.
const icon3dSVG = (name, size = 56) => {
  const draw = ICONS_3D[name];
  if (!draw) return "";
  const u = "i3d" + (++_icon3dSeq) + "-";
  const body = draw(u);
  // Only the gradients this icon actually uses — the full set on every icon
  // doubled the landing page's size for nothing.
  const defs = ICON3D_DEFS(u).replace(/<(linear|radial)Gradient id="([^"]+)"[\s\S]*?<\/\1Gradient>\n?/g,
    (g, kind, id) => (body.includes(`url(#${id})`) ? g : ""));
  return `<svg class="ico3d" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${defs}${body}</svg>`;
};
// A DOM node, for el(). Decorative: whatever sits next to it carries the meaning.
const icon3d = (name, size) => {
  const wrap = document.createElement("span");
  wrap.innerHTML = icon3dSVG(name, size);
  return wrap.firstChild;
};
