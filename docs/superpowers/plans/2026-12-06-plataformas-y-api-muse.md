# Plataformas propias y API para Muse — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que cada usuario tenga listas de plataformas de compra y venta editables, su RFC y régimen, y un token con el que Muse sube CFDIs a `POST /api/v1/facturas`.

**Architecture:** la configuración vive en las preferencias de cuenta de Appwrite y se maneja con un módulo puro (`src/settings.ts`). La API es una nueva función de Appwrite en Go (`recibir-factura`). Valida el token contra el hash guardado en las preferencias, lee el XML ejecutando `leer-cfdi` y guarda la fila y los archivos con permisos del dueño. Vercel la expone en el dominio con un rewrite.

**Tech Stack:** React 19, TypeScript 5.9, Vite 7, SDK web `appwrite` 21, Go con `open-runtimes/types-for-go/v4`, `node --test`, `go test`.

**Spec:** `docs/superpowers/specs/2026-12-06-plataformas-y-api-muse-design.md`

## Global Constraints

- Todo texto visible, mensajes de error de la API y commits en español.
- Valores iniciales de venta: `Janua`, `Tornofit`, `Instalación general`, `Desarrollo de software`. De compra: `Mercado Libre`, `Amazon`, `Syscom`, `Otra`.
- Plataforma: de 1 a 60 caracteres, sin duplicados (sin distinguir mayúsculas), mínimo una por lista.
- Régimen: `'626'` (RESICO persona física) o `''` (sin especificar).
- Las facturas que llegan por la API usan `platform` y `category` igual a `"Por revisar"`.
- Token: `mc_<userId>_<secreto>`, con 32 bytes aleatorios en base64url como secreto. En las preferencias solo se guarda `sha256(secreto)` en hex. Se separa por los dos primeros `_`.
- `rowId` = primeros 36 caracteres hex de `sha256(userId + "|" + UUID)`, con el UUID en mayúsculas tal como lo devuelve `leer-cfdi`. Es el mismo que usa `saveInvoice`.
- Toda fila o archivo creado lleva `read`, `update` y `delete` para `user:<userId>`.
- Límites: XML de 1 MB (1048576 bytes) y PDF de 10 MB (10485760 bytes), validado por la firma `%PDF-`.
- La función no escribe en las preferencias. Scopes: `users.read`, `rows.read`, `rows.write`, `files.read`, `files.write`, `execution.write`. `execute: ["any"]`, `logging: false`, `timeout: 30`.
- `vercel.json` mantiene la CSP actual. El rewrite no requiere cambiarla.

## Review Focus

1. Mayúsculas y espacios: un RFC capturado en minúsculas o con espacios, o un `uuid` en minúsculas en la consulta GET, deben coincidir igual (se normalizan con trim y mayúsculas). Prueba en la Tarea 1 y en la Tarea 5.
2. Un secreto de token que contiene `_` se separa bien y valida. Prueba en la Tarea 4.
3. Una factura cuya plataforma ya se quitó de la lista: al editarla, el selector muestra su valor actual y lo conserva. Prueba en la Tarea 2 con `platformOptions`.
4. Preferencias ausentes, parciales o con tipos incorrectos (cuentas actuales): se usan los valores iniciales sin fallar. Prueba en la Tarea 1.
5. Si falla la creación de la fila después de subir los archivos, no deben quedar archivos huérfanos. Prueba en la Tarea 5.

---

### Task 1: Módulo de configuración (`src/settings.ts`)

**Files:**
- Create: `src/settings.ts`
- Test: `tests/settings.test.mjs`

**Interfaces:**
- Produces:
  - `type Regimen = '626' | ''`
  - `type Platforms = { venta: string[]; compra: string[] }`
  - `type Settings = { rfc: string; regimen: Regimen; plataformas: Platforms; apiToken: { hash: string; creado: string } | null }`
  - `const REVIEW = 'Por revisar'`
  - `const defaultPlatforms: Platforms`
  - `readSettings(prefs: unknown): Settings`: tolera cualquier entrada; los valores inválidos vuelven al valor inicial; el RFC se normaliza con trim y mayúsculas.
  - `platformError(list: string[]): string | null`: devuelve el mensaje de error en español, o `null`.
  - `normalizeRFC(rfc: string): string`
  - `rfcError(rfc: string): string | null`: acepta 12 o 13 caracteres con `/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/`.
  - `sha256Hex(text: string): Promise<string>`
  - `createToken(userId: string): Promise<{ token: string; hash: string }>`
  - `platformOptions(list: string[], current: string): string[]`: la lista más `current` al final si no está en ella y no está vacío.
  - Sin imports de Vite: lo importa `node --test`.

