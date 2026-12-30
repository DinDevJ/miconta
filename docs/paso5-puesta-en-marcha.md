# Paso 5: puesta en marcha (movimientos, sobres y consejero)

Pasos que solo puede hacer el dueño, en este orden. **Los pasos 0 y 1 ya están hechos** (16 de diciembre de 2026: rama fusionada a `main`, tabla `movimientos` creada y `leer-cfdi` desplegada); falta del paso 2 en adelante. Para probar cada parte, sigue [paso5-guia-de-pruebas.md](paso5-guia-de-pruebas.md). Usa marcadores como `<TU_TOKEN>` y reemplázalos; nunca los pegues en el repositorio ni en el chat.

## 0. Aprobar y publicar la rama en producción

**Hecho el 16 de diciembre de 2026.** Se deja como referencia para la vuelta atrás.

Todo el Paso 5 vive en la rama `claude/fervent-babbage-gsamwy`. `https://miconta.danaus.dev` sirve la producción, que Vercel construye desde `main`: hasta fusionar la rama ahí no existen `/api/consejero/telegram`, `/api/mcp`, la reescritura de `/api/v1/movimientos` ni el cron. Si sigues los pasos 4, 5 y 7 antes, Telegram, Message487 y claude.ai reciben 404.

1. Revisa la rama (la vista previa de Vercel de cada push sirve para mirar la app; ver «Vista previa» al final).
2. Cuando la apruebes, pídele a Claude «publica la rama»: Claude la fusiona a `main` y la sube, y Vercel despliega producción. Claude no lo hace sin que se lo pidas.
3. Espera a que el despliegue de producción quede **Ready** en Vercel (Deployments).

Vuelta atrás: en Vercel, Deployments, abre el despliegue de producción anterior y usa **Instant Rollback**; después pídele a Claude que revierta la fusión en `main`.

Hasta que corras el paso 1, Finanzas muestra un error al cargar los avisos (la tabla `movimientos` aún no existe). Si quieres evitarlo, corre el paso 1 antes de publicar: no depende de la rama publicada.

## 1. Tabla `movimientos` y función de Appwrite

**Hecho el 16 de diciembre de 2026** (la tabla y el despliegue se hicieron desde la consola, sin llave de administración, así que no hay llave temporal que borrar).

Crea una llave de administración temporal en la consola de Appwrite (Overview › Integrations › API keys) con los scopes que usa `infra/setup.mjs`: `databases.read`, `databases.write`, `tables.read`, `tables.write`, `columns.read`, `columns.write`, `indexes.read`, `indexes.write`, `buckets.read`, `buckets.write`, `functions.read` y `functions.write` (los despliegues de funciones van con `functions.write`). Bórrala al terminar.

```sh
APPWRITE_ENDPOINT=https://sfo.cloud.appwrite.io/v1 \
APPWRITE_PROJECT_ID=<TU_PROYECTO> \
APPWRITE_API_KEY=<TU_LLAVE_DE_ADMIN> \
node infra/setup.mjs
```

Crea la tabla `movimientos` desde `infra/resources.json` y vuelve a desplegar `leer-cfdi` (con la ruta `/api/v1/movimientos`) y `gestionar-usuarios`. Necesitas `tar`. La tabla `movimientos` da permiso de crear a los usuarios con sesión (`create("users")`), igual que `facturas` y `acuses`, para anotar gastos a mano con «Agregar gasto» en Finanzas; la función crea los avisos con su llave. La seguridad por fila deja cada fila solo a su dueño (lectura, cambio y borrado), y la app y el consejero además descartan cualquier fila que no tenga el permiso de borrar del dueño. Si ya habías creado la tabla sin ese permiso, `setup.mjs` se detiene en `movimientos`; antes de correrlo, en la consola (Databases, `miconta`, `movimientos`, Settings, Permissions) agrega el rol «All users» (`users`) con **Create**, sin Read, Update ni Delete, y vuelve a correrlo. Mientras falte, «Agregar gasto» dice «No pude guardar. Cierra sesión y vuelve a entrar; si sigue igual, falta dar permiso de crear en la tabla movimientos (ver la guía del paso 5).».

