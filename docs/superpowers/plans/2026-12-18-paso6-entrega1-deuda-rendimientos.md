# Paso 6, entrega 1: deuda, rendimientos y pendientes de cajitas — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finanzas muestra cuánto debe el dueño ("Debo en total", Tengo/Debo/Neto), sus compras a meses, el saldo estimado y el rendimiento de sus cajitas, y convierte los avisos de cajita de Nu en pendientes que pide contestar.

**Architecture:** La lógica nueva va en módulos puros y probados:
- `src/finanzas.ts` (modelo);
- `src/movimientos.ts` (lector de cajita);
- `src/cajitas.ts` (pendientes);
- `src/rendimiento.ts` (saldo estimado);
- `src/deuda.ts` (deuda y MSI);
- `src/tarjetas.ts` (a pagar con MSI).

La UI se reparte en componentes nuevos: `DeboCard.tsx`, `PendientesCajita.tsx` y `MsiDialog.tsx`. Finanzas pasa a leer todos sus avisos de un solo hook por rango. El servidor (panorama, alertas, consejero) reutiliza los mismos módulos y se reempaqueta en `api/`.

**Tech Stack:** React 19 + TypeScript + Vite, Appwrite web SDK, `node --test` con imports `.ts`, Vercel Functions (esbuild).

**Spec:** `docs/superpowers/specs/2026-12-18-paso6-deuda-rendimientos-app-design.md`. Esta entrega cubre §1–§4 y la parte de servidor de §2 y §4. Las entregas 2–4 tendrán su propio plan.

## Global Constraints

**Texto e idioma**
- Toda la UI, los mensajes, los errores y los commits van en español. Cada commit termina con:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01VjtKWXadoyZSLE8hP3KaQd
  ```

**Código**
- Montos en millonésimas `bigint` (`units`, `money(v, 'MXN')`). Fechas `YYYY-MM-DD`; meses `YYYY-MM`.
- Los módulos que importan las pruebas son TS puro: importan valores con extensión `.ts` y no usan imports solo de Vite.
- `movimientos.ts` **no** importa `finanzas.ts`, porque se crearía un ciclo con `settings.ts`.
- `readFinanzas` es tolerante: descarta lo malo y nunca truena.
- Todo cambio a Finanzas se guarda con `saveFinanzas(cambio)`, que aplica el cambio a lo guardado.

**Cifras visibles** (no se cuenta dos veces nada, y nada estimado se presenta como real)
- Todo saldo calculado lleva un chip con texto: "estimado", "desactualizado" o "capturado".
- La deuda capturada **incluye** lo que falta de las compras a meses. Las MSI solo informan ("de eso, $X a meses por facturar") y ajustan "Pagar ~$X".
- Un movimiento de cajita nunca es gasto, ingreso, traspaso, impuestos ni "por revisar".
- Un aviso solo cuenta para la deuda y los estimados si su fecha es **estrictamente posterior** a la fecha base. Fecha base de un saldo = `min(fecha, último día de su mes)`.

**Prohibido**
- Ninguna cifra fiscal cambia: `node tests/visual/capturas.mjs --comprobar` debe dar cifras idénticas.
- Sin dependencias nuevas, sin tablas ni funciones nuevas de Appwrite, sin cambios a `vercel.json`.
- Datos de prueba falsos y genéricos (instituciones "Nu", "BBVA" o "Banco Demo" están bien; nombres y montos reales del dueño, no).

**Antes de cada commit que toque `src/` importado por `server/`, `server/` o `api-src/`:** correr `npm run build` y subir `api/` (`tests/api-empaquetada.test.mjs` lo exige).

## Review Focus

1. **Aviso de cajita sin cajitas de Nu registradas.** Se ve en la lista como "Cajita", no es pendiente y no truena. Prueba en la Tarea 4.
2. **Retiro mayor que el saldo estimado de la cajita**, o un depósito que deja a la madre debajo de 0. Se queda en $0, pasa a `desactualizado` y Tengo dice "incompleto". Prueba en la Tarea 5.
3. **Tarjeta con deuda capturada pero sin corte o límite.** La deuda se calcula igual: no llama a `periodoTarjeta` y no hay "Pagar ~$X". Prueba en la Tarea 6.
4. **MSI que ya terminó o que empieza en un mes futuro.** "Por facturar" es correcto (0 o el total), y la compra se sigue listando con "Terminó en …". Prueba en la Tarea 6.
5. **Rendimiento tecleado como "13%", " 13.5 " o "13,5".** Los dos primeros se aceptan; "13,5" da un error claro. Pruebas en la Tarea 1.

---

### Task 1: Modelo de Finanzas (rendimiento, MSI, cambio de tipo, cajitas de Nu)

**Files:**
- Modify: `src/finanzas.ts`
- Test: `tests/finanzas.test.mjs`

**Interfaces:**
- Produces, en `src/finanzas.ts`:
  - `type Msi = { id: string; concepto: string; monto: string; meses: number; fecha: string; primerMes: string; movimientoId?: string }`;
  - `Cuenta` gana `rendimiento?: number` (solo `cuenta`/`apartado`) y `msi?: Msi[]` (solo `tarjeta`, máximo 60);
  - `DatosCuenta` incluye `rendimiento`;
  - `normalizarRendimiento(texto: string): number | null | 'invalido'`: `''` → `null`; `'13%'` / `' 13.5 '` → número; `'13,5'` → `'invalido'`;
  - `msiError(m: Omit<Msi, 'id'>): string | null`;
  - `conMsi(f: Finanzas, tarjetaId: string, id: string, datos: Omit<Msi, 'id'>): Finanzas`: agrega o edita; si la tarjeta ya no existe lanza `CuentaBorrada`; un error de datos lanza `Error` con el texto de `msiError`;
  - `sinMsi(f: Finanzas, tarjetaId: string, id: string): Finanzas`;
  - `pierdeHistorial(previa: Cuenta | undefined, tipo: TipoCuenta): boolean`: true si el tipo cambia hacia o desde `'tarjeta'` y `previa` tiene `saldos` o `msi`;
  - `fechaBase(s: Saldo): string`;
  - `esCajitaNu(c: Cuenta, cuentas: Cuenta[]): boolean`;
  - `madreDe(c: Cuenta, cuentas: Cuenta[]): Cuenta | null`.
- Consumes: `bancoTarjeta` de `src/tarjetas.ts` (ya importa solo de `movimientos.ts`; no crea ciclo).

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/finanzas.test.mjs`:

