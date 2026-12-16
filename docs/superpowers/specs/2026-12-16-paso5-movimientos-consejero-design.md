# Paso 5 — Movimientos automáticos, sobres y consejero con IA

Fecha: 2026-12-16. Estado: el dueño pidió construirlo esta noche sin publicar; lo valida por la mañana.

## Por qué

El dueño quiere organizar sus finanzas personales y de negocio sin teclear ni un número:

- saber cuánto entra y cuánto sale;
- saber en qué se le va el dinero y cuánto tiene que pagar a fin de mes;
- tener una IA (Claude) que le diga sin rodeos dónde la está regando y qué dejar de comprar, sin abrir la web.

Antes llevaba un Excel (`FINANZAS.xlsx`), que dejó de llenar en septiembre:

- periodos del 13 al 13;
- ingresos por fuente (Pontec, Gimnasios, Etéreo, Mamá) y egresos por tarjeta (Nu, BBVA);
- reparto del ingreso: 15 % a la cajita "Tarjeta/Operación", 25 % a "Japón" y 60 % a "Independencia";
- IVA apartado al 16 %, sin apartar ISR;
- "Liquidez" = Operación − egresos, con "Falta dinero / En ceros / Sobra dinero";
- notas de retiros de cajitas.

Sus cuentas:

- **Nu:** cuenta con varias cajitas y tarjeta de crédito.
- **Mercado Pago:** cuenta con un apartado.
- **BBVA:** solo la tarjeta de crédito. Deposita ahí para pagarla y para pagar al SAT con línea de captura.
- **Banamex:** quizá en el futuro.

Hay ingresos en efectivo sin factura y gastos sin factura.

## Hallazgos que fijan el diseño (verificados el 2026-12-16)

- **No hay API ni agregador para personas en México.** Nu prohíbe compartir sus claves (contrato I.3.7).
- **Correos de aviso:**
  - BBVA no manda por correo las compras ni las transferencias, solo push.
  - Nu manda por correo transferencias enviadas, dinero recibido, "Recibimos tu pago", estado de cuenta y recordatorios. No manda las compras con tarjeta ni los movimientos de cajitas de ahorro: esos son solo push.
  - Mercado Pago manda correo de ingresos y pagos en línea.
- **Conclusión:** la vía principal es leer las **notificaciones push en el Android** del dueño. Los correos se suman después, con Muse, por la misma ruta.
- **Message487:**
  - Licencia MIT, en F-Droid, v1.2.1 de noviembre de 2026.
  - Manda por notificación un JSON `{schema_version:1, event_id, device_id, device_code, message_type:'notification'|'sms'|'test', channel_id?, occurred_at (ISO), source (paquete), source_name, title?, sender?, text}` con `Authorization: Bearer <token>`.
  - Reintenta con el mismo `event_id` y espera `{"status":"accepted","event_id":"…"}`.
  - Su filtro de duplicados por texto viene activo: hay que ponerlo en 0, o se pierden dos compras idénticas.
  - Se instala por ADB para evitar los "ajustes restringidos". Esto se infiere del código de AOSP; no está probado en un teléfono.
- **Paquetes de las apps:**
  - Nu `com.nu.production`
  - BBVA México `com.bancomer.mbanking` (no `com.bbva.bbvacontigo`, que es España)
  - Mercado Pago `com.mercadopago.wallet`
  - Banamex `com.citibanamex.banamexmobile`
- **Textos públicos** (de repos sin licencia; se usan como datos, nunca su código):
  - **Nu:**
    - compra: título `Compra aprobada por $155.00`, cuerpo `Compraste en <COMERCIO> con tu tarjeta con terminación 1234 por $155.00.`; antes, sin terminación;
    - SPEI recibido: `¡Recibiste una transferencia!` / `Recibiste $X en tu Cuenta Nu.`;
    - enviado: `Transferencia exitosa` / `Enviaste $X a <NOMBRE>.`;
    - pago a TDC: `Recibimos tu pago por $X`;
    - servicio: `Tu pago a CFE fue exitoso`.
  - **BBVA:**
    - TDC: `COMPRA TDC EN <COMERCIO> $276.00 15 mayo 02:19h`;
    - débito: `Compra con TDD 1234 en <COMERCIO> $X …`;
    - abonos y cargos `… a tu cuenta *1234 de $X`.
  - **No hay ejemplos públicos** de cajitas Nu, apartados MP ni pago recibido en TDC BBVA: quedan "por revisar" hasta ver avisos reales.
