# Libro anual RESICO: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** vista "Libro anual" con simulador del art. 113-F, tabla de 12 meses, ingresos adicionales y descargas Excel/ZIP generadas en el navegador.

**Architecture:**
- **Lógica pura** en `src/anual.ts`: reutiliza `isrClose`, `declaredPayment`, `latestByMonth`, `roundPesos`, `paidDate`, `rate` y `toMXN` de `src/cierre.ts`.
- **Constructores puros de las descargas** en `src/exportar.ts`: filas de cada hoja y rutas del ZIP.
- **Generación de los archivos** con SheetJS y jszip, cargados con `import()` dinámico, en `src/descargas.ts`.
- **Vista** en `src/Anual.tsx`.
- **Configuración y acuse:**
  - Configuración gana `fechaAlta` e `ingresosAdicionales`, en las preferencias de la cuenta.
  - El acuse gana `paidOn` y `folio`.

**Tech Stack:** React 19 + TS + Vite, Appwrite web SDK, `node --test`, SheetJS 0.20.x (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), jszip 3.10.

**Spec:** `docs/superpowers/specs/2026-12-11-libro-anual-design.md`

## Global Constraints

- Textos, errores y commits en español; tema oscuro y clases existentes de `src/style.css`.
- Montos en millonésimas `bigint` (`units()`). Los imports de tiempo de ejecución en módulos probados llevan extensión `.ts`. Los módulos probados no importan SheetJS, jszip ni nada exclusivo de Vite.
- Tasas anuales (art. 113-F), aplicadas al total anual, no por tramos, en millonésimas:
  - ≤ 300,000.00 → `10000n`
  - ≤ 600,000.00 → `11000n`
  - ≤ 1,000,000.00 → `15000n`
  - ≤ 2,500,000.00 → `20000n`
  - ≤ 3,500,000.00 → `25000n`
  - mayor → `25000n` con `overLimit`
- Saldo anual = `roundPesos(causado) − roundPesos(retenido) − Σ ISR pagado`. El ISR pagado se cuenta solo en meses `Pagada`, con el último acuse del mes.
- Estatus del mes:
  - `Antes del alta`: mes < `fechaAlta.slice(0,7)`.
  - `Pendiente`: sin acuse.
  - `Presentada sin pago`: el último acuse tiene `paid` falso o le falta `paidOn` o `folio`.
  - `Pagada`.
- Persona moral: el RFC del receptor de la venta tiene 12 caracteres. Persona física: 13.
- Los meses `Antes del alta` se muestran, pero no entran en el Total, la base, la tasa ni el simulador.
- Un mes con dos o más acuses lleva la marca "Más de un acuse: revisa".
- Nombres de archivo:
  - `MiConta_Anual_<año>.xlsx`, con las hojas `Resumen_Anual`, `Ingresos_Emitidos` y `Gastos_Recibidos`.
  - `MiConta_Respaldo_<año>.zip`, con las carpetas `MM_Mes` (`05_Mayo`) y sus subcarpetas `01_Emitidas_XML_PDF`, `02_Recibidas_XML_PDF` y `03_Acuses_y_Pagos_SAT`.
  - Dentro del ZIP: `pagos.txt` por mes y `errores.txt` en la raíz.

## Review Focus

1. **Venta PPD emitida en diciembre del año anterior y cobrada en enero:** entra en los ingresos de enero del año consultado. Por eso la vista carga las facturas desde `'0000-01'` (prueba en Task 1).
2. **Mes con acuse pagado pero sin folio:** queda `Presentada sin pago` y su ISR no se resta (prueba en Task 1).
3. **Mes con dos acuses, el último sin pagar:** el ISR pagado es 0 y el mes lleva la marca (prueba en Task 1).
4. **Ventas en un mes antes del alta:** no suben la tasa anual y producen el aviso de ingresos antes del alta (prueba en Task 1).
5. **Nota de crédito de compra o de venta en el Excel:** aparece con importes negativos (prueba en Task 4).

---

### Task 1: lógica anual pura

**Files:**
- Create: `src/anual.ts`
- Test: `tests/anual.test.mjs`