- [ ] **Step 1: Write the failing tests** en `tests/settings.test.mjs`:
  - `readSettings({})` equivale a `{ rfc: '', regimen: '', plataformas: defaultPlatforms, apiToken: null }`. También `readSettings(null)` y `readSettings({ plataformas: 'x', regimen: 'otro', rfc: 5 })`.
  - `readSettings({ rfc: ' xaxx010101000 ' }).rfc === 'XAXX010101000'`.
  - `readSettings({ plataformas: { venta: ['A'] } })` conserva `venta: ['A']` y deja `compra` con los valores iniciales.
  - `platformError([])`, `platformError(['A', 'a'])`, `platformError([''])` y `platformError(['x'.repeat(61)])` devuelven texto. `platformError(['Janua'])` devuelve `null`.
  - `rfcError('XAXX010101000')` y `rfcError('ABC010101AB1')` devuelven `null`. `rfcError('123')` devuelve texto.
  - `createToken('u1')`: el token empieza con `mc_u1_`, el secreto (todo lo que sigue a `mc_u1_`) mide 43 caracteres base64url, y `hash === await sha256Hex(secreto)`.
  - `platformOptions(['A'], 'B')` da `['A', 'B']`, `platformOptions(['A'], 'A')` da `['A']` y `platformOptions(['A'], '')` da `['A']`.

- [ ] **Step 2: Run** `node --test tests/settings.test.mjs`. Expected: FAIL (el módulo no existe).

- [ ] **Step 3: Implement** `src/settings.ts` con las firmas de arriba. Usar `crypto.subtle` y `crypto.getRandomValues`, que existen en el navegador y en Node 22.

- [ ] **Step 4: Run** `npm test`. Expected: PASS en todos.

- [ ] **Step 5: Commit** `git add src/settings.ts tests/settings.test.mjs && git commit -m "Añade el módulo de configuración del usuario"`

### Task 2: Plataformas por dirección en importación y edición del detalle

**Files:**
- Modify: `src/model.ts` (quitar `platforms`; agregar `fuente?` a `Details`)
- Modify: `src/api.ts` (agregar `loadSettings`, `saveSettings`, `updateLabels`)
- Modify: `src/ImportDialog.tsx`
- Modify: `src/App.tsx` (cargar la configuración en `Ledger`; edición de etiquetas en `Detail`; insignia "Por revisar" en la tabla)
- Modify: `src/style.css` (insignia y formulario de etiquetas)
- Test: `tests/settings.test.mjs` (ya cubre `platformOptions`)

**Interfaces:**
- Consumes: `Settings`, `readSettings`, `platformOptions` y `REVIEW` de la Tarea 1.
- Produces:
  - `Details.fuente?: { origen: string; gmailMessageId: string; recibido: string }`
  - `loadSettings(): Promise<Settings>`: `account.getPrefs()` pasado por `readSettings`.
  - `saveSettings(patch: Partial<Settings>): Promise<Settings>`: lee las preferencias crudas, fusiona el `patch` (si `apiToken` es `null`, se elimina la clave) y escribe con `account.updatePrefs`. Nunca escribe solo el `patch`.
  - `updateLabels(entry: Entry, labels: { platform: string; category: string; general: boolean }): Promise<Entry>`: lee la fila, fusiona en el `payload` y actualiza, con el mismo patrón que `saveTaxes`.
  - `ImportDialog` recibe la prop nueva `platforms: Platforms`. La lista mostrada es `platforms[direction]`. Al cambiar de dirección, la plataforma pasa al primer elemento de la nueva lista. `Otra` mantiene su campo libre en cualquier lista.

