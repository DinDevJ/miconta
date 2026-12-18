# Paso 6, entrega 2: app instalable y notificaciones de cajita — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** miconta se puede instalar en el celular como app. Cuando llega un aviso de cajita de Nu que queda pendiente, el celular recibe una notificación sin montos. Al tocarla, miconta abre Finanzas en el formulario de ese pendiente.

**Architecture:**
- **Archivos estáticos:** `manifest.webmanifest`, íconos PNG y `public/sw.js`. El service worker solo maneja `push` y `notificationclick`.
- **Guardar la suscripción:** el navegador guarda la suscripción en `prefs.push.suscripciones` (lógica pura en `src/push.ts`).
- **Disparo:** la función Go, solo al crear la fila (200/201, nunca 409), hace un POST de 3 s a `/api/push/aviso` en Vercel.
- **Envío:** `server/push.ts` relee la fila como el dueño, la clasifica con el mismo `movimientos.ts` + `pendientesCajita` y manda la Web Push con `web-push`.
- **Enlace profundo:** `/?pendiente=<id>` se lee después del inicio de sesión (`src/enlace.ts`).

**Tech Stack:** React 19 + TypeScript + Vite, service worker en JS plano, Go 1.23 (stdlib), Vercel Functions (`@vercel/functions` `waitUntil`, ya instalado), `web-push` 4.0.0, `node --test`, Playwright del contenedor para generar los PNG.

**Spec:** `docs/superpowers/specs/2026-12-18-paso6-deuda-rendimientos-app-design.md`, sección «### 5. App instalable y notificaciones (Entrega 2)», más §4 para la definición de pendiente y la sección «Anti-metas».

## Global Constraints

**Texto, commits y build**
- Toda la UI, los mensajes, los errores, la guía y los commits van en español. Cada commit termina con:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01VjtKWXadoyZSLE8hP3KaQd
  ```
- Los módulos que importan las pruebas son TS puro: importan valores con extensión `.ts` y no usan imports solo de Vite.
- Tras tocar `server/`, `api-src/` o algo de `src/` que ellos importen: `npm run build` y subir `api/` en el mismo commit (`tests/api-empaquetada.test.mjs`).

**Seguridad y privacidad**
- **La notificación no lleva montos ni datos personales.** Título exacto «Movimiento en una cajita de Nu», cuerpo exacto «¿Cuánto y en cuál? Toca para registrarlo.», `url` `/?pendiente=<id>`, TTL 86400 s.
- **Una sola push por aviso.** La Go llama solo cuando Appwrite crea la fila: estado **200 o 201**, nunca 409.
  - Esta es la regla de §5. Otras líneas del spec dicen «solo 201»; se toma §5 porque Appwrite crea con 201 y el 200 ya se acepta hoy como creación.
  - El ACK de Message487 nunca depende de la push.
- **`public/sw.js` no intercepta `fetch` ni usa `caches`.** Usa `skipWaiting`/`clients.claim`. Así nunca deja al dueño en una versión vieja ni guarda respuestas de Appwrite.
- **CSP:** la regla global `"/(.*)"` de `vercel.json` no cambia (ya permite `worker-src 'self'`, el manifiesto y los PNG). Solo se agregan reglas nuevas para `/sw.js` (`Cache-Control: no-cache`) y `/manifest.webmanifest` (`Content-Type: application/manifest+json`).

**Prefs**
- Se reemplazan completas. Todo escritor lee, aplica un cambio y escribe: `savePush(cambio)` en el navegador, `guardarPrefs` en el servidor.
- `prefs.push.suscripciones` tiene como máximo 5. Al pasar de 5 se borra la de `creada` más vieja.

**Dependencias**
- Nuevas, solo estas dos:
  - `web-push` **exacto `4.0.0`** en `dependencies`. Es solo ESM: se importa con nombres, `import { sendNotification, setVapidDetails } from 'web-push'`, nunca `import webpush from`.
  - `@types/web-push` **exacto `3.6.4`** en `devDependencies`. Sus tipos son de la versión 3; si chocan con la 4, se ajusta con un tipo local mínimo, sin `any`.

**Prohibido**
- Funciones o tablas nuevas de Appwrite.
- Desplegar la función Go.
- Tocar variables de Vercel o de Appwrite, o generar llaves VAPID. Todo eso es del dueño y se publica solo con su aprobación.
- Que cambie cualquier cifra fiscal: `node tests/visual/capturas.mjs --comprobar` debe dar idéntico.
- Datos de prueba que no sean falsos y genéricos.

## Review Focus

1. **Message487 reintenta el mismo evento** (409, o 3 intentos seguidos). Sale una sola push; el ACK es el mismo y sale a tiempo. Prueba en la Tarea 2.
2. **La push o Vercel fallan, tardan más de 3 s o faltan las variables.** El ACK sigue en 200, sin esperar de más cuando faltan variables. Prueba en la Tarea 2.
3. **Se toca la notificación con la sesión cerrada.** Tras iniciar sesión se abre el pendiente: el parámetro sobrevive al login y no choca con `userId`/`secret`. Pruebas en la Tarea 6.
4. **El pendiente ya se contestó, se eliminó o el aviso nunca fue pendiente.** Sale «Ese movimiento ya está registrado.», se limpia el parámetro y no truena. Pruebas en la Tarea 6.
5. **Una suscripción caducada (404/410) entre varias.** Se borra solo esa, sin tocar las demás ni otras llaves de prefs. Un error de red o un 500 no borra nada. Prueba en la Tarea 3.

---

### Task 1: Lógica pura de suscripciones y de la notificación

**Files:**
- Create: `src/push.ts`
- Test: `tests/push.test.mjs`

**Interfaces:**
- Produces, en `src/push.ts`:
  - `type Suscripcion = { endpoint: string; keys: { p256dh: string; auth: string }; creada: string; nombre: string }`. `creada` es ISO 8601 completa y `nombre` tiene hasta 60 caracteres.
  - `readSuscripciones(v: unknown): Suscripcion[]`: tolerante. Descarta lo malo: `endpoint` que no empiece con `https://`, llaves vacías o no string, `creada` que no sea fecha válida. Deduplica por `endpoint` (gana la de `creada` más nueva). Máximo 5.
  - `conSuscripcion(lista: Suscripcion[], s: Suscripcion): Suscripcion[]`: reemplaza la del mismo `endpoint` o la agrega. Si quedan más de 5, quita las de `creada` más vieja.
  - `sinSuscripciones(lista: Suscripcion[], endpoints: string[]): Suscripcion[]`.
  - `prefsConPush(prefs: unknown, cambio: (l: Suscripcion[]) => Suscripcion[]): Record<string, unknown>`. Devuelve `{ ...stored, push: { ...stored.push, suscripciones: cambio(readSuscripciones(stored.push?.suscripciones)) } }`, igual que `prefsConFinanzas`.
  - `nombreDispositivo(userAgent: string): string`. Da «Android», «iPhone», «iPad», «Windows», «Mac», «Linux» u «Otro dispositivo», más « · Chrome», « · Samsung Internet», « · Firefox», « · Edge» o « · Safari» cuando se reconoce.
  - `type ContenidoPush = { titulo: string; cuerpo: string; url: string; etiqueta: string }`.
  - `contenidoPush(id: string): ContenidoPush`: `etiqueta` es `cajita-<id>`, para que Android junte duplicados.
  - `claveAplicacion(base64url: string): Uint8Array`: convierte la llave VAPID pública para `pushManager.subscribe`.
  - `const PUSH_TTL = 86400`.

