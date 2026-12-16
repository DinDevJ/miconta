# Paso 5 — Movimientos, sobres y consejero: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los avisos bancarios del celular entren solos a miconta como movimientos clasificados, con tarjetas, sobres y un consejero con Claude (Telegram, cron y MCP), más el tope RESICO 2027.

**Architecture:**
- La ingesta es una ruta nueva en la función Go `leer-cfdi`, con token propio y tabla `movimientos`.
- Toda la lógica nueva es TS puro en `src/` (probada con `node --test`).
- La UI vive en Finanzas y Configuración.
- El consejero son Vercel Functions en `api/` que importan `server/*.ts` y la lógica pura de `src/`.

**Tech Stack:** React 19 + Vite 7, Appwrite TablesDB, Go (open-runtimes), Vercel Functions (Node 22), `@anthropic-ai/sdk`, `@vercel/functions`, `mcp-handler` + `@modelcontextprotocol/sdk` (o lo que la doc de Vercel indique para MCP), Telegram Bot API.

**Spec:** `docs/superpowers/specs/2026-12-16-paso5-movimientos-consejero-design.md` (léela completa).

## Global Constraints

- **Idioma:** todo texto visible, errores, comentarios nuevos de cara al usuario y commits en español. Al final de cada commit van las líneas `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` y `Claude-Session: https://claude.ai/code/session_01VjtKWXadoyZSLE8hP3KaQd`.
- **Sin publicar:** nada de push a `main`, nada de desplegar funciones de Appwrite ni de crear recursos en producción. Solo se hace commit y push a la rama `claude/fervent-babbage-gsamwy`.
- **Nada del dueño real** en pruebas ni datos falsos. La llave temporal de Claude vive en `/tmp/claude-0/s/827237062704/scratchpad/secreto/anthropic.key`:
  - nunca se copia al repo, a logs ni a commits;
  - las pruebas reales la leen de `ANTHROPIC_API_KEY` en el entorno del comando.
- **Montos:** millonésimas `bigint` (`units()` de `model.ts`) y texto con 6 decimales, como en `cierre.ts`. Las facturas canceladas (`isCancelled`) y extranjeras (`isForeign`) se excluyen de todo cálculo fiscal.
- **Imports:** los módulos importados por `tests/*.mjs` usan la extensión `.ts` y nada de Vite (`?url`).
- **UI:**
  - tokens de `style.css`;
  - ventas `--s1`, compras `--s2`;
  - chips con texto ≥ 12 px;
  - móvil < 900 px sin cortes;
  - Recharts solo en `src/Graficas.tsx` (lazy), con leyenda y tooltip.
- **CSP:** `vercel.json` no cambia. El navegador no llama a hosts nuevos.
- **Permisos:** cada fila o archivo creado lleva read/update/delete para `Role.user(<dueño>)`.
- **No romper lo fiscal:** `node tests/visual/capturas.mjs --comprobar` debe seguir pasando.
- **Tope RESICO:** $3,500,000 hasta 2026 y $5,000,000 desde 2027 (DOF 13-11-2026). Las tasas no cambian.
- **Modelo del consejero:**
  - `claude-opus-5-5`, `thinking: {type:'adaptive'}`, `output_config: {effort:'medium'}`;
  - beta `server-side-fallback-2026-07-01` con `fallbacks: 'default'`;
  - lazo manual de herramientas, máximo 8 vueltas.

## Review Focus

1. **Reintentos de Message487.** El mismo `event_id` llega dos o tres veces: debe dar una sola fila y siempre el ACK `{"status":"accepted","event_id":…}`. Prueba en la Tarea 2.
2. **Dos compras idénticas** (mismo comercio, monto y minuto) con `event_id` distintos: deben quedar 2 movimientos y no emparejarse como traspaso. Prueba en la Tarea 3.
3. **Montos con formato raro:**
   - `$1,234.56` → 1234.56;
   - `$ 1 234,56` → `revisar`;
   - sin monto → `ignorado`;
   - aviso sin texto (oculto por Android: título = nombre de la app) → `revisar`.

   Prueba en la Tarea 3.
4. **Tarjeta con corte el 31 en febrero**, o límite antes del corte: el periodo no truena y la fecha límite cae en el mes siguiente. Prueba en la Tarea 4.
5. **Pregunta que no tiene datos** (mes sin movimientos): el consejero dice que no hay datos y no inventa cifras. Prueba en la Tarea 10 (real) y la Tarea 9 (panorama vacío).

---

### Task 1: Tope RESICO por año

**Files:**
- Modify: `src/cierre.ts`, `src/anual.ts`, `src/Anual.tsx`
- Test: `tests/cierre.test.mjs`, `tests/anual.test.mjs`

**Interfaces:**
- Produces:
  - `resicoLimit(year: number): bigint`
  - `resicoRate(base: bigint, year: number)`
  - `annualRate(base: bigint, year: number)`

  Las dos últimas devuelven el mismo `{rate, overLimit}` que hoy.