- **RESICO:** el DOF del 13-11-2026 sube el tope de $3.5 M a $5 M **desde el 1-ene-2027**. En las tablas mensual (113-E) y anual (113-F) solo cambia el último tramo, a "Hasta 5,000,000.00 – 2.50 %". El código lo tiene fijo en $3.5 M.
- **Claude:**
  - Modelo `claude-opus-5-5` (4/20 USD por MTok); `claude-haiku-5-5` (0.10/0.50) para tareas baratas.
  - El conector personalizado de claude.ai pide HTTPS en el puerto 443 y se autentica con `Authorization` estática ("Send as Authorization: Bearer").
  - En el plan Free solo cabe un conector.
  - Aparece también en la app móvil (beta).
- **Telegram:** bots gratis, webhook con `secret_token` (cabecera `X-Telegram-Bot-Api-Secret-Token`).
- **Vercel Hobby:**
  - 300 s por función;
  - cron una vez al día, ±59 min;
  - "personal or non-commercial" (zona gris; Pro cuesta 20 USD/mes; decide el dueño).

## Metas

1. **Tope RESICO por año:** 2026 y antes, $3.5 M; 2027 en adelante, $5 M. Afecta tasa mensual, tasa anual, barra y avisos del Libro anual.
2. **Captura automática:**
   - el teléfono manda cada aviso de banco a miconta;
   - se guarda el texto crudo una sola vez (idempotente por `event_id`);
   - se ve en la app.
3. **Lectura:** convertir cada aviso en un movimiento (tipo, monto, comercio, cuenta/tarjeta) con lectores por banco. Lo no reconocido queda "Por revisar" con su texto; nunca se descarta en silencio.
4. **Traspasos:** distinguir gasto e ingreso reales de los movimientos entre cuentas propias:
   - cajitas y apartado;
   - pago de tarjeta;
   - envío de Nu a BBVA;
   - pago al SAT, cruzado con el acuse.
5. **Categorías:**
   - lista fija en español;
   - palabras clave por comercio;
   - reglas del dueño ("siempre que diga UBER EATS → Comida").
6. **Tarjetas:**
   - día de corte, día límite y terminación;
   - cuánto pagar (estimado con los avisos del periodo) y cuándo;
   - aviso en Inicio.
7. **Sobres, como el Excel:**
   - reparto de lo que entró en el mes: primero impuestos (el mismo pago al SAT que Inicio), luego porcentajes por cajita;
   - lo que debió ir contra lo que sí se movió;
   - liquidez con "Falta dinero / En ceros / Sobra dinero".
8. **Consejero con IA (Claude):**
   - **chat por Telegram** con herramientas de solo lectura sobre los datos;
   - **alertas diarias y resumen mensual** por Telegram;
   - **conector MCP** de solo lectura para claude.ai.
   - Las cifras las calcula código probado; la IA interpreta y aconseja.

## No metas (esta entrega)

- **App Android propia.** Se usa Message487; la app propia solo si falla.
- **Leer estados de cuenta en PDF.** Hace falta un ejemplo real de cada banco. Queda para después; el diseño deja el lugar ("cuadre").
- **Categorizar cada movimiento con IA.** Solo palabras clave y reglas; la IA puede sugerir reglas en el chat.
- **Correo con Resend.** Opcional después; el canal es Telegram.
- **Publicar, desplegar la función o crear la tabla en producción.** Todo eso espera la validación del dueño.

## Anti-metas

- **Contar dos veces:**
  - un traspaso contado como gasto;
  - el pago al SAT contado como gasto; ya está en los acuses, y el Flujo libre ya lo resta;
  - un reintento de Message487 contado dos veces.
