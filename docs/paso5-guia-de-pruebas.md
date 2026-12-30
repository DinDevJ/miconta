# Paso 5: guía para probarlo todo

Ya está en producción: la app, la tabla `movimientos` y la ruta de avisos `/api/v1/movimientos`. El firewall de Appwrite limita a **300 peticiones por hora** todo lo que empieza con `/api/v1/`; lo comparten Muse y los avisos del celular.

Haz las etapas en orden; cada una se prueba sola. La **Etapa 1 no necesita nada de Vercel**: solo el celular y miconta. Los comandos detallados de la Etapa 3 están en [paso5-puesta-en-marcha.md](paso5-puesta-en-marcha.md).

> **Regla de oro:** nunca pegues tokens, llaves ni secretos en el chat ni en capturas. Si una captura los muestra, tápalos antes de mandarla.

---

## Etapa 1: avisos del celular (Message487)

### 1.1 Generar el token en miconta

Hazlo desde el celular, para copiar y pegar directo en Message487. El token se muestra **una sola vez**.

1. Abre miconta en el celular y entra a **«Ajustes»** (barra de abajo). En la computadora es **«Configuración»**, al pie de la barra lateral.
2. Sección **«Avisos del celular»** › **«Generar token»**. Aparece «Guárdalo ahora; no se volverá a mostrar».
3. **«Copiar»** (cambia a «Copiado»). En **«Datos de conexión»**, **«Copiar URL»** da `https://miconta.danaus.dev/api/v1/movimientos`.

- Si lo pierdes: **«Generar uno nuevo»** (pide confirmar; el anterior deja de funcionar).
- **«Revocar»** lo borra: el celular deja de poder enviar avisos.
- Este token no pide RFC.

### 1.2 Instalar Message487 y darle permisos

La app no tiene español: con tu celular en español se ve en inglés, por eso las etiquetas van en inglés.

1. Instala el APK (`life.andre.message487_10.apk`, versión 1.2.1 de F-Droid).
   - **Recomendado (como dice miconta): por ADB**, con el celular en depuración USB: `adb install life.andre.message487_10.apk`. Así Android no le pone «ajustes restringidos».
   - **Si lo instalas tocando el archivo** y Android no te deja darle acceso a notificaciones: Ajustes › Apps › Message487 › menú ⋮ › «Permitir ajustes restringidos», y vuelve a intentar. *(No confirmado en tu celular; el nombre del menú cambia por marca.)*
2. Pestaña **«Sources»**:
   1. Enciende **«Notifications»**. Se abre la pantalla de Android de acceso a notificaciones: activa **Message487**.
      - Si sale «Permission needed» en rojo, usa **«Notification access settings»**. Si aparece **«Reconnect listener»**, tócalo.
   2. En **«Applications · N»**, con **«Search applications»**, marca la casilla de:
      - Nu (`com.nu.production`)
      - BBVA México (`com.bancomer.mbanking`)
      - Mercado Pago (`com.mercadopago.wallet`)
   3. Deja encendido **«Skip duplicate notifications»** y pon **«Time window (± seconds)»** en **0** (ese campo solo se edita con un interruptor de duplicados encendido).
   4. En el panel de imágenes deja **apagados «Forward avatars» y «Forward app icons»** (así vienen). Un aviso con imagen puede pasar de 64 KB y miconta lo rechaza (413, no se reintenta).
   5. **«Incoming SMS»** puede quedarse apagado.
3. Batería: en Ajustes de Android › Apps › Message487 › Batería, elige **«Sin restricciones»**. La app no lo pide sola; en «Overview» › «Why was a message not forwarded?» › «Background delivery» solo te avisa si Android la limita.

### 1.3 Conectar Message487 con miconta

**Hazlo antes de esperar avisos reales:** Message487 descarta las notificaciones mientras no haya una conexión guardada.

Pestaña **«Connection»**, panel **«Recipient»**:

1. **«Webhook URL»**: `https://miconta.danaus.dev/api/v1/movimientos`, **exacta** (https, sin barra al final, sin espacios). La app no sigue redirecciones.
2. **«Webhook token»**: el token **sin** la palabra `Bearer`. Si la incluyes, la app no guarda y dice «Enter a token without spaces or the Bearer prefix.».
3. Deja **encendido «n8n confirmation»** (viene así).
4. **«Device code»** puede quedarse como viene.
5. **«Save connection»**.

