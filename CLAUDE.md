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
- `src/App.tsx` — app shell, auth flow, month navigation, views; delegates to `ImportDialog`, `Analytics`, `Taxes`, `Receipts` (SAT monthly acknowledgements), `Finanzas`, `AdminPanel`, `Access` (activation/recovery links).

### Apariencia y rediseño

- `src/style.css` se basa en tokens CSS con `light-dark()` (`--bg`, `--surface`, `--ink`, `--brand`, `--good`/`--warn`/`--bad` y sus `-soft`, `--s1` ventas azul, `--s2` compras naranja, `--s3`). Ventas siempre `--s1` y compras `--s2`; ningún estado se comunica solo con color (los chips llevan texto, mínimo 12 px). Cuidado con `.brand`: es el logo del menú y `.chip.brand` es un chip; la regla del logo es `.brand:not(.chip)`.
- Tema: `src/theme.ts` (puro, probado) y `public/tema.js` (script clásico cargado primero en `index.html`, compatible con la CSP) están **duplicados a propósito**; cambia ambos juntos. Preferencia en `localStorage['miconta-tema']` (`sistema|claro|oscuro`), aplicada como `data-theme` en `<html>`. UI en `src/Tema.tsx`; `src/Logo.tsx` y `public/favicon.svg` son el logo.
- `src/Shell.tsx`: `Sidebar`, `TabBar` (< 900 px), `Segmented`, `TopBar`, `CuentaCard`, `AuthFondo` (fondo animado solo con CSS, respeta `prefers-reduced-motion`; la pastilla "A pagar al SAT" se oculta en alturas < 700 px).
- Inicio: `src/Inicio.tsx` (UI) con lógica pura probada en `src/inicio.ts` (`dueMonth`, `dueLabel`, `daysLeft`, `setupSteps`, `monthSeries`, `platformSplit`, `recent`) y `src/saldo.ts` (lógica de `SaldoCard`, extraída de `Cierre.tsx`). Las facturas con impuestos pendientes o sin tipo de cambio se excluyen y se cuentan.
- Gráficas con Recharts solo en `src/Graficas.tsx`, cargado con `React.lazy` (chunk propio). Toda gráfica lleva leyenda y tooltip.
- Navegación: Finanzas está en la barra lateral y reemplaza a Cobros en la barra inferior (`TabBar`); "Por cobrar" sigue en el `Segmented` del Libro mensual y en Inicio. En la `TabBar`, las `listViews` (Ventas, Compras, Por cobrar) marcan "Mensual" como activa.
- Arnés visual `tests/visual/capturas.mjs` + `datos.mjs` (ver README, "Capturas de revisión visual"): corre contra `dist/` con la CSP de `vercel.json`. Úsalo tras cambios de CSS o de UI. El mock de `PATCH /account/prefs` guarda en memoria por página. Tras tocar un cálculo fiscal o los gastos extranjeros corre `node tests/visual/capturas.mjs --comprobar` (cifras fiscales visibles idénticas con y sin `SIN_EXTRANJERO=1`); los datos falsos no llevan nada del dueño real. `@number-flow/react` se probó y se descartó: aplica estilos en línea que `style-src 'self'` bloquea.

### Data model (database `miconta`)

- Table `facturas`: only `month`, `issued`, `direction` (`compra`/`venta`), `payment` (`abierta`/`cobrada`/`na`) are real columns (indexed/queryable). Everything else — parties, lines, taxes, platform, category, attachments — is a JSON blob in the `payload` mediumtext column (`Details` type). Adding a field to an invoice usually means changing `Details`/`Fiscal` in `model.ts`, not the schema.
- Table `acuses`: SAT monthly declaration PDFs with extracted VAT, amount, capture line, due date and `paid` flag, plus `paidOn` (bank payment date) and `folio` (bank operation folio), written only by `setReceiptPayment`.
- Bucket `comprobantes`: original XML/PDF files.
- Privacy relies on Appwrite row/file security: tables and bucket only grant `create("users")` (the `movimientos` table grants nothing: only the Go function creates its rows, with its key); each created row/file gets read/update/delete for `Role.user(<owner>)`. Keep passing these permissions on every create in `api.ts`. Schema changes go in `infra/resources.json` (and `setup.mjs` if new resource types).