**Interfaces:**
- Produces:
  - `export type MonthStatus = 'Antes del alta' | 'Pendiente' | 'Presentada sin pago' | 'Pagada'`
  - `export function personKind(rfc: string): 'PF' | 'PM'` → `'PM'` si `rfc.trim().length === 12`.
  - `export function annualRate(base: bigint): { rate: bigint; overLimit: boolean }`
  - `export type AnnualReceipt = { month: string; vat: string; favor: string; isr: string; amount: string; paid: boolean; paidOn: string; folio: string }`
  - `export type AnnualMonth = { month: string; status: MonthStatus; incomePF: bigint; incomePM: bigint; income: bigint; isrDeclared: bigint | null; isrPaid: bigint; withheld: bigint; vatDeclared: bigint | null; vatFavor: bigint | null; provisional: boolean; purchases: bigint; manyReceipts: boolean; missing: number }`
    - `isrPaid` vale 0 salvo cuando el mes está `Pagada`.
    - `missing` = `missingRate.length + missingTaxes.length` de `isrClose`.
  - `export function annualMonths(entries: Entry[], receiptsNewestFirst: AnnualReceipt[], year: string, alta: string, carry: Map<string, { vat: bigint; favor: bigint }>): AnnualMonth[]`
    - Devuelve 12 meses. Ingresos PF/PM: la base de cada venta, con las mismas reglas que `isrClose`, separada por `personKind(receiver.rfc)`.
    - `income` = `isrClose(entries, m).base`.
    - Compras: compras pagadas en el mes según `paidDate`, `total − vat + vatWithheld + isr` en MXN, con las notas de crédito restando. Se omiten las que no tienen tipo de cambio o tienen impuestos pendientes.
    - Si hay acuse, `vatDeclared`/`vatFavor` salen de él (`declaredPayment(...).vat`, `units(favor)` o null) con `provisional: false`.
    - Si no hay acuse, salen de `carry` (lo calcula la vista con `carryChain`) con `provisional: true`.
  - `export type AnnualSummary = { income: bigint; rate: bigint; overLimit: boolean; caused: bigint; withheld: bigint; paid: bigint; balance: bigint; totals: AnnualMonth /* fila Total, solo meses posteriores al alta */; pending: string[]; preAltaIncome: boolean }`
    - `caused` = `roundPesos(income × rate / 1e6)`.
    - `balance` = `caused − roundPesos(withheld) − paid`.
    - `pending` = meses ≥ alta y ≤ `today` (formato `YYYY-MM`, se recibe como parámetro) con estatus `Pendiente` o `Presentada sin pago`.
  - `export function annualSummary(months: AnnualMonth[], today: string): AnnualSummary`
- Consumes: `isrClose`, `declaredPayment`, `latestByMonth`, `roundPesos`, `paidDate`, `rate`, `toMXN` de `./cierre.ts`; `Entry`, `units` de `./model.ts`.

- [ ] **Step 1: pruebas que fallan**, en `tests/anual.test.mjs`:
  - `annualRate`: 300_000_000000n → 10000n; 300_000_000001n → 11000n; 3_500_000_000001n → `overLimit` true.
  - `personKind('ABC010101AAA')` → `'PM'`; `personKind('XAXX010101000')` → `'PF'`.
  - Venta PUE de 2026-06 a RFC de 13 caracteres, `total '11600'`, `vat '1600'`, `vatWithheld '0'`, `isr '0'`, más venta PUE de 2026-06 a RFC de 12, `total '11475'`, `vat '1600'`, `vatWithheld '0'`, `isr '125'` → en junio `incomePF 10_000_000000n`, `incomePM 10_000_000000n`, `withheld 125_000000n`.
  - Venta PPD emitida `2025-12-20` con `paidOn '2026-01-10'` → cuenta en enero de 2026.
  - Acuses de junio:
    - `{paid:true, paidOn:'2026-07-15', folio:'ABC', isr:'200'}` → `'Pagada'`, `isrPaid 200_000000n`.
    - El mismo acuse con `folio:''` → `'Presentada sin pago'`, `isrPaid 0n`, `isrDeclared 200_000000n`.
  - Dos acuses en julio, el más nuevo sin pagar y el viejo pagado → `isrPaid 0n`, `manyReceipts true`.
  - Con `alta '2026-05-01'`:
    - marzo → `'Antes del alta'`;
    - una venta en marzo de 400,000 de base y otra en junio de 100,000 → el resumen da `income 100_000_000000n`, `rate 10000n` y `preAltaIncome true`.
  - Con `alta ''`, ningún mes es `'Antes del alta'`.
  - `annualSummary`:
    - income 250,000, retenido 1,000 y pagado 1,200 → `caused 2_500_000000n`, `balance 300_000000n`;
    - con pagado 4,000 → `balance` negativo.
  - `pending`: con `today '2026-09'`, junio y julio sin pago y agosto sin acuse → `['2026-06','2026-07','2026-08']`; septiembre (mes en curso) no se incluye.
