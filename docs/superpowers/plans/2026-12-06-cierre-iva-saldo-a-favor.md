# Cierre de IVA con saldo a favor: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que miconta calcule el cierre mensual de IVA por flujo de efectivo, arrastre el saldo a favor según lo declarado y muestre las cifras a capturar en el SAT.

**Architecture:**
- El lector `leer-cfdi` devuelve el método de pago y el tipo de cambio.
- El payload de cada factura gana `paymentMethod`, `paidOn`, `exchangeRate` y `noAcreditable`.
- Un módulo puro `src/cierre.ts` calcula el cierre del mes y la cadena de saldos a partir de facturas, acuses y saldo inicial.
- La UI agrega la fecha de pago, la marca "No acreditable", el saldo inicial, el campo `favor` del acuse, un panel "Cierre de IVA" y una tarjeta de saldo a favor.

**Tech Stack:** React 19 + TS 5.9 + Vite 7, Appwrite web SDK (TablesDB), Go (open-runtimes v4), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-06-cierre-iva-saldo-a-favor-design.md`

## Global Constraints

- Textos de UI, errores, README y commits en español.
- Montos como decimales en texto. Sumas con `units()`/`bigint` de `src/model.ts`, en millonésimas. Nunca `number` flotante en sumas fiscales.
- Conversión a MXN: `units(monto) * units(tipoCambio)`, dividido entre 1 000 000 con redondeo al más cercano (mitad hacia arriba en valor absoluto).
- Toda fila o archivo nuevo lleva `read/update/delete` para `Role.user(<dueño>)`.
- Umbral del aviso de diferencia entre declarado y calculado: más de $1.00 (1 000 000 millonésimas).
- La API de Muse (`/api/v1/facturas`) debe guardar `paymentMethod`, `exchangeRate`, `paidOn` y `payment` con la misma regla que el navegador.
- Regla de pago al importar (`paymentDefaults`):
  - método `PPD` → `payment: 'abierta'`, sin `paidOn`;
  - `PUE` o vacío → `payment: 'cobrada'`, `paidOn = issued`.
  - Aplica a ventas y compras de tipo `I` y `E`.
- Regla de "pagada" en el cierre (`paidDate`):
  - `payment === 'abierta'` → no pagada;
  - si no, `paidOn` guardado;
  - si no hay `paidOn` y el método es `PUE` o falta → `issued`, marcada como supuesta si falta el método;
  - `PPD` sin `paidOn` → no pagada.
- Arrastre del acuse (`declaredCarry`):
  - `favor` no vacío → `favor`;
  - `vat` > 0 con `favor` vacío → 0;
  - lo demás → desconocido (`null`).
- Varios acuses en un mes: cuenta el más reciente por `$createdAt`.
- Saldo inicial `{ mes, monto }` = saldo a favor al cierre de `mes`.
  - Si `mes` tiene acuse, manda el acuse.
  - Los meses anteriores a `mes` se ignoran.
  - Sin saldo inicial, la cadena empieza en el primer mes con facturas, con saldo 0 y el aviso "Captura tu saldo a favor inicial".
- El libro, la tarjeta "IVA acumulado" y los análisis siguen por fecha de emisión, sin cambios.
- `functions/cfdi` se despliega a mano; el controlador hace el despliegue y crea la columna `favor` en Appwrite.

## Review Focus

1. Factura en USD sin `TipoCambio`: queda fuera del cierre y aparece en "Falta tipo de cambio", sin romper el total (prueba en Task 2).
2. Nota de crédito (`E`) pagada: resta el IVA en el mes de su `paidOn` (prueba en Task 2).
3. Acuse con IVA a pagar y sin `favor`: el arrastre es 0, no provisional (prueba en Task 2).
4. Dos acuses del mismo mes: cuenta el más reciente (prueba en Task 2, `latestByMonth`).
5. Desmarcar "cobrada" borra `paidOn`, y volver a marcarla pide una fecha nueva (prueba en Task 3, `paymentPatch`).

---

### Task 1: el lector devuelve método de pago y tipo de cambio, y la API los guarda

**Files:**
- Modify: `functions/cfdi/main.go`. `document` gana `PaymentMethod string` (`xml:"MetodoPago,attr"`) y `ExchangeRate string` (`xml:"TipoCambio,attr"`). `Invoice` gana `PaymentMethod string` (`json:"paymentMethod"`) y `ExchangeRate string` (`json:"exchangeRate"`).
- Modify: `functions/cfdi/api.go`, en la creación de la fila (alrededor de las líneas 266-290).
- Test: `functions/cfdi/main_test.go`, `functions/cfdi/api_test.go`.

**Interfaces:**
- Produces: JSON de `leer-cfdi` con `paymentMethod` (`"PUE"`, `"PPD"` o `""`) y `exchangeRate` (texto tal como viene en el XML, o `""`).
- Produces (fila de la API): el payload incluye `paymentMethod`, `exchangeRate` y `paidOn` (solo si no es PPD). La columna `payment` sigue la regla de las Global Constraints para ventas y compras.

- [ ] **Step 1: pruebas que fallan.**
  - `TestPaymentMethodAndRate`:
    - con `MetodoPago="PPD" TipoCambio="17.250000" Moneda="USD"` en `sample`, `parse` devuelve `PaymentMethod=="PPD"` y `ExchangeRate=="17.250000"`;
    - sin esos atributos, ambos `""`;
    - un `MetodoPago="XYZ"` devuelve error "Método de pago no reconocido.".
  - En `api_test.go`:
    - `TestAPIStoresPaymentPUE`: compra PUE → `payment=="cobrada"` y payload `paidOn==issued`;
    - `TestAPIStoresPaymentPPD`: venta PPD → `payment=="abierta"`, payload sin `paidOn`, `paymentMethod=="PPD"`.
- [ ] **Step 2:** `cd functions/cfdi && go test ./...` → FAIL.
- [ ] **Step 3: implementar.**
  - Validar que `PaymentMethod` sea `""`, `PUE` o `PPD`.
  - Validar `ExchangeRate` con la regex `amount` existente si no está vacío; si no pasa, error "El tipo de cambio no es válido.".
  - En `api.go`:
    - `payment := "cobrada"`; si el método es `"PPD"`, `payment = "abierta"`; si no, `doc["paidOn"] = f.Issued`.
    - Borrar la regla anterior: solo venta `I` era `abierta`, lo demás `na`.
- [ ] **Step 4:** `go test ./... && go vet ./... && gofmt -l .` → ok y gofmt sin salida.
- [ ] **Step 5: commit** "Lee método de pago y tipo de cambio del CFDI".

### Task 2: módulo puro del cierre (`src/cierre.ts`)

**Files:**
- Modify: `src/model.ts`.
  - `Fiscal` gana `paymentMethod?: 'PUE' | 'PPD' | ''` y `exchangeRate?: string`.
  - `Details` gana `paidOn?: string` y `noAcreditable?: boolean`.
- Create: `src/cierre.ts`.
- Test: `tests/cierre.test.mjs`.

**Interfaces:**
- Produces (en `src/cierre.ts`, todos los montos en millonésimas `bigint`):
  - `export function paymentDefaults(f: Fiscal): { payment: Payment; paidOn?: string }`
  - `export function paidDate(e: Entry): { date: string | null; assumed: boolean }`
  - `export function rate(e: Entry): bigint | null`: tipo de cambio en millonésimas (`1000000n` para MXN; `null` si la moneda no es MXN y falta `exchangeRate`).
  - `export function toMXN(amount: string, r: bigint): bigint`: `units(amount) * r` con la regla de redondeo de las Global Constraints.
  - `export type MonthClose = { month: string; salesVAT: bigint; salesVATWithheld: bigint; purchaseVAT: bigint; purchaseVATWithheld: bigint; result: bigint; included: Entry[]; pending: Entry[]; missingRate: Entry[]; missingTaxes: Entry[]; noAcreditable: Entry[]; assumed: Entry[] }`. `result` positivo = a cargo, negativo = a favor; se calcula con la fórmula de `netVAT`.
  - `export function monthClose(entries: Entry[], month: string): MonthClose`
    - Toma las facturas con `paidDate(e).date` en `month`.
    - Las `E` restan.
    - `noAcreditable` (solo compras) quedan fuera de `purchaseVAT` y `purchaseVATWithheld`.
    - Sin `vat` o `vatWithheld` → van a `missingTaxes` y no suman.
    - Sin tipo de cambio → van a `missingRate`.
    - `pending` = las no pagadas con `issued` ≤ fin de `month`.
  - `export type DeclaredReceipt = { month: string; vat: string; favor: string }`
  - `export function latestByMonth<T extends { month: string }>(receiptsNewestFirst: T[]): Map<string, T>`
  - `export function declaredCarry(r: DeclaredReceipt): bigint | null`
  - `export type Opening = { mes: string; monto: string } | null`
  - `export type CarryStep = { month: string; carriedIn: bigint; provisional: boolean; close: MonthClose; payable: bigint; favorOut: bigint; computedFavorOut: bigint; declared: bigint | null; diff: boolean }`
  - `export function carryChain(entries: Entry[], receipts: Map<string, DeclaredReceipt>, opening: Opening, target: string): { steps: CarryStep[]; noOpening: boolean }`
    - Recorre mes por mes desde el inicio que fijan las Global Constraints hasta `target`.
    - `payable = max(result - carriedIn, 0)` y `computedFavorOut = max(carriedIn - result, 0)`.
    - `declared = declaredCarry(acuse del mes)`.
    - El `carriedIn` del mes siguiente es `declared ?? computedFavorOut`, con `provisional = declared === null`.
    - `diff` = existe `declared` y `|declared - computedFavorOut| > 1000000n`.
    - Si el mes tiene acuse con `vat` > 0, también compara `units(vat)` contra `payable` para `diff`.

- [ ] **Step 1: pruebas que fallan** en `tests/cierre.test.mjs`, con un helper `entry({direction, cfdiType, vat, vatWithheld, issued, payment, paymentMethod, paidOn, currency, exchangeRate, noAcreditable})`:
  - `paymentDefaults`: `{paymentMethod:'PPD'}` → `{payment:'abierta'}`; `PUE` y `''` → `{payment:'cobrada', paidOn: issued}`.
  - `paidDate`:
    - `abierta` → `{date:null}`;
    - `na` sin método → `{date: issued, assumed: true}`;
    - `PPD` `cobrada` sin `paidOn` → `{date:null}`;
    - `PPD` con `paidOn:'2026-11-03'` → `'2026-11-03'`.
  - `monthClose`:
    - una venta PUE de octubre con `vat '160'` y una compra PUE con `vat '60'` → `result === 100_000000n`;
    - una nota de crédito de venta `vat '16'` pagada en el mes → resta;
    - una compra `noAcreditable` no resta;
    - una venta USD `vat '10'` con `exchangeRate '17.5'` → suma `175_000000n`;
    - USD sin tipo de cambio → en `missingRate`, sin sumar;
    - una venta PPD emitida en octubre con `paidOn` en noviembre → cuenta en noviembre, no en octubre, y en octubre aparece en `pending`.
  - `latestByMonth`: dos acuses de `2026-10` en orden más reciente primero → queda el primero.
  - `declaredCarry`:
    - `{vat:'0', favor:'404'}` → `404_000000n`;
    - `{vat:'120', favor:''}` → `0n`;
    - `{vat:'0', favor:''}` → `null`;
    - `{vat:'', favor:''}` → `null`.
  - `carryChain`:
    - saldo inicial `{mes:'2026-10', monto:'404'}`, noviembre con `result` 100 y sin acuse → `carriedIn 404_000000n`, `payable 0n`, `computedFavorOut 304_000000n`, `provisional false` (viene del saldo inicial).
    - Diciembre: `carriedIn 304_000000n` con `provisional true`.
    - Con acuse de noviembre `{vat:'0', favor:'300'}` → diciembre `carriedIn 300_000000n`, `provisional false`, y noviembre `diff true` (300 contra 304).
    - Acuse en el mes del saldo inicial con `favor '410'` → noviembre `carriedIn 410_000000n`.
    - Sin saldo inicial → `noOpening: true`, primer mes con `carriedIn 0n`.
- [ ] **Step 2:** `npm test` → FAIL (falta el módulo).
- [ ] **Step 3: implementar** `src/cierre.ts` con las firmas de arriba. Generar la secuencia de meses `YYYY-MM` con aritmética de enteros, sin `Date`.
- [ ] **Step 4:** `npm test` → PASS. `npm run build` → ok.
- [ ] **Step 5: commit** "Calcula el cierre de IVA por flujo de efectivo y el saldo arrastrado".

### Task 3: datos (ajustes, API del navegador, acuses)

**Files:**
- Modify: `src/settings.ts`. `Settings` gana `saldoInicial: { mes: string; monto: string } | null`; `readSettings` lo valida (`/^\d{4}-(0[1-9]|1[0-2])$/` y `taxAmount`) o deja `null`.
- Modify: `src/api.ts`:
  - `ReceiptFields` gana `favor: string`; se lee como `row.favor || ''`.
  - `saveSettings` acepta `saldoInicial`.
  - `cleanDetails` valida los campos nuevos.
- Modify: `src/parseReceipt.ts`. `receiptSuggestions` intenta `favor` buscando "saldo a favor" o "cantidad a favor" con `uniqueAmount`; si es ambiguo lo deja `undefined`.
- Modify: `infra/resources.json`. La tabla `acuses` gana la columna `{"key":"favor","type":"varchar","size":32,"required":false}`, con el mismo formato que la columna `vat` existente.
- Test: `tests/settings.test.mjs`, `tests/receipt.test.mjs`, `tests/cierre.test.mjs`.

**Interfaces:**
- Consumes: `paymentDefaults` y `Details` de Task 2.
- Produces (en `src/api.ts`):
  - `export async function listSince(fromMonth: string, toMonth: string): Promise<Entry[]>`: `month` entre ambos, paginado igual que `listMonth`. Sin cota inferior, `fromMonth = '0000-01'`.
  - `export async function listReceiptsSince(fromMonth: string, toMonth: string): Promise<Receipt[]>`: ordenados por `$createdAt` descendente.
  - `export async function setPaid(entry: Entry, paidOn: string | null): Promise<Entry>`: relee el payload y aplica `paymentPatch`.
  - `export async function setNoAcreditable(entry: Entry, value: boolean): Promise<Entry>`
  - `export async function recoverPayment(entry: Entry): Promise<Entry>`: lee el XML guardado como `recoverTaxes` y guarda `paymentMethod`, `exchangeRate` y, si falta `paidOn` y no es PPD con `payment !== 'abierta'`, `paidOn = issued`. Si `payment === 'na'`, lo cambia según `paymentDefaults`.
- Produces (en `src/cierre.ts`):
  - `export function paymentPatch(e: Entry, paidOn: string | null): { payment: Payment; details: Details }`
  - con `null`: `payment 'abierta'` y sin `paidOn`;
  - con fecha: `payment 'cobrada'` y `paidOn`.

- [ ] **Step 1: pruebas que fallan.**
  - `readSettings({saldoInicial:{mes:'2026-10', monto:'404.00'}})` conserva el valor.
  - `{mes:'2026-13'}` y `{monto:'-1'}` → `null`.
  - `paymentPatch(e, null)` borra `paidOn`; `paymentPatch(e, '2026-11-03')` → `cobrada` con esa fecha.
  - `receiptSuggestions` con un texto que contiene "Saldo a favor $ 404.00" → `favor '404.00'`; con dos montos distintos de saldo a favor → `undefined`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: implementar** lo listado en Files e Interfaces.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Guarda saldo inicial, fecha de pago y saldo a favor del acuse".

### Task 4: interfaz de factura, importación, acuse y configuración

**Files:**
- Modify: `src/ImportDialog.tsx`.
  - Con XML: guarda `paymentMethod`, `exchangeRate` y aplica `paymentDefaults`. Se quita el selector "Por cobrar / Cobrada" para facturas con XML; el método decide.
  - Captura manual: campos "Método de pago" (PUE por defecto, PPD) y "Fecha de pago" (por defecto la emisión si es PUE, vacía si es PPD).
- Modify: `src/App.tsx` (detalle de factura, alrededor de las líneas 270-440, y listas que muestran el estado de pago).
  - Etiqueta "Pagada / Por pagar" para compras, "Cobrada / Por cobrar" para ventas.
  - Muestra el método y la fecha de pago.
  - "Marcar como cobrada" o "pagada" pide la fecha en un campo `type="date"` con hoy por defecto y llama a `setPaid`.
  - Desmarcar llama a `setPaid(entry, null)`.
  - En compras, casilla "No acreditable" → `setNoAcreditable`.
  - Si falta `paymentMethod` y hay XML, botón "Leer método de pago" → `recoverPayment`.
- Modify: `src/Receipts.tsx`. Campo "Saldo a favor que queda", texto opcional validado con `taxAmount`, sugerido por `receiptSuggestions`.
- Modify: `src/Settings.tsx`. Sección "Saldo a favor inicial" con mes (`type="month"`) y monto, guardar y quitar.

**Interfaces:**
- Consumes: `setPaid`, `setNoAcreditable`, `recoverPayment`, `saveSettings`, `ReceiptFields.favor` (Task 3); `paymentDefaults` (Task 2).

- [ ] **Step 1:** implementar. No hay pruebas unitarias de UI en el repo: la lógica ya está probada en Tasks 2 y 3.
- [ ] **Step 2:** `npm test` y `npm run build` → PASS.
- [ ] **Step 3: commit** "Agrega fecha de pago, No acreditable y saldo inicial en la interfaz".

### Task 5: panel "Cierre de IVA" y tarjeta de saldo a favor

**Files:**
- Create: `src/Cierre.tsx`.
- Modify: `src/App.tsx`. Tarjeta en el libro junto a "IVA acumulado"; abre el panel.
- Modify: `src/style.css` si hace falta, con las clases existentes.

**Interfaces:**
- Consumes: `listSince`, `listReceiptsSince`, `recoverPayment`, `loadSettings` (Task 3); `carryChain`, `latestByMonth` (Task 2); los ajustes ya cargados en App (`settingsState === 'listo'`).
- Produces:
  - `export function CierrePanel({ month, settings, close, select }: { month: string; settings: Settings; close: () => void; select: (e: Entry) => void })`
  - `export function SaldoCard({ month, settings, open }: { month: string; settings: Settings; open: () => void })`

- [ ] **Step 1: implementar `CierrePanel`.**
  - Carga `listSince(settings.saldoInicial?.mes ?? '0000-01', month)` y los acuses del mismo rango.
  - Si alguna factura con XML no tiene `paymentMethod`, llama a `recoverPayment` una por una, como el `failedRecovery` de `recoverTaxes`, sin reintentar las que fallan.
  - Muestra, en este orden:
    - "IVA trasladado cobrado";
    - "IVA retenido por tus clientes";
    - "IVA acreditable pagado";
    - "IVA que retuviste a proveedores";
    - "Saldo a favor de periodos anteriores", con "(provisional)" cuando corresponda;
    - el resultado, "IVA a cargo" o "Saldo a favor para el siguiente mes".
  - Avisos:
    - "Falta declarar <mes>" por cada mes provisional;
    - "Declaraste $X, miconta calcula $Y" si `diff`;
    - "Captura tu saldo a favor inicial" si `noOpening`.
  - Listas tocables con `select`:
    - "Pendientes de fecha de pago";
    - "Falta tipo de cambio";
    - "Faltan impuestos";
    - "No acreditables";
    - "Método de pago supuesto".
  - Nota fija: "Verifica los nombres de los campos con tu contador o en el portal del SAT."
- [ ] **Step 2: implementar `SaldoCard`.**
  - Muestra "Saldo a favor de <mes anterior>: $N", donde N es el `carriedIn` del paso de `month`.
  - Etiqueta "provisional" si corresponde.
  - Comparte la carga con el panel mediante un hook `useCierre(month, settings)` en `Cierre.tsx`, para no consultar dos veces.
- [ ] **Step 3:** `npm test` y `npm run build` → PASS.
- [ ] **Step 4: commit** "Agrega el panel de cierre de IVA y la tarjeta de saldo a favor".

### Task 6: despliegue y verificación (controlador)

**Files:**
- Modify: `CLAUDE.md` (convenciones: cierre por flujo de efectivo, `favor`, `paidOn`, `noAcreditable`).
- Modify: `README.md` (sección del cierre de IVA).

- [ ] **Step 1:** crear en Appwrite la columna `favor` de `acuses`, igual que en `resources.json`.
- [ ] **Step 2:** desplegar `functions/cfdi` y verificar:
  - la lectura de XML del navegador devuelve `paymentMethod`;
  - la API de Muse responde 401 a un token falso.
- [ ] **Step 3:** verificar en un navegador local con una cuenta temporal:
  - importar un XML PUE y uno PPD;
  - marcar la PPD como cobrada con fecha;
  - capturar saldo inicial y un acuse con `favor`;
  - comprobar que el panel y la tarjeta muestran la cadena.
  - Borrar la cuenta y los datos de prueba.
- [ ] **Step 4:** `npm test`, `npm run build` y `go test ./...` en las dos funciones → PASS.
- [ ] **Step 5: commit y push** "Documenta el cierre de IVA con saldo a favor".