- **Que la IA invente montos.** Toda cifra que diga debe venir de una herramienta.
- **Que un tercero vea los datos bancarios.**
- **Romper algo de lo fiscal.** `--comprobar` debe seguir idéntico.
- **Esconder el efectivo cobrado sin factura.** El consejero lo menciona como "pendiente de factura global" (LISR 113-G fr. III y V). Es un aviso, no un cálculo.

## Enfoques considerados

- **A (elegido por Claude, recomendado al dueño sin respuesta explícita; él dijo "haz todo").**
  - La ingesta va en la función Go existente (`leer-cfdi`), ruta `/api/v1/movimientos`, igual que Muse: token, permisos del dueño, reescritura de Vercel.
  - El consejero, Telegram, el cron y MCP van en **Vercel Functions en TypeScript** que reutilizan la lógica pura de `src/` (flujo, cierre, saldo, finanzas, movimientos).
  - Los datos siguen en Appwrite.
- **B. Todo en Go dentro de Appwrite.** Duplicaría en Go los cálculos fiscales y del flujo (ya hay reglas espejo Go/TS que cuesta mantener). Además Appwrite corta a los 30–60 s síncronos y se pausa tras una semana sin uso.
- **C. Anthropic Managed Agents.** Es sobrado para un chat con 5 herramientas de lectura, cobra horas de sesión y no resuelve el webhook de Telegram.

## Diseño

### 1. RESICO por año

- `resicoLimit(year: number): bigint` en `src/cierre.ts`: `year >= 2027 ? 5_000_000 : 3_500_000`, en millonésimas.
- `resicoRate(base, year)` y `annualRate(base, year)` usan ese tope como último tramo y para `overLimit`.
- Los llamadores pasan el año del mes o del ejercicio.
- `Anual.tsx` muestra "Límite de RESICO $5,000,000" según el año.
- Pruebas: 2026 con base de 4 M en el año → excede; 2027 con 4 M → 2.5 % sin exceder; 5,000,000.01 en 2027 → excede. Igual en la tabla mensual.

### 2. Ingesta `/api/v1/movimientos` (Go, `functions/cfdi`)

- **Token propio para el teléfono:**
  - `prefs.notifToken = { hash, creado }`, mismo formato `mc_<userId>_<secreto>` que Muse; solo se guarda el sha256 del secreto.
  - `verify` se generaliza para leer el campo de prefs que corresponde a la ruta.
  - El token de Muse **no** sirve aquí y viceversa.
  - *Llamada de Claude:* aceptar también el token de Muse en esta ruta (para que Muse mande correos) con `message_type:"email"`. Así Muse no necesita un segundo token, y el del teléfono no puede subir facturas.
- **Solo `POST`, JSON (`application/json`), cuerpo ≤ 64 KB:**
  - más grande → 413;
  - otro tipo → 415;
  - JSON inválido o sin campos → 422 con mensaje en español.
- **Validación de campos:**
  - `schema_version` = 1;
  - `event_id` de 1–128 caracteres `[A-Za-z0-9._:-]`;
  - `message_type` ∈ `notification|sms|email|test`;
  - `occurred_at` en RFC 3339;
  - `source` ≤ 200;
  - `title` ≤ 500;
  - `text` de 1–4000.
- **`test`:** responde el ACK y no guarda nada.
- **Fila en la tabla nueva `movimientos`**, id = `sha256(userId|mov|event_id)[:36]`:
  - Columnas reales: `month` (7), `fecha` (10, `YYYY-MM-DD`), `fuente` (200, paquete o remitente), `estado` (12: `nuevo` | `revisado`), `payload` (mediumtext JSON).
  - `payload` = `{eventId, tipoMensaje, recibido, fuente, fuenteNombre, canal?, dispositivo?, titulo, texto, correccion?}`.
  - `month` y `fecha` salen de `occurred_at` en UTC−6 (México, sin horario de verano).
  - Permisos del dueño: read, update, delete.