## 2. Llave de Appwrite para el consejero

En la consola de Appwrite, Overview › Integrations › API keys, crea otra llave (sin vencimiento) con exactamente los scopes `users.read` y `users.write`:

- `users.read`: leer tus preferencias (tokens, Finanzas, reglas).
- `users.write`: guardar el historial de Telegram en tus preferencias y crear un JWT de corta duración de tu usuario (`POST /users/{id}/jwts`).

La llave no lee filas: el consejero lee tus facturas, acuses y avisos con ese JWT, como tú, así que la seguridad por fila deja fuera los de otros usuarios. Guarda el secreto: lo usarás en el paso 3. Tu id de usuario (`<TU_USER_ID>`) está en Auth › Users.

## 3. Variables de entorno en Vercel

En Vercel, Settings › Environment Variables (entorno Production). Son exactamente las que leen las funciones de `api-src/`:

| Variable | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | una llave nueva de Anthropic, solo para Vercel (`<TU_LLAVE_DE_ANTHROPIC>`); nunca la temporal que pegaste en el chat (paso 8) |
| `APPWRITE_ENDPOINT` | `https://sfo.cloud.appwrite.io/v1` |
| `APPWRITE_PROJECT_ID` | `<TU_PROYECTO>` |
| `APPWRITE_API_KEY` | la llave del paso 2 |
| `MICONTA_USER_ID` | `<TU_USER_ID>` |
| `CRON_SECRET` | una cadena aleatoria, por ejemplo `openssl rand -hex 24`; Vercel la manda como `Authorization: Bearer` al cron |
| `TELEGRAM_WEBHOOK_SECRET` | otra cadena aleatoria (`openssl rand -hex 24`) |
| `TELEGRAM_BOT_TOKEN` | se agrega en el paso 4, cuando BotFather te lo da |
| `TELEGRAM_CHAT_ID` | se agrega en el paso 4, cuando lo lees con `getUpdates` |
| `VAPID_PUBLIC_KEY` | la llave pública VAPID de las notificaciones del celular |
| `VAPID_PRIVATE_KEY` | la llave privada VAPID, del mismo par que la pública |
| `VAPID_SUBJECT` | un `mailto:` que eliges tú, por ejemplo `mailto:<TU_CORREO>` |
| `PUSH_HOOK_SECRET` | otra cadena aleatoria (`openssl rand -hex 24`); el mismo valor va en `MICONTA_PUSH_SECRET` de la función de Appwrite |

Después vuelve a desplegar (Deployments › el de producción › ⋯ › Redeploy) para que las funciones lean las variables. Mientras falte alguna, sus rutas responden 401 o 500 `Falta configurar …`. Si prefieres desplegar una sola vez, haz antes los pasos 4.1 a 4.3 y agrega las 13 variables juntas. Las cuatro de las notificaciones (`VAPID_*` y `PUSH_HOOK_SECRET`) se explican en [la guía de la app y las notificaciones](paso6-app-y-notificaciones.md).

## 4. Bot de Telegram

1. En Telegram habla con `@BotFather`, manda `/newbot` y guarda el token (`<TU_BOT_TOKEN>`).
2. Escríbele cualquier mensaje a tu bot.
3. Lee tu chat id (todavía sin webhook):

   ```sh
   curl -sS "https://api.telegram.org/bot<TU_BOT_TOKEN>/getUpdates"
   ```

   El número en `message.chat.id` es `<TU_CHAT_ID>`. El bot solo contesta a ese chat.

4. En Vercel agrega `TELEGRAM_BOT_TOKEN` = `<TU_BOT_TOKEN>` y `TELEGRAM_CHAT_ID` = `<TU_CHAT_ID>` (y `TELEGRAM_WEBHOOK_SECRET` si no lo pusiste en el paso 3) y vuelve a desplegar producción.
5. Registra el webhook con el secreto del paso 3:

   ```sh
   curl -sS "https://api.telegram.org/bot<TU_BOT_TOKEN>/setWebhook" \
     --data-urlencode "url=https://miconta.danaus.dev/api/consejero/telegram" \
     --data-urlencode "secret_token=<TU_WEBHOOK_SECRET>"
   ```

   Debe responder `{"ok":true,...}`.