- [ ] **Step 2:** `npm test` → FAIL (falta el módulo).
- [ ] **Step 3: implementar `src/anual.ts`.** Si `isrClose` no expone lo necesario para separar PF/PM, extrae de `cierre.ts` un helper exportado `saleBase(e: Entry): bigint | null`, que devuelve `null` cuando faltan impuestos o tipo de cambio, y úsalo en los dos lugares sin cambiar el comportamiento de `isrClose`.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Calcula el libro anual RESICO y el simulador del art. 113-F".

### Task 2: fecha de alta, ingresos adicionales y datos de pago del acuse

**Files:**
- Modify: `src/settings.ts`, `src/Settings.tsx`, `src/api.ts`, `src/Receipts.tsx`, `src/cierre.ts` (`declarationWarnings`), `src/Cierre.tsx` (pasarle la fecha de alta), `infra/resources.json`
- Test: `tests/settings.test.mjs` (si no existe, créalo), `tests/cierre.test.mjs`

**Interfaces:**
- Produces:
  - `Settings.fechaAlta: string` (`YYYY-MM-DD` o `''`).
  - `export type IngresoAdicional = { id: string; anio: string; tipo: 'Intereses' | 'Sueldos y salarios'; emisor: string; rfc: string; monto: string; isrRetenido: string }`
  - `Settings.ingresosAdicionales: IngresoAdicional[]`
    - `readSettings` descarta las entradas mal formadas. `monto` e `isrRetenido` se validan con `taxAmount`; `isrRetenido` puede venir vacío.
  - `ReceiptFields` gana `paidOn: string` y `folio: string`, leídos como `row.paidOn || ''` y `row.folio || ''`.
  - `export async function setReceiptPayment(rowId: string, p: { paid: boolean; paidOn: string; folio: string }): Promise<void>` en `api.ts`; reemplaza el uso de `setReceiptPaid` en `Receipts.tsx`.
  - `declarationWarnings(steps, receipts, month, alta = '')` omite los meses `< alta.slice(0,7)`.
  - `infra/resources.json`, tabla `acuses`, después de `isr`:
    - `{ "key": "paidOn", "type": "string", "size": 10, "required": false }`
    - `{ "key": "folio", "type": "string", "size": 64, "required": false }`

- [ ] **Step 1: pruebas que fallan.**
  - `readSettings({fechaAlta:'2026-05-01'}).fechaAlta === '2026-05-01'`; `readSettings({fechaAlta:'mayo'}).fechaAlta === ''`.
  - `readSettings({ingresosAdicionales:[válido, {monto:'x'}]})` conserva solo el válido.
  - `declarationWarnings` con meses provisionales 2026-03 y 2026-06 y `alta '2026-05-01'` → solo devuelve 2026-06.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: implementar.**
  - **Configuración:** campo "Fecha de alta en RESICO" (`type="date"`) junto al régimen, más una sección "Ingresos adicionales del año" con alta, edición y borrado. El `id` sale de `crypto.randomUUID()`. Se guarda con `saveSettings`.
  - **Receipts:** cuando la casilla "Pagado" está marcada, aparecen "Fecha de pago en banco" (date) y "Folio de operación" (text, máx. 64). Se guardan con `setReceiptPayment`. Si la casilla está marcada y falta alguno de los dos, se muestra "Falta fecha o folio: no se restará en la anual".
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Guarda la fecha de alta, los ingresos adicionales y el pago del acuse".