### Appwrite functions (Go, `functions/*/main.go`, package `handler`)

- `leer-cfdi` (`functions/cfdi`), one function with two routes, because the Appwrite Free plan allows only 2 functions. `execute: ["any"]`.
  - Any path other than `/api/v1/facturas` (`main.go`): receives raw CFDI 3.3/4.0 XML (≤ 1 MB, types `I`/`E`/`P`) from the browser and returns the `Fiscal` JSON (`formaPago`; for `P`, `payments` with each `FechaPago` and its related UUIDs, uppercase, and `partial`). It uses global CFDI taxes and avoids double-counting per-line taxes; amounts are handled as `big.Rat` strings. It reads no data and does no SAT validation.
  - `/api/v1/facturas` (`api.go`, `request.go`): the API Muse uses to upload invoices it finds in Gmail. It accepts a POST as multipart (`xml`, `pdf`) or as JSON (`xml_base64`, `pdf_base64`), and a GET with `?uuid=`.
    - Token `mc_<userId>_<secret>` in `Authorization: Bearer` or `X-Api-Key`. Only the sha256 of the secret is stored, in the account prefs (`apiToken.hash`).
    - Responses: 201 `created`, 200 `duplicate`/`exists`, 200 `applied` (complement `P`: `applied`/`missing`/`partial` lists, no row created), 401, 413, 415, 422 (also a `P` whose related invoices are all missing: "Primero carga la factura …").
    - An existing UUID (or matching manual capture) without a `PDF` attachment gets the request's PDF: 200 `pdf_added`; otherwise 200 `duplicate`, unchanged.
    - `PATCH ?uuid=` with JSON `estatus` `cancelada` (optional `fecha`; without it an existing cancellation date is kept, else today in UTC−6) or `vigente` sets/removes `Details.cancelada`: 200 `cancelled`/`restored`/`unchanged`, 404 `not_found`, 422.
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
- Payment complement (CFDI type `P`) rule, mirrored in Go (`applyPayment` in `functions/cfdi/api.go`) and TS (`src/complemento.ts` pure + `applyComplement` in `src/api.ts`); change both and their tests together. UUIDs are uppercase; the row is `rowID`/`invoiceRowId` = sha256(`userId|UUID`)[:36]. Each related invoice that exists gets `payment = 'cobrada'`, `paidOn = FechaPago[:10]` (latest date wins) and the XML attached once as `complemento-<first 8 of the complement UUID, lowercase>.xml`. Partial = `ImpSaldoInsoluto` > 0 or `NumParcialidad` > 1: only warned, never marked paid. A complement never creates a row nor counts in any total. The browser shows changed payment dates (`ComplementPlan.changed`, also in the ZIP summary); Muse overwrites silently. Re-reading an invoice's XML must use `invoiceXml` (skips `complemento-*` attachments).
- Cancelled invoices (`Details.cancelada = { fecha }`, `isCancelled`) stay listed but are excluded from every calculation: `totals`, `monthlyTaxes`/`netVAT`, `monthClose`, `isrClose`, `annualMonths`, "Por cobrar", Analytics; Excel shows them as `Cancelada` with 0 amounts. Put the guard at the top of each loop.
- `cashWarning` (`model.ts`): purchases of type `I` only, `formaPago === '01'`, total in MXN > 2,000.00; warning only. Older rows lack `formaPago`: `recoverTaxes`/`recoverPayment` copy it from the XML (`recoveredPayment`/`rereadPayment` in `cierre.ts`), the cierre loader re-reads purchases without it, and the detail has "Leer forma de pago del XML".
- SAT bulk ZIP (`src/masivo.ts` pure with injected `ZipSteps`, I/O in `importSatZip` in `api.ts`): max 2,000 XML, read 3 at a time via `leer-cfdi`, classified by the RFC in prefs (foreign skipped), new rows saved like Muse ("Por revisar", `paymentDefaults`, `general` for `XAXX010101000` sales); complements after invoices, metadata `.txt` (`~`, header `Uuid`/`Estatus`/`FechaCancelacion`, case-insensitive; else "No reconozco este archivo de metadatos") last.
- Gastos del extranjero (`Details.extranjero = true`, `isForeign` en `model.ts`): compras sin CFDI mexicano con la forma de `foreignDetails` (`src/extranjero.ts`): `uuid ''`, `issuer.rfc ''`, PUE, `vat`/`vatWithheld`/`isr` `'0'`, `noAcreditable`, `payment 'cobrada'`, `paidOn = issued`. La marca solo se pone al capturar y nunca se cambia después. Cuentan en el flujo y en la utilidad por línea, pero en ningún cálculo fiscal: pon la guardia `isForeign` al inicio de cada bucle, junto a la de `isCancelled` (`totals`, `monthlyTaxes`/`netVAT`, `monthClose`, `carryChain`, `isrClose`, `annualMonths`, "Por cobrar", `cashWarning`, `rereadPayment`, Analytics, `monthSeries`/`platformSplit`, `exportar.ts`). `foreignTotals`/`foreignNote` los muestran aparte bajo Compras; el Excel los muestra como `Extranjero` con montos en 0 y el ZIP pone sus archivos en `04_Gastos_extranjero`. Sin XML: `recoverTaxes`/`recoverPayment` los rechazan; `missingTaxes` nunca los marca pendientes. Siempre pagados: `paymentPatch` (y por tanto `setPaid`) rechaza reabrirlos y el detalle no ofrece "Volver a marcar por pagar" (la fecha sí se edita). El detalle usa `documentLabel`/`paymentMethodLabel` ("Gasto del extranjero", sin PUE).
- Línea de negocio: `Details.linea` (sin la clave = "Sin línea", `lineaLabel`; nunca se guarda vacía) y la lista `prefs.lineas` (`readSettings`, `lineasError`; sin valores por defecto en el código). Una línea borrada de Configuración se conserva en las facturas y en las opciones (como `platformOptions`). El filtro del Libro mensual solo reduce la lista. "Sin línea" es un nombre reservado (`esSinLinea`, sin distinguir mayúsculas, espacios ni acentos): `lineasError` lo rechaza y `readSettings` lo descarta. `NameList` (`Settings.tsx`) agrega el texto pendiente de la caja al pulsar Guardar.
- Flujo libre y utilidad por línea (`src/flujo.ts` puro + `src/useFlujo.ts`): criterio de caja (mes de `paidDate(e).date`; abiertas no cuentan); `useFlujo` carga **todas** las facturas (`listSince('0000-01', '9999-12')`) para que cuente un anticipo emitido después del mes en que se cobró; el cargador fiscal del cierre (`Cierre.tsx`) no cambia. `flujoTono` da "Sin movimientos" si no hubo cobros, pagos, extranjeros ni SAT; montos en millonésimas `bigint` como `cierre.ts`. `flujoLibre`/`flujoAcumulado`/`flujoSerie` usan `total` (con IVA): cobrado − proveedores − extranjeros − SAT; el SAT son los acuses con `satPagado` (`paid` + `paidOn` + `folio`, complementarias incluidas) por el mes de `paidOn`. `porLinea` usa `saleBase` (sin IVA) y, para extranjeros, `total` en MXN; el SAT no se reparte. Sin tipo de cambio → fuera y contado en `excluded`; impuestos pendientes → fuera de la utilidad y contados en `pending`; canceladas fuera; notas de crédito restan.
- Finanzas (`src/finanzas.ts` puro + `src/Finanzas.tsx`): vive en `prefs.finanzas = { cuentas: [{ id, nombre, institucion, tipo: 'cuenta'|'apartado', madre?, impuestos?, saldos: [{ mes, fecha, monto }] }] }`, solo MXN. `readFinanzas` es tolerante (descarta lo malo, nunca truena; recorta a 60 un nombre o institución larga y conserva saldos de meses futuros, que la vista no usa antes de su mes). Los montos tecleados pasan por `normalizarMonto` (quita `$`, comas de miles y espacios) y `saldoCuentaError` nombra la cuenta. Un saldo por cuenta por mes, sin meses futuros (`conSaldos`); el saldo se arrastra y una cuenta cuenta desde su primer saldo; cada cambio se guarda con `saveFinanzas(cambio)` (`api.ts`), que aplica la función a lo guardado (`prefsConFinanzas`) y no a la copia en memoria, para que una pestaña vieja no borre otra sesión (editar una cuenta ya borrada lanza `CuentaBorrada` en `editarCuenta`; la vista recarga las preferencias y lo avisa; editar sin cambiar el nombre se permite aunque haya repetidos guardados); la cuenta madre solo agrupa en pantalla y su saldo no incluye sus apartados. El apartado para impuestos se compara (`alcance`) con el mismo próximo pago que Inicio (`useProximoPago`: `saldoSummary(...).total` de `dueMonth(hoy)`); `comparacionMotivo` (`saldo.ts`, con `RESICO_MISSING`, también usado por el cierre) evita comparar sin acuse si no hay régimen 626 o ISR calculado, y `esProvisional` usa el mismo criterio que Inicio. Sin cuentas marcadas no se compara.
- Modules imported by `tests/*.mjs` import runtime values with the `.ts` extension (`allowImportingTsExtensions`).
- Paso 5 (movimientos y consejero; guía del dueño en `docs/paso5-puesta-en-marcha.md`):
  - Tabla `movimientos` (`infra/resources.json`) y ruta Go `/api/v1/movimientos` (`functions/cfdi/movimientos.go`, token propio `prefs.notifToken`; Muse solo con `message_type` email): Message487 reintenta el mismo `event_id`, que da una sola fila y siempre el mismo ACK. Vercel la reenvía igual que `/api/v1/facturas`.
  - `src/movimientos.ts` (puro, probado) convierte avisos en movimientos `gasto|ingreso|traspaso|impuestos|ignorado|revisar`, con categorías, reglas (`prefs.movimientos.reglas`) y correcciones. Cada lector marca `medio` (`tarjeta` = compra con tarjeta; `cuenta` = transferencia, depósito o pago desde la cuenta) y `clase` (`compra|transferencia|pago|pagoTarjeta`); el payload siempre trae `texto` (`''` si Android lo ocultó). `emparejarTraspasos`: primero los traspasos (solo transferencias de cuenta o el cargo que paga una tarjeta, nunca una compra con tarjeta ni un pago de servicio; sin corregir y cada uno una vez), después cada acuse pagado marca a lo más un egreso como `impuestos` (prefiere el cargo a la cuenta). El cargo a la cuenta BBVA y "Recibimos tu pago" de Nu son `traspaso` (pago de tarjeta). Dos compras idénticas con `event_id` distintos siguen siendo dos gastos. Monto raro (`$ 1 234,56`) o aviso oculto por Android → `revisar`; sin monto → `ignorado`.
  - `src/tarjetas.ts` (cortes, límites, `proximosPagos`; `aPagarEstimado` suma solo gastos con `medio` `tarjeta` y resta los pagos a la tarjeta de ese banco hechos después del corte y hasta hoy, mínimo 0; `bancoTarjeta` acepta Nu/Nubank, BBVA/Bancomer, Mercado Pago/MercadoPago, Banamex/Citibanamex) y `src/sobres.ts` (`sobresDelMes`, reutilizado por el panorama del consejero).
  - `server/` (TS puro de servidor: `appwrite.ts`, `panorama.ts`, `consejero.ts`, `telegram.ts`, `alertas.ts`, `mcp.ts`) y `api-src/` (funciones de Vercel: `mcp.ts`, `consejero/telegram.ts`, `consejero/diario.ts`). Vercel no resuelve los imports `.ts`: `scripts/empaquetar-api.mjs` (esbuild, parte de `npm run build`) genera `api/**/*.js`, que **se versionan**; tras tocar `api-src/`, `server/` o lo que importan, corre `npm run build` y sube `api/`. Los tests importan `api-src/`. `tsconfig` revisa `server/` y `api-src/`.
  - Consejero: `claude-opus-5-5`, lazo manual de herramientas de solo lectura (máx. 8 vueltas). Variables de Vercel en el documento del paso 5; sin ellas las rutas responden 401 o 500 `Falta configurar …`.