6. Verifica con `https://api.telegram.org/bot<TU_BOT_TOKEN>/getWebhookInfo`: `url` debe ser la de arriba y `last_error_message` no debe aparecer. Mándale `/resumen` al bot.

Si `getUpdates` responde 409 (`Conflict: can't use getUpdates method while webhook is active`), ya hay un webhook: corre `https://api.telegram.org/bot<TU_BOT_TOKEN>/deleteWebhook`, repite 4.3 y después vuelve a registrar el webhook con `setWebhook` (4.5). Sin ese último paso el bot deja de recibir mensajes y nadie te avisa.

Vuelta atrás: `deleteWebhook` apaga las respuestas del bot (el cron sigue mandando sus avisos, que no usan el webhook). Para volver a encenderlo, corre otra vez `setWebhook` (4.5) y revisa `getWebhookInfo` (4.6).

## 5. Avisos del celular (Message487 por ADB)

1. En miconta, Configuración › Avisos del celular, genera el token de avisos (se muestra una sola vez): `<TU_TOKEN_DE_AVISOS>`.
2. Descarga el APK de Message487 desde F-Droid (v1.2.1 o posterior). Con el celular Android en modo depuración USB:

   ```sh
   adb install Message487.apk
   ```

   Se instala por ADB para que Android no le ponga «ajustes restringidos» y deje darle acceso a notificaciones. Esto se dedujo del código de Android; no está probado en un teléfono.

3. Dale a Message487 **Acceso a notificaciones** (Ajustes › Apps › Acceso especial › Acceso a notificaciones; la ruta cambia por marca) y quítale la optimización de batería (Ajustes › Apps › Message487 › Batería › Sin restricciones). Sin esto no envía nada.
4. En la app, como dice Configuración («Pega la URL y el token»):
   - URL: `https://miconta.danaus.dev/api/v1/movimientos`.
   - Token: pega solo `<TU_TOKEN_DE_AVISOS>` (empieza con `mc_`), sin `Bearer`: Message487 lo manda como `Authorization: Bearer <token>`. Si escribes también `Bearer`, miconta responde 401.
   - Filtro (ventana) de duplicados en **0**: miconta ya ignora los reintentos por `event_id`; con el filtro activo se pierden dos compras idénticas.
   - Apps: Nu (`com.nu.production`), BBVA México (`com.bancomer.mbanking`; no `com.bbva.bbvacontigo`, que es la de España) y Mercado Pago (`com.mercadopago.wallet`).

Límite del firewall: la regla `limite-api-facturas` del firewall de Appwrite («Límite API (facturas y movimientos)») limita a 300 peticiones por hora por IP todo lo que empieza con `/api/v1/` en la función, así que la comparten `/api/v1/facturas` (Muse) y `/api/v1/movimientos` (Message487). Vercel reenvía ambas al mismo dominio de la función; si Appwrite ve la IP de Vercel, el límite es uno solo para todo. El plan Free de Appwrite permite solo 2 reglas (la otra bloquea el registro público), por eso no hay una regla por ruta. La lectura de XML desde el navegador no pasa por esa ruta y no cuenta. Si una hora se pasa del límite, responde 429: Message487 reintenta con el mismo `event_id` (no se duplica, solo llega tarde) y Muse puede no reintentar.

## 6. Qué esperar al probar

- **Prueba de Message487** (`message_type` `test`): solo comprueba la URL y el token. Debe responder 200 `{"status":"accepted","event_id":"…"}`; un 401 es token mal pegado. miconta no guarda nada: no aparece en Movimientos ni cambia «Último aviso» en Configuración.
- **Un aviso real** (por ejemplo, una compra con tu tarjeta Nu) aparece en Finanzas › Movimientos con su tipo: Gasto, Ingreso, Traspaso o Impuestos. Solo queda como **Por revisar** si miconta no reconoce el texto (un formato nuevo, un monto raro o un aviso que Android ocultó); corrígelo ahí o crea una regla.
- **Telegram:** `/resumen`, `/tarjetas`, `/revisar` o una pregunta libre contestan solo en tu chat.

