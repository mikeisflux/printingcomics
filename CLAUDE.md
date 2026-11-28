# Printing Comics

Self-hosted storefront + admin (replaces the old WordPress/WooCommerce site).
Express API + React 19/Vite SPA + Prisma + PostgreSQL, as an npm-workspaces monorepo.

## Repo layout

Run `npm` commands from the repo root unless noted.

- `server/` — Express API (TypeScript, ESM)
  - `src/routes/` — HTTP routes (`cart.ts`, `checkout.ts`, `admin/`, `v1/` = partner/crowdfunding API)
  - `src/lib/` — shared logic (`pricing.ts`, `easypost.ts`, `claude.ts`, `api-keys.ts`, …)
  - `src/generated/prisma/` — generated Prisma client (gitignored; created by `prisma generate`)
  - `dist/` — compiled output (`node server/dist/index.js`)
- `web/` — React 19 + Vite SPA — storefront + `/admin`
  - `src/pages/`, `src/components/`, `src/lib/`; `dist/` — built static assets
- `prisma/` — `schema.prisma`, `migrations/`, `seed.ts` (base), `seed-cws.ts` (configurator products)
  - `pricing/cws-pricing.json` — pricing data extracted from the discount-log spreadsheets
- `comic_discount_log.xlsx`, `graphic_novel_discount_log.xlsx` — source-of-truth pricing
- `deploy/nginx.conf`, `ecosystem.config.cjs` (pm2)
- `siteold/` — archived old site; reference only, do not modify

## Prerequisites