### Task 3: vista "Libro anual"

**Files:**
- Create: `src/Anual.tsx`
- Modify: `src/App.tsx` (entrada del menú y apertura de `CierrePanel` para un mes), `src/style.css` (solo las clases nuevas que hagan falta)

**Interfaces:**
- Consumes:
  - `annualMonths`, `annualSummary`, `AnnualMonth` (Task 1);
  - `Settings.fechaAlta`, `Settings.ingresosAdicionales` (Task 2);
  - `listSince('0000-01', '<año>-12')` y `listReceiptsSince` de `api.ts`;
  - `carryChain` de `cierre.ts`, para el IVA provisional.
- Produces: `export function Anual({ settings, openMonth }: { settings: Settings; openMonth: (month: string) => void })`

- [ ] **Step 1: implementar.**
  - **Menú y selector:** `views` de `App.tsx` gana `{ name: 'Libro anual', icon: CalendarRange }` (lucide). Selector de año `‹ 2026 ›`; el año inicial es el del mes que se está viendo.
  - **Simulador, en tarjetas:**
    - Ingresos del año;
    - Tasa (`"1.00 %"`);
    - ISR anual causado;
    - ISR retenido;
    - ISR pagado en banco;
    - Saldo estimado: "a cargo $X" o "a favor $X".
    Montos con `money(roundPesos(v), 'MXN')`.
  - **Barras de umbral:**
    - hacia $300,000 → aviso "Al pasar $300,000 la tasa de todo el año sube a 1.10 %" desde el 90 %;
    - hacia $3,500,000 → "Superas el límite de RESICO" si `overLimit`.
  - **Tabla:**
    - las 12 filas con las columnas del spec y la fila Total;
    - filas `Antes del alta` en gris;
    - valores provisionales en gris con "(provisional)";
    - la marca "Más de un acuse: revisa";
    - un botón por fila que llama a `openMonth(month)`, que en `App` pone ese mes y abre `CierrePanel`.
  - **Avisos al pie:**
    - "Meses por declarar o pagar: …" con `pending`;
    - si `preAltaIncome`, "Hay ingresos antes de tu alta en RESICO: revísalos con tu contador";
    - si algún mes tiene `missing > 0`, "Hay ventas con datos pendientes que no entran en la base".
    - Sin `fechaAlta`: "Captura tu fecha de alta en Configuración".
  - **Ingresos adicionales:** los del año, con su suma de monto e ISR retenido, como información aparte, y un enlace a Configuración para editarlos.
  - **Descargas:** espacio con dos botones deshabilitados, "Descargar Excel" y "Descargar respaldo ZIP"; Task 4 los conecta.
  - **Estados de carga y error:** con las clases que ya usa `Cierre.tsx`.
- [ ] **Step 2:** `npm test` y `npm run build` → PASS.
- [ ] **Step 3: commit** "Muestra el libro anual con el simulador del art. 113-F".

### Task 4: descargas Excel y ZIP

**Files:**
- Create: `src/exportar.ts` (puro), `src/descargas.ts` (SheetJS, jszip, Appwrite)
- Modify: `src/Anual.tsx` (conectar los botones y el progreso), `package.json`/`package-lock.json`
- Test: `tests/exportar.test.mjs`