- [ ] **Step 1: Implement** las funciones de `api.ts` y el cambio de `model.ts` con las firmas de arriba.
- [ ] **Step 2: Implement** el cambio de `ImportDialog`.
- [ ] **Step 3: Implement** en `App.tsx`:
  - `Ledger` carga `loadSettings()` al montar, guarda el estado `settings` (con `readSettings({})` mientras carga) y lo pasa a `ImportDialog`.
  - `Detail` muestra un botón "Editar clasificación" que abre un formulario en línea con:
    - plataforma: `platformOptions(settings.plataformas[entry.direction], d.platform)`;
    - clasificación: `categories` más `REVIEW` si es el valor actual;
    - en ventas, la casilla "Público en general".
  - Al guardar se llama a `updateLabels` y luego a `changed`.
  - En las filas de la tabla, una insignia "Por revisar" cuando `details.platform === REVIEW`.
- [ ] **Step 4: Run** `npm run build`. Expected: compila sin errores. Luego `npm test`: PASS.
- [ ] **Step 5: Verificación manual** con `npm run dev` y una cuenta de prueba, si hay credenciales disponibles. Si no, dejar constancia de que no se probó con sesión.
  - Al alternar compra/venta en Importar factura cambia la lista.
  - Una factura editada conserva su plataforma aunque ya no esté en la lista.
- [ ] **Step 6: Commit** `git commit -am "Usa plataformas por dirección y permite editar la clasificación"`

### Task 3: Vista Configuración

**Files:**
- Create: `src/Settings.tsx`
- Modify: `src/App.tsx` (botón de engrane en el bloque `.account` que abre la vista, con el mismo patrón que `AdminPanel`)
- Modify: `src/style.css`

**Interfaces:**
- Consumes: `loadSettings` y `saveSettings` (Tarea 2); `platformError`, `rfcError`, `normalizeRFC`, `createToken` y `defaultPlatforms` (Tarea 1).
- Produces: `export function SettingsPanel({ userId, settings, rows, saved, close }: { userId: string; settings: Settings; rows: Entry[]; saved: (s: Settings) => void; close: () => void })`

- [ ] **Step 1: Implement** `SettingsPanel` con cuatro secciones:
  1. **Plataformas de venta y de compra:** cada una es una lista con agregar, quitar y subir/bajar. Se guarda con un botón y se valida con `platformError`.
  2. **Datos fiscales:** RFC validado con `rfcError` y selector de régimen ("Sin especificar" / "RESICO persona física (626)").
  3. **Token para Muse:**
     - Si no hay RFC guardado, el botón "Generar token" está desactivado y aparece el texto "Captura tu RFC para generar el token".
     - Al generar se llama a `createToken(userId)` y se guarda `{ hash, creado: today() }`. El token se muestra una sola vez, con botón "Copiar" (`navigator.clipboard.writeText`) y el aviso "Guárdalo ahora; no se volverá a mostrar".
     - Si ya existe un token se muestran "Creado el <fecha>" y los botones "Revocar" (con `confirm`, guarda `apiToken: null`) y "Generar uno nuevo" (avisa que el anterior dejará de funcionar).
     - Último uso: la fecha `fuente.recibido` más reciente entre `rows` (mes cargado), o "Sin envíos este mes". Es la versión práctica del diseño, porque el `payload` no se puede consultar.
     - Datos de conexión para copiar: la URL `https://miconta.danaus.dev/api/v1/facturas` y el encabezado `Authorization: Bearer <token>`.
  4. Cada guardado llama a `saved(nuevaConfig)` para que `Ledger` actualice su estado.
- [ ] **Step 2: Run** `npm run build`. Expected: compila.
- [ ] **Step 3: Verificación manual**, igual que en la Tarea 2: generar, copiar y revocar el token; la plataforma agregada aparece en Importar factura.
- [ ] **Step 4: Commit** `git add src/Settings.tsx && git commit -am "Añade la vista de configuración con plataformas, RFC y token para Muse"`

### Task 4: Función `recibir-factura`: lectura de la petición y del token

**Files:**
- Create: `functions/recibir/go.mod` (copiar `functions/cfdi/go.mod` con el mismo módulo `openruntimes/handler`), `functions/recibir/go.sum`
- Create: `functions/recibir/request.go`
- Test: `functions/recibir/request_test.go`