- [ ] **Step 1: Pruebas que fallan** en `tests/push.test.mjs`. Usa endpoints y llaves falsas (`https://push.example/a`):

```js
test('readSuscripciones descarta lo malo y deja máximo 5', () => {
  const ok = (n, creada) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p', auth: 'a' }, creada, nombre: 'Android · Chrome' })
  const l = readSuscripciones([ok(1, '2026-12-01T10:00:00.000Z'), { endpoint: 'http://x', keys: { p256dh: 'p', auth: 'a' }, creada: '2026-12-01T10:00:00.000Z' },
    { ...ok(2, 'mal') }, 'basura', ok(1, '2026-12-02T10:00:00.000Z')])
  assert.deepEqual(l.map((s) => [s.endpoint, s.creada]), [['https://push.example/1', '2026-12-02T10:00:00.000Z']])
  assert.deepEqual(readSuscripciones(undefined), [])
})
test('conSuscripcion reemplaza el mismo endpoint y al pasar de 5 quita la más vieja', () => { /* 5 suscripciones con fechas del 1 al 5; agregar la 6.ª quita la del día 1 */ })
test('prefsConPush conserva las demás llaves de prefs y de push', () => {
  const p = prefsConPush({ rfc: 'XAXX010101000', push: { otra: 1, suscripciones: [] } }, (l) => conSuscripcion(l, s1))
  assert.equal(p.rfc, 'XAXX010101000'); assert.equal(p.push.otra, 1); assert.equal(p.push.suscripciones.length, 1)
})
test('contenidoPush no lleva montos y apunta al pendiente', () => {
  const c = contenidoPush('abc123')
  assert.deepEqual(c, { titulo: 'Movimiento en una cajita de Nu', cuerpo: '¿Cuánto y en cuál? Toca para registrarlo.', url: '/?pendiente=abc123', etiqueta: 'cajita-abc123' })
  assert.doesNotMatch(JSON.stringify(c), /\$|\d+\.\d{2}/)
})
test('nombreDispositivo reconoce Android con Chrome y Samsung Internet', () => { /* … */ })
test('claveAplicacion decodifica base64url', () => { assert.deepEqual([...claveAplicacion('AQID_-8')], [1, 2, 3, 255, 239]) })
```