```js
test('readFinanzas conserva rendimiento y msi válidos y descarta los malos', () => {
  const f = readFinanzas({ cuentas: [
    { id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', rendimiento: 13, saldos: [] },
    { id: 'x', nombre: 'Mala', tipo: 'cuenta', rendimiento: 0, saldos: [] },
    { id: 't', nombre: 'Crédito', tipo: 'tarjeta', rendimiento: 5, msi: [
      { id: 'm1', concepto: 'Laptop', monto: '12000.00', meses: 12, fecha: '2026-11-20', primerMes: '2026-12' },
      { id: 'm2', concepto: '', monto: '-1', meses: 1, fecha: 'x', primerMes: '2026-13' },
    ], saldos: [] },
  ] })
  assert.equal(f.cuentas[0].rendimiento, 13)
  assert.equal(f.cuentas[1].rendimiento, undefined)
  assert.equal(f.cuentas[2].rendimiento, undefined) // una tarjeta no rinde
  assert.deepEqual(f.cuentas[2].msi.map((m) => m.id), ['m1'])
})
test('normalizarRendimiento acepta 13% y 13.5 y rechaza 13,5', () => {
  assert.equal(normalizarRendimiento('13%'), 13)
  assert.equal(normalizarRendimiento(' 13.5 '), 13.5)
  assert.equal(normalizarRendimiento(''), null)
  assert.equal(normalizarRendimiento('13,5'), 'invalido')
  assert.equal(normalizarRendimiento('101'), 'invalido')
})
test('editar el corte de una tarjeta conserva sus msi', () => {
  const f = conMsi(base(), 't', 'm1', msiValida())
  const g = editarCuenta(f, 't', { nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', corte: 10, limite: 1 })
  assert.equal(g.cuentas.find((c) => c.id === 't').msi.length, 1)
})
test('cambiar a tarjeta o desde tarjeta borra saldos y msi', () => {
  const f = conSaldos(base(), '2026-12', '2026-12-18', { c: '500' }, '2026-12-18')
  assert.equal(pierdeHistorial(f.cuentas.find((c) => c.id === 'c'), 'tarjeta'), true)
  const g = editarCuenta(f, 'c', { nombre: 'Cajita', institucion: 'Nu', tipo: 'tarjeta' })
  assert.deepEqual(g.cuentas.find((c) => c.id === 'c').saldos, [])
})
test('rendimiento en una tarjeta es error de formulario', () => {
  assert.match(cuentaError({ nombre: 'T', institucion: '', tipo: 'tarjeta', rendimiento: 5 }, []), /solo de cuentas y apartados/)
})
test('desdePrimerSaldo ignora la deuda de una tarjeta y evolucion también', () => {
  /* tarjeta con saldo en 2026-06, cuenta con saldo en 2026-10 */
  assert.equal(desdePrimerSaldo(f, lastMonths)[0], '2026-10')
  assert.equal(evolucion(f, ['2026-10'])[0].total, units('100'))
})
test('fechaBase de una captura atrasada es el último día de su mes', () => {
  assert.equal(fechaBase({ mes: '2026-11', fecha: '2026-12-18', monto: '1' }), '2026-11-30')
  assert.equal(fechaBase({ mes: '2026-12', fecha: '2026-12-18', monto: '1' }), '2026-12-18')
})
test('esCajitaNu por institución propia o por madre Nu; madreDe cae en la única cuenta Nu', () => {
  /* apartado con institucion 'Nu' sin madre → true, madreDe → la única cuenta Nu;
     apartado sin institución con madre Nu → true; apartado de 'Mercado Pago' → false */
})
```

`base()` y `msiValida()` son *helpers* locales con datos falsos. Completa los cuerpos marcados con `/* */` con esos mismos datos.

- [ ] **Step 2: Correr y ver que fallan**

Run: `node --test tests/finanzas.test.mjs`
Expected: FAIL (`normalizarRendimiento is not a function`, etc.)

- [ ] **Step 3: Implementar en `src/finanzas.ts`**

Valores exactos:
- **Rendimiento:**
  - válido si `typeof r === 'number' && r > 0 && r <= 100 && Math.round(r * 100) === r * 100`;
  - `normalizarRendimiento` quita espacios y un `%` final, y valida contra `/^\d{1,3}(\.\d{1,2})?$/`.
- **Mensajes de `cuentaError`:**
  - `'El rendimiento es solo de cuentas y apartados.'`;
  - `'El rendimiento debe ser mayor que 0 y hasta 100, con hasta 2 decimales.'`.
- **`msiError`:**
  - `concepto` de 1 a 60 caracteres, recortado → `'El concepto debe tener de 1 a 60 caracteres.'`;
  - `monto` con `saldoError` → `'El monto debe ser un número sin signo con hasta 2 decimales.'`;
  - `meses` entero de 2 a 48 → `'Los meses deben ser de 2 a 48.'`;
  - `fecha` con `readDate` → `'La fecha de compra no es válida.'`;
  - `primerMes` con `mesValido` → `'El primer mes no es válido.'`.
- **Lectura:** `readFinanzas` lee `msi` con `msiError === null`, `id` string no vacío y no repetido, máximo 60, y conserva `movimientoId` si es string no vacío.
- **`conCuenta`:**
  - copia `rendimiento` en `limpia` solo si no es tarjeta;
  - conserva `previa.msi` si el tipo sigue siendo `'tarjeta'`;
  - con `pierdeHistorial(previa, limpia.tipo)`, deja `saldos: []` y sin `msi`.
- **`desdePrimerSaldo`** salta `c.tipo === 'tarjeta'`.
- **`esCajitaNu(c)`:** `c.tipo === 'apartado'` y (`bancoTarjeta(c) === 'Nu'` o su madre es una `cuenta` con `bancoTarjeta === 'Nu'`).
- **`madreDe(c)`:** la cuenta `madre`; si no tiene y es cajita de Nu, la única `cuenta` con banco Nu; si no, `null`.