- **Duplicado (409 de Appwrite):** se responde el mismo ACK, 200 `{"status":"accepted","event_id":…}`. Error de Appwrite → 502, para que Message487 reintente.
- **Infraestructura:**
  - `infra/resources.json` gana `movementTable` (índice `by_month`), y `setup.mjs` lo crea igual que `receiptTable`.
  - `vercel.json` gana la reescritura `/api/v1/movimientos` → el dominio de la función.
  - **Antes** de esa reescritura se agregan las rutas de Vercel Functions `/api/consejero/*` y `/api/mcp`.
- Pruebas Go con el cliente simulado ya existente en `api_test.go`.

### 3. Lectura de avisos (`src/movimientos.ts`, puro y probado)

- Tipos:
  - `Aviso` = fila leída: `{ id, month, fecha, fuente, estado, payload }`.
  - `Movimiento = { id, fecha, banco: 'Nu'|'BBVA'|'Mercado Pago'|'Banamex'|'Correo'|'Otro', tipo: 'gasto'|'ingreso'|'traspaso'|'impuestos'|'ignorado'|'revisar', monto?: string (6 decimales como el resto), comercio?: string, terminacion?: string, categoria: string, origen: 'lector'|'regla'|'correccion'|'pareja', texto: string }`.
- `leerAviso(aviso): Lectura`:
  - lectores por banco elegidos por `fuente` (paquete) o por remitente de correo;
  - monto con `$` y comas de miles, punto decimal; si hay ambigüedad, `revisar`;
  - publicidad o avisos sin monto → `ignorado`;
  - lo desconocido → `revisar`.
- Patrones iniciales (en el código, como constantes, con pruebas por patrón):
  - Nu: compra (con y sin terminación), recibiste transferencia, enviaste, "Recibimos tu pago" (traspaso), pago de servicio (gasto).
  - BBVA: `COMPRA TDC EN`, `Compra con TDD`, abono y cargo a cuenta.
  - Mercado Pago: patrones genéricos ("Recibiste $X", "Pagaste $X", "Te enviaron $X"), marcados en el código como "sin confirmar".
- **Las correcciones del dueño mandan:** `payload.correccion = { tipo?, categoria?, nota? }`.
- **Reglas:** `prefs.movimientos.reglas: [{ texto: string (contiene, sin distinguir mayúsculas ni acentos), tipo?, categoria? }]`, máx. 200 y tolerante al leer.
- **Orden de aplicación:** corrección > regla > lector.
- `emparejarTraspasos(movs, acuses)`:
  - un egreso y un ingreso del **mismo monto**, en **bancos distintos**, a ≤ 2 días → ambos `traspaso` (`origen:'pareja'`);
  - un egreso BBVA o Nu igual al `amount` de un acuse con `paidOn` a ≤ 3 días → `impuestos`;
  - nunca empareja algo que el dueño corrigió.
- **Categorías:** `Comida`, `Súper`, `Transporte`, `Suscripciones`, `Compras en línea`, `Servicios`, `Salud`, `Negocio`, `Entretenimiento`, `Efectivo`, `Otros`. Palabras clave iniciales: UBER EATS/DIDI FOOD/RAPPI → Comida; OXXO/WALMART/SORIANA/CHEDRAUI → Súper; UBER/DIDI → Transporte; NETFLIX/SPOTIFY/APPLE/GOOGLE → Suscripciones; MERCADO LIBRE/AMAZON/ALIEXPRESS → Compras en línea; CFE/TELMEX/TOTALPLAY → Servicios; retiro en cajero → Efectivo.
- **Resúmenes:**
  - `resumenMovimientos(movs, mes)` → `{ ingresos, gastos, porCategoria, porBanco, revisar, ignorados }`, solo de `gasto`/`ingreso`;
  - `ultimoAvisoPorBanco(avisos)` para la alerta "sin avisos de Nu desde …".
- Montos en millonésimas `bigint`, como `cierre.ts`.

### 4. Tarjetas (`src/finanzas.ts`)

