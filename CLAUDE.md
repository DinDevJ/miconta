# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

miconta is a private monthly purchase/sales ledger for Mexico (CFDI invoices). The UI, user-facing strings, error messages, README and commit messages are all in Spanish — keep new text in Spanish. The issue date of an invoice (`issued`) determines its month.

## Commands

Requires Node.js ≥ 22.13 and npm. Go functions target the Appwrite `go-1.26` runtime (`go.mod` declares 1.23).

```sh
npm ci
cp .env.example .env.local     # VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID
npm run dev                    # Vite dev server
npm run build                  # tsc --noEmit (type check) + vite build → dist/
```

Tests (no linter is configured):

```sh
npm test                                      # frontend unit tests (node --test tests/*.test.mjs); imports src/*.ts directly via Node type stripping
node --test --test-name-pattern="distingue" tests/receipt.test.mjs   # single test
(cd functions/cfdi && go test ./...)
(cd functions/usuarios && go test -run TestName ./...)
```

Code imported by `tests/*.mjs` must be pure TypeScript with no Vite-only imports (e.g. `?url`) — that is why PDF text extraction (`readReceipt.ts`, uses pdfjs worker) is separated from the parsing logic (`parseReceipt.ts`, tested).

Provisioning a new Appwrite project (needs `tar`): `APPWRITE_ENDPOINT=... APPWRITE_PROJECT_ID=... APPWRITE_API_KEY=... node infra/setup.mjs`. It creates resources from `infra/resources.json`, refuses to continue if an existing resource's permissions differ from the definitions, and deploys both Go functions.

## Architecture

No custom backend server: a React 19 + Vite SPA talks directly to **Appwrite Cloud** via the `appwrite` web SDK. Frontend deploys to Vercel (root dir, `npm run build`, output `dist`).

- `src/api.ts` — the only module that talks to Appwrite (Account, TablesDB, Storage, Functions). Endpoint/project fall back to hardcoded defaults if env vars are missing. All other components go through it.
- `src/model.ts` — shared types (`Fiscal`, `Details`, `Entry`, `Direction`, `Payment`) and formatting helpers.
- `src/App.tsx` — app shell, auth flow, month navigation, views; delegates to `ImportDialog`, `Analytics`, `Taxes`, `Receipts` (SAT monthly acknowledgements), `AdminPanel`, `Access` (activation/recovery links).

### Data model (database `miconta`)

- Table `facturas`: only `month`, `issued`, `direction` (`compra`/`venta`), `payment` (`abierta`/`cobrada`/`na`) are real columns (indexed/queryable). Everything else — parties, lines, taxes, platform, category, attachments — is a JSON blob in the `payload` mediumtext column (`Details` type). Adding a field to an invoice usually means changing `Details`/`Fiscal` in `model.ts`, not the schema.
- Table `acuses`: SAT monthly declaration PDFs with extracted VAT, amount, capture line, due date and `paid` flag, plus `paidOn` (bank payment date) and `folio` (bank operation folio), written only by `setReceiptPayment`.
- Bucket `comprobantes`: original XML/PDF files.
- Privacy relies on Appwrite row/file security: tables and bucket only grant `create("users")`; each created row/file gets read/update/delete for `Role.user(<owner>)`. Keep passing these permissions on every create in `api.ts`. Schema changes go in `infra/resources.json` (and `setup.mjs` if new resource types).

### Appwrite functions (Go, `functions/*/main.go`, package `handler`)