- [ ] **Step 4: Correr y ver que pasan**

Run: `node --test tests/finanzas.test.mjs && npx tsc --noEmit`
Expected: PASS, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add src/finanzas.ts tests/finanzas.test.mjs
git commit -m "Finanzas: rendimiento, compras a meses y cambio de tipo sin perder datos"
```

---

### Task 2: Lector de avisos de cajita de Nu

**Files:**
- Modify: `src/movimientos.ts`
- Test: `tests/movimientos.test.mjs`

**Interfaces:**
- Produces, en `src/movimientos.ts`:
  - `TipoMov` gana `'cajita'`; `Clase` gana `'cajita'`;
  - `Movimiento` gana `direccion?: 'entrada' | 'salida'`, `cajita?: string` (id de cuenta) y `enSaldo?: true`;
  - `type RespuestaCajita = { monto: string; cuentaId: string } | { enSaldo: true }`; `Aviso['payload']` gana `cajita?: RespuestaCajita`;
  - `export const TIPOS_ELEGIBLES: TipoMov[]` = los seis tipos de hoy, **sin** `'cajita'`; lo usan `reglaError`, `readReglas` y el select del diálogo;
  - `export function cajitaRespondida(m: Movimiento): boolean` = `m.monto !== null || m.enSaldo === true`;
  - `export function bancoConComprasTarjeta(b: Banco): boolean`: true si algún lector de ese banco da `medio 'tarjeta'` y `clase 'compra'`;
  - `export function filtrarMovimientos` sin cambios (`cajita` solo aparece en `'todos'`).

- [ ] **Step 1: Pruebas que fallan**, con los textos reales del hallazgo:

```js
const nu = (titulo, texto, extra = {}) => aviso({ fuente: 'com.nu.production', titulo, texto, ...extra })
test('los avisos reales de cajita de Nu son tipo cajita con dirección', () => {
  const r = leerAviso(nu('Retiraste dinero de tu Cajita 🤑', 'Tus ahorros ya están disponibles para ti en el saldo de tu Cuenta.'))
  assert.equal(r.tipo, 'cajita'); assert.equal(r.clase, 'cajita'); assert.equal(r.direccion, 'salida'); assert.equal(r.monto, null)
  const a = leerAviso(nu('Agregaste dinero a tu Cajita 💰', '¡Tu dinero ya está trabajando para ti! Lo haremos crecer y podrás cumplir tus propósitos más rápido.'))
  assert.equal(a.direccion, 'entrada')
})
test('un aviso de cajita con texto vacío u oculto sigue siendo cajita', () => {
  assert.equal(leerAviso(nu('Agregaste dinero a tu Cajita 💰', '')).tipo, 'cajita')
  assert.equal(leerAviso(nu('Agregaste dinero a tu Cajita 💰', 'Contenido sensible oculto')).tipo, 'cajita')
})
test('la respuesta guardada da monto y cajita, o enSaldo', () => {
  const r = leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '500.00', cuentaId: 'turbo' } }))
  assert.equal(r.monto, units('500.00')); assert.equal(r.cajita, 'turbo'); assert.equal(cajitaRespondida(r), true)
  assert.equal(leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { enSaldo: true } })).enSaldo, true)
  assert.equal(leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '-3', cuentaId: 'turbo' } })).monto, null)
})
test('las reglas no cambian un aviso de cajita y una corrección solo puede ignorarlo', () => {
  const a = nu('Agregaste dinero a tu Cajita', 'x', { correccion: { tipo: 'gasto' } })
  assert.equal(aplicar(leerAviso(a), a, [{ texto: 'cajita', tipo: 'gasto' }]).tipo, 'cajita')
  const b = nu('Agregaste dinero a tu Cajita', 'x', { correccion: { tipo: 'ignorado' } })
  assert.equal(aplicar(leerAviso(b), b, []).tipo, 'ignorado')
})
test('readReglas descarta tipo cajita y reglaError lo rechaza', () => {
  assert.deepEqual(readReglas([{ texto: 'cajita', tipo: 'cajita' }]), [])
  assert.match(reglaError({ texto: 'cajita', tipo: 'cajita' }), /tipo válido/)
})
test('un movimiento de cajita respondido no cuenta en resumen, traspasos ni acuses', () => {
  /* un retiro respondido de $500 y una transferencia "Recibiste $500 en tu Cuenta Nu" el mismo día,
     más un acuse pagado de $500: resumenMovimientos no lo suma (gastos/ingresos/revisar),
     emparejarTraspasos no lo empareja y el acuse no lo marca como impuestos */
})
test('bancoConComprasTarjeta: Nu y BBVA sí, Mercado Pago no', () => { /* … */ })
```

`aviso()` es el *helper* que ya existe en la prueba; si no existe, se crea con un `payload` mínimo. Completa los cuerpos marcados con `/* */` según su comentario.

- [ ] **Step 2: Correr y ver que fallan**

Run: `node --test tests/movimientos.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implementar**

- **Detección:**
  - `const CAJITA = /^(agregaste|retiraste) dinero (a|de) tu cajita/`, sobre `normalizarTexto(titulo)`;
  - en `leerAviso`, justo después de construir `base` y **antes** del retorno "cuerpo vacío/oculto", si `banco === 'Nu'` y coincide, devuelve `{ ...base, tipo: 'cajita', clase: 'cajita', direccion: agregaste ? 'entrada' : 'salida' }` más la respuesta de `a.payload.cajita`:
    - `monto` válido (`/^\d{1,15}(\.\d{1,2})?$/`) y `cuentaId` string no vacío → `monto: units(...)`, `cajita: cuentaId`;
    - `enSaldo === true` → `enSaldo: true`.
- **`aplicar`:** si `m.clase === 'cajita'`, no aplica reglas. De la corrección solo respeta `tipo === 'ignorado'` y `nota`.
- **Tipos:**
  - `TIPOS` pasa a `TIPOS_ELEGIBLES` (exportado);
  - `reglaError` y `readReglas` usan `TIPOS_ELEGIBLES`;
  - el `TipoMov` completo incluye `'cajita'`.

- [ ] **Step 4: Correr**