- [ ] **Paso 1: pruebas que fallan.**
  - `resicoLimit(2026) === 3_500_000_000000n`, `resicoLimit(2027) === 5_000_000_000000n` y `resicoLimit(2030) === 5_000_000_000000n`.
  - `annualRate(4_000_000_000000n, 2026)` → `{rate: 25000n, overLimit: true}`.
  - `annualRate(4_000_000_000000n, 2027)` → `{rate: 25000n, overLimit: false}`.
  - `annualRate(5_000_000_010000n, 2027).overLimit === true`.
  - `resicoRate(4_000_000_000000n, 2027).overLimit === false` y `resicoRate(4_000_000_000000n, 2026).overLimit === true`.
  - Las pruebas existentes de `isrClose`/`annualMonths` siguen igual.
- [ ] **Paso 2:** `npm test` → FALLA.
- [ ] **Paso 3: implementar.**
  - `isrClose(entries, month)` pasa `Number(month.slice(0,4))`.
  - `annualMonths`/resumen anual pasa el año del ejercicio. Lee cómo `anual.ts` recibe el año; si no lo tiene, usa el del primer mes.
  - `Anual.tsx` usa `resicoLimit(year)` para la barra y el texto `Límite de RESICO $5,000,000` / `$3,500,000`, con `money` en pesos enteros.
- [ ] **Paso 4:** `npm test`, `npm run build` y `node tests/visual/capturas.mjs --comprobar` → PASAN.
- [ ] **Paso 5:** commit `RESICO: tope de $5 millones desde 2027 (DOF 13-11-2026)`.

### Task 2: Ingesta `/api/v1/movimientos` (Go) e infraestructura

**Files:**
- Modify: `functions/cfdi/api.go`, `functions/cfdi/main.go` (enrutar), `infra/resources.json`, `infra/setup.mjs`, `vercel.json`
- Create: `functions/cfdi/movimientos.go`, `functions/cfdi/movimientos_test.go`

**Interfaces:**
- Produces:
  - **Ruta:** `POST /api/v1/movimientos` (también con barra final).
  - **Prefs:**
    - `notifToken: {hash, creado}`, el token del teléfono;
    - el `apiToken` de Muse también se acepta, solo con `message_type:"email"`;
    - cualquier otro `message_type` con el token de Muse → 401.
  - **Tabla** `movimientos` (`/tablesdb/miconta/tables/movimientos/rows`):
    - columnas `month`(7), `fecha`(10), `fuente`(200), `estado`(12), `payload` (mediumtext);
    - índice `by_month`;
    - id = `sha256hex(userID+"|mov|"+event_id)[:36]`.
  - **`payload`** (JSON): `{"eventId","tipoMensaje","recibido","fuente","fuenteNombre","canal","dispositivo","titulo","texto"}`. Los vacíos se omiten.
  - `estado` inicial: `"nuevo"`.

- [ ] **Paso 1: pruebas Go que fallan** (reusa `newFake` de `api_test.go`):
  - `TestMovimientoGuardaUnaVez`: dos POST con el mismo `event_id` → los dos 200 `{"status":"accepted","event_id":"e1"}` y 1 sola fila en el fake (la 2.ª creación recibe 409).
  - `TestMovimientoFechaMexico`: `occurred_at:"2026-12-01T03:00:00Z"` → `fecha:"2026-11-30"`, `month:"2026-11"`.
  - `TestMovimientoTestNoGuarda`: `message_type:"test"` → 200 ACK y 0 filas.
  - `TestMovimientoValida`: sin `event_id` → 422; `text` de 4001 → 422; `schema_version:2` → 422; cuerpo de 65 KB → 413; `content-type: text/plain` → 415.
  - `TestMovimientoToken`:
    - token de teléfono válido → 200;
    - token de Muse con `notification` → 401;
    - token de Muse con `email` → 200;
    - token de teléfono contra `/api/v1/facturas` → 401.
  - `TestMovimientoPermisos`: la fila lleva los 3 permisos del dueño.
  - `TestMovimientoAppwriteCaido`: el fake responde 500 al crear → 502.
- [ ] **Paso 2:** `(cd functions/cfdi && go test ./...)` → FALLA.
- [ ] **Paso 3: implementar en `movimientos.go`.**
  - Generaliza `verify(userID, secret)` para devolver qué tokens coinciden: `apiToken` y/o `notifToken`.
  - Usa `time.FixedZone("UTC-6", -6*3600)`.
  - Mensajes de error en español.
  - Enruta en `main.go` junto a `isAPIPath`.
- [ ] **Paso 4: infraestructura.**
  - `infra/resources.json`: agrega `movementTable` con el mismo formato que `receiptTable` (`rowSecurity`, `create("users")`).
  - `infra/setup.mjs`: inclúyelo en el ciclo `for (const definition of [table, resources.receiptTable, resources.movementTable])`.
  - `vercel.json`: agrega la reescritura `/api/v1/movimientos` → `https://miconta-facturas.sfo.appwrite.run/api/v1/movimientos`.
- [ ] **Paso 5:** `go test ./...` (cfdi y usuarios) y `npm run build` → PASAN.
- [ ] **Paso 6:** commit `API: ruta /api/v1/movimientos para los avisos del celular`.

### Task 3: Lectura de avisos y traspasos (`src/movimientos.ts`)