**Interfaces:**
- Produces (paquete `handler`):
  - `func readToken(headers map[string]string) (userID, secret string, ok bool)`: las llaves de `headers` vienen en minúsculas. Lee `authorization` con el prefijo `Bearer ` (sin distinguir mayúsculas) o `x-api-key`. Exige el prefijo `mc_`, un `userID` no vacío y un secreto no vacío, separando por los dos primeros `_`.
  - `type upload struct { XML []byte; PDF []byte; PDFName, XMLName, UUID, Origen, GmailID string }`
  - `func readUpload(contentType string, body []byte) (upload, int, error)`:
    - acepta `multipart/form-data` (campos `xml`, `pdf`, `uuid`, `origen`, `gmail_message_id`) y `application/json` (`xml_base64`, `pdf_base64`, mismos nombres de texto);
    - devuelve `422` si falta el XML, el base64 es inválido o el PDF no empieza con `%PDF-`;
    - devuelve `413` si el XML supera 1048576 bytes o el PDF 10485760;
    - devuelve `415` para otro `Content-Type`;
    - el error trae el mensaje en español;
    - los nombres de archivo vienen del multipart; en JSON son `factura.xml` y `factura.pdf`.

- [ ] **Step 1: Write the failing tests** en `request_test.go`:
  - `TestReadToken`:
    - `{"authorization": "Bearer mc_u1_ab_cd"}` da `("u1", "ab_cd", true)`;
    - `{"x-api-key": "mc_u1_xyz"}` da `("u1", "xyz", true)`;
    - `{}`, `{"authorization": "Bearer otro"}` y `{"authorization": "Bearer mc__x"}` dan `ok == false`.
  - `TestReadUploadMultipart`: un multipart construido con `mime/multipart` que trae `xml`, `pdf` (`%PDF-1.4`) y `origen=gmail` llena los campos y devuelve status `0`.
  - `TestReadUploadJSON`: lo mismo con base64.
  - `TestReadUploadRejects`:
    - sin XML da `422`;
    - un XML de 1048577 bytes da `413`;
    - un PDF que empieza con `hola` da `422`;
    - `text/plain` da `415`.
- [ ] **Step 2: Run** `cd functions/recibir && go test ./...`. Expected: FAIL (no compila).
- [ ] **Step 3: Implement** `request.go`.
- [ ] **Step 4: Run** `go test ./... && go vet ./...`. Expected: PASS.
- [ ] **Step 5: Commit** `git add functions/recibir && git commit -m "Lee el token y los archivos de las peticiones de Muse"`

### Task 5: Función `recibir-factura`: manejo y guardado

**Files:**
- Create: `functions/recibir/main.go`
- Test: `functions/recibir/main_test.go`

**Interfaces:**
- Consumes: `readToken` y `readUpload` (Tarea 4).
- Produces:
  - `type client struct { endpoint, project, key string; http *http.Client }`
  - `func (c client) call(method, path, contentType string, body io.Reader, out any) int`: envía `X-Appwrite-Project` y `X-Appwrite-Key`, con el mismo patrón que `functions/usuarios/main.go`.
  - `func handle(c client, method string, headers, query map[string]string, body []byte) (int, any)`
  - `func Main(ctx openruntimes.Context) openruntimes.Response`: arma el cliente con `APPWRITE_FUNCTION_API_ENDPOINT`, `APPWRITE_FUNCTION_PROJECT_ID` y la clave dinámica `x-appwrite-key`; usa un timeout HTTP de 20 s.
  - Respuestas JSON:
    - `{"id","uuid","status":"created","total": <número>}` con `201`. `total` se genera con `json.Number(fiscal.Total)`.
    - `{"id","uuid","status":"duplicate"}` con `200`.
    - `{"id","uuid","status":"exists"}` con `200`, o `{"uuid","status":"not_found"}` con `404`, para el GET.
    - `{"error": "..."}` en los errores.

