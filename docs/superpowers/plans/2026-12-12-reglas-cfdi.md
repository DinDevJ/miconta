# Reglas CFDI: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que los complementos de pago marquen PPD pagadas, que las canceladas no cuenten, avisar compras en efectivo > $2,000 e importar el ZIP masivo del SAT.

**Architecture:**
- **Lector Go** (`functions/cfdi/main.go`): gana `formaPago` y el tipo `P` (sus pagos). La API (`api.go`) aplica complementos a filas existentes.
- **TS puro** (`src/model.ts`, `src/cierre.ts`, `src/anual.ts`, `src/exportar.ts`, nuevo `src/masivo.ts`): excluye canceladas, avisa efectivo, aplica complementos y lee metadatos.
- **UI:** detalle de factura en `src/App.tsx` e importación en `src/ImportDialog.tsx`.

**Tech Stack:** Go 1.23 (Appwrite `go-1.26`), React 19 + TS, `node --test`, `go test`, jszip (ya instalado, `import()`).

**Spec:** `docs/superpowers/specs/2026-12-12-reglas-cfdi-design.md`

## Global Constraints

- Textos, errores y commits en español.
- Permisos del dueño en cada fila y archivo creado.
- Montos como cadenas decimales / `bigint` millonésimas.
- El ID de fila de una factura es `sha256(userId + '|' + uuid)[:36]`, igual en TS (`api.ts`) y en Go (`rowID`).
- **Complemento `P`:**
  - Pagos: `Complemento/pago10:Pagos` (CFDI 3.3, namespace `http://www.sat.gob.mx/Pagos`) o `pago20:Pagos` (CFDI 4.0, namespace `http://www.sat.gob.mx/Pagos20`). Cada `Pago/@FechaPago` va con sus `DoctoRelacionado/@IdDocumento`, `@NumParcialidad` y `@ImpSaldoInsoluto`.
  - Parcial = `ImpSaldoInsoluto` > 0 o `NumParcialidad` > 1. Un documento parcial no se marca pagado.
  - Aplicado: `paidOn = FechaPago[:10]` y `payment = 'cobrada'`. El XML se adjunta como `{ type: 'XML', name: 'complemento-<uuid8 del complemento>.xml' }`.
  - El complemento no crea fila.
- **Cancelada:** `Details.cancelada?: { fecha: string }`. Se excluye de todo cálculo: `totals`, `monthlyTaxes`/`netVAT`, `monthClose`, `isrClose`/`saleBase`, `annualMonths` y las compras del mes. En el Excel aparece con estatus `Cancelada` e importes en 0.
- **Efectivo:** compra con `formaPago === '01'` y total en MXN > 2,000.00 → aviso "Pagada en efectivo por más de $2,000: puede no ser deducible ni acreditable". Solo aviso.
- **Metadatos SAT:** renglones separados por `~`, con encabezado. Columnas `Uuid`, `Estatus` (`0` = cancelado) y `FechaCancelacion`. Los nombres se comparan sin distinguir mayúsculas. Si falta alguna columna, se lanza "No reconozco este archivo de metadatos".

## Review Focus

1. **CFDI 3.3 con complemento `pago10`:** también se lee (prueba en Task 1).
2. **Un complemento con dos documentos, uno existente y otro no:** se marca el existente y se reporta el faltante. Solo si no existe ninguno es 422 (prueba en Task 1).
3. **Factura cancelada en un mes ya declarado:** el cálculo la excluye y el aviso de diferencia con lo declarado lo refleja (prueba en Task 2).
4. **ZIP con un complemento que paga una factura del mismo ZIP:** se aplica después de guardar las facturas (prueba en Task 4).
5. **Archivo de metadatos con BOM o fin de línea `\r\n`:** se lee igual (prueba en Task 4).

---

### Task 1: lector y API Go