- `leer-cfdi` (`functions/cfdi`), one function with two routes, because the Appwrite Free plan allows only 2 functions. `execute: ["any"]`.
  - Any path other than `/api/v1/facturas` (`main.go`): receives raw CFDI 3.3/4.0 XML (≤ 1 MB) from the browser and returns the `Fiscal` JSON. It uses global CFDI taxes and avoids double-counting per-line taxes; amounts are handled as `big.Rat` strings. It reads no data and does no SAT validation.
  - `/api/v1/facturas` (`api.go`, `request.go`): the API Muse uses to upload invoices it finds in Gmail. It accepts a POST as multipart (`xml`, `pdf`) or as JSON (`xml_base64`, `pdf_base64`), and a GET with `?uuid=`.
    - Token `mc_<userId>_<secret>` in `Authorization: Bearer` or `X-Api-Key`. Only the sha256 of the secret is stored, in the account prefs (`apiToken.hash`).
    - Responses: 201 `created`, 200 `duplicate`/`exists`, 401, 413, 415, 422.
    - It saves the row and files with the owner's permissions, using the dynamic key's scopes (`users.read`, `rows.*`, `files.*`).
    - Appwrite lowercases the `content-type` value, so the multipart boundary is taken from the body.
  - Vercel rewrites `/api/v1/facturas` to the function domain `miconta-facturas.sfo.appwrite.run`. A WAF rule limits it to 60 requests/hour per IP.
- `gestionar-usuarios` (`functions/usuarios`): admin panel backend (`list`/`create` actions). Executable only by users with label `admin`; re-verifies the caller's session JWT and uses `users.read`/`users.write`. Public sign-up is meant to be blocked at the Appwrite level (see README); new users activate via a password recovery link.

`vercel.json` sets a strict CSP (`connect-src` only allows `*.cloud.appwrite.io`). Adding any external host, inline script/style or CDN requires updating it. Appwrite functions are deployed manually (not via Git), so changing `functions/*` also requires a redeploy (`infra/setup.mjs` or the Appwrite console).

The frontend shows admin UI when `user.labels` includes `admin`, but the real check is the function's execute permission.

### Domain conventions

- Credit notes (CFDI type `E`) subtract from purchase/sales totals; totals are always computed per currency.
- "IVA acumulado" (`netVAT` in `model.ts`) = sales VAT − VAT withheld by customers − purchase VAT + VAT the user withheld from suppliers, by issue month and currency; ISR withheld shown separately. Taxes in `Details` are `vat`, `vatWithheld`, `isr`.
- For manually captured (PDF-only) invoices, an empty tax amount means "pending" while `0` means "no tax" — preserve this distinction (`vat`/`isr` are optional strings).
- SAT receipt parsing (`parseReceipt.ts`) must leave a field undefined rather than guess when values are ambiguous.
- The VAT close ("Cierre de IVA", `src/cierre.ts` pure + `src/Cierre.tsx`) is cash-flow: invoices count in the month of `paidDate(e)` (`Details.paidOn`, or `issued` for PUE/legacy), converted to MXN with `exchangeRate`; `noAcreditable` purchases are excluded. `paymentDefaults` (PUE → `cobrada` + `paidOn = issued`, PPD → `abierta`) must match the Go API rule in `functions/cfdi/api.go`. The carried saldo a favor comes from what was declared: acuse `favor` column (`declaredCarry`), else `saldoInicial` in prefs, else a provisional computed value.
- ISR RESICO (`isrClose`, `resicoRate` in `cierre.ts`): base = sales paid in the month, `total − vat + vatWithheld + isr` in MXN, rate on the whole monthly base, minus ISR withheld; amounts to capture are rounded to pesos (`roundPesos`). A month with an acuse is frozen to the declared values (`declaredPayment`: acuse `vat`, `isr`, `amount`; ISR derived as amount − vat when missing).
- Libro anual (`src/anual.ts` pure + `src/Anual.tsx`): months before `fechaAlta` (prefs) are shown but excluded from totals, rate, simulator and warnings. ISR paid counts only from the month's latest acuse with `paid` + `paidOn` + `folio` (status `Pagada`); the Total row and the simulator never add unpaid ISR. PF/PM split by receiver RFC length (12 = PM, 13 = PF). Excel/ZIP rows are built in `src/exportar.ts` (pure, tested); `src/descargas.ts` lazy-loads `xlsx`/`jszip` with `import()`.
- Modules imported by `tests/*.mjs` import runtime values with the `.ts` extension (`allowImportingTsExtensions`).