Flujo de `handle` (el orden importa):
1. `readToken`. Si falla, `401`.
2. `GET /users/{userId}/prefs`. Comparar `sha256hex(secret)` con `apiToken.hash` usando `subtle.ConstantTimeCompare`. Cualquier fallo responde `401` con el mismo mensaje: "Token inválido."
3. Si el método es `GET`: normalizar `query["uuid"]` a mayúsculas, calcular `rowId` y hacer `GET /tablesdb/miconta/tables/facturas/rows/{rowId}`. Responder `200 exists` o `404`.
4. Si el método no es `GET` ni `POST`: `405`.
5. `POST`:
   - `readUpload`.
   - Ejecutar `leer-cfdi` con `POST /functions/leer-cfdi/executions`, en JSON `{"body": <xml como texto>, "async": false, "method": "POST", "headers": {"content-type": "application/xml"}}`. Leer `responseStatusCode` y `responseBody`. Si `responseStatusCode == 422`, responder `422` con el error del lector. Cualquier otro fallo, `502`.
   - Si `upload.UUID` no está vacío y, en mayúsculas, difiere del UUID leído: `422`, "El UUID no coincide con el XML."
6. Dirección: comparar `prefs.rfc` (trim y mayúsculas) con el emisor y el receptor del XML. Igual al emisor es `venta`; igual al receptor es `compra`. Si no coincide ninguno, `422`, "Esta factura no está emitida ni recibida por tu RFC."
7. Calcular `rowId`. `GET` a esa fila: si existe (`200`), responder `200 duplicate`.
8. Duplicado de captura manual: listar las filas con `month` igual al de la fecha de emisión (paginado de 100 en 100 con cursor). De las que tengan `"read(\"user:<id>\")"` en `$permissions`, buscar una cuyo `payload` tenga `uuid` vacío y coincidan RFC emisor, RFC receptor (en mayúsculas), `total` (comparado como número decimal exacto con `big.Rat`) y `issued`. Si aparece, `200 duplicate` con su `$id`.
9. Subir el XML, y el PDF si viene, con `POST /storage/buckets/comprobantes/files` en multipart (`fileId=unique()`, `file`, `permissions[]` ×3).
10. Crear la fila con `POST /tablesdb/miconta/tables/facturas/rows`, que lleva `rowId`, `permissions` y `data` con `month`, `issued`, `direction`, `payment` y `payload`:
    - `payment` es `abierta` si es venta de tipo `I`; en cualquier otro caso, `na`.
    - `payload` es el JSON del `Fiscal` devuelto más: `platform` y `category` = `"Por revisar"`, `general` = (receptor == `XAXX010101000`), `attachments` (`[{id, name, type: "XML"|"PDF"}]`) y `fuente: {origen, gmailMessageId, recibido: <RFC3339 UTC>}`.
11. Si el paso 10 responde `409`, devolver `200 duplicate`. Con cualquier otro error, borrar los archivos subidos y responder `500`. Si sale bien, `201`.

- [ ] **Step 1: Write the failing tests** en `main_test.go`. Usar un `httptest.Server` falso que guarde las rutas recibidas, con el patrón de `functions/usuarios/main_test.go`. La factura de prueba tiene emisor `EMI010101AAA`, receptor `REC010101AAA` y UUID `AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA`. Las preferencias tienen `rfc: " emi010101aaa "` (para probar la normalización) y el hash de `"secreto_1"`.
  - `TestRejectsBadToken`: un secreto incorrecto da `401` y la única ruta llamada es `/users/u1/prefs`.
  - `TestCreatesSale`:
    - responde `201`, con `status == "created"` y `total` igual a `json.Number("1160.00")`;
    - la fila creada tiene `direction == "venta"`, `payment == "abierta"` y `rowId` igual a `sha256hex("u1|AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")[:36]`;
    - el `payload` tiene `platform == "Por revisar"` y `fuente.origen == "gmail"`;
    - los permisos son exactamente los tres de `user:u1`.
  - `TestPurchaseDirection`: con `rfc` igual al receptor, `direction == "compra"` y `payment == "na"`.
  - `TestUnknownRFC`: `422` y ningún archivo subido.
  - `TestUUIDMismatch`: campo `uuid` distinto da `422`.
  - `TestDuplicateByRowID`: el `GET` de la fila responde `200`, así que la respuesta es `200 duplicate` y no se sube ningún archivo.
  - `TestDuplicateManualPDF`: el listado devuelve una fila con permisos de `user:u1`, `uuid` vacío y los mismos RFC, total `"1160"` y fecha. Respuesta `200 duplicate` con el `$id` de esa fila. Otra fila igual pero con permisos de `user:otro` se ignora.
  - `TestCleansFilesOnRowFailure`: la creación de la fila responde `500`, así que se borran todos los archivos subidos y la respuesta es `500`.
  - `TestGetByUUID`: `GET` con `uuid` en minúsculas da `200 exists` si la fila existe y `404 not_found` si no.