**Files:**
- Create: `src/movimientos.ts`, `tests/movimientos.test.mjs`

**Interfaces:**
- Produces:
  - **Tipos y constantes:**
    - `type Banco = 'Nu'|'BBVA'|'Mercado Pago'|'Banamex'|'Correo'|'Otro'`
    - `type TipoMov = 'gasto'|'ingreso'|'traspaso'|'impuestos'|'ignorado'|'revisar'`
    - `const CATEGORIAS = ['Comida','Súper','Transporte','Suscripciones','Compras en línea','Servicios','Salud','Negocio','Entretenimiento','Efectivo','Otros'] as const`
    - `type Aviso = { id: string; month: string; fecha: string; fuente: string; estado: 'nuevo'|'revisado'; payload: { eventId: string; tipoMensaje: string; recibido: string; fuente: string; fuenteNombre?: string; titulo?: string; texto: string; correccion?: Correccion } }`
    - `type Correccion = { tipo?: TipoMov; categoria?: string; nota?: string }`
    - `type Regla = { texto: string; tipo?: TipoMov; categoria?: string }`
    - `type Movimiento = { id: string; fecha: string; banco: Banco; tipo: TipoMov; monto: bigint | null; comercio: string; terminacion: string; categoria: string; origen: 'lector'|'regla'|'correccion'|'pareja'; texto: string; nota: string }`
  - **Funciones:**
    - `bancoDe(fuente: string): Banco`, con los paquetes de la spec y el correo por dominio: `nu.com.mx`→Nu, `bbva.mx`→BBVA, `mercadopago.com`→Mercado Pago, otro→Correo.
    - `leerMonto(texto: string): bigint | null`
    - `leerAviso(a: Aviso): Movimiento`, solo el lector.
    - `aplicar(m: Movimiento, a: Aviso, reglas: Regla[]): Movimiento`: corrección > regla > lector.
    - `emparejarTraspasos(movs: Movimiento[], acuses: Receipt[]): Movimiento[]`
    - `movimientosDe(avisos: Aviso[], reglas: Regla[], acuses: Receipt[]): Movimiento[]`: todo junto, ordenado por fecha descendente.
    - `resumenMovimientos(movs: Movimiento[], mes: string): { ingresos: bigint; gastos: bigint; porCategoria: {categoria: string; monto: bigint}[]; porBanco: {banco: Banco; gastos: bigint; ingresos: bigint}[]; revisar: number; ignorados: number }`, con categorías de mayor a menor.
    - `ultimoAvisoPorBanco(avisos: Aviso[]): Map<Banco, string>`, con la fecha más reciente.
    - `readReglas(v: unknown): Regla[]`, tolerante, máximo 200.
    - `reglaError(r: Regla): string | null`: texto de 2–80 caracteres y categoría de la lista.
    - `normalizarTexto(s: string): string`: minúsculas, sin acentos y con espacios colapsados.

- [ ] **Paso 1: pruebas que fallan** (avisos de ejemplo de la spec, sección "Hallazgos"):
  - **Nu, compra con terminación:** `"Compra aprobada por $155.00"` / `"Compraste en ALTURA PADEL CLUB con tu tarjeta con terminación 1234 por $155.00."` → `{banco:'Nu', tipo:'gasto', monto:155_000000n, comercio:'ALTURA PADEL CLUB', terminacion:'1234'}`.
  - **Nu, compra sin terminación** → gasto, terminación `''`.
  - **Nu:** `"Recibiste $2,500.00 en tu Cuenta Nu."` → ingreso 2500.
  - **Nu:** `"Enviaste $1,000.00 a JUAN PEREZ."` → gasto con comercio `JUAN PEREZ`; es candidato a traspaso.
  - **Nu:** `"Recibimos tu pago por $3,000.00"` → traspaso.
  - **Nu:** `"El pago de $450.00 a CFE fue exitoso."` → gasto, categoría `Servicios`.
  - **BBVA:** `"COMPRA TDC EN UBER EATS $276.00 15 mayo 02:19h"` → gasto 276, comercio `UBER EATS`, categoría `Comida`.
  - **BBVA:** `"Compra con TDD 1234 en OXXO REFORMA $89.50 15 mayo 02:19h"` → gasto 89.50, terminación 1234, `Súper`.
  - **BBVA:** `"Tienes un abono a tu cuenta *1234 de $5,000.00. ..."` → ingreso.
  - **Mercado Pago:** `"Recibiste $300.00"` → ingreso; `"Pagaste $120.00 a ALIEXPRESS"` → gasto `Compras en línea`.
  - **Review Focus 3:**
    - `leerMonto('$1,234.56') === 1_234_560000n`;
    - `leerMonto('$ 1 234,56') === null` → `revisar`;
    - `"¡Aprovecha 3 meses sin intereses!"` → `ignorado`;
    - título `Nu` con texto genérico `"Contenido sensible oculto"` → `revisar`.
  - **Reglas:** `{texto:'uber eats', categoria:'Comida'}` aplica a `"UBER EATS MX"` (sin importar mayúsculas ni acentos). Una corrección `{tipo:'traspaso'}` gana sobre la regla y el lector.
  - **Pareja:**
    - Nu `Enviaste $1,000.00` del 2026-12-01 + BBVA abono $1,000.00 del 2026-12-02 → ambos `traspaso`, `origen:'pareja'`;
    - lo mismo con 3 días de diferencia → no se emparejan;
    - **Review Focus 2:** dos gastos BBVA idénticos el mismo minuto con ids distintos → 2 gastos, sin pareja.
  - **SAT:** gasto BBVA de $1,234.00 el 2026-12-15 y acuse `{amount:'1234.00', paidOn:'2026-12-14'}` → `impuestos`. Si el dueño lo corrigió a `gasto`, queda `gasto`.
  - **`resumenMovimientos`:**
    - solo suma `gasto`/`ingreso` del mes;
    - `revisar` e `ignorados` se cuentan aparte;
    - los traspasos y los impuestos no suman.