Completa los cuerpos marcados con `/* … */` según su comentario.

- [ ] **Step 2:** `node --test tests/push.test.mjs` → FAIL (`Cannot find module`).
- [ ] **Step 3:** Implementar `src/push.ts` sin imports de navegador ni de Node.
- [ ] **Step 4:** `node --test tests/push.test.mjs && npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit**

```bash
git add src/push.ts tests/push.test.mjs
git commit -m "Notificaciones: lógica de suscripciones y contenido sin montos"
```

---

### Task 2: La función Go avisa a Vercel solo cuando el aviso es nuevo

**Files:**
- Modify: `functions/cfdi/movimientos.go`, `functions/cfdi/main.go`
- Test: `functions/cfdi/movimientos_test.go`

**Interfaces:**
- Produces, en el paquete `handler`:
  - `func avisarPush(rowID string)`. Lee `MICONTA_PUSH_URL` y `MICONTA_PUSH_SECRET` con `os.Getenv`; si falta alguna, regresa enseguida sin hacer nada. Si están, hace `POST` a la URL con el cuerpo JSON `{"id": rowID}`, `Content-Type: application/json` y `Authorization: Bearer <secreto>`, usando un `http.Client{Timeout: pushTimeout}`. Cualquier error o estado no 2xx se manda a `pushLog` y se ignora.
  - Variables de paquete sustituibles en pruebas: `var pushTimeout = 3 * time.Second` y `var pushLog = func(string) {}`.
  - `Main` pone `pushLog = func(m string) { ctx.Error(m) }` antes de manejar la petición.
- **Mensajes de log:** solo `push: estado <n>` o `push: sin respuesta`. Nunca la URL, el secreto ni `err.Error()`, porque un `url.Error` trae la URL.

- [ ] **Step 1: Pruebas que fallan** en `movimientos_test.go`.
  - Usa un segundo `httptest.NewServer` para la push que cuente llamadas y guarde el cuerpo y el header `Authorization`.
  - El fake de Appwrite truena con rutas desconocidas, así que la push no va ahí.
  - Configura con `t.Setenv("MICONTA_PUSH_URL", srv.URL)` y `t.Setenv("MICONTA_PUSH_SECRET", "s3")`.

Pruebas:
  - `TestPushSoloAlCrear`: 3 POST del mismo evento (como `TestMovimientoGuardaUnaVez`) dan 1 llamada a la push, con cuerpo `{"id":"<movementID(u1,e1)>"}` y `Authorization: Bearer s3`. Los 3 ACK son iguales, con estado 200.
  - `TestPushNoEnPruebaNiError`:
    - `message_type` `test` da 0 llamadas;
    - `f.movStatus = 500` da 0 llamadas y el estado 502 de hoy.
  - `TestPushSinVariables`: sin las dos variables hay 0 llamadas y el ACK es 200. Mide que la respuesta tarde menos de 100 ms aunque haya un servidor push lento.
  - `TestPushLentaOFallidaNoCambiaElAck`:
    - con `pushTimeout = 50 * time.Millisecond`, una push que duerme 500 ms y otra que responde 500 dan ACK 200 `{"status":"accepted","event_id":"e1"}`;
    - `pushLog` recibe un mensaje que no contiene `s3` ni la URL.
- [ ] **Step 2:** `(cd functions/cfdi && go test -run 'TestPush' ./...)` → FAIL.
- [ ] **Step 3: Implementar.** Parte el `switch` de `movimientos.go:152-156` así: `case 200, 201: avisarPush(rowID); return 200, ack`, luego `case 409: return 200, ack`, y el `return 502` se queda igual. La llamada es síncrona, **sin `go func`**: el runtime puede congelar el proceso después de responder.
- [ ] **Step 4:** `(cd functions/cfdi && go vet ./... && go test ./...)` → PASS.
- [ ] **Step 5: Commit**

```bash
git add functions/cfdi/movimientos.go functions/cfdi/main.go functions/cfdi/movimientos_test.go
git commit -m "Avisos del celular: la función avisa a Vercel solo cuando el aviso es nuevo"
```

---

### Task 3: Envío de la notificación en Vercel

**Files:**
- Create: `server/push.ts`, `api-src/push/aviso.ts`, `api-src/push/clave.ts`
- Modify: `server/appwrite.ts`, `package.json` y `package-lock.json` (con `npm install --save-exact web-push@4.0.0` y `npm install --save-dev --save-exact @types/web-push@3.6.4`), `docs/paso5-puesta-en-marcha.md` (sección 3), `tests/guia-paso5.test.mjs`
- Rebuild: `api/`
- Test: `tests/push-servidor.test.mjs`

**Interfaces:**
- Consumes: `readSuscripciones`, `sinSuscripciones`, `prefsConPush`, `contenidoPush`, `PUSH_TTL` (Tarea 1); `movimientosDe`, `avisoDeFila` (`src/movimientos.ts`); `pendientesCajita` (`src/cajitas.ts`); `readSettings` (`src/settings.ts`); `crearJwt`, `leerPrefs`, `guardarPrefs` (`server/appwrite.ts`); `secretoIgual`, `faltante`, `hoyMexico`, `mensajeSeguro` (`server/telegram.ts`).
- Produces:
  - `leerFilaAviso(env: EntornoAppwrite, id: string, fetchImpl?: FetchImpl): Promise<Aviso | null>` en `server/appwrite.ts`.
    - Hace `crearJwt` y luego `GET …/tablesdb/miconta/tables/movimientos/rows/<id>` con `headersJwt(env, jwt)`, nunca con la llave. Escribe `tablesdb` y `headersJwt(env, jwt)` en líneas contiguas, porque la prueba F37 lo exige.
    - Un 404 da `null` y otro error lanza.
  - En `server/push.ts`:
    - `type EnviarPush = (s: Suscripcion, cuerpo: string, opciones: { TTL: number; urgency: 'high' }) => Promise<unknown>`;
    - `avisarPendiente(id: string, deps: { env: EntornoAppwrite; enviar: EnviarPush; hoy: string; fetchImpl?: FetchImpl; registrar?: (m: string) => void }): Promise<{ enviados: number; borradas: number; motivo?: 'no existe' | 'no es pendiente' | 'sin suscripciones' }>`.
  - **Pasos de `avisarPendiente`:**
    1. `leerFilaAviso`; `null` da `motivo 'no existe'`.
    2. `leerPrefs`, luego `readSettings`, luego `movimientosDe([aviso], settings.reglas, [])`, luego `pendientesCajita(movs, settings.finanzas, hoy)`. Si no queda exactamente uno con ese id, da `motivo 'no es pendiente'`.
    3. `readSuscripciones(prefs.push?.suscripciones)`; si está vacía, da `motivo 'sin suscripciones'`.
    4. `enviar` a cada suscripción con `JSON.stringify(contenidoPush(id))` y `{ TTL: PUSH_TTL, urgency: 'high' }`, con `Promise.allSettled`.
    5. Un rechazo con `statusCode` 404 o 410 junta ese endpoint. Otro rechazo va a `registrar` con `mensajeSeguro`.
    6. Si hay endpoints caducados, `guardarPrefs(env, (p) => prefsConPush(p, (l) => sinSuscripciones(l, caducados)))`.
  - `api-src/push/clave.ts`:
    - `const VARIABLES = ['VAPID_PUBLIC_KEY']`;
    - `GET` responde `{ clave }` con `Cache-Control: no-store`;
    - si falta la variable, responde 500 `Falta configurar VAPID_PUBLIC_KEY.`.
  - `api-src/push/aviso.ts`:
    - `const VARIABLES = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'PUSH_HOOK_SECRET']`;
    - `POST`, en el orden de los demás handlers:
      - si falta una variable, 500;
      - `secretoIgual(auth, \`Bearer ${PUSH_HOOK_SECRET}\`)` o 401 `No autorizado.`;
      - el cuerpo `{ id }` con `/^[A-Za-z0-9_-]{1,36}$/` o 400 `Cuerpo inválido.`;
      - después `setVapidDetails(...)`, `waitUntil(avisarPendiente(id, {..., enviar: (s, c, o) => sendNotification(s, c, o), hoy: hoyMexico()}).catch(registrar))` y responde **202** `{ ok: true }`.

- [ ] **Step 1: Pruebas que fallan** en `tests/push-servidor.test.mjs`. Extiende el patrón `appwriteFalso` de `tests/panorama.test.mjs` con la ruta `/rows/<id>`: la ve el JWT del dueño y para otra fila da 404. `enviar` es falso y registra sus llamadas.
  - `avisarPendiente con un depósito de cajita pendiente manda una push a cada suscripción, sin montos`: 2 suscripciones dan 2 llamadas. El cuerpo es `contenidoPush(id)` y las opciones son `{ TTL: 86400, urgency: 'high' }`.
  - `no manda nada si el aviso es un gasto, ya está contestado, es del mismo día o anterior al saldo, o no hay cajitas de Nu`: en cada caso, `motivo 'no es pendiente'` y 0 llamadas.
  - `fila inexistente o de otro usuario da 'no existe'`.
  - `410 borra solo esa suscripción y conserva las demás llaves de prefs; 500 o error de red no borra nada`: el PATCH de prefs lleva la suscripción sobreviviente, `rfc` y `finanzas` intactos.
  - `/api/push/aviso`:
    - con una variable faltante da 500 `/^Falta configurar X\.$/`;
    - con secreto malo da 401;
    - con `{ id: '../x' }` da 400;
    - usa `conEntorno` de `tests/telegram.test.mjs`.
  - `/api/push/clave` con la variable da `{ clave }` y `no-store`; sin ella da 500.
  - En `tests/guia-paso5.test.mjs`, agrega `'api-src/push/aviso.ts'` y `'api-src/push/clave.ts'` a la lista de archivos de la prueba de variables.
- [ ] **Step 2:** `node --test tests/push-servidor.test.mjs tests/guia-paso5.test.mjs` → FAIL.
- [ ] **Step 3: Implementar.**
  - Instala las dos dependencias exactas y comprueba la importación: `node -e "import('web-push').then(m => console.log(typeof m.sendNotification, typeof m.setVapidDetails))"` debe dar `function function`.
  - En `docs/paso5-puesta-en-marcha.md`, sección 3:
    - agrega las filas `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (un `mailto:` que elige el dueño) y `PUSH_HOOK_SECRET` (`openssl rand -hex 24`; el mismo valor va en `MICONTA_PUSH_SECRET` de Appwrite);
    - cambia «las 9 variables» por «las 13 variables»;
    - pon un enlace a `docs/paso6-app-y-notificaciones.md`.
- [ ] **Step 4:** `npm run build && node --test tests/push-servidor.test.mjs tests/guia-paso5.test.mjs tests/api-empaquetada.test.mjs && npx tsc --noEmit && npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add server/push.ts server/appwrite.ts api-src/push/ api/ package.json package-lock.json docs/paso5-puesta-en-marcha.md tests/push-servidor.test.mjs tests/guia-paso5.test.mjs
git commit -m "Notificaciones: Vercel manda la push solo para un aviso de cajita pendiente"
```

---

### Task 4: App instalable (manifiesto, íconos y service worker)

**Files:**
- Create: `public/manifest.webmanifest`, `public/sw.js`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `public/icons/apple-touch-icon.png`, `scripts/iconos.mjs`
- Modify: `index.html`, `src/main.tsx`, `vercel.json`, `tests/visual/capturas.mjs`
- Test: `tests/pwa.test.mjs`

**Interfaces:**
- **Manifiesto:**
  - `name` y `short_name` «miconta», `start_url` «/», `scope` «/», `display` «standalone», `lang` «es-MX»;
  - `theme_color` y `background_color` `#f4f5f9`;
  - íconos: 192 y 512 con `purpose` «any», y 512 maskable con `purpose` «maskable».
- **Íconos:** `scripts/iconos.mjs` es un script de una sola vez (comentario arriba con el comando). Usa la Playwright del contenedor: `NODE_PATH=/usr/local/lib/node_modules_global PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node scripts/iconos.mjs`.
  - 192 y 512: `public/favicon.svg` a ese tamaño, fondo transparente.
  - 512 maskable y apple-touch de 180: cuadro completo `#2952e3` sin esquinas redondeadas, con el trazo escalado al 78% alrededor del centro.
  - Los PNG se versionan.
- **`index.html`:**
  - `<link rel="manifest" href="/manifest.webmanifest">`;
  - `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`.
- **`src/main.tsx`:** si `'serviceWorker' in navigator`, registra `/sw.js` después de `load`. Un error se ignora con `console.warn`, nunca `console.error`, porque el arnés falla con errores de consola.
- **`public/sw.js`:** JS plano, sin bundle.
  - `install` llama `skipWaiting()`; `activate` llama `clients.claim()`.
  - `push`: lee `event.data.json()` como `ContenidoPush` y llama `showNotification(titulo, { body: cuerpo, icon: '/icons/icon-192.png', tag: etiqueta, data: { url } })`. Si no hay datos o vienen mal, muestra «miconta» con «Tienes un aviso nuevo.», porque `userVisibleOnly` obliga a mostrar algo.
  - `notificationclick`: cierra la notificación. Busca con `clients.matchAll({ type: 'window', includeUncontrolled: true })` una ventana del mismo origen; si la hay, `navigate(url)` y `focus()`; si no, `clients.openWindow(url)`. Solo acepta `url` que empiece con `/`.
  - Sin listener de `fetch` y sin `caches`.
- **`vercel.json`:** agrega reglas aparte para `/sw.js` (`Cache-Control: no-cache`) y para `/manifest.webmanifest` (`Content-Type: application/manifest+json`). La regla `"/(.*)"` queda idéntica.
- **Arnés:** en `tipos` de `tests/visual/capturas.mjs` agrega `'.webmanifest': 'application/manifest+json'` y `'.png': 'image/png'`.

- [ ] **Step 1: Pruebas que fallan** en `tests/pwa.test.mjs`. Leen los archivos; el ancho y alto del PNG salen de los bytes 16–23 del encabezado IHDR.
  - el manifiesto tiene los campos y valores de arriba, y cada ícono existe con el tamaño que declara;
  - el apple-touch-icon mide 180×180;
  - `index.html` enlaza el manifiesto y el apple-touch-icon;
  - `sw.js` no contiene `addEventListener('fetch'` ni `caches`, y sí contiene `skipWaiting`, `clients.claim`, `'push'` y `'notificationclick'`;
  - `vercel.json`: la regla `"/(.*)"` es igual a la de `git show HEAD:vercel.json` (léela con `execFileSync('git', ['show', 'HEAD:vercel.json'])` **antes** de tu commit, o guarda una copia literal de la CSP en la prueba), y hay reglas para `/sw.js` y `/manifest.webmanifest` con los valores de arriba.
- [ ] **Step 2:** `node --test tests/pwa.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar y generar los íconos. Revisa visualmente los cuatro PNG con la herramienta de lectura de imágenes.
- [ ] **Step 4:** `npm run build && node --test tests/pwa.test.mjs && npm test && node tests/visual/capturas.mjs <dir> inicio configuracion` → PASS, sin errores de CSP ni de consola. Con Playwright, confirma que en la página servida `navigator.serviceWorker.getRegistration()` existe y que `/manifest.webmanifest` responde con `application/manifest+json`.
- [ ] **Step 5: Commit**

```bash
git add public/ scripts/iconos.mjs index.html src/main.tsx vercel.json tests/visual/capturas.mjs tests/pwa.test.mjs
git commit -m "miconta se puede instalar como app: manifiesto, íconos y service worker sin caché"
```

---

### Task 5: Activar las notificaciones en Configuración

**Files:**
- Create: `src/NotificacionesDispositivo.tsx`
- Modify: `src/api.ts`, `src/Settings.tsx`, `src/push.ts`
- Test: `tests/push.test.mjs`

**Interfaces:**
- Consumes: `Suscripcion`, `conSuscripcion`, `sinSuscripciones`, `prefsConPush`, `readSuscripciones`, `nombreDispositivo`, `claveAplicacion` (Tarea 1).
- Produces:
  - `savePush(cambio: (l: Suscripcion[]) => Suscripcion[]): Promise<Suscripcion[]>` en `src/api.ts`: lee las prefs, aplica `prefsConPush`, escribe y devuelve la lista nueva.
  - `loadSuscripciones(): Promise<Suscripcion[]>` en `src/api.ts`.
  - `leerClavePush(): Promise<string>` en `src/api.ts`: `fetch('/api/push/clave')`. Si no es 200 o falta `clave`, lanza `Error('Las notificaciones aún no están configuradas en el servidor.')`.
  - `type EstadoPush = 'sinSoporte' | 'bloqueadas' | 'activas' | 'inactivas'` en `src/push.ts`.
  - `estadoPush(e: { soporte: boolean; permiso: NotificationPermission | 'n/a'; endpointLocal: string | null; guardadas: Suscripcion[] }): EstadoPush` en `src/push.ts`. Da `activas` solo si el endpoint de este navegador está en la lista guardada.
  - `mensajeEstado(e: EstadoPush): string` en `src/push.ts`. Textos exactos:
    - `sinSoporte`: «Este navegador no puede recibir notificaciones.»
    - `bloqueadas`: «Bloqueaste las notificaciones de miconta en este navegador. Permítelas en los permisos del sitio y vuelve a intentar.»
    - `activas`: «Activadas en este dispositivo.»
    - `inactivas`: «Desactivadas en este dispositivo.»
  - `NotificacionesDispositivo()`: sección `panel` «Notificaciones en este dispositivo», justo antes de «Apariencia».
    - Ayuda: «Te avisa cuando metes o sacas dinero de una cajita de Nu, para que registres cuánto. La notificación no muestra montos. En iPhone, primero agrega miconta a la pantalla de inicio.»
    - Botón «Activar»: `Notification.requestPermission()` → `leerClavePush()` → `(await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveAplicacion(clave) })` → `savePush((l) => conSuscripcion(l, { endpoint, keys, creada: new Date().toISOString(), nombre: nombreDispositivo(navigator.userAgent) }))`.
    - Botón «Desactivar»: `savePush((l) => sinSuscripciones(l, [endpoint]))` y luego `unsubscribe()`.
    - Lista de dispositivos guardados: nombre y fecha con `fullDate`, sin el endpoint.
    - **No llama `/api/push/clave` al renderizar**, solo al pulsar «Activar». Los errores salen en `<p role="alert" className="error">`.

- [ ] **Step 1: Prueba que falla.** `estadoPush` cubre:
  - sin soporte → `sinSoporte`;
  - `denied` → `bloqueadas`;
  - endpoint local guardado → `activas`;
  - endpoint local no guardado (lo borró un 410 o se guardó en otra sesión) → `inactivas`;
  - permiso `granted` sin endpoint → `inactivas`.

  También prueba los cuatro textos de `mensajeEstado`.
- [ ] **Step 2:** `node --test tests/push.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar. El componente sigue el patrón `busy`/`error` de `TokenSection` en `Settings.tsx`, con los botones `primary` y `secondary` en `platform-actions`.
- [ ] **Step 4:** `npx tsc --noEmit && npm test && npm run build && node tests/visual/capturas.mjs <dir> configuracion` → PASS. En Chromium sin interfaz debe verse la sección con un estado y sin errores de consola. Revisa la captura en claro, oscuro y celular.
- [ ] **Step 5: Commit**

