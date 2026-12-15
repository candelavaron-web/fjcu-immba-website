# FJCU imMBA — course website (AI-ADPD)

Student project for the course *AI-Assisted Digital Product Development* (Prof. Yi-Ning Tu,
Fu Jen Catholic University). It is a redesign of the official imMBA site
(<https://www.management.fju.edu.tw/esubweb/immbaengindex/>) — cleaner, more professional and
more international. **It is not the official website.**

## How to open it
Double-click `index.html`, or serve the folder:

```bash
python3 -m http.server 5173
```

## Structure
```
index.html              Home page (every section of the menu)
about.html              Overview & Ranking · Our Learning Environment
admissions.html         How to apply · Tuition & Scholarships
curriculum.html         Courses & Requirements · Graduation
marketplace.html        Student marketplace: browse, cart, my orders, my shop
assets/css/styles.css   Design system: tokens, components, responsive rules
assets/js/layout.js     Notice bar + header/nav + footer (edit the menu here, once)
assets/js/main.js       Language switch, mobile menu, dropdowns, reveal, lightbox
assets/js/data/         Content data: faculty.js, news.js
```

## Homepage structure (as taught in class #4)
1. **Top notice bar** — teaching-site notice, link to the official website, "Collapse main menu" button
2. **Branding header** — logo + "Fu Jen Catholic University International MBA (imMBA)"
3. **Navigation bar** — the same tabs as the official site (About, Admissions, Courses, Faculty,
   imMBA Guide, Graduation, Dual Degree, Exchange, Highlights, News, Download), with hover dropdowns
   and a "College of Management" secondary link
4. **Action area** — language switch (EN / 中文) + **Apply Now**
5. **Hero** — headline, value proposition, two CTA buttons

Below the hero the page continues in the same order as the menu: accreditations, key figures,
Overview, Learning Environment, Admissions + Tuition, Curriculum, Faculty, imMBA Guide,
Graduation, Dual Degree, Exchange, Highlights, News, Downloads and Contact.

## Logo
`assets/img/logo.svg` — a compass rose on a navy disc, with two of its points in gold:
navigation, direction and a global outlook, with no letters. It is drawn inline in
`layout.js` (header and footer, the footer using a lighter disc), in `admin.html`, and as a
data-URI favicon in both pages.

## Bilingual content
Both languages live in the HTML side by side; the inactive one is hidden by CSS:

```html
<h2><span lang="en">Why imMBA</span><span lang="zh-Hant">為什麼選擇 imMBA</span></h2>
```

The choice is remembered in `localStorage`, and `?lang=zh` forces a language.

## Link types
- **Internal** — consistent menu/link styling, hover state.
- **External** — opens in a new tab, marked with an external-link icon automatically.
- **Resource** — document lists show the file type (PDF / XLS).
- **Action (CTA)** — button style, action verb (Apply Now, See admission steps).

## Cloud backend (class #6)
Faculty data, photos and administrators live in **Supabase**:

```
supabase/schema.sql      tables, roles, row level security, storage bucket
supabase/marketplace.sql products, orders, the order state machine, seller roles
supabase/seed.sql        the 19 faculty members of the program
supabase/README.md       step-by-step setup
admin.html               back office: faculty, news, alumni, transactions, admins
assets/js/marketplace.js the marketplace: browsing, cart, orders, seller tools
assets/js/supabase-*.js  connection details and the data API
scripts/build-config.sh  writes the config from Vercel environment variables
```

The public Faculty section reads from Supabase and falls back to
`assets/js/data/faculty.js` if the backend is unreachable, so the site never
shows an empty page.

Administrator roles: `pending` → `admin` → `super_admin` (approves others).

## Alumni database and audit trail (class #7)
`supabase/alumni.sql` creates the `alumni` table (the eleven fields of the
brief, with `degree_program` constrained to Bachelor / Master / Doctoral /
Other) and the `audit_log` table. A database trigger writes one audit row for
every create, update and delete, recording **who, what action, which record,
when and exactly which fields changed** — the log is read-only, even for
administrators.

The back office adds two tabs:

- **Alumni** — add, edit, delete; search across every field; filter by degree,
  graduation year, department and company; choose which columns to display;
  export the filtered rows as CSV; download a CSV template and import a file
  in batches. Imports are validated first: unknown columns, missing required
  fields, empty rows, invalid degree values, out-of-range years and duplicate
  student IDs are reported before anything is written.
- **Activity log** — the audit trail, filterable by action and administrator.

## Announcements (class #5)
`supabase/news.sql` creates the `news` table, where **one record holds both
languages** (Chinese and English title, summary and content) plus the shared
date, link, status and display order. The back office has an **Announcements**
tab to create, preview, edit and delete them: deleting once removes both
language versions, and the preview shows the two side by side and warns when
they are not synchronised.

The home page shows the three most recent announcements as cards with date,
title, summary and a "View details" link to the original announcement, plus a
source reference.

## Still to do
- Faculty, imMBA Guide, Graduation and Highlights still live as sections of the
  home page rather than separate pages

## External APIs

Two keyless public APIs, each answering a question a visitor asks before
they ever write to us. Neither needs a key, so both are called straight
from the browser; nothing about a visitor is sent to either provider.
All of it lives in one file, [`assets/js/live.js`](assets/js/live.js).

| | Campus weather | Fees in your currency |
|---|---|---|
| **Where** | `about.html#environment` | `admissions.html#tuition` |
| **Provider** | Open-Meteo | exchangerate-api (open endpoint) |
| **Endpoint** | `api.open-meteo.com/v1/forecast` | `open.er-api.com/v6/latest/TWD` |
| **Key needed** | No | No |
| **Value sentence** | People ask what the weather is like before they travel out to Xinzhuang for an interview or an open day — now the page answers before they ask. | Every applicant is international, and nobody decides whether they can afford a master's degree in a currency they do not earn. |
| **Refresh** | Every 15 min | Every 60 min |
| **Why that interval** | The response itself reports `interval: 900` — the provider updates current conditions every 15 minutes, so asking more often returns the same numbers. | The provider publishes once a day and says when the next update is due; hourly is already generous. |

**Why not Frankfurter.** It was the obvious choice and it is not used,
because it serves European Central Bank reference rates and the ECB does
not publish a New Taiwan dollar rate. Reading the documentation first
ruled it out before a line of code was written.

**Data freshness.** Each card shows the time the provider generated the
data, how long ago we last fetched it, and how often we ask again. If the
last successful fetch is older than twice the refresh interval, the card
marks itself as possibly out of date rather than quietly showing an old
number. A failed refresh keeps the last good data on screen instead of
blanking the card.

**Four states, not one.** Loading (spinner), ok, error (message plus a
retry button), and stale. The fee figures are read from the three fee
cards with `data-twd`, so a fee is written in exactly one place on the
page and the converter can never drift away from it. When the rates fail,
the official New Taiwan dollar amounts are still on screen.

Demo evidence for all of this is in [`assets/evidence/`](assets/evidence/).

## Management dashboard

In the back office, first tab. Read-only: it aggregates, it never writes.
Every figure is calculated by `rpc_dashboard()` in
[`supabase/dashboard.sql`](supabase/dashboard.sql), never in the browser,
because the rule that decides who may see platform-wide money has to live
somewhere a browser cannot reach. The function is `security definer` and
raises `42501` for anybody who is not an administrator — hiding the tab is
a courtesy, not the protection.

### The four KPIs

| KPI | Calculation |
|---|---|
| Completed orders | Orders in status `completed`, counted on `completed_at` |
| Transaction value | Sum of those orders' totals |
| Average order value | Value ÷ completed orders; returns 0, not an error, on an empty range |
| Platform revenue at 5% | 5% of transaction value — trade is not revenue |

### The three charts

| Chart | Shows | Why that one |
|---|---|---|
| Bar | Completed sales by product category | Compares groups; read from the order lines, because one order can hold several categories |
| Pie | How the orders placed in the period ended up | Parts of a meaningful whole; counted on `created_at`, so the proportions describe this period's own orders |
| Line | Transaction value per day | Change over time; empty days are kept, because a gap is information |

### Decisions behind the numbers

* **Date field.** Money is counted on `completed_at`. An order placed in
  November and completed in December is December's revenue. The status mix
  is counted on `created_at`, because it answers a different question.
* **Time zone.** Days are Taipei days. The database stores UTC, so every
  boundary is converted explicitly — otherwise an order placed at 9am in
  Taipei lands on the previous day. The same bug bit the date presets in
  the browser: `toISOString()` turned local 1 December into 30 November,
  so the dates are formatted from local parts instead.
* **Buckets.** Up to 92 days the line is drawn per day, which covers every
  preset, so no point is a part-month sitting beside whole ones.
* **Alerts ignore the filter.** Unapproved sellers, stuck orders and empty
  listings are about now; a queue does not care which month you are looking at.

### Verified

Signed in as a super admin, 1–15 December read 7 completed orders,
NT$31,090, NT$4,428 average, NT$1,555 at 5% — identical to the same query
written out by hand against the tables. Completing one more order moved the
count to 8 and the value by exactly that order's total. A signed-in student
who is not an administrator gets `42501` from the function itself.

Screenshots in [`assets/evidence/`](assets/evidence/).

**Demo data.** The marketplace had six real orders from one day, which is
not enough for a trend line, so 64 demo transactions were seeded across
September to December. They are marked `buyer_note = 'seed:class14'` and
come off with one delete:

```sql
delete from public.orders where buyer_note = 'seed:class14';
```

The buyer on them is the throwaway test account, so no classmate's name is
attached to an order they did not place. The KPIs are still calculated from
the tables — nothing on the page is hard-coded.