- [ ] **Paso 2:** `node --test tests/movimientos.test.mjs` → FALLA.
- [ ] **Paso 3:** implementar.
  - Lectores como lista ordenada de `{banco, titulo?: RegExp, texto: RegExp, tipo, campos}`.
  - El primero que coincida gana. Sin monto → `ignorado`; con monto pero sin lector → `revisar`.
  - Las palabras clave de categoría siguen la spec. Los patrones de Mercado Pago llevan el comentario `// sin confirmar con avisos reales`.
- [ ] **Paso 4:** `npm test` → PASA.
- [ ] **Paso 5:** commit `Movimientos: lectura de avisos de Nu, BBVA y Mercado Pago, reglas y traspasos`.

### Task 4: Tarjetas, sobres y preferencias nuevas

**Files:**
- Modify: `src/finanzas.ts`, `src/settings.ts`
- Create: `src/tarjetas.ts`, `src/sobres.ts`, `tests/tarjetas.test.mjs`, `tests/sobres.test.mjs`
- Test: `tests/finanzas.test.mjs`, `tests/settings.test.mjs`

**Interfaces:**
- Consumes: `Movimiento`, `resumenMovimientos`, `Regla`, `readReglas` (Tarea 3).
- Produces:
  - **`finanzas.ts`:**
    - `TipoCuenta = 'cuenta'|'apartado'|'tarjeta'`.
    - `Cuenta` gana `terminacion?: string`, `corte?: number`, `limite?: number` y `operacion?: true`.
    - `Finanzas` gana `reparto?: { cuentaId: string; porcentaje: number }[]`.
    - `cuentaError` valida: terminación de 4 dígitos, corte y límite de 1–31, solo una tarjeta con esos campos y un solo `operacion`.
    - `repartoError(r, cuentas): string|null`: enteros de 0 a 100 que suman 100, cuentas existentes.
    - `readFinanzas` sigue tolerante.
  - **`settings.ts`:** `Settings` gana:
    - `notifToken: {hash, creado} | null`
    - `mcpToken: {hash, creado} | null`
    - `reglas: Regla[]` (de `prefs.movimientos.reglas`)
  - **`tarjetas.ts`:**
    - `periodoTarjeta(t: Cuenta, hoy: string): { desde: string; hasta: string; fechaLimite: string }`. Es el último periodo cerrado: termina en el corte más reciente ≤ hoy.
    - `aPagarEstimado(t: Cuenta, movs: Movimiento[], hoy: string, unicaDelBanco: boolean): { monto: bigint; periodo; avisos: number }`
    - `proximosPagos(cuentas, movs, hoy): { tarjeta: Cuenta; monto: bigint; fechaLimite: string; dias: number }[]`
    - `bancoTarjeta(t)` reconoce el banco por `institucion` (Nu/BBVA/Mercado Pago/Banamex, sin importar mayúsculas).
  - **`sobres.ts`:**
    - `reparto(base: bigint, impuestos: bigint, regla: {cuentaId; porcentaje}[]): { aRepartir: bigint; porCuenta: {cuentaId: string; monto: bigint}[] }`
    - `liquidez(asignado: bigint, gastosTarjeta: bigint): { monto: bigint; tono: 'Falta dinero'|'En ceros'|'Sobra dinero' }`

- [ ] **Paso 1: pruebas que fallan.**
  - **Corte 13, límite 3:**
    - `periodoTarjeta({corte:13, limite:3}, '2026-12-16')` → `{desde:'2026-11-14', hasta:'2026-12-13', fechaLimite:'2027-01-03'}`;
    - con hoy `'2026-12-10'` → `{desde:'2026-10-14', hasta:'2026-11-13', fechaLimite:'2026-12-03'}`.
  - **Review Focus 4:**
    - `{corte:31, limite:20}` con hoy `'2027-03-05'` → `hasta:'2027-02-28'`, `fechaLimite:'2027-03-20'`;
    - `{corte:5, limite:25}` → el límite cae el día 25 del mes siguiente al corte.
  - **`aPagarEstimado`:**
    - suma los gastos de la tarjeta dentro del periodo, por banco + terminación;
    - sin terminación en el aviso, solo cuenta si `unicaDelBanco`;
    - ignora `traspaso`/`impuestos`/`revisar`.
  - **`reparto`:**
    - `reparto(10000_000000n, 1000_000000n, [{cuentaId:'a',porcentaje:15},{cuentaId:'b',porcentaje:25},{cuentaId:'c',porcentaje:60}])` → `aRepartir 9000`, `a 1350`, `b 2250`, `c 5400`;
    - impuestos > base → `aRepartir 0n`;
    - el redondeo es al centavo y el último absorbe la diferencia (la suma es exacta).
  - **`liquidez`:** 5000 contra 5000 → `En ceros`; contra 6000 → `Falta dinero` (−1000).
  - **`repartoError`:** suma de 90 → `'Los porcentajes deben sumar 100.'`.
  - **`readSettings`:**
    - lee `notifToken`, `mcpToken` y `movimientos.reglas`;
    - prefs vacías → `null`, `null`, `[]`.
  - **`readFinanzas`:** conserva una tarjeta con sus campos y descarta `corte: 40`.