```bash
git add src/NotificacionesDispositivo.tsx src/api.ts src/Settings.tsx src/push.ts tests/push.test.mjs
git commit -m "Configuración: activar y desactivar notificaciones en este dispositivo"
```

---

### Task 6: Enlace profundo al pendiente

**Files:**
- Create: `src/enlace.ts`
- Modify: `src/App.tsx`, `src/Finanzas.tsx`, `src/PendientesCajita.tsx`, `src/style.css`, `tests/visual/capturas.mjs`
- Test: `tests/enlace.test.mjs`

**Interfaces:**
- Produces, en `src/enlace.ts`:
  - `leerPendiente(search: string): string | null`: lee `pendiente` y valida `/^[A-Za-z0-9_-]{1,36}$/`.
  - `sinPendiente(search: string): string`: quita solo `pendiente`, conserva los demás parámetros y devuelve `''` o `'?…'`.
  - `destinoPendiente(id: string, pendientes: { id: string }[]): 'enfocar' | 'registrado'`.
- **Comportamiento:**
  - En `Ledger` (`App.tsx`), después de la sesión: el estado `pendiente` se inicializa con `leerPendiente(location.search)`, y si hay uno la vista inicial es `'Finanzas'`.
  - A `Finanzas` llegan las props nuevas opcionales `enfocar?: string` y `enfocado?: () => void`. `enfocado` hace `history.replaceState(null, '', location.pathname + sinPendiente(location.search))` y limpia el estado.
  - Cuando `mov.state === 'listo'` y llega `enfocar`:
    - si `destinoPendiente` da `enfocar`, `PendientesCajita` recibe `enfocar`;
    - si da `registrado`, Finanzas muestra un aviso de estado (`role="status"`) «Ese movimiento ya está registrado.». También aplica cuando no hay cuentas.
    - En los dos casos llama `enfocado()` una sola vez.
  - `PendientesCajita` / `Pendiente`:
    - el campo Monto lleva `id={'pend-' + m.id}`;
    - con `enfocar === m.id`, enfoca ese campo, lo centra con `scrollIntoView({ block: 'center' })` y le pone la clase `pend-destacado` al `li` (borde con `--brand`, más el texto «Este es el que tocaste», para no depender solo del color).
  - El parámetro sobrevive al login porque `App` solo limpia la URL cuando hay `userId`/`secret`. No toques ese `useEffect`.