### 1.4 Prueba 0: el botón de prueba (sin dinero)

1. En **«Overview»** toca **«Send text test»** (o «Connection» › **«Save and send test event»** con las opciones de imagen apagadas).
2. Ve a **«Journal»**: la entrada debe decir **«Accepted by webhook»**.

| Lo que ves en «Journal» | Qué significa |
|---|---|
| «Accepted by webhook» | Todo bien: la conexión y la ruta funcionan. |
| «Needs attention» con HTTP 401 o 403 | El token no coincide (mal copiado, revocado o ya generaste otro). Pega el token vigente y manda **una prueba nueva**: las entradas viejas guardan el token anterior y «Retry now» seguirá fallando. |
| «Needs attention» con HTTP 404 o 3xx | La URL no es exactamente la de arriba. |
| «Waiting for automatic retry» | Sin red, tiempo agotado, error del servidor o firewall (429). La app reintenta sola; espera o usa «Retry now». |

**La prueba no se guarda en miconta**: no aparece en Movimientos ni cambia «Último aviso». Es normal.

### 1.5 Dónde se ven los avisos en miconta

- **Finanzas**, sección **«Movimientos»** (al final de la página; se ve aunque no tengas cuentas).
  - Arranca en el mes en curso, con «Mes anterior» y «Mes siguiente».
  - Filtros: «Todos», «Por revisar», «Gastos», «Ingresos», «Traspasos». **Impuestos** e **Ignorado** solo salen en «Todos».
  - Cada fila: fecha, comercio (o el texto del aviso), «Banco · terminación», chip de tipo, categoría y monto.
- **Configuración › «Avisos del celular»**: al final, **«Último aviso de Nu: 17 de diciembre de 2026»** (uno por banco).
  - Solo mira el mes en curso y el anterior, y **se calcula al abrir Configuración**: sal y vuelve a entrar para verlo cambiar.
  - Sin avisos: «Aún no llegan avisos del celular.»

### 1.6 Pruebas con dinero real (montos chicos)

Una prueba a la vez: espera el aviso del banco y revisa miconta antes de seguir.

| Hecho | Prueba | Qué debes ver en Finanzas › Movimientos | Si no sale bien |
|---|---|---|---|
| [ ] | **A.** Compra de $10–20 con la **tarjeta Nu** (p. ej. en un OXXO) | **Gasto** por el monto, con el comercio y una categoría (sin categoría cuenta como «Otros»); «Nu · 1234» si el aviso trae terminación. «Último aviso de Nu» con la fecha de hoy. | **Por revisar** = el texto real de Nu no coincide: abre la fila y mándame el «Texto del aviso». Si no aparece nada, mira el «Journal» de Message487. |
| [ ] | **B.** Transferencia de un monto raro (p. ej. $1.37) de tu **cuenta Nu** a tu **cuenta BBVA** | Las dos filas como **Traspaso**: el «Enviaste…» de Nu y el abono de BBVA. | Si BBVA no avisa o su texto es distinto, el envío de Nu queda **Gasto** y el de BBVA **Por revisar** o **Ignorado**: mándame el texto de BBVA. *(No confirmado que BBVA avise así.)* |
| [ ] | **C.** Que alguien te **transfiera** $10 a la cuenta Nu | **Ingreso** de $10. | Si en los 2 días anteriores o siguientes **enviaste una transferencia** (no una compra) por exactamente el mismo monto desde otro banco, se empareja como Traspaso. Es esperado. |
| [ ] | **D.** Compra chica con la **tarjeta BBVA** | **Gasto**. Ese aviso no trae terminación. | **Por revisar**: mándame el texto. |
| [ ] | **E.** **Mercado Pago**: recibe o paga algo chico | Recibir («Recibiste $…» o «Te enviaron $…») → **Ingreso**. «Pagaste $X a …» → **Gasto**. | Estos lectores **no están confirmados con avisos reales**; otro texto con «$» sale **Por revisar**. Es la prueba más útil para mí: mándame el texto. |
| [ ] | **F.** (Opcional, si ya vas a pagar) Pagar la **tarjeta Nu** | «Recibimos tu pago…» → **Traspaso**, no Gasto. | Si pagas la tarjeta BBVA desde Nu, el «Enviaste» de Nu queda **Gasto**: corrígelo a Traspaso. |
| [ ] | **G.** Una notificación de publicidad del banco (sin «$») | **Ignorado** (solo con el filtro «Todos»). | — |