- `TipoCuenta` gana `'tarjeta'`, con `terminacion?` (4 dígitos), `corte?` (1–31) y `limite?` (1–31, día del mes siguiente al corte).
- `readFinanzas` sigue tolerante.
- `periodoTarjeta(t, hoy)` → `{ desde, hasta, fechaLimite }`, con meses cortos (día 31 → último día del mes).
- `aPagarEstimado(t, movs, hoy)`: suma de `gasto` de esa tarjeta en el último periodo cerrado.
  - La tarjeta se reconoce por banco + terminación si el aviso la trae; si no, por banco, cuando el dueño tiene una sola tarjeta de ese banco.
  - A eso se restan los `traspaso` de pago a esa tarjeta en el periodo de pago.
  - Se marca "estimado según avisos".
- Inicio: tarjeta "Tarjetas" con el próximo pago de cada una (monto estimado y fecha límite), alerta a ≤ 3 días.
- Configuración de Finanzas: formulario de tarjeta (nombre, institución, terminación, corte, límite).

### 5. Sobres (`src/sobres.ts`, puro)

- `prefs.finanzas.reparto = { cuentas: [{ cuentaId, porcentaje }] }`: enteros 0–100 que suman 100; las cuentas deben existir.
- `reparto(mes, ingresos, impuestos, regla)`:
  - `base = ingresos del mes (resumenMovimientos)`;
  - `impuestos = el pago al SAT estimado de ese mes` (mismo cálculo que `useProximoPago`/`saldoSummary`);
  - `aRepartir = max(0, base − impuestos)`;
  - por cuenta: `aRepartir × % / 100`.
- `realMovido(mes, movs, cuentas)`: traspasos hacia cada apartado. Cuando no se sabe a cuál cajita fue, va a "sin cuenta".
- Diferencia por cuenta: "Te faltó mandar $N a Japón".
- `liquidez = asignado a la cuenta marcada operacion (Cuenta.operacion: true) − gastos con tarjeta del mes`, con tono `Falta dinero / En ceros / Sobra dinero`.
- Sin regla de reparto → la tarjeta invita a configurarla.

### 6. UI (`src/Movimientos.tsx`, más tarjetas en `Finanzas.tsx` e `Inicio.tsx`)

- **Finanzas:**
  - sección "Movimientos" del mes con:
    - filtro Todos / Por revisar / Gastos / Ingresos / Traspasos;
    - fila: fecha, banco, comercio o descripción, monto (chip de tipo con texto) y categoría;
    - al tocar una fila: texto crudo, cambiar tipo, categoría y nota, y "Aplicar a todos los que digan «X»", que crea una regla;
  - "Gastos por categoría" (gráfica en `Graficas.tsx`, lazy, con leyenda y tooltip);
  - tarjeta "Sobres" y tarjeta "Tarjetas".
- **Configuración:**
  - "Avisos del celular": generar o revocar token, URL `https://miconta.danaus.dev/api/v1/movimientos`, pasos de Message487 y último aviso por banco;
  - "Consejero": generar o revocar el token del conector, URL `https://miconta.danaus.dev/api/mcp` y pasos de Telegram.
- Texto en español, tokens de color existentes, chips con texto, móvil < 900 px sin cortes.
- Arnés visual: mock de la tabla `movimientos` con datos falsos y vistas nuevas.
- **Carga en `api.ts`:**
  - `listMovimientos(month)`, `corregirMovimiento(id, correccion)`, `saveReglas`;
  - token del teléfono y del MCP como el de Muse.

### 7. Consejero (Vercel Functions, `api/` + `server/`)

- **`server/appwrite.ts`:** cliente REST mínimo con `fetch`.
  - Usa `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY` (scopes `users.read`, `users.write`, `rows.read`) y `MICONTA_USER_ID`, el dueño. Ese es el único usuario servido.
  - Lee prefs, facturas, acuses y movimientos.
- **`server/datos.ts`:** arma un `Panorama` puro (probado con datos falsos):
  - mes;
  - flujo libre;
  - ingresos y gastos de movimientos, gastos por categoría y top comercios;
  - pago SAT estimado y fecha;
  - tarjetas (a pagar, fecha límite);
  - sobres y liquidez;
  - por revisar;
  - días sin avisos por banco;
  - efectivo y advertencias.