Run: `node --test tests/movimientos.test.mjs tests/sobres.test.mjs tests/tarjetas.test.mjs && npx tsc --noEmit`
Expected: PASS. Si `tsc` marca la tabla de `src/Movimientos.tsx` o el enum de `server/consejero.ts`, esos se arreglan en las Tareas 8 y 10. Aquí solo se agrega la fila mínima `['cajita', 'Cajita', 'brand']` a la tabla de `Movimientos.tsx` para que compile.

- [ ] **Step 5: Commit**

```bash
git add src/movimientos.ts src/Movimientos.tsx tests/movimientos.test.mjs
git commit -m "Movimientos: avisos de cajita de Nu como tipo propio, fuera de reglas y sumas"
```

---

### Task 3: Carga por rango y guardar la respuesta de cajita

**Files:**
- Modify: `src/api.ts`, `src/useMovimientos.ts`
- Modify: `tests/visual/capturas.mjs` (solo si el mock no responde `between` en `movimientos`; según el recon ya lo hace)

**Interfaces:**
- Produces:
  - `listMovimientosRango(desde: string, hasta: string): Promise<Aviso[]>` en `src/api.ts`: `Query.between('month', desde, hasta)`, paginado igual que `listMovimientos` y con el mismo orden;
  - `responderCajita(a: Aviso, r: RespuestaCajita): Promise<Aviso>` en `src/api.ts`: relee la fila como `corregirMovimiento`, pone `payload.cajita = r` y `estado: 'revisado'`;
  - `useMovimientosRango(desde: string, hasta: string, settings: Settings)` en `src/useMovimientos.ts`: devuelve el mismo objeto que `useMovimientos` (`state`, `error`, `avisos`, `movimientos`, `recargar`) y corre `movimientosDe` **una vez** sobre todo el rango, con todos los acuses hasta `hasta`;
  - `mesMenos(mes: string, n: number): string` exportado desde `src/inicio.ts`, junto a `lastMonths`, puro y probado.

- [ ] **Step 1: Prueba que falla** en `tests/inicio.test.mjs`:

```js
test('mesMenos cruza años', () => {
  assert.equal(mesMenos('2026-12', 12), '2025-12')
  assert.equal(mesMenos('2027-01', 1), '2026-12')
})
```

- [ ] **Step 2:** `node --test tests/inicio.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar `mesMenos`, `listMovimientosRango`, `responderCajita` y `useMovimientosRango`. Reemplazar `mesAnterior` de `useMovimientos.ts` por `mesMenos`.
- [ ] **Step 4:** `node --test tests/inicio.test.mjs && npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit**

```bash
git add src/api.ts src/useMovimientos.ts src/inicio.ts tests/inicio.test.mjs
git commit -m "Avisos por rango de meses y respuesta de cajita guardada en el aviso"
```

---

### Task 4: Pendientes de cajita

**Files:**
- Create: `src/cajitas.ts`
- Test: `tests/cajitas.test.mjs`

**Interfaces:**
- Consumes: `esCajitaNu`, `madreDe`, `fechaBase`, `ultimoSaldo` (Tarea 1); `cajitaRespondida` (Tarea 2).
- Produces:
  - `cajitasNu(f: Finanzas): Cuenta[]`;
  - `baseNu(f: Finanzas, hoy: string): string`: la fecha base **más vieja** entre las cajitas de Nu y sus madres. `''` si alguna no tiene saldo (todo aviso es posterior);
  - `pendientesCajita(movs: Movimiento[], f: Finanzas, hoy: string): Movimiento[]`: los movimientos con `clase 'cajita'`, `tipo 'cajita'` (no ignorados), no respondidos y `fecha > baseNu`. Vacío si no hay cajitas de Nu. Ordenados del más reciente al más viejo.

- [ ] **Step 1: Pruebas que fallan:**

```js
test('un aviso de cajita posterior a la captura es pendiente; uno anterior no', () => {
  // cajita Nu y su madre capturadas el 2026-12-10; avisos el 2026-12-09 y el 2026-12-12
  assert.deepEqual(pendientesCajita(movs, f, '2026-12-18').map((m) => m.fecha), ['2026-12-12'])
})
test('el mismo día de la captura no es pendiente', () => { /* aviso 2026-12-10 → [] */ })
test('respondido, enSaldo o ignorado no es pendiente', () => { /* … */ })
test('sin cajitas de Nu no hay pendientes y no truena', () => {
  assert.deepEqual(pendientesCajita(movs, { cuentas: [] }, '2026-12-18'), [])
})
test('una cajita sin saldo hace pendiente todo aviso', () => { /* … */ })
```

Completa los cuerpos marcados con `/* */` según su comentario.

