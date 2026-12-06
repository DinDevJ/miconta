# Pago mensual al SAT (IVA + ISR RESICO): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que miconta muestre el total a pagar al SAT del mes (IVA + ISR RESICO), congelado con lo declarado cuando el mes tiene acuse.

**Architecture:**
- El cálculo puro del ISR y de lo declarado vive en `src/cierre.ts`, junto al cierre de IVA, porque comparte la fecha de pago y la conversión a MXN.
- El acuse gana la columna `isr`.
- La tarjeta y el panel de `src/Cierre.tsx` muestran lo calculado, o lo declarado cuando el mes tiene acuse.

**Tech Stack:** React 19 + TS + Vite, Appwrite web SDK, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-06-pago-mensual-sat-design.md`

## Global Constraints

- Textos, errores y commits en español.
- Montos en millonésimas `bigint` (`units()`); los imports en tiempo de ejecución de módulos probados llevan extensión `.ts`.
- Tasas RESICO, aplicadas al total de la base del mes (no por tramos), en pesos:
  - base ≤ 25,000.00: 1.00%
  - base ≤ 50,000.00: 1.10%
  - base ≤ 83,333.33: 1.50%
  - base ≤ 208,333.33: 2.00%
  - base ≤ 3,500,000.00: 2.50%
  - base mayor: 2.50% con aviso "Superas el límite de RESICO".
- Base de una venta = `total − vat + vatWithheld + isr`, convertida a MXN con `rate(e)`. Solo ventas cobradas en el mes según `paidDate`. Las notas de crédito (`E`) restan.
- ISR a pagar = max(round6(base × tasa) − ISR retenido en esas ventas, 0).
- Redondeo a pesos (`roundPesos`): ≤ 0.50 baja, ≥ 0.51 sube. Se aplica solo a los montos a capturar.
- Un mes con acuse está congelado: se muestra lo declarado.
  - IVA = `vat` del acuse, 0 si está vacío.
  - ISR = `isr` del acuse; si está vacío y existen `amount` y `vat`, `amount − vat` (derivado).
  - Total = `amount`.
- Aviso de diferencia cuando |declarado − calculado redondeado| > $1, igual que en el IVA.
- Sin `regimen === '626'`: no se calcula ISR; texto "Configura tu régimen RESICO (626) para calcular el ISR".

## Review Focus

1. Venta en USD cobrada en el mes: su base entra convertida a MXN. Sin tipo de cambio, queda fuera y aparece en `missingRate` (prueba en Task 1).
2. Nota de crédito de venta cobrada: resta de la base (prueba en Task 1).
3. ISR retenido mayor que el ISR calculado: el resultado es 0, nunca negativo (prueba en Task 1).
4. Acuse con `isr` vacío, `amount` 690 y `vat` 561: ISR derivado 129, marcado como derivado (prueba en Task 1).
5. Base de exactamente 25,000.00: aplica 1.00%, no 1.10% (prueba en Task 1).

---

### Task 1: cálculo puro del ISR, redondeo y lo declarado

**Files:**
- Modify: `src/cierre.ts`
- Test: `tests/cierre.test.mjs`

**Interfaces:**
- Produces (en `src/cierre.ts`):
  - `export function roundPesos(v: bigint): bigint` devuelve millonésimas múltiplo de 1 000 000. Aplica la regla de las Global Constraints; con negativos, simétrico.
  - `export function resicoRate(base: bigint): { rate: bigint; overLimit: boolean }`: `rate` en millonésimas, así 1% = `10000n`.
  - `export type IsrClose = { base: bigint; rate: bigint; overLimit: boolean; computed: bigint; withheld: bigint; payable: bigint; missingRate: Entry[] }`
  - `export function isrClose(entries: Entry[], month: string): IsrClose`
    - Ventas con `paidDate(e).date` en `month`; sin tipo de cambio van a `missingRate`.
    - `computed = base × rate / 1 000 000`, redondeado a millonésimas con la misma regla que `toMXN`.
    - `payable = max(computed − withheld, 0)`.
  - `export type DeclaredPayment = { vat: bigint; isr: bigint | null; isrDerived: boolean; total: bigint | null }`
  - `export function declaredPayment(r: { vat: string; isr: string; amount: string }): DeclaredPayment`

- [ ] **Step 1: pruebas que fallan.**
  - `roundPesos(129_400000n) === 129_000000n`; `roundPesos(561_500000n) === 561_000000n`; `roundPesos(561_510000n) === 562_000000n`.
  - `resicoRate`: 25_000_000000n → 1% sin `overLimit`; 25_000_000001n → 1.1%; 3_500_000_000001n → 2.5% con `overLimit` true.
  - `isrClose` con una venta PUE de noviembre, `total '15010.40'`, `vat '2070.40'`, `vatWithheld '0'`, `isr '0'` → `base 12_940_000000n`, `computed 129_400000n`, `payable 129_400000n`.
  - Una venta USD con `total '116'`, `vat '16'` y `exchangeRate '17.5'` → base 1_750_000000n. Sin tipo de cambio → en `missingRate`.
  - Una nota de crédito de venta con `total '1160'`, `vat '160'`, pagada en el mes → resta 1000 de la base.
  - Una venta con `isr '200'` retenido y `computed` 129.40 → `payable 0n`.
  - Las compras y las ventas no cobradas no cuentan.
  - `declaredPayment({vat:'561', isr:'', amount:'690'})` → `{vat:561_000000n, isr:129_000000n, isrDerived:true, total:690_000000n}`.
  - `declaredPayment({vat:'561', isr:'129', amount:'690'})` → `isrDerived false`.
  - `declaredPayment({vat:'', isr:'', amount:''})` → `{vat:0n, isr:null, isrDerived:false, total:null}`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Calcula el ISR RESICO del mes y lo declarado en el acuse".

### Task 2: ISR del acuse

**Files:**
- Modify: `src/api.ts`. `ReceiptFields` gana `isr: string`, que se lee como `row.isr || ''`; `saveReceipt` y `editReceipt` lo envían.
- Modify: `src/parseReceipt.ts`. `receiptSuggestions` sugiere `isr` del bloque de ISR, con la misma técnica de bloques que usa `vat`: el importe a pagar del concepto ISR. Si es ambiguo, `undefined`.
- Modify: `src/Receipts.tsx`. Campo "ISR declarado a pagar", opcional, validado con `taxAmount` y sugerido; se muestra junto a "IVA declarado a pagar".
- Modify: `infra/resources.json`. La tabla `acuses` gana `{ "key": "isr", "type": "string", "size": 32, "required": false }` después de `favor`.
- Test: `tests/receipt.test.mjs`

**Interfaces:**
- Produces: `ReceiptFields.isr: string`, y `Receipt` lo hereda.

- [ ] **Step 1: pruebas que fallan.**
  - Un texto de acuse con un bloque ISR que dice "Cantidad a pagar 129" y un bloque IVA que dice "Cantidad a pagar 561" → `isr '129'` y `vat '561'`.
  - Si hay dos importes distintos en bloques ISR → `isr` `undefined`.
  - Un texto sin ISR → `isr` `undefined`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` y `npm run build` → PASS.
