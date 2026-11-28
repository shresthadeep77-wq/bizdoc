# PI & PO Maker

A single-page app for creating business documents — proforma invoices, purchase
orders, quotations, tax invoices and delivery notes — with PDF, PNG, print and
WhatsApp output.

Live: https://shresthadeep77-wq.github.io/bizdoc/ (the website) · https://shresthadeep77-wq.github.io/bizdoc/app/ (the app)

There is no server and no account. Everything you enter is stored in your own
browser (localStorage), which means **data is per browser and per device**. Use
Settings -> Data & backup to move it anywhere else.

## How the project is put together

- **No framework, no dependencies, no install.** Plain JavaScript that builds
  the screen with a small `el()` helper.
- `index.html` at the root is the public landing page: what the app is, what it
  does, and a button into it.
- `app/index.html` is the whole app in one file. It works offline, and off a
  `file://` path as long as the folders beside it come along. The two PDF
  libraries sit in `lib/` and are fetched only when needed.
- Around them sit the written guides, a custom `404.html`, a sitemap and a
  robots file.
- Old links (`/bizdoc/#/customers`) and home-screen icons installed before the
  move still land in the app: the landing page forwards any `#/…` address, and
  any launch as an installed app, straight on to `app/`.
- `src/` is the same code split up so it is comfortable to edit.
- `node build.js` builds all of it. It is the only build step.

```
src/
  index.html      app shell — <head>, meta tags, include markers
  styles.css      all styling, design tokens at the top (:root)
  pwa.js          registers the service worker / manifest (http(s) only)
  vendor/         bundled libraries: qrcode, html2canvas, jspdf
  app/            the app itself, numbered in load order
  admin/          the /admin dashboard (see "The admin panel")
  site/           the written guide pages (see "The site around the app")
    pages.json    every route, its title, description and copy — one source
    layout.html   shared page shell for the guides and the 404
    site.css      styling for those pages
    home.css      extra styling for the landing page only
    body-home.html  the landing page
    body-*.html   the prose of each page
build.js          the only build step
sw.js             service worker, so the app opens with no internet
tools/            regenerates assets/ — only needed if a template changes
```

Built into the repo root, and served from there by GitHub Pages:

```
index.html                    the landing page
app/index.html                the app
lib/jspdf.js, html2canvas.js  fetched only when someone exports
documents/ customers/ products/ offline/ privacy/    the guides
admin/                        the private usage dashboard (noindex)
404.html sitemap.xml robots.txt llms.txt
assets/  favicon.ico  icon.svg  manifest.webmanifest
```

`src/app/` files are numbered because they are concatenated into one shared
scope, so order matters. `src/app/_order.json` is the list the build reads —
if you add or rename a file, add it there too.

## Working on it

```
node build.js          rebuild everything from src/
node build.js --check  fail if the built files are stale (run before committing)
node --test tests/calc.test.js
                       VAT, discount and totals tests (no install needed)
node build.js --single [out.html]
                       one fully self-contained file, libraries and all
node tools/make-assets.js
                       redraw the icons and the social card (needs Edge/Chrome)
```

**Always edit `src/`, never the built files directly** — the next build
overwrites them. Then open `index.html` in a browser to see the change; there is
no dev server to start.

## The site around the app

The app is one page. The written guides beside it — `documents/`, `customers/`,
`products/`, `offline/`, `privacy/` — are separate, ordinary HTML pages, each
with its own title, meta description, canonical URL, single `<h1>` and
breadcrumb. They exist because a crawler can read them without running any
JavaScript, and because they load in about 16 KB rather than 400.

Everything about them comes from `src/site/pages.json`: the nav, the footer, the
breadcrumbs, `sitemap.xml` and `llms.txt` are all generated from that one list,
so a new page cannot end up missing from half of them. Add an entry, add a
matching `body-*.html`, rebuild.

Inside the app, each tab is a real address (`#/customers`, `#/products`,
`#/documents`). The browser tab, the heading and the breadcrumb follow it. The
canonical link deliberately does not — a fragment is not a separate URL.

### The blog

Each post is one entry in `src/site/blog/posts.json` (`slug`, `title`,
`description`, `date` as YYYY-MM-DD, optional `updated` and `icon3d`) plus its text
in `src/site/blog/<slug>.html`. `node build.js` makes the post page, the blog
index, the three latest on the home page, the RSS feed at `blog/feed.xml`, and
the sitemap and llms.txt entries. Use `{{root}}` for links to other pages and
`{{icon3d:name}}` for an icon.

### Structured data