- Node 20+ (Prisma 7 prefers 22+; on 20 you'll see a harmless `EBADENGINE` warning)
- PostgreSQL (running directly, not Docker)
- `poppler-utils` (`pdftoppm`/`pdfinfo`) — renders PDF page previews; `sudo apt install -y poppler-utils`
- `.npmrc` already sets `legacy-peer-deps=true` (React 19 / react-three peer conflicts)

## Setup & build (from repo root)

```bash
cp -n .env.example .env   # MUST exist before install: postinstall runs `prisma generate`
npm install               # installs the server + web workspaces
npm run build             # prisma generate -> server tsc -> web tsc + vite build
npm run dev               # API :4000, storefront/admin :5173
```

Typecheck only: `npm --workspace server run typecheck`, `npm --workspace web run typecheck`.

## Database

```bash
npm run db:migrate -- --name <name>  # create + apply a migration
npm run db:push                      # push schema without a migration
npm run db:seed                      # base seed
npm run db:seed:cws                  # (re)create configurator products from cws-pricing.json
npm run db:studio                    # Prisma Studio
```

`DATABASE_URL` and all bootstrap config live in the root `.env`; see `.env.example`.

## Gotchas

- `.env` must exist **before `npm install`** — the `postinstall` hook runs
  `prisma generate`, which errors out without `DATABASE_URL`.
- Building does not need a running database; `prisma generate` only reads the schema.
- Production runs from `/opt/printingcomics` (pm2 + nginx; the botblock scripts
  read `/opt/printingcomics/.env`).
- Shipping is quoted per box with the packer in `server/src/lib/auto-pack.ts`
  (shared by checkout and fulfillment Auto-pack). A `StockPool` doubles as a
  packing family: its listings' packs are counted together into the pool's
  boxes (typed on the pool, else derived from each listing's own box and
  `unitsPerItem`). With `trackUnits` off the pool is packing-only and each
  listing keeps its own stock (the Comic Armor packs). Customers pay EasyPost's
  billed `rate` per box plus the box cost (Settings → Shipping); the quote is
  stored on `Order.shippingQuote`. Carrier codes stay raw in ids and on
  `Shipment`; `lib/carriers.ts` turns them into "UPS Ground" everywhere shown.
- "Request new file" on an order line (`server/src/lib/file-requests.ts`): a
  `MediaRequest` per file (`orderItemId` + `kind` + `reasons`), one email with
  the reasons, what to send, and the trim-size template for size/bleed reasons;
  it closes itself when that slot gets a newer upload (`lib/print-files.ts`).
  A print-file spot holds only its newest file: the rejected file is deleted
  when the request goes out, a replacement deletes what it replaced, and
  `pruneSupersededPrintFiles` (run on upload and when staff open the order)
  tidies older orders. The item's upload option is cleared with the file so the
  backfill cannot link it back.
- Every customer print PDF is measured on upload (`server/src/lib/print-specs.ts`,
  called from `checkPrintPdf` in `lib/print-files.ts` for both the cart upload
  and account re-uploads): each page must be the product's trim plus 0.125"
  bleed on every side (Standard Comic 6.875 × 10.5 in), upright and not a
  spread; books carry the trim in the product slug, art prints in the chosen
  `print_size`. A miss is a 400 whose `details` name the measured size, the
  expected size and the template; the account path also writes "Upload
  refused" to the order timeline. `web/src/lib/print-files.ts` mirrors the
  table so the slot can say the exact size up front — keep the two in step.
  The inside of the file is inspected too (`lib/pdf-inspect.ts`: object
  dictionaries read straight from the file, object streams included, plus
  `pdfimages -list` / `pdffonts`): live transparency (SMask, transparency
  groups, blend modes, CA/ca < 1), stencil/image masks, pages that are
  only a clipped form, images under 250 ppi / 16-bit / JPX / JBIG2, fonts
  not embedded, PDF version > 1.4, pages drawing resources the file lacks.
  Any of these is a 400 with `details.code = 'not_print_ready'`. The same
  engine backs the public File Checker (`routes/file-check.ts`,
  `/resources/file-check`): the PDF goes to a scratch dir under os.tmpdir()
  and is unlinked in `finally`; nothing is published or recorded.
  `lib/file-check.ts` turns both inspections into the pass/fail checklist.
- Staff-placed orders (`/admin/orders/new`) go through `server/src/lib/manual-order.ts`:
  the same pricing engine, packer and coupon rules as checkout, plus a per-line
  price override. Payment is a pay link (the customer pays on
  `/order/:number?t=…&pay=1`, routes in `routes/orders.ts`), "already paid"
  with a method + reference, or a comp. `Order.source` is `"admin"` for these.

- Distribution (publishers listing books, comic shops ordering at wholesale,
  catalog cycles, payouts, POS integrations) is **not here any more**: it moved
  to its own site and repo, Comic Bistro (`mikeisflux/comicbistro`). This
  codebase is the printing storefront only. The crowdfunding partner API
  (`routes/v1/`, `Partner` + `ApiKey`) stays.

## Configurator pricing

- `server/src/lib/pricing.ts` is the authoritative pricing engine;
  `web/src/lib/pricing.ts` is a client-side mirror — **keep the two in sync**.
- Page / cover / embellishment prices live in `prisma/pricing/cws-pricing.json`
  (mirrors the `*_discount_log.xlsx` spreadsheets). `prisma/seed-cws.ts` compiles
  that JSON into each product's `pricingConfig`.
- Papers the store doesn't offer stay in the JSON (and keep their prices in
  `pricingConfig`) but are left out of the option tiles by `HIDDEN_COVER_TYPES`
  in `seed-cws.ts`, and by the commented-out Interior Paper rows there. Today the
  store sells 80# gloss cover ("Standard Gloss") + the specialty covers, and
  80# gloss text ("Gloss") inside. Edit those two spots to offer a paper again.
- After editing pricing data or `seed-cws.ts`, existing products keep their old
  `pricingConfig` until re-seeded. `npm run deploy` does this automatically —
  it hashes `seed-cws.ts` + `prisma/pricing/*.json` and re-runs `db:seed:cws`
  whenever that differs from the last successful seed (tracked in the
  gitignored `.deploy-state`). Locally, run `npm run db:seed:cws` by hand.