- [ ] **Step 1: Pruebas que fallan** en `tests/enlace.test.mjs`:

```js
test('leerPendiente valida el id y no choca con userId/secret', () => {
  assert.equal(leerPendiente('?pendiente=abc_12-3'), 'abc_12-3')
  assert.equal(leerPendiente('?userId=u&secret=s&pendiente=ab'), 'ab')
  assert.equal(leerPendiente('?pendiente=../x'), null)
  assert.equal(leerPendiente('?pendiente=' + 'a'.repeat(37)), null)
  assert.equal(leerPendiente(''), null)
})
test('sinPendiente conserva los demás parámetros', () => {
  assert.equal(sinPendiente('?pendiente=ab'), '')
  assert.equal(sinPendiente('?a=1&pendiente=ab&b=2'), '?a=1&b=2')
})
test('destinoPendiente: contestado, eliminado o nunca pendiente da registrado', () => {
  assert.equal(destinoPendiente('x', [{ id: 'x' }]), 'enfocar')
  assert.equal(destinoPendiente('x', [{ id: 'y' }]), 'registrado')
  assert.equal(destinoPendiente('x', []), 'registrado')
})
```

- [ ] **Step 2:** `node --test tests/enlace.test.mjs` → FAIL.
- [ ] **Step 3: Implementar.** En `tests/visual/capturas.mjs` agrega dos vistas:
  - `pendiente`: abre `origen + '/?pendiente=<id>'`, con el id del aviso de cajita pendiente de `datos.mjs` buscado en tiempo de ejecución. Comprueba que el campo `#pend-<id>` tiene el foco y que la URL ya no lleva `pendiente`.
  - `pendiente-registrado`: abre un id de un aviso respondido. Comprueba que sale «Ese movimiento ya está registrado.».