Reglas del emparejamiento (prueba B): monto exacto, bancos distintos, 2 días o menos, y los dos avisos en el **mismo mes** (un envío del 31 y un abono del 1 no se emparejan).

**Si una prueba no aparece en miconta, revisa en este orden:**
1. Message487 › **«Journal»**: toca la entrada para ver estado, «HTTP <código>» y «Retry now». Sin entrada: falta el permiso o la app del banco no está marcada en «Sources».
2. El mes: la fecha se guarda en hora del centro de México (UTC−6). Cerca del cambio de mes, revisa el mes anterior o el siguiente.
3. El filtro: cámbialo a «Todos».

### 1.7 Corregir un movimiento

1. Toca la fila: se abre **«Movimiento»** con «Texto del aviso», «App» y «Hora».
2. Cambia **«Tipo»** o **«Categoría»**; **«Nota (opcional)»** si quieres. **«Guardar»**.
3. Para deshacer, vuelve a abrir la fila y toca **«Quitar corrección»** (no borra una regla).

**Cuidado con la casilla «Aplicar a todos los que digan «…»»:** crea una regla.
- Busca ese texto en todo el aviso (título y texto, de cualquier banco), así que puede atrapar más de lo que esperas.
- También cambia avisos que ya llegaron (salvo los que corregiste a mano). Si otra regla anterior coincide, gana la anterior.
- **No hay pantalla para ver ni borrar reglas.** Úsala solo cuando estés seguro.
- Está deshabilitada si el aviso no trae comercio.

### 1.8 (Opcional) Pago al SAT → «Impuestos»

Hoy, 17 de diciembre, vence el pago de noviembre. Si lo pagas desde Nu o BBVA:

1. En miconta, en el acuse de noviembre, registra el pago con su fecha y folio (como siempre).
2. Si el cargo del banco es **exactamente** el monto del acuse y cae a 3 días o menos de la fecha de pago, en Movimientos sale como **Impuestos**.

Esto necesita la corrección «acuses de meses anteriores» (ver el final). Si aún no está publicada, el cargo queda como **Gasto**: cámbialo a mano a «Impuestos».

---

## Etapa 2: Finanzas (cuentas, tarjetas y sobres)

Sin al menos una cuenta, Finanzas solo muestra «Agrega tu primera cuenta» y Movimientos: Sobres, Tarjetas, Apartado y Gastos por categoría aparecen después del 2.1.

### 2.1 Cuentas y tarjetas

Finanzas › **«Agregar cuenta»**.

**Tarjetas (una para Nu y otra para BBVA):**
1. **«Nombre»**: p. ej. «Nu crédito».
2. **«Institución (opcional)»**: escribe **Nu** o **BBVA**. Aunque dice opcional, **sin el banco la tarjeta nunca suma avisos**.
3. **«Tipo»** = **«Tarjeta de crédito»**.
4. **«Terminación»**: los **mismos 4 dígitos** que trae el aviso. Si capturas terminación y el aviso no trae, o al revés, no cuenta. Sin terminación en el aviso (BBVA crédito y a veces Nu), solo cuenta si es la única tarjeta de ese banco.
5. **«Día de corte»** y **«Día límite de pago»** (1–31; el día límite es el primero después del corte: el mismo mes si es mayor que el día de corte; si no, el mes siguiente). Si la tarjeta es nueva, **«Primer corte»** es el mes de su primer estado de cuenta: antes de ese corte miconta no te pide pagar.

**Cuentas y cajitas** (cuenta Nu, cuenta BBVA, Mercado Pago, cajitas):
- En la cajita donde guardas para el SAT, marca **«Apartado para impuestos»**.
- En la cuenta donde cae el dinero del negocio, marca **«Es mi cuenta de operación»** (solo una).
- Luego **«Actualizar saldos»** y escribe el saldo de cada app. **Sin saldo, el apartado cuenta como $0** y verás «Te faltan $X».

### 2.2 Reparto de sobres

1. En **«Sobres · <mes>»**, toca **«Configura tu reparto»** (aparece cuando terminan de cargar los avisos y el próximo pago; si hay error, solo verás el mensaje).
2. Un porcentaje entero por cuenta o apartado (p. ej. 15, 25 y 60); deja vacías las demás. **Debe sumar 100**.
3. **«Guardar reparto»**.