Pagos de tarjeta: "Recibimos tu pago" de Nu y el cargo a tu cuenta BBVA cuentan como traspaso (no como gasto) y se restan de lo que falta pagar de esa tarjeta y de su deuda. Si llega solo "Recibimos tu pago", el pago sale de tu única cuenta de ese banco; si tienes varias, solo baja la deuda. Si llegan los dos avisos (mismo monto, a 2 días o menos), cuentan una sola vez. Si pagas la tarjeta BBVA directo desde Nu, el envío de Nu queda como gasto porque BBVA no manda un aviso que miconta reconozca: corrígelo a traspaso en Movimientos o crea una regla con el nombre del destinatario (por ejemplo, el texto que aparece después de "Enviaste $… a") y tipo traspaso.

Sobres (limitación de esta versión): cada sobre muestra lo que debió ir según tu reparto, pero no compara contra lo que de verdad se movió. Todos los traspasos salen como «Sin identificar», porque miconta aún no sabe a qué cuenta o apartado llegó cada uno. Revisa a mano si mandaste lo que tocaba a cada apartado.

## 7. Conector en claude.ai

1. En miconta, Configuración › Consejero (Claude), genera el token del conector: `<TU_TOKEN_MCP>`.
2. En claude.ai, Settings › Connectors › Add custom connector: URL `https://miconta.danaus.dev/api/mcp` y autenticación por encabezado estático `Authorization: Bearer <TU_TOKEN_MCP>`. Son 5 herramientas de solo lectura: `panorama`, `movimientos`, `facturas`, `comparar` y `metas` (tus metas con su avance, como en la vista Metas). Para conectar tu propio asistente por la API de Claude, ver [mcp-asistente-propio.md](mcp-asistente-propio.md).

El conector solo acepta el token en ese encabezado (no en la URL). Que claude.ai lo mande así sale de su documentación; no está verificado con miconta. Si el conector responde 401 o no te deja poner el encabezado, el conector no funcionará: usa el consejero por Telegram y avísale a Claude para buscar otra vía.

## 8. Al terminar: revocar la llave temporal y plan de Vercel

- Revoca la llave temporal de Anthropic que pegaste en el chat para las pruebas: en `https://console.anthropic.com`, Settings › API keys, búscala y elige **Delete** (o **Disable**). Esa llave quedó en la conversación; la de `ANTHROPIC_API_KEY` en Vercel debe ser otra, creada solo para Vercel.
- Si creaste una llave de administración para el paso 1, bórrala (en la puesta en marcha del 16 de diciembre no se creó ninguna).
- Vercel Hobby es "no comercial". Un libro contable personal suele caber, pero si miconta se usa para un negocio, revisa los términos y considera Pro.

## Notas

### Cron diario

`vercel.json` declara el cron `0 14 * * *` (14:00 UTC, 8:00 en México) hacia `/api/consejero/diario`. Se activa solo en producción y usa `CRON_SECRET`.

### Cómo se publican las funciones de Vercel

Las funciones del consejero viven en `api-src/` (`mcp.ts`, `consejero/telegram.ts`, `consejero/diario.ts`) e importan `server/` y `src/` con extensión `.ts`. Vercel no resolvía esos imports en la vista previa (`Application exited with code 1`), así que `scripts/empaquetar-api.mjs` (esbuild) genera un archivo ESM por función en `api/**/*.js`. Esos `.js` **se versionan**, porque Vercel detecta las funciones antes de ejecutar el build. `npm run build` los regenera: si cambias algo en `api-src/`, `server/` o `src/` usado por el consejero, corre `npm run build` y sube también `api/`. No edites `api/` a mano.

### Vista previa (cómo se verificó)

Cada push a `claude/fervent-babbage-gsamwy` crea una vista previa sin variables. Esperado: `GET /api/mcp` y `GET /api/consejero/diario` responden 401 o 500 `Falta configurar …`; `POST /api/consejero/telegram` igual. Un 500 `FUNCTION_INVOCATION_FAILED` indica que la función no carga (ver «Cómo se publican las funciones de Vercel»).
