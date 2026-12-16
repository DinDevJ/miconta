# Paso 5: puesta en marcha (movimientos, sobres y consejero)

Pasos que solo puede hacer el dueño. Nada de esto se ha desplegado ni configurado en producción. Usa marcadores como `<TU_TOKEN>` y reemplázalos; nunca los pegues en el repositorio ni en el chat.

## 0. Cómo se publican las funciones de Vercel

Las funciones del consejero viven en `api-src/` (`mcp.ts`, `consejero/telegram.ts`, `consejero/diario.ts`) e importan `server/` y `src/` con extensión `.ts`. Vercel no resolvía esos imports en la vista previa (`Application exited with code 1`), así que `scripts/empaquetar-api.mjs` (esbuild) genera un archivo ESM por función en `api/**/*.js`. Esos `.js` **se versionan**, porque Vercel detecta las funciones antes de ejecutar el build. `npm run build` los regenera: si cambias algo en `api-src/`, `server/` o `src/` usado por el consejero, corre `npm run build` y sube también `api/`. No edites `api/` a mano.

## 1. Tabla `movimientos` y función de Appwrite

```sh
APPWRITE_ENDPOINT=https://sfo.cloud.appwrite.io/v1 \
APPWRITE_PROJECT_ID=<TU_PROYECTO> \
APPWRITE_API_KEY=<TU_LLAVE_DE_ADMIN> \
node infra/setup.mjs
```

Crea la tabla `movimientos` desde `infra/resources.json` y vuelve a desplegar `leer-cfdi` con la ruta `/api/v1/movimientos`. Necesitas `tar`. La tabla `movimientos` no da permiso de crear a nadie (`"permissions": []`): solo la función crea sus filas, con su llave, y cada fila es del dueño. Si ya la habías creado con `create("users")`, `setup.mjs` se detiene; quita ese permiso en la consola (Databases, `miconta`, `movimientos`, Settings, Permissions) y vuelve a correrlo.

## 2. Llave de Appwrite para el consejero

En la consola de Appwrite, Overview, API keys, crea una llave con los scopes `users.read` y `users.write`. La llave no lee filas: con `users.write` crea un JWT de corta duración de tu usuario y el consejero lee tus facturas, acuses y avisos como tú, así que la seguridad por fila deja fuera los de otros usuarios. Guarda el secreto: lo usarás en el paso 3. Tu id de usuario (`<TU_USER_ID>`) está en Auth, Users.

## 3. Variables de entorno en Vercel

En Vercel, Settings, Environment Variables (al menos Production):

| Variable | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | `<TU_LLAVE_DE_ANTHROPIC>` |
| `APPWRITE_ENDPOINT` | `https://sfo.cloud.appwrite.io/v1` |
| `APPWRITE_PROJECT_ID` | `<TU_PROYECTO>` |
| `APPWRITE_API_KEY` | la llave del paso 2 |
| `MICONTA_USER_ID` | `<TU_USER_ID>` |
| `TELEGRAM_BOT_TOKEN` | el token de BotFather (paso 4) |
| `TELEGRAM_WEBHOOK_SECRET` | una cadena aleatoria, por ejemplo `openssl rand -hex 24` |
| `TELEGRAM_CHAT_ID` | tu chat id (paso 5) |
| `CRON_SECRET` | otra cadena aleatoria; Vercel la manda como `Authorization: Bearer` al cron |

Vuelve a desplegar para que las funciones lean las variables. Sin ellas responden 401 o 500 `Falta configurar …`.

## 4. Bot de Telegram

1. En Telegram habla con `@BotFather`, `/newbot`, y guarda el token (`<TU_BOT_TOKEN>`).
2. Registra el webhook con el secreto del paso 3:

```sh
curl -sS "https://api.telegram.org/bot<TU_BOT_TOKEN>/setWebhook" \
  --data-urlencode "url=https://miconta.danaus.dev/api/consejero/telegram" \
  --data-urlencode "secret_token=<TU_WEBHOOK_SECRET>"
```

Debe responder `{"ok":true,...}`. Verifica con `.../getWebhookInfo`.

## 5. Tu chat id

Escríbele cualquier mensaje a tu bot y abre:

```sh
curl -sS "https://api.telegram.org/bot<TU_BOT_TOKEN>/getUpdates"
```

El número en `message.chat.id` es `<TU_CHAT_ID>`. Hazlo antes de registrar el webhook (con webhook activo `getUpdates` no responde; usa `deleteWebhook` si hace falta). El bot solo contesta a ese chat.

## 6. Avisos del celular (Message487 por ADB)

1. En miconta, Configuración, genera el token de avisos (se muestra una sola vez): `<TU_TOKEN_DE_AVISOS>`.
2. Con el celular Android en modo depuración USB:

```sh
adb install Message487.apk
```

3. En la app: filtro de duplicados en **0** (miconta ya ignora los reintentos por `event_id`), elige las apps de tu banco y billeteras, URL `https://miconta.danaus.dev/api/v1/movimientos`, método POST JSON y encabezado `Authorization: Bearer <TU_TOKEN_DE_AVISOS>`.
4. Manda un aviso de prueba y revisa Finanzas, Movimientos: debe aparecer "Por revisar".

Pagos de tarjeta: "Recibimos tu pago" de Nu y el cargo a tu cuenta BBVA cuentan como traspaso (no como gasto) y se restan de lo que falta pagar de esa tarjeta. Si pagas la tarjeta BBVA directo desde Nu, el envío de Nu queda como gasto porque BBVA no manda un aviso que miconta reconozca: corrígelo a traspaso en Movimientos o crea una regla con el nombre del destinatario (por ejemplo, el texto que aparece después de "Enviaste $… a") y tipo traspaso.

## 7. Conector en claude.ai

1. En miconta, Configuración, genera el token del conector: `<TU_TOKEN_MCP>`.
2. En claude.ai, Settings, Connectors, Add custom connector: URL `https://miconta.danaus.dev/api/mcp`, con `Authorization: Bearer <TU_TOKEN_MCP>` si el cliente permite encabezados. Son 4 herramientas de solo lectura.

## 8. Cron diario

`vercel.json` ya declara el cron `0 14 * * *` (14:00 UTC) hacia `/api/consejero/diario`. Se activa solo en producción y usa `CRON_SECRET`.

## 9. Nota sobre Vercel Hobby

El plan Hobby es "no comercial". Un libro contable personal suele caber, pero si miconta se usa para un negocio, revisa los términos y considera Pro.

## Vista previa (cómo se verificó)

Cada push a `claude/fervent-babbage-gsamwy` crea una vista previa sin variables. Esperado: `GET /api/mcp` y `GET /api/consejero/diario` responden 401 o 500 `Falta configurar …`; `POST /api/consejero/telegram` igual. Un 500 `FUNCTION_INVOCATION_FAILED` indica que la función no carga (ver paso 0).