- [ ] **Step 2:** `node --test tests/cajitas.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar en `src/cajitas.ts`.
- [ ] **Step 4:** `node --test tests/cajitas.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add src/cajitas.ts tests/cajitas.test.mjs
git commit -m "Pendientes de cajita: solo los avisos posteriores a tus saldos"
```

---

### Task 5: Saldo estimado y rendimiento

**Files:**
- Create: `src/rendimiento.ts`
- Modify: `src/tarjetas.ts` (helper de pagos de origen conocido)
- Test: `tests/rendimiento.test.mjs`, `tests/tarjetas.test.mjs`

**Interfaces:**
- Produces:
  - `pagoConOrigen(m: Movimiento, cuentas: Cuenta[]): { cuenta: Cuenta; tarjeta: Cuenta } | null`, en `src/tarjetas.ts`:
    - aplica a `tipo 'traspaso'`, `clase 'pagoTarjeta'`, `medio 'cuenta'`, con monto y `origen !== 'pareja'`;
    - `cuenta` = la única `tipo 'cuenta'` con `bancoTarjeta === m.banco`;
    - `tarjeta` = la única tarjeta de ese banco, o la que coincide en terminación;
    - `null` si algo es ambiguo.
  - En `src/rendimiento.ts`:
    - `type EstadoSaldo = 'capturado' | 'estimado' | 'desactualizado'`;
    - `type Estimado = { monto: bigint; base: string; estado: EstadoSaldo; rendimientoMes: bigint; rendimiento30d: bigint; enCero: boolean }`;
    - `factor(r: number, dias: number): number` = `(1 + r / 36500) ** dias`;
    - `estimados(f: Finanzas, movs: Movimiento[], hoy: string): Map<string, Estimado>`: una entrada por `cuenta`/`apartado` con saldo capturado. No incluye tarjetas.

**Reglas** (spec §3):
- **Tramos:** se ordenan los eventos posteriores a la base (estrictamente). En cada tramo entre eventos se aplica el interés con `factor` y se convierte a millonésimas como `monto * BigInt(Math.round(f * 1e9)) / 1_000_000_000n`.
- **Eventos:**
  - cajita respondida con monto: entrada suma a la cajita y resta a `madreDe`; salida al revés;
  - `pagoConOrigen`: resta a `cuenta`.
- **Piso en 0:** si un saldo queda < 0, se deja en 0 con `enCero: true` y estado `desactualizado`.
- **`rendimientoMes`:** lo generado desde `max(primer día del mes de hoy, base)`.
- **`rendimiento30d`:** `monto * (factor(r, 30) − 1)`.
- **Estado:**
  - `desactualizado` si `pendientesCajita` no está vacío y la cuenta es cajita de Nu o su madre, o si `enCero`;
  - `estimado` si hubo interés o eventos;
  - `capturado` en cualquier otro caso.

- [ ] **Step 1: Pruebas que fallan:**

```js
test('13% compuesto diario por 365 días da la GAT de 13.88%', () => {
  // cajita de $10,000 capturada el 2025-12-18 con rendimiento 13, hoy 2026-12-18
  assert.equal(aCentavos(estimados(f, [], '2026-12-18').get('turbo').monto), units('11388.02'))
})
test('un depósito a mitad del tramo suma a la cajita, resta a la madre y sigue rindiendo', () => { /* … */ })
test('un retiro mayor que el saldo deja la cajita en 0 y desactualizada', () => {
  const e = estimados(f, [retiroRespondido('900000')], hoy).get('turbo')
  assert.equal(e.monto, 0n); assert.equal(e.estado, 'desactualizado'); assert.equal(e.enCero, true)
})
test('sin rendimiento ni eventos el estado es capturado', () => { /* … */ })
test('un pendiente de cajita de Nu marca desactualizadas las cajitas de Nu y su madre, no las de Mercado Pago', () => { /* … */ })
test('el aviso del mismo día de la captura no se aplica', () => { /* … */ })
test('pagoConOrigen: cargo de BBVA a la cuenta con una sola cuenta BBVA → cuenta y tarjeta; ambiguo → null', () => { /* … */ })
```

Completa los cuerpos marcados con `/* */` según su comentario.

- [ ] **Step 2:** `node --test tests/rendimiento.test.mjs tests/tarjetas.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Las mismas pruebas → PASS; `npx tsc --noEmit` limpio.
- [ ] **Step 5: Commit**

```bash
git add src/rendimiento.ts src/tarjetas.ts tests/rendimiento.test.mjs tests/tarjetas.test.mjs
git commit -m "Saldo estimado: rendimiento diario de cajitas y movimientos de cajita"
```

---

### Task 6: Deuda de tarjetas, MSI y "Pagar ~$X"

**Files:**
- Create: `src/deuda.ts`
- Modify: `src/tarjetas.ts`
- Test: `tests/deuda.test.mjs`, `tests/tarjetas.test.mjs`

**Interfaces:**
- Consumes: `Msi`, `fechaBase`, `ultimoSaldo` (T1); `bancoConComprasTarjeta` (T2); `pagoConOrigen` (T5); `estimados` (T5).
- Produces:
  - **MSI**, en `src/deuda.ts`:
    - `mensualidades(m: Msi): { mes: string; monto: bigint }[]`: `meses` entradas desde `primerMes`; cada una es `units(monto) / meses` redondeada a centavos hacia abajo, y la última se lleva el residuo;
    - `estadoMsi(m: Msi, ultimoCorte: string): { mensualidad: bigint; facturadas: number; restantes: number; porFacturar: bigint; termina: string }`. `ultimoCorte` es `YYYY-MM`; facturadas = las de mes ≤ `ultimoCorte`;
    - `primerMesPropuesto(t: Cuenta, fecha: string): string`: el mes de `periodoQueTermina` del periodo que contiene `fecha`. Sin `corte`, el mes de `fecha`.
  - **Deuda**, en `src/deuda.ts`:
    - `type DeudaTarjeta = { tarjeta: Cuenta; monto: bigint | null; estado: 'capturado' | 'estimado' | 'desactualizado' | 'sinCaptura'; aMeses: bigint; sinAvisos: boolean }`;
    - `deudaTarjeta(t: Cuenta, cuentas: Cuenta[], movs: Movimiento[], hoy: string): DeudaTarjeta`;
    - `encabezado(f: Finanzas, movs: Movimiento[], hoy: string): { debo: bigint; tengo: bigint; neto: bigint; tarjetas: DeudaTarjeta[]; sinCaptura: number; incompleto: boolean; generan30d: bigint }`. `tengo` suma los estimados de `estimados` (o el capturado si no hay estimado). `incompleto` es true si alguna cuenta está `enCero` o desactualizada;
  - **En `src/tarjetas.ts`:** `aPagarEstimado` conserva su firma y devuelve además `meses: bigint` (la parte de mensualidades).

**Reglas de `deudaTarjeta`** (spec §2):
- **Sin captura:** `sinCaptura`, `monto: null`.
- **Base:** `fechaBase` de la última deuda. No llama a `periodoTarjeta` (no requiere corte ni límite).
- **Compras:** se suman los `gasto` con `medio 'tarjeta'` del banco, terminación igual o tarjeta única del banco, con fecha > base.
- **Pagos:**
  - se restan los `pagoConOrigen(m).tarjeta === t` con fecha > base;
  - un `pagoTarjeta` con `medio 'tarjeta'` (por ejemplo "Recibimos tu pago") con fecha > base no se resta y pone `desactualizado`.
- **Piso:** mínimo 0.
- **Estado:**
  - `sinAvisos = !bancoConComprasTarjeta(banco)`; con `sinAvisos` el estado es `capturado`;
  - `estimado` si hubo compras o pagos aplicados.