- [ ] **Step 2: Run** `go test ./...`. Expected: FAIL.
- [ ] **Step 3: Implement** `main.go`.
- [ ] **Step 4: Run** `go test ./... && go vet ./... && gofmt -l .`. Expected: PASS y gofmt sin salida.
- [ ] **Step 5: Commit** `git add functions/recibir && git commit -m "Guarda las facturas que envía Muse con su token"`

### Task 6: Infraestructura, despliegue y verificación en vivo

**Files:**
- Modify: `infra/resources.json` (agregar `apiFunction` con los valores de las Global Constraints, `functionId: "recibir-factura"`, `name: "Recibir factura por API"`, `runtime: "go-1.26"`, `entrypoint: "main.go"`)
- Modify: `infra/setup.mjs`:
  - agregar `['recibir', resources.apiFunction]` al ciclo;
  - empaquetar todos los `*.go` que no sean `_test.go`, más `go.mod` y `go.sum`, en lugar de la lista fija.
- Modify: `vercel.json` (agregar `rewrites`: `{"source": "/api/v1/facturas", "destination": "https://<dominio-de-la-función>/"}`)
- Modify: `CLAUDE.md`, `README.md` (describir la función, el token y el endpoint)

- [ ] **Step 1:** crear la función `recibir-factura` en Appwrite con el MCP de Appwrite, con los ajustes de las Global Constraints. Desplegar el tar.gz de `functions/recibir` (todos los `.go` sin tests, `go.mod`, `go.sum`) con `functions_create_deployment`. Esperar `status: ready`.
- [ ] **Step 2:** crear un dominio para la función (buscar en el catálogo del MCP la regla de proxy o el dominio de función). Anotar el hostname y ponerlo en el rewrite de `vercel.json`.
- [ ] **Step 3: Verificar la llamada a `leer-cfdi` con clave de servidor.** Hacer una petición real con un token de prueba de la cuenta del usuario.
  - Si `leer-cfdi` rechaza la ejecución por permisos, agregarle a su `execute` lo mínimo necesario sin `any` y documentarlo en `resources.json`.
- [ ] **Step 4: Verificar el encabezado `Authorization`.** Comprobar con `curl` contra el dominio de la función si llega `Authorization: Bearer`.
  - Si Appwrite no lo entrega, verificar `X-Api-Key` y anotarlo en el README y en el mensaje para Muse.
- [ ] **Step 5: Verificar el tamaño.** Enviar un PDF de 9.5 MB.
  - Si Vercel o Appwrite lo rechazan, bajar el límite del PDF al máximo que sí pase, con una prueba en `request_test.go`, y responder `413` con un mensaje claro.
- [ ] **Step 6: Límite de frecuencia.** Agregar una regla WAF con rate limit de 60 peticiones por hora por IP para la función, si el plan lo permite. Si no, anotarlo como pendiente.
- [ ] **Step 7:** `git push` y esperar la vista previa de Vercel.
  - Ejecutar el `curl` del ejemplo de Muse contra `https://<preview>/api/v1/facturas` (con `web_fetch_vercel_url` si la vista previa está protegida, o en producción después del merge).
  - Comprobar `201`, luego `200 duplicate` al repetir y `GET ?uuid=` igual a `exists`.
  - Borrar la factura de prueba.
- [ ] **Step 8: Run** `npm test`, `npm run build` y `go test ./...` en las tres funciones. Expected: todo PASS.
- [ ] **Step 9: Commit** `git commit -am "Despliega la API de facturas para Muse"` y push.