### 2.3 Datos fiscales para comparar impuestos

Configuración › **«Datos fiscales»**: captura tu **RFC** si falta, **«Régimen»** = **«RESICO persona física (626)»**, revisa **«Fecha de inicio de actividades»** y toca **«Guardar datos fiscales»** (debe decir «Datos fiscales guardados.»). Sin el botón no se guarda.

### 2.4 Qué revisar

- [ ] **Tarjetas**: «Pagar ~$X antes del <fecha>» y «Estimado según N avisos».
  - Una compra de hoy puede **no sumar todavía**: entra cuando su periodo es el más antiguo cuya fecha límite no ha pasado. Ejemplo: corte 5 y límite 28; una compra del 17 de diciembre suma hasta después del 28 de enero. Mientras, se ve en Movimientos y en Gastos por categoría.
- [ ] **Inicio**: «Tarjetas por pagar» (solo si alguna tarjeta tiene corte y límite).
- [ ] **Apartado para impuestos**: «Próximo pago al SAT · <mes>: $X» y «Te alcanza» o «Te faltan $X».
  - Si ya registraste el pago de ese mes, sale «Pagado el <fecha>» en vez de la comparación.
  - Sin acuse y sin régimen 626 o sin ISR calculado, sale una explicación y el monto «—».
  - Hoy el próximo pago es noviembre; desde el 18 pasa a diciembre.
- [ ] **Sobres**: «Entró» (ingresos de los **avisos** del mes, no de facturas; aquí debe verse la prueba C), «Impuestos», «A repartir», «Debió ir $X» por cuenta y «Sin identificar» con los traspasos. Todavía no compara contra lo que moviste de verdad.
- [ ] **Liquidez**: «Falta dinero», «En ceros» o «Sobra dinero». Necesita cuenta de operación y reparto.
- [ ] **Gastos por categoría**: todo Gasto con monto del mes; sin categoría va a «Otros».

---

## Etapa 2b: Deuda, rendimientos y cajitas

Después de publicar, **recarga miconta** (cierra y abre la pestaña) para tomar la versión nueva.

1. **Rendimiento**: en una cuenta o cajita de Nu, **Editar** › **«Rendimiento anual»** = `13` (también vale `13%` o ` 13.5 `; `13,5` debe dar un error). Guarda y revisa que el saldo diga «estimado» con su rendimiento.
2. **Deuda**: en **Actualizar saldos** captura lo que debes en cada tarjeta. Arriba debe verse **«Debo en total»** con **Tengo / Debo / Neto**.
   - **Ojo con el débito Nu:** el aviso «Compraste en …» de Nu no dice si pagaste con débito o con crédito, y miconta todavía lo cuenta siempre como crédito. Una compra con **débito Nu puede inflar «Debo en total» y «Pagar ~$X»** de tu tarjeta Nu hasta que vuelvas a capturar tu deuda. La fila de la tarjeta lo avisa («Si compraste con débito Nu, tu deuda puede salir de más…»). Para corregirlo hacen falta un aviso real de compra con débito y uno con crédito: avísame cuando los tengas.
   - [ ] `/resumen` y el consejero no dicen «Debo en total» mientras ninguna tarjeta tenga deuda capturada, y avisan de las tarjetas sin capturar.
3. **Compras a meses**: en una tarjeta, **«Compras a meses»** › agrega una (concepto, monto, meses, fecha y primer mes) y, si sale, liga el aviso de la compra.
   - [ ] La deuda no cambia al agregarla (ya la incluye) y dice «de eso, $X a meses por facturar».
   - [ ] **«Pagar ~$X»** baja o sube según lo que falta por facturar, sin contar dos veces.