- [ ] **Step 5: commit** "Guarda el ISR declarado del acuse".

### Task 3: tarjeta y panel "Pago mensual al SAT"

**Files:**
- Modify: `src/Cierre.tsx`, y `src/App.tsx` o `src/Taxes.tsx` solo para cambiar el texto del botón que abre el panel.

**Interfaces:**
- Consumes: `isrClose`, `IsrClose`, `declaredPayment`, `roundPesos` (Task 1); `Receipt.isr` (Task 2); `Settings.regimen`.

- [ ] **Step 1: tarjeta (`SaldoCard`, se conserva el nombre exportado).**
  - Título "A pagar al SAT · <mes>".
  - Monto: el total. Si el mes tiene acuse, `declaredPayment.total ?? (vat + isr)` declarados. Si no, `roundPesos(step.payable) + roundPesos(isr.payable)`.
  - Línea pequeña:
    - "IVA $X · ISR $Y", en pesos enteros;
    - "· declarado" cuando el mes tiene acuse;
    - "· ISR sin calcular" si el régimen no es 626 (en ese caso el total es solo el IVA).
  - Conserva el detalle de saldo a favor: "saldo a favor de <mes anterior> $Z" cuando `carriedIn > 0`.
  - Si el resultado de IVA es a favor, muestra "IVA a favor para <mes siguiente> $W" en lugar de "IVA $0".
  - Corrección: "Captura tu saldo a favor inicial" solo aparece si `noOpening` y el saldo arrastrado no viene de un acuse, es decir, `step.provisional` o no hay acuse en el mes anterior.
- [ ] **Step 2: panel.**
  - Título "Pago mensual al SAT".
  - Las secciones de IVA quedan como están.
  - Nueva sección "ISR (RESICO)" con:
    - "Ingresos cobrados sin IVA" (base);
    - "Tasa" (por ejemplo "1.00 %");
    - "ISR del mes";
    - "ISR que te retuvieron";
    - "ISR a pagar".
  - Bloque final "A capturar en el SAT": IVA, ISR y Total, en pesos enteros.
  - Si el mes tiene acuse, ese bloque muestra lo declarado con la etiqueta "Declarado (acuse)". Si el ISR es derivado, añade "ISR derivado del total del acuse".
  - Aviso "Declaraste ISR $X, miconta calcula $Y" si la diferencia supera $1.
  - Avisos de RESICO: `overLimit` → "Superas el límite de RESICO"; régimen distinto de 626 → el texto de las Global Constraints.
- [ ] **Step 3:** `npm test` y `npm run build` → PASS.
- [ ] **Step 4: commit** "Muestra el pago mensual al SAT con IVA e ISR".

### Task 4: despliegue (controlador)

- [ ] Crear en Appwrite la columna `isr` de `acuses` (string, 32, no requerida).
- [ ] Actualizar README (sección del cierre) y CLAUDE.md (convención del ISR RESICO).
- [ ] `npm test` y `npm run build` → PASS.
- [ ] Push a la rama. Publicar en `main` con la aprobación del usuario.
