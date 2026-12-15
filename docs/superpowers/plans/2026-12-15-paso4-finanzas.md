# Paso 4: gastos extranjeros, línea de negocio, flujo libre y finanzas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el dueño sepa si va bien financieramente: gastos extranjeros fuera de la base fiscal, línea de negocio por factura, flujo libre real y una vista Finanzas con cuentas y apartados.

**Architecture:** Todo en el frontend. Los gastos extranjeros son filas normales de `facturas` (`direction 'compra'`, `Details.extranjero = true`) que cada cálculo fiscal salta con `isForeign(e)` junto a `isCancelled(e)`. La línea es `Details.linea` + lista `lineas` en las preferencias. El flujo libre y la utilidad por línea son funciones puras en `src/flujo.ts`. Finanzas vive en `prefs.finanzas`, con lógica pura en `src/finanzas.ts`. Sin cambios en `functions/`, `infra/` ni el esquema.

**Tech Stack:** React 19 + TS + Vite 7, Appwrite web SDK, Recharts (solo en `src/Graficas.tsx`, lazy), lucide-react, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-paso4-finanzas-design.md` (la sección "Respuestas a la revisión del constructor" manda sobre el resto; en particular el punto 6 anula la frase "Se puede quitar la marca desde el detalle" de la sección 1).

## Global Constraints

- Todo texto visible, error, comentario de commit y documentación en español. Mensajes de commit en español.
- **Ninguna cifra fiscal puede moverse**: con un gasto extranjero agregado, Compras/Ventas del mes (`totals`), IVA acumulado (`netVAT`/`monthlyTaxes`), cierre de IVA (`monthClose`/`carryChain`), ISR (`isrClose`), libro anual (`annualMonths`), Excel fiscal y resumen deben dar exactamente lo mismo que sin él.
- Guardia de extranjero **al inicio de cada bucle**, junto a la de `isCancelled`.
- Montos internos en millonésimas `bigint` como en `cierre.ts` (`units`, `rate`, `toMXN`, `saleBase`); texto con `money(value, 'MXN')`.
- Criterio de caja: mes de `paidDate(e).date`; abiertas no cuentan.
- Cobros/proveedores/extranjeros del flujo usan `total` (con IVA); utilidad por línea usa `saleBase(e)` (sin IVA) y, para extranjeros, `total` en MXN.
- Sin tipo de cambio → fuera y contado en `excluded`; impuestos pendientes → fuera de la utilidad y contados en `pending`.
- No hardcodear RFC, nombres de proyectos ni datos personales: las líneas vienen de Configuración, sin valores por defecto.
- Tokens: ventas `--s1`, compras `--s2`; ningún estado solo con color (chips con texto, ≥ 12 px); toda gráfica con leyenda y tooltip; Recharts solo en `src/Graficas.tsx` cargado con `React.lazy`.
- CSP de `vercel.json` intacta: sin estilos ni scripts en línea, sin hosts nuevos.
- Cada `create` en `api.ts` conserva los permisos `Role.user(owner)`.
- Módulos importados por `tests/*.mjs` son TS puro, importan valores con extensión `.ts`, sin imports de Vite.
- Textos fijos del spec (copiar tal cual):
  - Casilla: «Gasto del extranjero (sin factura mexicana)»; ayuda: «Servicios como servidores, dominios o APIs que te cobran desde otro país. Cuentan para tu flujo de dinero, pero no para tus impuestos.»
  - Ayuda de moneda: «Captura lo que te cobró tu banco en pesos»
  - Chip: «Extranjero»; sin línea: «Sin línea»
  - Sección: «Líneas de negocio»; ayuda: «Los proyectos o áreas de tu negocio, por ejemplo TornoFit SaaS o Infraestructura Cloud. Te sirven para ver cuánto deja cada uno.»
  - Tarjetas: «Flujo libre real», «Por línea de negocio»; chips «Positivo»/«Negativo»
  - Finanzas: «Escribe el saldo que ves en la app de tu banco. miconta no se conecta a tus bancos ni te pide tus claves.»; junto al saldo de una cuenta con apartados: «Escribe el saldo disponible, sin contar tus cajitas o apartados; esos van aparte.»; «Te alcanza» / «Te faltan $X»; marca «Apartado para impuestos»; botón «Actualizar saldos».
- Verificación final: `npm test`, `npm run build`, `(cd functions/cfdi && go test ./...)`, arnés visual sin errores ni violaciones de CSP.

## Review Focus

1. **Gasto extranjero en USD sin tipo de cambio** (datos viejos o editados): no debe tronar nada; el flujo lo cuenta en `excluded` y ninguna cifra fiscal lo toma. Prueba en Task 4 (`flujoLibre` con USD sin `exchangeRate`) y en Task 1 (`totals` lo ignora aunque no tenga tipo de cambio).
2. **Preferencias corruptas o de otra versión** (`finanzas` con tipos equivocados, saldos con mes inválido, montos con letras, cuentas duplicadas por id): `readFinanzas` descarta lo malo y nunca truena. Prueba en Task 6.
3. **Nota de crédito (E) en una línea y en el flujo**: resta en cobrado/proveedores y en la utilidad de su línea. Prueba en Task 4.
4. **Mes futuro o cuenta creada después del mes** en Finanzas: no se aceptan saldos de meses futuros; una cuenta no suma antes de su primer saldo. Prueba en Task 6.
5. **Venta o compra con línea borrada de Configuración**: se conserva en la factura, aparece en el selector (`platformOptions`) y en la tarjeta por línea. Prueba en Task 3 (`readSettings` conserva lista) y Task 4 (`porLinea` agrupa por el texto guardado).

---

### Task 1: Gastos extranjeros — modelo y exclusión fiscal

**Files:**
- Modify: `src/model.ts`, `src/cierre.ts`, `src/anual.ts`, `src/exportar.ts`, `src/inicio.ts`, `src/Analytics.tsx`, `src/App.tsx` (lista "Por cobrar"), `src/api.ts` (`recoverTaxes`, `recoverPayment` rechazan extranjeros), `src/Cierre.tsx` (relector salta extranjeros si no lo cubre `rereadPayment`)
- Create: `src/extranjero.ts`
- Test: `tests/model.test.mjs`, `tests/cierre.test.mjs`, `tests/anual.test.mjs`, `tests/exportar.test.mjs`, `tests/inicio.test.mjs`, nuevo `tests/extranjero.test.mjs`

**Interfaces:**
- Produces:
  - `Details.extranjero?: true` (en `model.ts`).
  - `isForeign(e: Entry): boolean` en `model.ts` — `e.direction === 'compra' && e.details.extranjero === true`.
  - `foreignTotals(rows: Entry[]): string[]` en `model.ts` — como `totals` pero solo de extranjeros no cancelados (por moneda, formateado con `money`).
  - `foreignDetails(input: ForeignInput): Details` en `src/extranjero.ts`, con `ForeignInput = { proveedor: string; concepto: string; fecha: string; total: string; currency: string; exchangeRate?: string; platform: string; category: string; linea?: string }`. Devuelve la fila de la decisión 7: `cfdiType 'I'`, `paymentMethod 'PUE'`, `uuid ''`, `issuer { name: proveedor.trim(), rfc: '' }`, `receiver { name: '', rfc: '' }`, `vat/vatWithheld/isr '0'`, `noAcreditable: true`, `extranjero: true`, `paidOn: fecha`, `issued: fecha`, `lines: [{ description: concepto.trim(), code: '', quantity: '1' }]`, `general: false`, `attachments: []`, `exchangeRate` solo si `currency !== 'MXN'`; `linea` solo si no está vacía.
  - `foreignError(input: ForeignInput): string | null` en `src/extranjero.ts` — razón en español o null: proveedor vacío/ > 120, concepto vacío, fecha inválida (`readDate`), total que no cumple `/^\d{1,18}(\.\d{1,6})?$/` o es 0, moneda que no es `/^[A-Z]{3}$/`, moneda ≠ MXN sin `exchangeRateValid(exchangeRate)` → «Escribe el tipo de cambio que te aplicó tu banco.».
  - El pago de un extranjero es siempre `'cobrada'` (lo usa la Task 2 al guardar).

- [ ] **Step 1: Pruebas que fallan.** Un fixture `extranjero(total, opts)` por archivo de prueba (compra `I` MXN con `extranjero: true`, impuestos `'0'`, `noAcreditable`, `cobrada`, `paidOn = issued`). Afirmaciones (cada una compara "con" vs "sin" el extranjero en el mismo conjunto de filas):
  - `totals(filas + [ext])` deep-equal `totals(filas)`; también con un extranjero USD sin `exchangeRate`.
  - `monthlyTaxes` y `netVAT` iguales con y sin extranjero.
  - `cashWarning(ext con formaPago '01', total '5000')` === `false`.
  - `monthClose(...)`: totales iguales y el extranjero no aparece en ninguna lista (`included`, `pending`, `noAcreditable`, `missingRate`, …).
  - `carryChain(...)` mismos `steps`.
  - `isrClose(...)` igual (aunque sea compra, protege el bucle).
  - `rereadPayment(ext)` === `false`.
  - `annualMonths(...)` igual.
  - `resumenRows` igual; `gastosRows` lista el extranjero con estado `'Extranjero'` y montos fiscales en 0, igual que una cancelada; `zipPlan` pone sus archivos en `<mes>/03_Gastos_extranjero/` (no en `02_Recibidas_XML_PDF`).
  - `monthSeries` y `platformSplit` iguales con y sin extranjero.
  - `isForeign`: venta con `extranjero: true` → false; compra sin marca → false.
  - `foreignTotals([ext 100 MXN, ext cancelado 50 MXN, compra normal])` → `['$100.00 MXN']`.
  - `foreignDetails` produce exactamente la forma de arriba; `foreignError` devuelve el mensaje del tipo de cambio para `{currency: 'USD'}` sin tasa, `null` para MXN válido, y mensaje para total `'0'`.
- [ ] **Step 2:** `npm test` → FAIL (funciones/guardias inexistentes).
- [ ] **Step 3: Implementar** `isForeign`, `foreignTotals`, guardias en cada bucle listado (al inicio, junto a `isCancelled`), `src/extranjero.ts`, y en `Analytics.tsx` y la lista `outstanding` de `App.tsx`. `recoverTaxes`/`recoverPayment` lanzan `'Este gasto del extranjero no tiene XML.'` si `isForeign`.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: Commit** «Gastos extranjeros fuera de toda la base fiscal».

### Task 2: Gastos extranjeros — captura, chip y detalle

**Files:**
- Modify: `src/ImportDialog.tsx`, `src/App.tsx` (lista y `Detail`), `src/style.css` si hace falta un chip nuevo

**Interfaces:**
- Consumes: `isForeign`, `foreignTotals`, `foreignDetails`, `foreignError` (Task 1); `saveInvoice(userId, 'compra', 'cobrada', details, null, pdf)`.

- [ ] **Step 1: Captura.** En captura manual (sin XML) de una **compra**, casilla «Gasto del extranjero (sin factura mexicana)» con la ayuda fija (mismo patrón de ayuda que el resto del diálogo). Marcada: oculta RFC, método de pago, IVA/IVA retenido/ISR y «venta general»; muestra proveedor, concepto, fecha de cobro, total, moneda (por defecto MXN, ayuda «Captura lo que te cobró tu banco en pesos»), tipo de cambio (visible y obligatorio si moneda ≠ MXN), plataforma/categoría como hoy, y PDF obligatorio (si falta: «Sube el comprobante en PDF.»). Valida con `foreignError`, construye con `foreignDetails` y guarda con pago `'cobrada'`. Al cargar un XML o cambiar a venta, la casilla se desmarca y se oculta.
- [ ] **Step 2: Lista y detalle.** Chip «Extranjero» (texto) en la fila de la lista y en el encabezado del detalle. En el detalle de un extranjero: «IVA para el cierre» muestra «Fuera de impuestos (gasto del extranjero)»; se ocultan la casilla de no acreditable, «Leer forma de pago del XML», recuperar impuestos y la casilla de cancelada (no hay CFDI que cancelar). No hay control para quitar o poner la marca (decisión 6). Borrar sigue disponible.
- [ ] **Step 3: Tarjeta Compras del Libro mensual.** Si `foreignTotals(compras)` no está vacío, una línea pequeña bajo el total: «Gastos del extranjero: $X (fuera de impuestos)».
- [ ] **Step 4:** `npm run build` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit** «Captura de gastos del extranjero».

### Task 3: Línea de negocio

**Files:**
- Modify: `src/model.ts` (`Details.linea?: string`), `src/settings.ts`, `src/Settings.tsx`, `src/api.ts` (`Labels`), `src/ImportDialog.tsx`, `src/App.tsx` (detalle, filtro, búsqueda)
- Test: `tests/settings.test.mjs`

**Interfaces:**
- Produces:
  - `Settings.lineas: string[]` (default `[]`), leído con validación por `lineasError`; si la lista guardada es inválida se usa `[]`.
  - `lineasError(list: string[]): string | null` en `settings.ts` — cada elemento con trim de 1 a 60 caracteres, sin repetidos (comparación con `toLowerCase()`, como `platformError`), lista vacía válida.
  - `Labels = { platform: string; category: string; general: boolean; linea: string }`; `updateLabels` guarda `linea` y la **borra** de `Details` si llega `''`.
  - `lineaLabel(e: Entry): string` en `model.ts` → `e.details.linea || 'Sin línea'`.

- [ ] **Step 1: Pruebas.** `readSettings({})`.lineas deep-equal `[]`; `readSettings({lineas: ['A','B']})` → `['A','B']`; `readSettings({lineas: ['A','a']})` → `[]`; `readSettings({lineas: 'x'})` → `[]`; `lineasError(['x'.repeat(61)])` no es null; `lineasError([' '])` no es null; `lineasError([])` === null; `lineaLabel` con y sin línea.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementar** settings + sección «Líneas de negocio» en Configuración (mismo patrón que el editor de plataformas, con la ayuda fija) + selector opcional «Línea de negocio» (opción vacía «Sin línea», opciones `platformOptions(settings.lineas, actual)`) en la captura (ventas, compras y extranjeros) y en el editor de etiquetas del detalle; el detalle muestra la línea en su `dl`. Si no hay líneas configuradas, el selector muestra un enlace/nota «Agrega tus líneas en Configuración». `ImportDialog` recibe `lineas: string[]` por props.
- [ ] **Step 4: Filtro.** En las vistas de lista del Libro mensual, un `<select aria-label="Filtrar por línea">` junto al buscador: «Todas las líneas», «Sin línea» y cada línea presente en las filas del mes o en Configuración. Solo filtra la lista (decisión 9); se reinicia al cambiar de vista. La búsqueda de texto también encuentra por línea.
- [ ] **Step 5:** `npm test`, `npm run build` → PASS.
- [ ] **Step 6: Commit** «Línea de negocio en facturas, configuración y filtro».

### Task 4: Flujo libre y utilidad por línea (lógica pura)

**Files:**
- Create: `src/flujo.ts`, `tests/flujo.test.mjs`

**Interfaces:**
- Consumes: `paidDate`, `rate`, `toMXN`, `saleBase` (`cierre.ts`), `isCancelled`, `isForeign`, `lineaLabel` (`model.ts`), tipo `Receipt` (`import type` de `api.ts`).
- Produces:
  - `type Flujo = { cobrado: bigint; proveedores: bigint; extranjeros: bigint; sat: bigint; libre: bigint; excluded: number }`
  - `flujoLibre(rows: Entry[], receipts: Receipt[], month: string): Flujo`
  - `flujoAcumulado(rows: Entry[], receipts: Receipt[], month: string): Flujo` — suma de enero del año de `month` a `month`.
  - `flujoSerie(rows: Entry[], receipts: Receipt[], months: string[]): { month: string; libre: bigint }[]`
  - `type Linea = { linea: string; ingresos: bigint; gastos: bigint; utilidad: bigint }`
  - `porLinea(rows: Entry[], month: string): { lineas: Linea[]; excluded: number; pending: number }` — ordenadas por utilidad desc, luego nombre (`localeCompare 'es'`); «Sin línea» incluida solo si tiene movimientos.
  - `satPagado(r: Receipt): boolean` — `r.paid && !!r.paidOn && !!r.folio`.

- [ ] **Step 1: Pruebas que fallan** (`tests/flujo.test.mjs`, montos en millonésimas):
  - venta 1160 MXN PUE emitida y pagada en 2026-06 → `cobrado` = 1160·10⁶; venta PPD abierta → no cuenta; venta PPD con `paidOn` 2026-07 → cuenta en 07, no en 06.
  - nota de crédito venta 116 en 06 → `cobrado` = 1044·10⁶.
  - compra nacional 580 y extranjera 200 USD con tipo de cambio 17.5 → `proveedores` 580·10⁶, `extranjeros` 3500·10⁶.
  - extranjera USD sin tipo de cambio → no suma y `excluded` = 1.
  - cancelada → no suma, no cuenta en `excluded`.
  - acuses: `{paid, paidOn '2026-06-17', folio 'X', amount '1000'}` cuenta en 06; mismo sin folio → no; complementaria del mismo mes con folio → también suma; `paidOn` en 07 → cuenta en 07.
  - `libre` = cobrado − proveedores − extranjeros − sat.
  - `flujoAcumulado(…, '2026-03')` = suma de 01, 02, 03; no incluye diciembre del año anterior.
  - `flujoSerie` devuelve un punto por mes pedido en orden.
  - `porLinea`: venta 1160 (vat 160) línea A, compra 580 (vat 80) línea A, extranjero 100 MXN línea B, venta sin línea 116 (vat 16) → A: ingresos 1000, gastos 500, utilidad 500; B: gastos 100, utilidad −100; «Sin línea»: ingresos 100. Venta con `vat ''` → fuera y `pending` = 1. Nota de crédito de A resta en ingresos de A. Línea que ya no está en Configuración se agrupa igual por su texto.
- [ ] **Step 2:** `node --test tests/flujo.test.mjs` → FAIL.
- [ ] **Step 3: Implementar** `src/flujo.ts`. Ventas al `cobrado`, compras no extranjeras a `proveedores`, extranjeras a `extranjeros`; signo −1 para `cfdiType 'E'`; `toMXN(total, rate)`; guardia `isCancelled` al inicio. Utilidad: ventas `saleBase`, compras nacionales `saleBase`, extranjeros `toMXN(total)`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** «Flujo libre real y utilidad por línea (lógica)».

### Task 5: Tarjetas de flujo libre y por línea

**Files:**
- Create: `src/useFlujo.ts` (carga), modify `src/Inicio.tsx`, `src/App.tsx` (Libro mensual), `src/Graficas.tsx`, `src/style.css`

**Interfaces:**
- Consumes: Task 4.
- Produces:
  - `useFlujo(month: string, reload: number): { state: 'cargando' | 'listo' | 'error'; error: string; retry: () => void; rows: Entry[]; receipts: Receipt[] }` — carga `listSince('0000-01', month)` y `listReceiptsSince('0000-01', month)` (todos los acuses, no `latestByMonth`); ignora `sessionMissing`.
  - En `Graficas.tsx`: `export function FlujoMeses({ data }: { data: { mes: string; libre: number }[] })` (barras; positivo `--good`, negativo `--bad`, etiqueta con signo y tooltip con monto; leyenda «Flujo libre») y `export function Lineas({ data }: { data: { linea: string; ingresos: number; gastos: number }[] })` (barras agrupadas ingresos `--s1`, gastos `--s2`, leyenda y tooltip).

- [ ] **Step 1: Inicio.** Tarjeta «Flujo libre real»: monto del mes y acumulado del año, desglose en texto «Cobrado $X − Proveedores $Y − Extranjero $Z − SAT $W», chip «Positivo»/«Negativo» con texto (cero cuenta como «Positivo»), nota de excluidos con `leftOutNote` si `excluded > 0`, y `FlujoMeses` de los últimos 6 meses (`lastMonths(month, 6)`) con `React.lazy` + `Suspense` como las otras gráficas. Estados de carga y error con «Reintentar».
- [ ] **Step 2: Libro mensual.** Tarjeta «Por línea de negocio» junto a las gráficas del mes (vista "Libro mensual"): tabla por línea (ingresos, gastos, utilidad, con `money`) + `Lineas`, nota de excluidos/pendientes, y si no hay líneas configuradas ni filas con línea, un texto que lleva a Configuración. Usa el mismo `useFlujo`.
- [ ] **Step 3:** `npm run build` → PASS (Recharts sigue en su chunk: el `index-*.js` no debe contener "recharts").
- [ ] **Step 4: Commit** «Tarjetas de flujo libre y por línea de negocio».

### Task 6: Finanzas (lógica pura y almacenamiento)

**Files:**
- Create: `src/finanzas.ts`, `tests/finanzas.test.mjs`
- Modify: `src/settings.ts` (`Settings.finanzas`), `src/api.ts` (`saveSettings` ya fusiona prefs; nada más si basta)

**Interfaces:**
- Produces:
  - `type Saldo = { mes: string; fecha: string; monto: string }` (`mes` `YYYY-MM`, `fecha` `YYYY-MM-DD`, `monto` en pesos con hasta 2 decimales, puede ser 0, no negativo).
  - `type Cuenta = { id: string; nombre: string; institucion: string; tipo: 'cuenta' | 'apartado'; madre?: string; impuestos?: true; saldos: Saldo[] }`
  - `type Finanzas = { cuentas: Cuenta[] }`
  - `readFinanzas(value: unknown): Finanzas` — tolerante: descarta cuentas sin id/nombre válidos, ids repetidos (gana la primera), tipos raros, saldos inválidos; deja un saldo por mes (el de `fecha` mayor); ordena saldos por mes; `madre` que no existe o que es apartado se elimina; un apartado no puede ser madre.
  - `cuentaError(c: Omit<Cuenta, 'id' | 'saldos'>, otras: Cuenta[]): string | null` — nombre 1–60, institución 0–60, nombre no repetido (sin mayúsculas), `madre` solo para apartados y debe ser una `cuenta`.
  - `saldoError(monto: string): string | null` — `/^\d{1,15}(\.\d{1,2})?$/`.
  - `conSaldos(f: Finanzas, mes: string, fecha: string, montos: Record<string, string>, hoy: string): Finanzas` — lanza `Error('No puedes capturar saldos de meses futuros.')` si `mes > hoy.slice(0,7)`; reemplaza el saldo de ese mes de cada cuenta con monto (vacío = sin cambio).
  - `sinCuenta(f: Finanzas, id: string): Finanzas` — borra la cuenta y su historial; sus apartados quedan sin madre.
  - `saldoEn(c: Cuenta, mes: string): bigint | null` — último saldo con `mes ≤ mes` (arrastre), null antes del primero; millonésimas.
  - `resumen(f: Finanzas, mes: string): { total: bigint; apartados: bigint; impuestos: bigint; sinSaldo: number }`.
  - `evolucion(f: Finanzas, meses: string[]): { mes: string; total: bigint }[]`.
  - `alcance(impuestos: bigint, proximo: bigint | null): { tono: 'bien' | 'falta' | null; texto: string }` — `proximo` null → `{tono: null, texto: ''}`; `impuestos ≥ proximo` → «Te alcanza»; si no, «Te faltan $X» con `money(proximo − impuestos, 'MXN')` (p. ej. «Te faltan $100.00 MXN»).
  - `Settings.finanzas: Finanzas` (default `{ cuentas: [] }`), leído en `readSettings` con `readFinanzas(p.finanzas)`; guardado con `saveSettings({ finanzas })`.
- [ ] **Step 1: Pruebas que fallan**: lectura tolerante (null, string, cuentas con id repetido, saldo `'abc'`, mes `'2026-13'`, madre inexistente, dos saldos mismo mes → el de fecha mayor); `conSaldos` rechaza mes futuro y reemplaza el del mes; `saldoEn` arrastra y es null antes del primero; `resumen` separa apartados e impuestos (cuenta madre 1000 + apartado impuestos 500 → total 1500, apartados 500, impuestos 500); `evolucion` con hueco arrastra; `alcance(500, 400)` → «Te alcanza»; `alcance(300, 400)` → «Te faltan $100.00 MXN»; `sinCuenta` deja huérfanos sus apartados; `readSettings({})`.finanzas deep-equal `{cuentas: []}`; `cuentaError` con nombre repetido.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `npm test` PASS.
- [ ] **Step 5: Commit** «Finanzas: cuentas, apartados y saldos (lógica)».

### Task 7: Vista Finanzas y navegación

**Files:**
- Create: `src/Finanzas.tsx`
- Modify: `src/Shell.tsx` (vista `'Finanzas'`, icono `Wallet`), `src/App.tsx`, `src/Graficas.tsx` (`Evolucion`), `src/style.css`

**Interfaces:**
- Consumes: Task 6; `useCierre`, `saldoSummary`, `dueMonth`, `today` (como `PagoCard` en `Inicio.tsx`) para el próximo pago; `saveSettings`.
- Produces: `export function Evolucion({ data }: { data: { mes: string; total: number }[] })` en `Graficas.tsx` (área o línea, `--brand`, leyenda «Total» y tooltip).

- [ ] **Step 1: Navegación.** `views` gana `{ name: 'Finanzas', icon: Wallet }` después de «Libro anual». **Ruling:** en la barra inferior (< 900 px) «Finanzas» reemplaza a «Cobros»; «Por cobrar» sigue en el selector del Libro mensual y en la tarjeta de Inicio. Documentarlo en CLAUDE.md (Task 8).
- [ ] **Step 2: Vista.** Encabezado con la ayuda fija; resumen: total, en apartados, «Apartado para impuestos» vs próximo pago al SAT con `alcance` (chip con texto; etiqueta «provisional» si el mes del pago es el mes en curso; si `summary.total` es null, el motivo como en Inicio y sin comparación); `Evolucion` de los últimos 12 meses (`lastMonths`); lista de cuentas agrupando apartados bajo su madre (nombre, institución, último saldo y su fecha, chips «Apartado» y «Para impuestos»). Formulario agregar/editar cuenta (validado con `cuentaError`), borrar con `window.confirm` mencionando que se borra su historial. «Actualizar saldos»: diálogo (`Modal` de `ImportDialog.tsx` o el patrón de diálogo existente) con selector de mes (máximo el actual), fecha = hoy, un campo por cuenta con su último saldo como placeholder y, en cuentas que tienen apartados, la ayuda «Escribe el saldo disponible, sin contar tus cajitas o apartados; esos van aparte.»; guarda con `conSaldos` + `saveSettings`. Estado vacío: «Agrega tu primera cuenta». Nota fija: «Solo pesos mexicanos por ahora.»
- [ ] **Step 3:** `npm run build` PASS; `npm test` PASS.
- [ ] **Step 4: Commit** «Vista Finanzas».

### Task 8: Arnés visual, comprobación fiscal y documentación

**Files:**
- Modify: `tests/visual/datos.mjs`, `tests/visual/capturas.mjs`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: Datos.** `datos.mjs`: `prefs.lineas` con dos líneas genéricas (no del dueño: «Proyecto Demo», «Infraestructura»), filas con `linea`, un gasto extranjero (USD con tipo de cambio) y uno en MXN, un acuse pagado con folio, y `prefs.finanzas` con una cuenta, un apartado hijo y un apartado para impuestos con saldos en 3 meses. Variable `SIN_EXTRANJERO=1` que quita los extranjeros.
- [ ] **Step 2: Arnés.** Vista nueva `finanzas` (abre la vista y su diálogo «Actualizar saldos» en captura completa). El mock de `PATCH /account/prefs` guarda en memoria para que guardar funcione. Comando `node tests/visual/capturas.mjs --cifras` (o modo equivalente) que imprime en JSON las cifras fiscales visibles (Compras, Ventas, IVA acumulado, A pagar al SAT, totales del libro anual); el comprobador corre con y sin `SIN_EXTRANJERO` y deben ser idénticas.
- [ ] **Step 3: Documentación.** README (uso de gastos extranjeros, líneas, flujo libre, Finanzas) y CLAUDE.md (reglas: `isForeign` junto a `isCancelled`; `src/flujo.ts`; `src/finanzas.ts` y `prefs.finanzas`; Finanzas reemplaza a Cobros en la barra inferior).
- [ ] **Step 4:** arnés completo sin errores ni violaciones de CSP; cifras idénticas.
- [ ] **Step 5: Commit** «Arnés y documentación del Paso 4».