**Files:**
- Modify: `functions/cfdi/main.go`, `functions/cfdi/api.go`
- Test: `functions/cfdi/main_test.go`, `functions/cfdi/api_test.go`

**Interfaces:**
- Produces:
  - `Invoice` gana:
    - `FormaPago string \`json:"formaPago,omitempty"\``;
    - `Payments []Payment \`json:"payments,omitempty"\``, con `Payment{Date string \`json:"date"\`; Docs []PaidDoc \`json:"docs"\`}` y `PaidDoc{UUID string \`json:"uuid"\`; Partial bool \`json:"partial"\`}`.
  - `cfdiType` puede ser `"P"`.
  - Con tipo `P`, `parse`:
    - exige UUID de timbrado, RFC de emisor y receptor, y al menos un `Pago` con `FechaPago` válida y al menos un documento con UUID válido;
    - no exige total ni conceptos con impuestos;
    - devuelve `total "0"` y `currency "XXX"` tal como vienen;
    - los UUID de documentos se devuelven en minúsculas, igual que el UUID principal (revisa cómo lo normaliza hoy `parse` y sigue ese criterio).
  - API `POST /api/v1/facturas` con un XML tipo `P`:
    - Busca por `rowID(userID, docUUID)` cada documento.
    - A cada documento existente no parcial le pone `paidOn`, `payment 'cobrada'` y el adjunto del complemento. El archivo se sube una vez, con los permisos del dueño.
    - Responde `200 {"status":"applied","uuid":<complemento>,"applied":[uuids],"missing":[uuids],"partial":[uuids]}`.
    - Si `applied`, `partial` y los existentes están todos vacíos (ninguna factura relacionada existe): `422 {"error":"Primero carga la factura <uuid1>[, <uuid2>…]."}` y no sube nada.
    - Un PDF que llegue junto con un `P` se ignora.
- [ ] **Step 1: pruebas que fallan.**
  - `main_test.go`:
    - Un CFDI 4.0 tipo `P` con `pago20:Pagos`, un `Pago FechaPago="2026-11-20T12:00:00"` y dos `DoctoRelacionado`: uno con `NumParcialidad="1" ImpSaldoInsoluto="0.00"` y otro con `NumParcialidad="2"`. Resultado: `Payments[0].Date == "2026-11-20"`, primer documento `Partial false`, segundo `true`.
    - El mismo con CFDI 3.3 y `pago10`.
    - `FormaPago="01"` en un tipo `I` → `FormaPago == "01"`.
    - Tipo `T` sigue rechazado.
  - `api_test.go`:
    - Una fila existente para el doc 1 → 200 `applied` con ese UUID; la fila actualizada tiene `paidOn "2026-11-20"`, `payment "cobrada"` y el adjunto `complemento-xxxxxxxx.xml`.
    - Sin filas → 422 con el texto "Primero carga la factura".
    - Doc 1 existente y doc 3 inexistente → 200, `missing` contiene el doc 3.
- [ ] **Step 2:** `(cd functions/cfdi && go test ./...)` → FAIL.
- [ ] **Step 3: implementar.** La actualización de la fila reutiliza el cliente y el formato de `payload` que ya usa `handle`. Lee la fila, modifica el JSON del `payload` y actualiza con `PATCH`.
- [ ] **Step 4:** `go test ./...` y `go vet ./...` → PASS.
- [ ] **Step 5: commit** "Lee la forma de pago y los complementos de pago en el CFDI".

### Task 2: modelo y cálculos (TS puro)

**Files:**
- Modify: `src/model.ts`, `src/cierre.ts`, `src/anual.ts`, `src/exportar.ts`
- Test: `tests/model.test.mjs`, `tests/cierre.test.mjs`, `tests/anual.test.mjs`, `tests/exportar.test.mjs`