- [ ] **Paso 2:** `npm test` → FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test` y `npm run build` → PASAN.
- [ ] **Paso 5:** commit `Finanzas: tarjetas con corte y límite, reparto en sobres y liquidez`.

### Task 5: Datos y pantallas de Movimientos, tokens y reglas

**Files:**
- Modify: `src/api.ts`, `src/Finanzas.tsx`, `src/Settings.tsx`, `src/style.css`
- Create: `src/Movimientos.tsx`, `src/useMovimientos.ts`

**Interfaces:**
- Consumes: las Tareas 3 y 4.
- Produces:
  - **En `api.ts`:**
    - `listMovimientos(month: string): Promise<Aviso[]>`, paginado como `listMonth`.
    - `corregirMovimiento(a: Aviso, c: Correccion | null): Promise<Aviso>`: guarda en `payload.correccion` y pone `estado:'revisado'`.
    - `saveReglas(cambio: (r: Regla[]) => Regla[]): Promise<Settings>`, aplicado a lo guardado como `saveFinanzas`.
    - `saveSettings` acepta `notifToken`/`mcpToken` (con `null` borra).
  - `useMovimientos(month, settings)` devuelve `{ state, avisos, movimientos, recargar }`, con los acuses del mes de `listReceipts`.

- [ ] **Paso 1:** sección "Movimientos" en Finanzas, para el mes elegido:
  - filtros (Todos, Por revisar, Gastos, Ingresos, Traspasos);
  - filas: fecha, banco, comercio (o el texto recortado), monto, chip de tipo con texto y categoría;
  - estado vacío: "Aún no llegan avisos del celular. Configúralos en Configuración › Avisos del celular.".
- [ ] **Paso 2:** detalle del movimiento, en un diálogo como los existentes:
  - texto crudo, título, app y hora;
  - selects de tipo y categoría, y nota;
  - "Guardar" y "Quitar corrección";
  - casilla "Aplicar a todos los que digan «<comercio>»", que crea una regla.
- [ ] **Paso 3:** en Configuración, dos secciones con el mismo patrón que "Token para Muse" (`Settings.tsx`, alrededor de la línea 753):
  - **"Avisos del celular":**
    - generar o revocar `notifToken`;
    - URL `https://miconta.danaus.dev/api/v1/movimientos`;
    - lista de pasos: instalar Message487 por ADB, elegir Nu (`com.nu.production`), BBVA México (`com.bancomer.mbanking`) y Mercado Pago (`com.mercadopago.wallet`), pegar URL y token, y poner en 0 la ventana de duplicados.
  - **"Consejero (Claude)":**
    - generar o revocar `mcpToken`;
    - URL `https://miconta.danaus.dev/api/mcp`;
    - "en Claude: Configuración › Conectores › Agregar conector personalizado, autenticación «Authorization: Bearer»".
  - Ambos tokens se muestran una sola vez.
  - Último aviso por banco con `ultimoAvisoPorBanco` del mes actual y el anterior.
- [ ] **Paso 4:** `npm test` y `npm run build` → PASAN. `node tests/visual/capturas.mjs /tmp/claude-0/s/827237062704/scratchpad/cap5 finanzas,configuracion`: sin errores de consola. La tabla `movimientos` sin mock devuelve 404 en el arnés; el mock llega en la Tarea 7.
- [ ] **Paso 5:** commit `Finanzas: pantalla de movimientos, correcciones, reglas y tokens del celular y del consejero`.

### Task 6: Tarjetas, sobres y gastos por categoría en la UI

**Files:**
- Modify: `src/Finanzas.tsx`, `src/Inicio.tsx`, `src/Graficas.tsx`, `src/style.css`

**Interfaces:**
- Consumes:
  - `proximosPagos`, `reparto`, `liquidez`, `resumenMovimientos`;
  - `useProximoPago(settings).summary.total` como impuestos del mes.
- Produces: `GastosCategoria({ data }: { data: { categoria: string; monto: number }[] })` en `Graficas.tsx`.