- **`server/consejero.ts`:** Claude con herramientas de solo lectura:
  - `panorama(mes)`, `movimientos(mes, filtro)`, `facturas(mes)`, `comparar(mesA, mesB)`;
  - SDK `@anthropic-ai/sdk`, modelo `claude-opus-5-5`, `thinking: {type:'adaptive'}`, `output_config.effort: 'medium'`, `fallbacks: 'default'` con beta `server-side-fallback-2026-07-01`;
  - lazo manual de herramientas (máx. 8 vueltas);
  - system prompt en español: tono directo, sin inventar cifras ("toda cifra sale de una herramienta"), menciona traspasos y efectivo sin factura, nada de asesoría legal definitiva.
- **`api/consejero/telegram.ts`:**
  - webhook;
  - verifica `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET`;
  - ignora todo chat distinto de `TELEGRAM_CHAT_ID`;
  - responde 200 de inmediato y procesa con `waitUntil` (`@vercel/functions`);
  - manda la respuesta con `sendMessage`, en texto plano o HTML seguro;
  - historial corto (últimas 6 vueltas, ≤ 8 KB) en `prefs.consejero.historial`;
  - comandos `/resumen`, `/tarjetas`, `/revisar`.
- **`api/consejero/diario.ts`:** cron diario (`vercel.json` `crons`, protegido con `CRON_SECRET`).
  - Alertas: tarjeta con fecha límite a ≤ 3 días, pago al SAT a ≤ 3 días, ≥ 3 días sin avisos de un banco que antes avisaba, presupuesto o liquidez negativa.
  - El día 2 de cada mes, informe del mes anterior escrito por Claude con el `Panorama`.
- **`api/mcp.ts`:** servidor MCP Streamable HTTP, sin estado, con las mismas herramientas de solo lectura.
  - Exige `Authorization: Bearer mc_<userId>_<secreto>` contra `prefs.mcpToken.hash`.
  - Solo lectura.
- **Variables de entorno, documentadas y nunca en el repo:** `ANTHROPIC_API_KEY`, `APPWRITE_*`, `MICONTA_USER_ID`, `TELEGRAM_*`, `CRON_SECRET`.
- **Riesgo técnico:** que Vercel compile `api/*.ts` que importan `src/*.ts` con extensión `.ts`.
  - Se verifica en el despliegue de vista previa de la rama.
  - Si falla, se empaquetan las funciones con esbuild en el build y se documenta.

### 8. Pruebas y verificación

- `npm test` (nuevos `movimientos`, `sobres`, `tarjetas`, `resico`, `panorama`), `go test`, `npm run build`, `--comprobar` (cifras fiscales idénticas) y arnés visual con las vistas nuevas.
- **Pruebas reales con Claude** (llave temporal del dueño, fuera del repo):
  - el consejero responde preguntas sobre datos falsos;
  - cada cifra de la respuesta existe en el `Panorama`.
- **Telegram y MCP:** pruebas locales con servidores simulados y con el cliente MCP del SDK.
- **Agente E2E:** usa la app (arnés) para revisar movimientos, corregir uno, crear una regla y ver sobres y tarjetas.

## Lo que queda al constructor

Nombres internos, estructura de componentes y estilos, siempre siguiendo las reglas de CLAUDE.md:

- tokens de color;
- guardias `isCancelled` / `isForeign` donde se toquen facturas;
- montos en `bigint`;
- textos en español.

## Pasos del dueño por la mañana (no se hacen sin él)

1. Revisar la rama y aprobar la publicación.
2. Crear la tabla `movimientos` (con `setup.mjs` o con aprobación) y desplegar la función.
3. Crear la llave de servidor de Appwrite y las variables en Vercel.
4. Crear el bot con BotFather, guardar `TELEGRAM_*` y registrar el webhook.
5. Instalar Message487 por ADB y configurarlo (URL, token, filtro de duplicados en 0, las 3 apps).
6. Agregar el conector en claude.ai con el token MCP.
7. Revocar la llave temporal de Claude que pegó en el chat.