- **`aMeses`:** la suma de `porFacturar` de sus MSI con el último corte (`periodoTarjeta(t, hoy).hasta.slice(0, 7)` si hay corte y límite; si no, el mes de hoy).

**Reglas de `aPagarEstimado`:**
- excluye los gastos cuyo `id` es `movimientoId` de alguna MSI de la tarjeta;
- suma las mensualidades con `mes === periodo.hasta.slice(0, 7)`, salvo las de MSI **sin** `movimientoId` cuya `fecha` está en `[periodo.desde, periodo.hasta]`.

- [ ] **Step 1: Pruebas que fallan:**

```js
test('mensualidades: el residuo va en la última', () => {
  const m = mensualidades({ ...msi, monto: '1000.00', meses: 3, primerMes: '2026-12' })
  assert.deepEqual(m.map((x) => x.monto), [units('333.33'), units('333.33'), units('333.34')])
  assert.deepEqual(m.map((x) => x.mes), ['2026-12', '2027-01', '2027-02'])
})
test('estadoMsi de una compra terminada y de una que empieza en el futuro', () => {
  assert.equal(estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2025-01' }, '2026-12').porFacturar, 0n)
  assert.equal(estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2027-03' }, '2026-12').porFacturar, units('1200'))
})
test('deuda estimada: captura + compras posteriores − pagos de origen conocido', () => { /* … */ })
test('"Recibimos tu pago" posterior no se resta y deja la tarjeta desactualizada', () => { /* … */ })
test('tarjeta sin corte ni límite con deuda capturada no truena', () => { /* … */ })
test('Mercado Pago: deuda capturada sale como capturado con sinAvisos', () => { /* … */ })
test('encabezado: neto = tengo − debo; tarjetas sin captura fuera y contadas', () => { /* … */ })
// en tests/tarjetas.test.mjs
test('aPagarEstimado con una MSI ligada y una sin ligar en el mismo periodo', () => {
  // ligada: excluye su aviso de $12,000 y suma $1,000; sin ligar: suma su aviso de $6,000 y no su mensualidad
})
test('aPagarEstimado suma la mensualidad de una MSI sin ligar de un periodo anterior', () => { /* … */ })
```

Completa los cuerpos marcados con `/* */` según su comentario.

- [ ] **Step 2:** `node --test tests/deuda.test.mjs tests/tarjetas.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar. Exportar `periodoQueTermina` desde `tarjetas.ts` si `primerMesPropuesto` lo necesita.
- [ ] **Step 4:** `node --test tests/deuda.test.mjs tests/tarjetas.test.mjs tests/sobres.test.mjs` → PASS. Luego `npm run build`, porque `tarjetas.ts` lo empaqueta el servidor, y `node --test tests/api-empaquetada.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add src/deuda.ts src/tarjetas.ts tests/deuda.test.mjs tests/tarjetas.test.mjs api/
git commit -m "Deuda de tarjetas con compras a meses y pago estimado sin contar dos veces"
```

---

### Task 7: UI — encabezado, saldos de tarjetas, rendimiento y lista de cuentas

**Files:**
- Create: `src/DeboCard.tsx`
- Modify: `src/Finanzas.tsx`, `src/style.css`

**Interfaces:**
- Consumes: `encabezado`, `deudaTarjeta` (T6); `estimados` (T5); `useMovimientosRango`, `mesMenos` (T3); `normalizarRendimiento`, `pierdeHistorial` (T1).
- Produces: `DeboCard({ datos, carga }: { datos: ReturnType<typeof encabezado>; carga: { state; error } })`.

**Pasos:**

- [ ] **Step 1: Una sola fuente de avisos.** En `Finanzas`, cambia `useMovimientosRecientes(mes, settings)` por `useMovimientosRango(mesMenos(mes, 12), mes, settings)`. Sobres, Tarjetas, Gastos, deuda y estimados usan ese resultado. `<Movimientos cambio={…}>` recarga ese hook. Inicio no cambia.
- [ ] **Step 2: `DeboCard`**, la primera tarjeta de `fin-grid`, ancha (`fin-wide`):
  - título "Debo en total" con el monto de `debo`;
  - una fila por tarjeta: nombre, deuda con chip de estado (`capturado` / `estimado` / `desactualizado`), "(de eso, $X a meses por facturar)" si `aMeses > 0`, y fecha de pago con `chipVencimiento` si tiene corte y límite;
  - "Sin deuda capturada" para `sinCaptura`, y nota "N tarjetas sin deuda capturada";
  - "Sin avisos de compras de esta tarjeta" para `sinAvisos`;
  - debajo, "Tengo $X · Debo $Y · Neto $Z" (el signo de Neto también en texto). Si `incompleto`, agrega "Tengo incompleto: actualiza tus saldos";
  - si `generan30d > 0`: "Tus cajitas te generan ~$X al mes".
- [ ] **Step 3: `SaldosDialog` incluye tarjetas** en un grupo "Tarjetas de crédito", con la ayuda: «Lo que debes en total en esta tarjeta, incluyendo lo que falta de tus compras a meses.» Quita el filtro `sinTarjetas`.
- [ ] **Step 4: `CuentaDialog`.**
  - Campo "Rendimiento anual (%)" para cuenta y apartado, con la ayuda: «Opcional. La tasa que te da tu banco; vacío si no rinde.» Valida con `normalizarRendimiento` y muestra el error de `cuentaError`.
  - Al guardar, si `pierdeHistorial(cuenta, datos.tipo)`, pide `confirm('Se borrarán los saldos de esta cuenta. ¿Continuar?')`.
  - El estado inicial copia `rendimiento`.
- [ ] **Step 5: Lista de cuentas** (`fila`):
  - cuentas y apartados muestran el estimado (o el capturado) con su chip;
  - con rendimiento, "13% anual · +$X este mes" (`rendimientoMes`);
  - las tarjetas muestran su deuda (o "—");
  - Total, En apartados, Evolución y el reparto siguen con lo **capturado** (spec §3). `ImpuestosCard` también, pero muestra el chip "desactualizado" si su apartado lo está.
- [ ] **Step 6: CSS** para `.debo`, sus filas y chips, con tokens existentes y sin colores nuevos. Los chips llevan texto y tienen al menos 12 px.
- [ ] **Step 7: Verificar**

Run: `npx tsc --noEmit && npm test && npm run build`
Expected: todo en verde.

- [ ] **Step 8: Commit**

```bash
git add src/DeboCard.tsx src/Finanzas.tsx src/style.css
git commit -m "Finanzas: Debo en total, Tengo/Debo/Neto, rendimiento y deuda por tarjeta"
```

---

### Task 8: UI — pendientes de cajita y lista de movimientos

**Files:**
- Create: `src/PendientesCajita.tsx`
- Modify: `src/Finanzas.tsx`, `src/Movimientos.tsx`, `src/style.css`

**Interfaces:**
- Consumes: `pendientesCajita`, `cajitasNu` (T4); `responderCajita` (T3); `corregirMovimiento`, `borrarMovimiento` (existentes); `fullDate` + weekday (ver abajo).
- Produces:
  - `PendientesCajita({ pendientes, avisos, cajitas, ultimaCajita, cambio })`;
  - `fechaLarga(d: string): string` en `src/inicio.ts` (puro, probado): `'jueves 17 de diciembre de 2026'` (Intl es-MX, `weekday: 'long'`, `timeZone: 'UTC'`, sin la coma). La reutiliza la entrega 3.

**Pasos:**

- [ ] **Step 1: Prueba** en `tests/inicio.test.mjs`: `assert.equal(fechaLarga('2026-12-17'), 'jueves 17 de diciembre de 2026')`. Ver que falla, implementar y ver que pasa.
- [ ] **Step 2: Tarjeta "Pendientes"**, arriba de `DeboCard` y solo si hay alguno. Cada pendiente:
  - texto: «Agregaste dinero a una cajita de Nu · <fechaLarga>» o «Sacaste dinero de una cajita de Nu · …»;
  - campo de monto (`normalizarMonto` + `saldoError`) y select de `cajitasNu`. La opción preseleccionada es la última cajita usada: la `cajita` del movimiento respondido más reciente;
  - botón "Guardar" → `responderCajita(aviso, { monto, cuentaId })`;
  - botón "Ya está en mi saldo" → `{ enSaldo: true }`;
  - botón "No era de mis cajitas" → `corregirMovimiento(aviso, { tipo: 'ignorado' })`;
  - después de cada acción, `cambio()` recarga el hook de rango.
- [ ] **Step 3: `Movimientos.tsx`.**
  - La tabla de tipos tiene `['cajita', 'Cajita', 'brand']`.
  - El chip dice "Cajita · falta monto" si `monto === null && !enSaldo`.
  - El select del diálogo usa `TIPOS_ELEGIBLES`. Para un aviso de cajita, el diálogo solo ofrece "Ignorar" y "Eliminar aviso"; el monto se contesta en Pendientes.
- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit && npm test && npm run build`
Expected: verde.