- [ ] **Paso 1:** en el formulario de cuenta de Finanzas, el tipo "Tarjeta de crédito" muestra los campos terminación, día de corte y día límite. Agrega la casilla "Es mi cuenta de operación" para cuentas y apartados.
- [ ] **Paso 2:** tarjeta "Tarjetas":
  - por tarjeta: "Pagar ~$X antes del 3 de enero" (estimado según N avisos);
  - chip "Vence en N días" si son ≤ 3, o "Vencida".
  - El mismo resumen aparece en Inicio (sección compacta) cuando hay tarjetas.
- [ ] **Paso 3:** tarjeta "Sobres" del mes:
  - entró `ingresos`, impuestos, a repartir;
  - por cuenta: debió ir vs. se movió (traspasos sin cuenta destino se muestran como "Sin identificar");
  - liquidez con su tono como texto.
  - Sin regla: botón "Configura tu reparto", con un formulario de porcentajes por apartado que usa `repartoError`.
- [ ] **Paso 4:** gráfica "Gastos por categoría" (barras horizontales, lazy, con leyenda y tooltip).
- [ ] **Paso 5:** `npm test` y `npm run build` → PASAN. Commit `Finanzas: tarjetas por pagar, sobres, liquidez y gastos por categoría`.

### Task 7: Arnés visual con movimientos

**Files:**
- Modify: `tests/visual/datos.mjs`, `tests/visual/capturas.mjs`

- [ ] **Paso 1:** datos falsos.
  - ~30 avisos del mes actual y el anterior con los textos de ejemplo de la Tarea 3: comercios genéricos, terminaciones `0000`/`1111`, nada real.
  - Una tarjeta BBVA Demo (corte 13, límite 3) y una Nu Demo (corte 20, límite 10).
  - Reparto 15/25/60 entre apartados demo, uno con `operacion`.
- [ ] **Paso 2:** mock de `GET/POST/PATCH .../tables/movimientos/rows`, con memoria por página, como las prefs.
- [ ] **Paso 3:** comprobaciones:
  - en Finanzas se ven Movimientos, Tarjetas, Sobres y la gráfica;
  - corregir un movimiento llama a PATCH;
  - en Configuración se ven las dos secciones de token;
  - en móvil no hay desbordes.
- [ ] **Paso 4:** `node tests/visual/capturas.mjs <dir>` (todas las vistas, claro y oscuro) y `--comprobar` → sin problemas. Commit `Arnés: movimientos, tarjetas y sobres con datos falsos`.

### Task 8: Panorama del servidor y cliente de Appwrite

**Files:**
- Create: `server/appwrite.ts`, `server/panorama.ts`, `tests/panorama.test.mjs`
- Modify: `src/cierre.ts` si hace falta. Si `useCierre` carga datos con reglas que no están en `cierre.ts`, extrae a `cierre.ts` la función pura `pagoDelMes(entries, receipts, settings, month): SaldoSummary`, que replica lo que hace `useProximoPago`, y haz que los hooks la usen sin cambiar su resultado.

**Interfaces:**
- Produces:
  - `type Datos = { settings: Settings; facturas: Entry[]; acuses: Receipt[]; avisos: Aviso[]; hoy: string }`
  - `panorama(d: Datos, mes: string): Panorama`
  - `type Panorama = { mes; ingresos: string; gastos: string; porCategoria: {categoria; monto: string}[]; topComercios: {comercio; monto: string; veces: number}[]; flujoLibre: string|null; pagoSat: {total: string|null; vence: string}; tarjetas: {nombre; monto: string; fechaLimite; dias}[]; sobres: {cuenta; debio: string; movido: string}[] | null; liquidez: {monto: string; tono}|null; revisar: number; sinAvisos: {banco; desde}[]; avisos: string[] }`. Montos en texto con `money(..., 'MXN')`; un número sin fuente nunca entra.
  - `server/appwrite.ts`:
    - `cargarDatos(env: {endpoint; project; key; userId}, desde: string, hasta: string, hoy: string): Promise<Datos>`, solo con `fetch` y las cabeceras `X-Appwrite-Project`/`X-Appwrite-Key`;
    - `guardarPrefs(env, cambio: (p: Record<string, unknown>) => Record<string, unknown>)`.

- [ ] **Paso 1: pruebas que fallan** (datos falsos, con el mismo generador que `tests/visual/datos.mjs` o fixtures propios):
  - las cifras de `panorama` coinciden con `resumenMovimientos`, `flujoLibre` y `proximosPagos` calculados aparte;
  - **Review Focus 5:** con un mes sin avisos ni facturas, `ingresos:'$0.00'`, `porCategoria:[]` y `avisos` incluye `'No hay movimientos registrados en el mes.'`;
  - si `settings.regimen !== '626'`, `pagoSat.total === null`.
- [ ] **Paso 2:** `npm test` → FALLA.
- [ ] **Paso 3:** implementar. Si `cargarDatos` no es puro, se prueba con un `fetch` inyectado: `cargarDatos(env, …, fetchImpl = fetch)`. Las pruebas `node --test` importan `server/*.ts` con extensión `.ts`.
- [ ] **Paso 4:** `npm test` → PASA. `npm run build` no debe incluir `server/` en el bundle del navegador.
- [ ] **Paso 5:** commit `Consejero: panorama del mes y cliente de Appwrite del servidor`.