4. **Cajitas**: haz un depósito y un retiro chicos en una cajita de Nu.
   - [ ] Cada aviso aparece en **Pendientes** (no en Gastos ni Ingresos).
   - [ ] Teclea el monto y la cajita y guarda: el saldo estimado se mueve. **«Ya está en mi saldo»** lo quita sin moverlo; **«No era de mis cajitas»** lo ignora.
   - [ ] Un aviso anterior a tu último saldo capturado, o del mismo día, no aparece como pendiente: ese saldo ya lo incluye. Si capturas tu saldo hoy y luego mueves dinero hoy mismo, el aviso no saldrá; pruébalo con un saldo capturado un día antes.
   - [ ] El monto no solo se pone en Pendientes: en **Movimientos**, toca el aviso («Cajita · falta monto») y usa **«¿Cuánto y en cuál cajita?»** › **«Guardar monto»**, aunque no sea pendiente. El chip pasa a «Cajita» con el monto. Si el aviso es de antes de tu último saldo de esa cajita (o del mismo día), te avisa que el monto queda solo como registro.
   - [ ] Para corregir un monto ya puesto, abre el aviso: dice «Ya registrado: $X en <cajita>» con el monto y la cajita precargados; guardar de nuevo lo reemplaza.
5. **Chips**: todo saldo calculado dice **estimado**, **desactualizado** o **capturado**; un retiro mayor que el saldo deja $0 y «desactualizado».
6. **Consejero**: `/resumen` y las alertas mencionan «Debo en total» y los movimientos de cajita sin registrar.

## Etapa 2c: App y notificaciones

Instalar miconta en el celular y recibir una notificación por cada aviso de cajita pendiente: sigue [paso6-app-y-notificaciones.md](paso6-app-y-notificaciones.md).

## Etapa 3: consejero por Telegram

Detalle y comandos en [paso5-puesta-en-marcha.md](paso5-puesta-en-marcha.md), pasos 2 a 4.

### 3.1 Preparar

1. **Llave de Appwrite** (Overview › Integrations › API keys): **sin vencimiento**, solo `users.read` y `users.write`. Si vence, el consejero, el cron y el conector fallan sin aviso.
2. **IDs**: `APPWRITE_PROJECT_ID` está en la consola de Appwrite; `MICONTA_USER_ID` en Auth › Users, y debe ser **tu** usuario (el mismo que genera el token del conector).
3. **Secretos**: genera `CRON_SECRET` y `TELEGRAM_WEBHOOK_SECRET` con `openssl rand -hex 24`. Si los inventas a mano, solo letras, números, `-` y `_` (Telegram rechaza otros símbolos).
4. **Bot**: @BotFather › `/newbot`, escríbele algo y saca tu chat id con `getUpdates`. Si responde 409 (ya hay un webhook): `deleteWebhook`, repite `getUpdates` y después vuelve a registrar `setWebhook`.
5. **Vercel › Settings › Environment Variables (Production)**, las 9:
   - `ANTHROPIC_API_KEY`: una llave **nueva**, solo para Vercel (no la temporal del chat).
   - `APPWRITE_ENDPOINT` = `https://sfo.cloud.appwrite.io/v1`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY`, `MICONTA_USER_ID`
   - `CRON_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
   - Telegram necesita 8 de ellas (todas menos `CRON_SECRET`) **hasta para `/ayuda`**.
6. **Redeploy** de producción en Vercel (sin esto no se leen las variables).
7. **`setWebhook`** con `https://miconta.danaus.dev/api/consejero/telegram` y el mismo `TELEGRAM_WEBHOOK_SECRET`. Revisa con `getWebhookInfo`: esa URL y ningún `last_error_message`.

Comprobación rápida desde una terminal (no manda secretos):

```bash
curl -sS -w ' %{http_code}\n' -X POST https://miconta.danaus.dev/api/consejero/telegram
```

- `{"error":"No autorizado."} 401`: las variables están (la petición no lleva el secreto, por eso 401). Bien.
- `{"error":"Falta configurar X."} 500`: falta la variable X; agrégala y vuelve a hacer Redeploy.
- Si `getWebhookInfo` muestra un 401, el `secret_token` de `setWebhook` no coincide con `TELEGRAM_WEBHOOK_SECRET`.

### 3.2 Probar el bot

Escríbele desde **tu** chat; los demás se ignoran sin respuesta.

| Hecho | Mensaje | Qué debe contestar |
|---|---|---|
| [ ] | `/ayuda` | «Escríbeme una pregunta sobre tus gastos, ingresos, tarjetas o impuestos. Comandos: /resumen, /tarjetas, /revisar.» |
| [ ] | `/resumen` | «Resumen de 2026-12» con Ingresos, Gastos y, si hay datos, Flujo libre, el SAT, Liquidez y «Por categoría:». |
| [ ] | `/tarjetas` | «Próximos pagos de tarjeta», o «No tienes tarjetas con corte y fecha límite configurados.» |
| [ ] | `/revisar` | «Movimientos por revisar: N» (hasta 10), o «No tienes movimientos por revisar.» |
| [ ] | Pregunta libre: «¿en qué gasté más este mes?» | Respuesta de Claude, normalmente corta. **Usa la API de Anthropic (tiene costo).** |