- [ ] **Step 4:** `npx tsc --noEmit && npm test && npm run build && node tests/visual/capturas.mjs <dir> pendiente pendiente-registrado finanzas && node tests/visual/capturas.mjs --comprobar` → PASS, con las cifras fiscales idénticas.
- [ ] **Step 5: Commit**

```bash
git add src/enlace.ts src/App.tsx src/Finanzas.tsx src/PendientesCajita.tsx src/style.css tests/enlace.test.mjs tests/visual/capturas.mjs
git commit -m "Al tocar la notificación se abre el pendiente de cajita en Finanzas"
```

---

### Task 7: Guía del dueño, documentación y verificación completa

**Files:**
- Create: `docs/paso6-app-y-notificaciones.md`
- Modify: `README.md`, `CLAUDE.md`, `docs/paso5-guia-de-pruebas.md`

- [ ] **Step 1:** Escribe la guía `docs/paso6-app-y-notificaciones.md` con estas secciones numeradas, en este orden:
  1. **Qué hace.** Una notificación por aviso de cajita pendiente, sin montos.
  2. **Llaves VAPID.** El dueño las genera **en su computadora** con `npx --yes web-push@4.0.0 generate-vapid-keys`. La llave privada nunca se pega en el chat.
  3. **Variables en Vercel.** Las 4 de push y las 4 de Appwrite que ya estaban pendientes del paso 5, con enlace a esa sección. Después, redesplegar.
  4. **Variables en Appwrite.** `MICONTA_PUSH_URL` = `https://miconta.danaus.dev/api/push/aviso` y `MICONTA_PUSH_SECRET` = el mismo valor que `PUSH_HOOK_SECRET`, en la consola (Functions → leer-cfdi → Settings → Variables), y redesplegar la función. `setup.mjs` no maneja variables.
  5. **Instalar la app.** Chrome → ⋮ → «Instalar app» o «Agregar a pantalla principal».
  6. **Activar.** Configuración → «Notificaciones en este dispositivo» → «Activar».
  7. **Probar.** Captura el saldo de tu cajita un día antes y mete dinero a una cajita de Nu. Llega la notificación; al tocarla se abre el pendiente.
  8. **Samsung.** Si llegan tarde, pon Chrome en «Aplicaciones que nunca se suspenden» y su batería en «Sin restricciones».
  9. **Si no llega.**
     - Las variables.
     - El logging de la función está apagado (`"logging": false`), así que los errores de la push no se ven en la consola de Appwrite. Se puede encender para diagnosticar.
     - Un aviso cuyo primer guardado perdió la respuesta llega como reintento (409) y no notifica.