**Interfaces:**
- Produces (en `src/exportar.ts`):
  - `export function resumenRows(months: AnnualMonth[], summary: AnnualSummary): (string | number)[][]`
    - Encabezados en el orden del spec, 12 filas y Total. Debajo, una fila vacía y las filas de la simulación: Ingresos, Tasa, ISR causado, ISR retenido, ISR pagado y Saldo.
    - Montos como `number` en pesos con 2 decimales (`Number(v) / 1e6`).
  - `export function ingresosRows(entries: Entry[], year: string): (string | number)[][]`
    - Ventas **emitidas** en `year`. Columnas:
      - Fecha emisión, Fecha cobro, Mes que cuenta;
      - UUID, RFC, Cliente, Tipo persona;
      - Moneda, Tipo cambio;
      - Subtotal, IVA, ISR retenido, Total, Total MXN;
      - Estatus (`Cobrada` / `Por cobrar`).
    - Subtotal = `total − vat + vatWithheld + isr`. Las notas de crédito van en negativo. Los vacíos van como celda vacía.
  - `export function gastosRows(entries: Entry[], year: string): (string | number)[][]`
    - Compras emitidas en `year`. Columnas:
      - Fecha emisión, Fecha pago, Mes que cuenta;
      - UUID, RFC emisor, Emisor;
      - Plataforma, Categoría;
      - Moneda, Tipo cambio;
      - Subtotal, IVA acreditable, Total, Total MXN;
      - Acreditable (`Sí`/`No`, según `noAcreditable`).
    - Las notas de crédito van en negativo.
  - `export const monthFolder = (month: string) => string`: `'2026-05'` → `'05_Mayo'`.
  - `export type ZipItem = { path: string; fileId?: string; text?: string }`
  - `export function zipPlan(entries: Entry[], receipts: Receipt[], year: string): ZipItem[]`
    - Facturas emitidas en el año, por mes de emisión. Ventas en `01_Emitidas_XML_PDF`, compras en `02_Recibidas_XML_PDF`. Nombre: `<fecha>_<RFC contraparte>_<uuid8>.<xml|pdf>`.
    - Acuses del año en `03_Acuses_y_Pagos_SAT/<filename>`.
    - Por cada mes con acuses, un `03_Acuses_y_Pagos_SAT/pagos.txt` con una línea por acuse: archivo, pagado (Sí/No), fecha de pago y folio.
    - Las rutas repetidas reciben el sufijo `_2`, `_3`.
- Produces (en `src/descargas.ts`):
  - `export async function descargarExcel(year: string, months, summary, entries): Promise<void>`
    - `const XLSX = await import('xlsx')`, una hoja por tabla, anchos de columna razonables y descarga del blob.
  - `export async function descargarZip(year: string, entries, receipts, progress: (done: number, total: number) => void): Promise<{ errores: number }>`
    - `const { default: JSZip } = await import('jszip')`. Baja cada `fileId` del bucket `comprobantes` con la misma vía que ya usa `api.download` (extrae a `api.ts` un `fileBlob(fileId): Promise<Blob>` si hace falta), de 4 en 4.
    - Los fallos se anotan en `errores.txt` y no abortan.

- [ ] **Step 1: pruebas que fallan**, en `tests/exportar.test.mjs`:
  - `monthFolder('2026-12') === '12_Diciembre'`.
  - `ingresosRows` con una venta `I` de 2026 y una nota `E` de 2026 → la fila de la nota tiene Subtotal y Total negativos. Una venta emitida en 2025 no aparece.
  - `gastosRows` con una compra `noAcreditable` → `'No'`.
  - `zipPlan`:
    - una venta de mayo con XML y PDF → `05_Mayo/01_Emitidas_XML_PDF/…xml` y `.pdf`;
    - un acuse de mayo pagado con folio → su PDF y `pagos.txt` con el folio;
    - dos archivos con el mismo nombre → el segundo termina en `_2`.
  - `resumenRows` → 1 encabezado, 12 meses y Total en las primeras 14 filas.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: instalar las dependencias.**
  - `npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz jszip@^3.10.1`
  - Implementar los dos módulos y conectar los botones de `Anual.tsx`: "Generando…", progreso "Descargando N de M" y aviso final "Respaldo listo (K archivos no se pudieron descargar: ver errores.txt)".
- [ ] **Step 4:** `npm test` y `npm run build` → PASS. Confirmar en la salida del build que `xlsx` y `jszip` quedan en chunks aparte.
- [ ] **Step 5: commit** "Descarga el libro anual en Excel y el respaldo ZIP del año".

### Task 5: despliegue (controlador)

- [ ] Crear en Appwrite las columnas `paidOn` (string 10) y `folio` (string 64) de `acuses`.
- [ ] README (sección "Libro anual") y CLAUDE.md (convención anual: estatus del mes, último acuse, alta).
- [ ] `npm test` y `npm run build` → PASS.
- [ ] Push a la rama. Publicar en `main` con la aprobación del usuario.