### Task 9: Consejero con Claude (lazo de herramientas) y prueba real

**Files:**
- Create: `server/consejero.ts`, `tests/consejero.test.mjs`, `scripts/probar-consejero.mjs`
- Modify: `package.json` (dependencia `@anthropic-ai/sdk`)

**Interfaces:**
- Consumes: `panorama`, `Datos`, `movimientosDe`.
- Produces:
  - `HERRAMIENTAS`: definiciones de las herramientas de Claude:
    - `panorama {mes: 'YYYY-MM'}`
    - `movimientos {mes, tipo?, categoria?, texto?}`, máximo 100 filas
    - `facturas {mes}`, con resumen de compras y ventas por factura, sin RFC
    - `comparar {mesA, mesB}`
  - `ejecutarHerramienta(nombre, input, datos): unknown`, puro.
  - `responder(pregunta: string, historial: {rol:'usuario'|'consejero'; texto}[], datos: Datos, cliente: Anthropic): Promise<{ texto: string; herramientas: string[] }>`
  - `informeMensual(datos, mes, cliente): Promise<string>`
  - `SISTEMA`: el prompt de sistema en español, constante.

- [ ] **Paso 1: pruebas con un cliente falso** (un objeto con `beta.messages.create` que devuelve primero `tool_use` y luego texto):
  - `responder` ejecuta la herramienta pedida y devuelve el texto final;
  - corta a las 8 vueltas con `'No pude terminar el análisis; intenta una pregunta más concreta.'`;
  - con `stop_reason:'refusal'` devuelve un mensaje amable;
  - `ejecutarHerramienta('movimientos', {mes:'2026-12', categoria:'Comida'}, datos)` filtra bien;
  - una herramienta con mes inválido → `{error:'Mes inválido'}`.
- [ ] **Paso 2:** implementar con `@anthropic-ai/sdk` (consulta el README de TS de la skill claude-api si dudas).
  - `client.beta.messages.create({ model:'claude-opus-5-5', max_tokens:16000, thinking:{type:'adaptive'}, output_config:{effort:'medium'}, betas:['server-side-fallback-2026-07-01'], fallbacks:'default', system: SISTEMA, tools, messages })`.
  - En el lazo manual se reenvía `response.content` completo.
  - `SISTEMA` dice:
    - eres el consejero financiero personal del dueño de miconta, en español de México, directo y honesto ("si la está regando, díselo con respeto");
    - toda cifra debe venir de una herramienta; si no hay datos, dilo;
    - los traspasos entre cuentas propias y los pagos al SAT no son gastos;
    - el efectivo cobrado sin factura debe ir en la factura global (LISR 113-G); recomienda confirmarlo con su contador;
    - respuestas cortas para Telegram (≤ 1500 caracteres), sin tablas Markdown.
- [ ] **Paso 3: `scripts/probar-consejero.mjs`** (no corre en `npm test`):
  - arma `Datos` falsos y hace 4 preguntas reales:
    - "¿En qué gasté más este mes?";
    - "¿Cuánto debo pagar de tarjetas y cuándo?";
    - "¿Cuánto le debo al SAT?";
    - "¿Cuánto gasté en marzo de 2020?" (sin datos);
  - y pide el informe mensual;
  - verifica que cada monto `$N` de las respuestas exista en las salidas de las herramientas. Cualquier monto ajeno → falla.
  - Corre con `ANTHROPIC_API_KEY="$(cat /tmp/claude-0/s/827237062704/scratchpad/secreto/anthropic.key)" node scripts/probar-consejero.mjs` y guarda la salida en `/tmp/claude-0/s/827237062704/scratchpad/consejero-real.txt`.
- [ ] **Paso 4:** `npm test` → PASA. La prueba real pasa; si falla, ajusta el prompt o las herramientas, no la verificación.
- [ ] **Paso 5:** commit `Consejero: Claude con herramientas de solo lectura y prueba real contra datos falsos`.

### Task 10: Telegram y cron diario (Vercel Functions)

**Files:**
- Create: `api/consejero/telegram.ts`, `api/consejero/diario.ts`, `server/telegram.ts`, `server/alertas.ts`, `tests/telegram.test.mjs`, `tests/alertas.test.mjs`
- Modify: `vercel.json` (`crons: [{ path: '/api/consejero/diario', schedule: '0 14 * * *' }]`, es decir, 8:00 en México), `package.json` (`@vercel/functions`)

**Interfaces:**
- Produces:
  - `manejarUpdate(update, env, deps): Promise<{ responder?: string }>`, puro con dependencias inyectadas (`cargarDatos`, `responder`, `enviar`, `guardarHistorial`).
  - `alertasDelDia(datos, hoy): string[]`:
    - tarjeta a ≤ 3 días;
    - pago al SAT a ≤ 3 días;
    - banco sin avisos ≥ 3 días cuando hubo avisos en los 30 días previos;
    - liquidez negativa;
    - movimientos por revisar > 0.
  - `enviarTelegram(token, chatId, texto, fetchImpl)`: corta en trozos de 4000 caracteres y manda texto plano.