`SoftwareApplication`, `Organization`, `WebSite` and `BreadcrumbList` are emitted
at build time, and every claim in them is true of the app as built. There is no
hardcoded `LocalBusiness`: this is a tool, not a business with a street address,
and inventing one would be structured-data spam. Instead the app emits a real
`LocalBusiness` at runtime from whatever the user has actually filled in under
Settings — fields they have left blank are left out rather than guessed at. See
`src/app/28-routing-seo.js`.

## The admin panel

`/admin/` is a private usage dashboard. Nothing in the app links to it, and it is
marked `noindex` and disallowed in `robots.txt`. Open it by typing the address.

It reads a usage log the app keeps in `localStorage` (see
`src/app/00-analytics.js`): an action name, a time, and a few small non-identifying
properties. It never records document contents, customer or product details, or
anything typed into a field.

**It measures one browser — this one.** A static site has no server, so a
visitor's browser never reports back. Visitor counts, active users and traffic
sources therefore cannot be measured at all, and the dashboard says so on every
one of those tiles rather than showing a zero. `src/admin/admin-data.js` holds a
`remoteSource` stub documenting exactly what a backend would have to provide to
fill them in.

There is no password on it, deliberately. Any password in frontend code is
downloaded by every visitor, and the data shown is already in this browser —
a login would be decoration, not protection. Real access control starts with a
backend; see the Settings page inside the panel.

### Why the PDF libraries are separate

jsPDF and html2canvas are about 550 KB together — larger than the whole rest of
the app — and are only touched when someone exports. They are written to `lib/`
and fetched on first use (`src/app/00-pdf-libs.js`), which takes `index.html`
from 943 KB to 411 KB on every visit. The service worker precaches them, so the
second export works offline.

The one thing that costs: a lone `index.html` copied somewhere with no `lib/`
folder beside it can do everything except export a PDF, and says so rather than
failing silently. `node build.js --single` produces a genuinely self-contained
file for that case.

## Where things live

| I want to change... | Look in |
| --- | --- |
| colours, spacing, fonts | `src/styles.css` (tokens in `:root` at the top) |
| what a saved document looks like | `src/app/23-preview-paginated-a4-book.js` |
| the new/edit document screen | `src/app/21-document-builder.js` |
| customers | `src/app/12-customers.js`, `13-customer-report.js` |
| products, categories, units | `src/app/14-products.js`, `17-products-views.js` |
| settings screens | `src/app/19-forms.js` |
| popups, confirmations | `src/app/20-modals.js` |
| loading/repairing saved data | `src/app/01-storage.js` |
| PDF / PNG / WhatsApp export | `src/app/24-share.js` |
| routing, page titles, structured data | `src/app/28-routing-seo.js` |
| VAT, discounts, totals (the one calculation engine) | `src/app/05b-vat-and-totals.js` |
| what gets recorded for /admin | `src/app/00-analytics.js` |
| the admin dashboard | `src/admin/` |
| the guide pages' wording | `src/site/body-*.html` |
| titles, descriptions, the sitemap | `src/site/pages.json` |
| blog posts | `src/site/blog/posts.json` (the list) + `src/site/blog/<slug>.html` (each post) |

---

# Git cheat sheet

**git check status**
git status


**git add changes**
git add .


**git commit changes**
git commit -m "Your commit message"


**git push code**
git push


**git push first time**
git push -u origin main


**git pull latest code**
git pull origin main


**git clone repository**
git clone https://github.com/your-username/your-repository.git


**git create new branch**
git branch branch-name


**git switch branch**
git checkout branch-name


**git create and switch branch**
git checkout -b branch-name


**git see all branches**
git branch


**git delete branch**
git branch -d branch-name


**git merge branch**
git checkout main
git merge branch-name


**git view commit history**
git log


**git view short commit history**
git log --oneline


**git undo last commit (keep changes)**
git reset --soft HEAD~1


**git undo last commit (remove changes)**
git reset --hard HEAD~1


**git remove file from git tracking**
git rm --cached filename


**git update remote URL**
git remote set-url origin https://github.com/your-username/your-repository.git


**git check remote repository**
git remote -v


**git stash changes**
git stash


**git restore stash changes**
git stash pop


**git discard file changes**
git checkout -- filename


**git fetch latest updates**
git fetch


**git compare changes**
git diff


**git tag release version**
git tag v1.0.0


**git push tag**
git push origin v1.0.0


**git delete remote branch**
git push origin --delete branch-name


**git delete local branch**
git branch -D branch-name


**git configure username**
git config --global user.name "Your Name"


**git configure email**
git config --global user.email "your-email@example.com"


**git view git configuration**
git config --list