- [ ] **Step 2: Actualiza la documentación existente.**
  - `docs/paso5-guia-de-pruebas.md`: agrega una etapa «App y notificaciones» que remita a la guía nueva.
  - `README.md`: agrega una sección corta de uso y una nota en «Capturas de revisión visual» sobre los tipos `.webmanifest` y `.png` y las vistas `pendiente` y `pendiente-registrado`.
  - `CLAUDE.md`: agrega un bullet «Paso 6, entrega 2» que mencione:
    - `src/push.ts` y `src/enlace.ts`;
    - `sw.js` sin `fetch` ni caché;
    - la Go avisa solo en 200/201 con `MICONTA_PUSH_URL`/`MICONTA_PUSH_SECRET` y 3 s;
    - `server/push.ts` + `api-src/push/{aviso,clave}.ts`;
    - `web-push` 4 con imports por nombre;
    - `prefs.push.suscripciones` con máximo 5;
    - `?pendiente=` después de la sesión.

    Agrega también `push/aviso.ts`, `push/clave.ts` y `server/push.ts` a las listas de archivos de Paso 5. No rompas las cadenas que revisa F38 en `tests/guia-paso5.test.mjs`.
- [ ] **Step 3: Verificación completa**

Run: `npx tsc --noEmit && npm test && (cd functions/cfdi && go vet ./... && go test ./...) && npm run build && git status --short && node tests/visual/capturas.mjs <dir> && node tests/visual/capturas.mjs --comprobar`
Expected: todo en verde; `git status` vacío después del build; capturas sin errores de CSP ni de consola; `--comprobar` con las cifras fiscales idénticas.

- [ ] **Step 4: Commit**

```bash
git add docs/paso6-app-y-notificaciones.md docs/paso5-guia-de-pruebas.md README.md CLAUDE.md
git commit -m "Paso 6 entrega 2: guía de la app y las notificaciones"
```

---

## Publicación

Al terminar se revisa toda la rama y se pide permiso al dueño para:
1. publicar en `main` (Vercel despliega el front y las funciones);
2. desplegar la función Go `leer-cfdi` (con `infra/setup.mjs` y su llave, o desde la consola).

Sin las variables, la Go no hace nada y `/api/push/*` responde «Falta configurar…». Por eso publicar es seguro aunque el dueño todavía no haya hecho sus pasos.

Tras publicar:
- confirmar que el `index-*.js` de miconta.danaus.dev coincide con el de `dist/`;
- confirmar que `/manifest.webmanifest` responde con `application/manifest+json` y `/sw.js` con `Cache-Control: no-cache`, porque el arnés no aplica las reglas por ruta de Vercel.