**Interfaces:**
- Produces (en `model.ts`):
  - `Fiscal.formaPago?: string`.
  - `Fiscal.cfdiType: 'I' | 'E' | 'P'`.
  - `Fiscal.payments?: { date: string; docs: { uuid: string; partial: boolean }[] }[]`.
  - `Details.cancelada?: { fecha: string }`.
  - `export const isCancelled = (e: Entry) => !!e.details.cancelada`.
  - `export function cashWarning(e: Entry): boolean`: compra, `formaPago === '01'`, sin cancelar, total en MXN > 2,000.00. Si la moneda no es MXN, se convierte con `exchangeRate`; sin tipo de cambio devuelve `false`.
- Produces (en `cierre.ts`): `monthClose`, `isrClose`, `saleBase` y las compras ignoran las canceladas.
- Produces (en `anual.ts` / `exportar.ts`):
  - `annualMonths` ignora las canceladas.
  - `ingresosRows`/`gastosRows`: la fila de una cancelada lleva Estatus `Cancelada` e importes 0.
  - `gastosRows` gana la columna `Forma de pago` después de `Categoría`.
- `totals` y `monthlyTaxes` en `model.ts` ignoran las canceladas.
- [ ] **Step 1: pruebas que fallan.**
  - Una venta cancelada de 1,160 / IVA 160 en un mes con otra venta igual → `totals`, `monthlyTaxes`, `monthClose`, `isrClose` y `annualMonths` cuentan solo una.
  - Una compra MXN `formaPago '01'`:
    - con `total '2000.01'` → `cashWarning` true;
    - con `'2000'` → false;
    - venta → false;
    - USD 200 con `exchangeRate '17'` → true;
    - cancelada → false.
  - `gastosRows` con una cancelada → `'Cancelada'` y Total 0.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: implementar** con un solo predicado `isCancelled`, usado en cada cálculo.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Excluye las facturas canceladas y avisa compras en efectivo".

### Task 3: complementos, cancelación y aviso en la interfaz

**Files:**
- Modify: `src/api.ts`, `src/App.tsx` (detalle y lista), `src/ImportDialog.tsx`, `src/style.css`
- Create: `src/complemento.ts` (puro)
- Test: `tests/complemento.test.mjs`

**Interfaces:**
- Produces (en `src/complemento.ts`, puro):
  - `export type ComplementPlan = { apply: { uuid: string; date: string }[]; partial: string[]; missing: string[] }`
  - `export function planComplement(f: Fiscal, existing: Set<string>): ComplementPlan`. `existing` son los UUID (minúsculas) que ya están en la cuenta. Si un UUID aparece en varios pagos, gana la fecha más reciente.
- Produces (en `api.ts`):
  - `export async function applyComplement(userId: string, xml: File, f: Fiscal): Promise<ComplementPlan>`.
    - Lee cada fila por ID (`rowID`), calcula el plan, sube el XML una vez con los permisos del dueño y actualiza cada fila aplicable: `paidOn`, `payment 'cobrada'` y el adjunto.
    - Si ninguna factura existe, lanza `Primero carga la factura <uuid>`.
  - `export function setCancelled(entry: Entry, fecha: string | null): Promise<Entry>`.
- **UI:**
  - **ImportDialog:** al elegir un XML cuyo `readXML` devuelve `cfdiType 'P'`, en lugar del formulario se muestra "Complemento de pago: pagará N factura(s)" con el botón "Aplicar complemento". El resultado dice cuántas se marcaron, cuáles faltan y cuáles son parciales ("Pago parcial: captúralo a mano").
  - **Detalle de factura:**
    - casilla "Cancelada en el SAT" con fecha (`type=date`, por defecto hoy) que llama `setCancelled`;
    - si `cashWarning(entry)`, el aviso de efectivo.
  - **Lista:** las canceladas se ven tachadas (clase `cancelled`) con la etiqueta "Cancelada"; las que tienen `cashWarning`, una etiqueta "Efectivo".