- [ ] **Step 5: Commit**

```bash
git add src/PendientesCajita.tsx src/Finanzas.tsx src/Movimientos.tsx src/inicio.ts tests/inicio.test.mjs src/style.css
git commit -m "Finanzas: pendientes de cajita con monto, Ya está en mi saldo e ignorar"
```

---

### Task 9: UI — compras a meses (MSI)

**Files:**
- Create: `src/MsiDialog.tsx`
- Modify: `src/DeboCard.tsx`, `src/Finanzas.tsx`

**Interfaces:**
- Consumes: `conMsi`, `sinMsi`, `msiError`, `CuentaBorrada` (T1); `estadoMsi`, `primerMesPropuesto`, `mensualidades` (T6).

**Pasos:**

- [ ] **Step 1: Ver las MSI.** Cada tarjeta en `DeboCard` tiene un botón "Compras a meses (N)" que abre `MsiDialog`.
- [ ] **Step 2: Lista de MSI.** Una línea por compra:
  - «Laptop · $1,000 al mes · faltan 7 · termina en julio de 2027», o «Terminó en …»;
  - botones Editar y Borrar.
- [ ] **Step 3: Formulario de MSI.**
  - Campos: concepto, monto, meses, fecha de compra y primer mes (propuesto con `primerMesPropuesto` al cambiar la fecha; editable).
  - Select "Aviso de esta compra (opcional)": los gastos de esa tarjeta en ±3 días de la fecha, con monto dentro de ±1%, mostrados como «<fechaLarga> · <comercio> · $X».
  - Ayuda: «Liga el aviso para que no se cuente completo en lo que pagas este mes.»
- [ ] **Step 4: Guardar** con `saveFinanzas((f) => conMsi(f, tarjetaId, id, datos))`. Si lanza `CuentaBorrada`, se maneja como en `CuentaDialog`.
- [ ] **Step 5: Aviso de MSI sin ligar.** En la fila de la tarjeta, con una MSI sin ligar en el periodo por pagar, mostrar «Liga el aviso de <concepto> para no contarla completa».
- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit && npm test && npm run build`
Expected: verde.

- [ ] **Step 7: Commit**

```bash
git add src/MsiDialog.tsx src/DeboCard.tsx src/Finanzas.tsx src/style.css
git commit -m "Finanzas: compras a meses por tarjeta con aviso ligado"
```

---

### Task 10: Servidor — deuda total, pendientes y consejero

**Files:**
- Modify: `server/panorama.ts`, `server/alertas.ts`, `server/consejero.ts`
- Rebuild: `api/`
- Test: `tests/panorama.test.mjs`, `tests/alertas.test.mjs`, `tests/consejero.test.mjs`

**Interfaces:**
- Consumes: `encabezado` (T6); `pendientesCajita` (T4).
- Produces: `Panorama` gana `deudaTotal: string | null` y `cajitasSinRegistrar: number`.

**Reglas:**
- **`deudaTotal`:** solo en la rama `enCurso`, con `MXN(encabezado(...).debo)`; fuera de ella es `null`. Si alguna tarjeta tiene base anterior a `d.ventana.desde`, se agrega la nota «La deuda de <tarjeta> está incompleta: su saldo es anterior a los avisos cargados.».
- **Nota:** «N movimientos de cajita sin registrar.» (singular: «1 movimiento de cajita sin registrar.»).
- **Alerta:** «Tienes N movimientos de cajita sin registrar.» (singular igual que arriba).
- **Consejero:**
  - `TIPOS` del enum es `[...TIPOS_ELEGIBLES, 'cajita']`;
  - en `herramientaMovimientos`, `suma` salta `tipo 'cajita'`;
  - `filas` incluyen `direccion` cuando existe;
  - `SISTEMA` agrega en Criterios: «- Los movimientos de cajita mueven dinero entre su cuenta y sus cajitas: no son gastos ni ingresos.»
  - la descripción de `panorama` menciona la deuda total del mes en curso.

**Pasos:**

- [ ] **Step 1: Pruebas que fallan:**
  - panorama del mes en curso con una tarjeta con deuda trae `deudaTotal`; otro mes trae `null`;
  - dos avisos de cajita pendientes dan la nota en plural;
  - la alerta en singular;
  - `herramientaMovimientos` no suma cajita y devuelve `direccion`.
- [ ] **Step 2:** `node --test tests/panorama.test.mjs tests/alertas.test.mjs tests/consejero.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar. Actualizar las pruebas existentes que comparan el `Panorama` completo.
- [ ] **Step 4:** `npm run build && npm test` → verde, incluida `tests/api-empaquetada.test.mjs`.
- [ ] **Step 5: Commit**