Si contesta «Perdón, no pude procesar tu mensaje. Intenta de nuevo en un rato.», hubo un error: busca líneas `Telegram:` en los registros de Vercel. Tarjetas, SAT, sobres y liquidez **solo se calculan para el mes en curso**.

### 3.3 Probar el aviso diario sin esperar

Corre solo una vez al día hacia las **8:00 (Ciudad de México)**; en el plan Hobby de Vercel puede caer en cualquier minuto de esa hora *(según la documentación de Vercel; no confirmado aquí)*. A mano, desde una terminal, sin pegar el secreto en el chat:

```bash
read -rs CRON_SECRET
```

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" https://miconta.danaus.dev/api/consejero/diario
```

- `{"ok":true}` solo dice que la llamada se aceptó; el trabajo sigue después.
- Solo llega «Alertas de hoy» **si hay alertas**: tarjeta que vence en 3 días o menos, pago al SAT por vencer, banco sin avisos de 3 a 30 días, liquidez negativa o movimientos por revisar. **Hoy (17) es probable que llegue la del SAT** si noviembre no está registrado como pagado.
- Si la carga de datos falla, te llega «El aviso diario de miconta falló…»; busca `Diario:` en los registros de Vercel.
- El día **02** también escribe el informe del **mes anterior** con Claude (tiene costo); por diseño no trae tarjetas ni SAT.

---

## Etapa 4: conector en claude.ai

1. En miconta, Configuración › **«Consejero (Claude)»** › **«Generar token»** › **«Copiar»** (se muestra una sola vez).
2. En claude.ai: Configuración › Conectores › Agregar conector personalizado. URL `https://miconta.danaus.dev/api/mcp`, autenticación «Authorization: Bearer» con el token. *(No verificado que claude.ai mande ese encabezado; si no te deja ponerlo o da 401, usa Telegram y avísame.)*
3. Pídele a Claude: «Dame el panorama de este mes». Tiene 5 herramientas de solo lectura (`panorama`, `movimientos`, `facturas`, `comparar` y `metas`).

Prueba opcional en la terminal:

```bash
curl -sS -w ' %{http_code}\n' -X POST https://miconta.danaus.dev/api/mcp
```

- `{"error":"Token inválido o revocado."} 401`: la ruta existe y están las 4 variables de Appwrite.
- `500 Falta configurar X.`: falta esa variable.
- `502 No se pudo verificar el token.` (con un token): la llave de Appwrite está mal o le falta `users.read`.

---

## Qué mandarme si algo falla

- **Qué prueba** (letra de la tabla), la **hora** y el **banco**.
- **Captura** de la fila en Movimientos y del diálogo «Movimiento» con el **«Texto del aviso»** (lo más útil para ajustar los lectores).
- **Message487**: captura de la entrada en «Journal» (estado y «HTTP <código>»).
- **Telegram**: lo que escribiste y lo que contestó.
- **Terminal**: la respuesta del `curl`, sin el secreto.
- **Nunca** tokens, llaves, secretos ni números de tarjeta completos.

## Al terminar

- Revoca la llave temporal de Anthropic que pegaste en el chat (console.anthropic.com › Settings › API keys).

## Aún no verificado en un teléfono real

- Que los textos reales de **Nu y BBVA** coincidan con los lectores; los de **Mercado Pago** son suposiciones.
- Que BBVA avise el abono al recibir dinero desde Nu, y qué avisa Nu al pagar su propia tarjeta.
- Si algún banco vuelve a publicar el mismo aviso y se guarda dos veces.
- Si algún banco manda avisos con imagen (más de 64 KB → 413). Puedes revisarlo con «Preview current notifications» en «Sources».
- Si Android oculta el texto de algún aviso bancario (saldría «Por revisar»). No se puede provocar a voluntad.
- Si el firewall responde 429 (la app reintenta sola) o 403 (la app lo confundiría con un token malo) al pasar de 300 por hora.