- [ ] **Paso 1: pruebas que fallan.**
  - **Cabecera secreta:** sin `X-Telegram-Bot-Api-Secret-Token` correcta → 401 y no procesa.
  - Un chat distinto de `TELEGRAM_CHAT_ID` → 200 y no responde.
  - `/resumen` → responde con datos del `panorama` del mes actual (sin IA).
  - `/tarjetas` → lista `proximosPagos`.
  - Texto libre → llama a `responder` y guarda el historial (máx. 6 vueltas y ≤ 8 KB).
  - **Cron:**
    - `diario` sin `Authorization: Bearer ${CRON_SECRET}` → 401;
    - el día 2 del mes manda además `informeMensual` del mes anterior;
    - sin alertas ni informe no manda nada.
  - `alertasDelDia` cubre cada alerta con fechas fijas.
- [ ] **Paso 2:** implementar los handlers con la firma web de Vercel (`export async function POST(req: Request): Promise<Response>`; `GET` para el cron).
  - Responden 200 rápido y procesan con `waitUntil` de `@vercel/functions`.
  - Leen la configuración de `process.env`.
  - Si falta una variable → 500 `{"error":"Falta configurar <VAR>."}`.
- [ ] **Paso 3:** `npm test` y `npm run build` → PASAN.
- [ ] **Paso 4:** commit `Consejero: bot de Telegram y alertas diarias con informe mensual`.

### Task 11: Conector MCP (`/api/mcp`)

**Files:**
- Create: `api/mcp.ts`, `server/mcp.ts`, `tests/mcp.test.mjs`
- Modify: `package.json` (las dependencias MCP que pida la doc de Vercel: https://vercel.com/docs/mcp; para funciones que no son Next, usa la firma web `Request → Response`)

**Interfaces:**
- Consumes: `HERRAMIENTAS`/`ejecutarHerramienta` (Tarea 9) y `cargarDatos`.
- Produces: el servidor MCP "miconta" con las mismas 4 herramientas de solo lectura, con `inputSchema` equivalente.
  - Auth: `Authorization: Bearer mc_<userId>_<secreto>` con `sha256(secreto) === prefs.mcpToken.hash` y `userId === MICONTA_USER_ID`.
  - Si no cumple → 401 con `WWW-Authenticate: Bearer`.

- [ ] **Paso 1: pruebas que fallan**, con un cliente MCP del SDK (`Client` + `StreamableHTTPClientTransport`) contra el handler montado en un `http.createServer` local:
  - sin token → 401;
  - token válido → `listTools` devuelve las 4;
  - `callTool('panorama', {mes})` devuelve el JSON del panorama de datos falsos (`cargarDatos` inyectado);
  - token de otro usuario → 401.
- [ ] **Paso 2:** implementar. El servidor MCP es sin estado y responde JSON (sin SSE si la librería lo permite).
- [ ] **Paso 3:** `npm test` y `npm run build` → PASAN.
- [ ] **Paso 4:** commit `Consejero: conector MCP de solo lectura para Claude`.

### Task 12: Verificación en Vercel (vista previa) y documentación

**Files:**
- Modify: `README.md`, `CLAUDE.md`, `.env.example`
- Create: `docs/paso5-puesta-en-marcha.md`

- [ ] **Paso 1:** push de la rama. Con las herramientas de Vercel MCP (equipo `team_iwFlNAYceBLlolxDSntEi8m5`, proyecto `prj_ZXZqbGnK2rIBMUWVE5v8VhyY4bkg`), revisa el despliegue de vista previa del commit:
  - el build pasa;
  - `api/consejero/telegram`, `api/consejero/diario` y `api/mcp` aparecen como funciones;
  - con `get_access_to_vercel_url` o `web_fetch_vercel_url`, `GET /api/mcp` sin token responde 401 (o 500 "Falta configurar …", que es lo esperado sin variables).

  Si Vercel no compila los imports `.ts`: agrega un paso de empaquetado (esbuild) documentado y vuelve a verificar. **No toques producción.**
- [ ] **Paso 2: `docs/paso5-puesta-en-marcha.md`**, los pasos del dueño, exactos:
  - crear la tabla y desplegar la función (`infra/setup.mjs`);
  - crear la llave de Appwrite (scopes `users.read`, `users.write`, `rows.read`);
  - variables de Vercel (`ANTHROPIC_API_KEY`, `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY`, `MICONTA_USER_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CHAT_ID`, `CRON_SECRET`);
  - BotFather y `setWebhook` con `secret_token` (comando `curl` exacto con marcadores);
  - cómo obtener tu chat id;
  - Message487 por ADB (`adb install`, filtro de duplicados en 0, apps, URL y token);
  - conector en claude.ai;
  - nota sobre Vercel Hobby, que es "no comercial".
- [ ] **Paso 3:** `README.md` (sección corta con enlace al documento) y `CLAUDE.md` (arquitectura nueva: `api/`, `server/`, `movimientos.ts`, `tarjetas.ts`, `sobres.ts`, tabla `movimientos`, ruta Go y reglas de traspasos).
- [ ] **Paso 4:** commit `Documentación del Paso 5 y puesta en marcha`.