```bash
git add server/ api/ tests/panorama.test.mjs tests/alertas.test.mjs tests/consejero.test.mjs
git commit -m "Consejero: deuda total y movimientos de cajita sin registrar"
```

---

### Task 11: Arnés visual, documentación y verificación completa

**Files:**
- Modify: `tests/visual/datos.mjs`, `tests/visual/capturas.mjs` (si hace falta), `README.md`, `CLAUDE.md`, `docs/paso5-guia-de-pruebas.md`

**Pasos:**

- [ ] **Step 1: Datos falsos.**
  - Una cuenta "Cuenta Demo" con institución `Nu` y dos apartados `Nu` con `rendimiento` (13 y 6.25).
  - Una tarjeta "Crédito Demo" (`BBVA`, corte 13, límite 4) con deuda capturada y dos MSI: una ligada y otra sin ligar.
  - Dos avisos de cajita: uno posterior a la captura (pendiente) y uno respondido.
  - Montos genéricos.
- [ ] **Step 2: Correr el arnés.**

Run: `npm run build && node tests/visual/capturas.mjs && node tests/visual/capturas.mjs --comprobar`
Expected: sin errores de consola ni de CSP; `--comprobar` con cifras fiscales idénticas.

  Revisar las capturas de Finanzas en claro/oscuro y celular/computadora: el encabezado, los pendientes, los chips y las MSI se ven completos y legibles.
- [ ] **Step 3: Documentación.**
  - `CLAUDE.md`: un bullet "Paso 6" con los módulos y reglas clave:
    - `cajitas.ts`, `rendimiento.ts` y `deuda.ts`;
    - `TIPOS_ELEGIBLES`;
    - la fecha base estrictamente posterior;
    - la deuda capturada incluye MSI;
    - el hook de rango en Finanzas.
  - `README.md`: una sección corta de uso.
  - `docs/paso5-guia-de-pruebas.md`: una etapa nueva "Deuda, rendimientos y cajitas", con lo que el dueño prueba y la nota de recargar miconta tras publicar.
- [ ] **Step 4: Verificación completa.**

Run: `npx tsc --noEmit && npm test && (cd functions/cfdi && go test ./...)`
Expected: verde.

- [ ] **Step 5: Commit**

```bash
git add tests/visual/ README.md CLAUDE.md docs/paso5-guia-de-pruebas.md
git commit -m "Paso 6 entrega 1: datos de revisión visual y documentación"
```

---

### Task 12: Compras con débito Nu (BLOQUEADA hasta tener avisos reales)

**Precondición:** el dueño avisa que ya compró con débito Nu y con crédito Nu. Sin esos dos avisos, esta tarea **no se empieza**. La entrega 1 se puede publicar sin ella, avisándole que una compra con débito Nu puede inflar Debo hasta la siguiente captura.

**Files:**
- Modify: `src/movimientos.ts` y, según el caso, `src/finanzas.ts`, `src/Finanzas.tsx` y `src/tarjetas.ts`
- Test: `tests/movimientos.test.mjs`, `tests/deuda.test.mjs`

- [ ] **Step 1: Leer los avisos.** Con permiso del dueño, leer las filas nuevas de `movimientos` con Appwrite (solo lectura). Copiar a la prueba **solo el texto, con el comercio y el monto cambiados**.
- [ ] **Step 2: Elegir el caso** (spec, "Aún no verificado"):
  - **(a) El texto distingue:** un lector de débito Nu da `medio 'cuenta'` y `clase 'compra'`, y el de crédito sigue igual. Prueba: el débito no suma a `deudaTarjeta` y sí cuenta como gasto.
  - **(b) Solo la terminación distingue:** `terminacion` opcional también en `tipo 'cuenta'`. Hay que actualizar `cuentaError` (el mensaje "solo de tarjetas" cambia a «La terminación es de tarjetas y de cuentas con tarjeta de débito.»), `readFinanzas`, `conCuenta` y el diálogo. `deudaTarjeta` y `aPagarEstimado` ignoran la compra cuya terminación es la de una cuenta. Prueba con las dos terminaciones.
  - **(c) Nada distingue:** una compra de Nu sin terminación no suma a `deudaTarjeta` ni a `aPagarEstimado`. Se marca `nota: 'No sé si fue con débito o crédito'` y se ve en la lista. Prueba.
- [ ] **Step 3: Verificar.** `npm run build && npm test` → verde.
- [ ] **Step 4: Commit**

```bash
git add src/ tests/ api/
git commit -m "Movimientos: distingue compras con débito y crédito de Nu"
```

---

## Publicación

Al terminar las tareas 1–11 (y la 12, si ya hay avisos), se hace la revisión de toda la rama y luego se **pide permiso al dueño** para publicar en `main`. Tras publicar:
- confirmar que el `index-*.js` de miconta.danaus.dev coincide con el de `dist/`;
- pedirle al dueño que recargue miconta en todas sus pestañas.