- [ ] **Step 1: pruebas que fallan** en `tests/complemento.test.mjs`:
  - Dos documentos, uno existente → `apply` tiene uno y `missing` el otro.
  - Documento parcial existente → `partial`.
  - Mismo UUID en dos pagos con fechas `2026-10-01` y `2026-11-05` → se aplica `2026-11-05`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: implementar.**
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Aplica complementos de pago y marca facturas canceladas".

### Task 4: importar el ZIP masivo del SAT

**Files:**
- Create: `src/masivo.ts` (puro)
- Modify: `src/api.ts`, `src/ImportDialog.tsx` (o un componente nuevo dentro de ese archivo si queda claro)
- Test: `tests/masivo.test.mjs`

**Interfaces:**
- Produces (en `src/masivo.ts`, puro):
  - `export function readMetadata(text: string): { uuid: string; cancelada: string | null }[]`. Quita el BOM, acepta `\r\n`, usa el encabezado y lanza la excepción de las Global Constraints. `cancelada` = `FechaCancelacion[:10]` si `Estatus === '0'`, si no `null`.
  - `export function classify(f: Fiscal, rfc: string): 'venta' | 'compra' | null`. Compara con `normalizeRFC`.
  - `export type ZipSummary = { nuevas: number; existentes: number; ajenas: number; complementos: number; canceladas: number; errores: { archivo: string; error: string }[] }`
- Produces (en `api.ts`): `export async function importSatZip(userId: string, rfc: string, file: File, progress: (done: number, total: number) => void): Promise<ZipSummary>`.
  - `jszip` con `import()`.
  - **Primero las facturas `I`/`E`:** `readXML` de 3 en 3; si no son del usuario, `ajenas`; si el UUID ya existe, `existentes`.
    - El guardado reutiliza `saveInvoice`, con plataforma y categoría `REVIEW`, `general false` y el pago según `paymentDefaults`.
    - El XML se guarda como adjunto, igual que en la importación normal.
  - **Después los `P`:** con `applyComplement`, contando `complementos` cuando se aplica al menos uno.
  - **Al final los `.txt` de metadatos:** `setCancelled` para cada UUID cancelado que exista y no esté ya cancelado.
  - Cada fallo va a `errores` y no detiene el resto.
- **UI:** botón "Importar ZIP del SAT" en `ImportDialog`, más:
  - progreso "Procesando N de M";
  - el resumen final con la lista de errores;
  - si falta RFC en Configuración, "Captura tu RFC en Configuración para importar el ZIP".
- [ ] **Step 1: pruebas que fallan** en `tests/masivo.test.mjs`:
  - `readMetadata` con encabezado `Uuid~RfcEmisor~NombreEmisor~RfcReceptor~NombreReceptor~RfcPac~FechaEmision~FechaCertificacionSat~Monto~EfectoComprobante~Estatus~FechaCancelacion`, un renglón vigente (`1`) y uno cancelado (`0`, `2026-11-03 10:00:00`) → `[{…, cancelada: null}, {…, cancelada: '2026-11-03'}]`.
  - El mismo con BOM y `\r\n`.
  - Un encabezado sin `Estatus` lanza la excepción.
  - `classify`: emisor = RFC → `'venta'`; receptor → `'compra'`; ninguno → `null`; minúsculas o espacios → igual.
  - Un plan de orden (si lo extraes a una función pura `orderZip(names)`) pone los `.xml` antes que los `.txt`. Los `P` se identifican después de leerlos, así que `importSatZip` los aplaza.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: implementar.**
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Importa el ZIP de descarga masiva del SAT".

### Task 5: despliegue (controlador)

- [ ] Desplegar `functions/cfdi` en Appwrite y probar en vivo que `leer-cfdi` devuelve `formaPago` y lee un `P` de prueba.
- [ ] README y CLAUDE.md: reglas CFDI.
- [ ] `npm test`, `npm run build` y `go test ./...` → PASS.
- [ ] Push a la rama. Publicar en `main` con la aprobación del usuario, después de desplegar la función.
