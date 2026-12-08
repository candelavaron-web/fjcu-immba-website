# Landed — the first thirty days in Taiwan

Final project for *AI-Assisted Digital Product Development*, Fu Jen Catholic
University. Candela Varón · F15381051.

**This is a separate product from the imMBA class website.** It only shares the
repository and the Supabase project; the pages, the styles, the tables and the
roles are its own.

Answer five questions, get the steps that actually apply to you, each with a
real date counted from the day you land. The office owns the content in two
languages; senior students suggest tips; nothing a student does is visible to
another student.

```
index.html     the student and senior-student app (guide · questions · checklist · step)
office.html    the back office for the international office
db.js          the only file that talks to Supabase
app.js         the student flow
office.js      the back-office flow
landed.css     the design system
```

The data model, the row level security and the two functions that hold the
rules (`rpc_landed_onboard`, `rpc_landed_tick`) are in
[`../supabase/landed.sql`](../supabase/landed.sql).

## Giving Landed its own URL

The app currently also answers under the class website at `/landed`. To deploy
it as a project of its own, from the same repository:

1. Vercel → **Add New… → Project** → import the same GitHub repository.
2. **Root Directory**: `landed`.
3. **Environment Variables** — copy both from the existing project
   (Settings → Environment Variables) and add them with type **Config**, not
   Secret:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Name the project `landed` and deploy.

`vercel.json` in this folder rewrites `/landed/*` onto the root, so the paths
inside the pages work whether the app is served at the root of its own domain
or under `/landed` of the class site. Nothing breaks while you set it up.

## Demo accounts

Published on the sign-in box for the class demo. Password `landed-demo-2026`.

| Account | Role |
|---|---|
| `landed.student@demo.fju.edu.tw` | student |
| `landed.senior@demo.fju.edu.tw` | senior student |
| `landed.office@demo.fju.edu.tw` | office |

Remove them before the product is used by real students: the password is public.
