# Paso 6, entrega 2: app instalable y notificaciones de cajita

Guía para ti (el dueño). Nada de esto se publica ni se configura sin que tú lo apruebes.

## 1. Qué hace

miconta se instala en el celular como app. Cuando llega un aviso de una cajita de Nu que queda **pendiente** (sin registrar su monto y su cajita), el celular recibe **una notificación por aviso**, **sin montos**: «Movimiento en una cajita de Nu» / «¿Cuánto y en cuál? Toca para registrarlo.». Al tocarla se abre Finanzas en el formulario de ese pendiente.

## 2. Llaves VAPID

Las genera el dueño **en su computadora** (no en el chat, no en el servidor):

```sh
npx --yes web-push@4.0.0 generate-vapid-keys
```

Da una llave pública y una privada. **La llave privada nunca se pega en el chat**: va directo a Vercel (paso 3).

## 3. Variables en Vercel

En Vercel, Settings › Environment Variables (Production), agrega las 4 de push:

| Variable | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | la llave pública del paso 2 |
| `VAPID_PRIVATE_KEY` | la llave privada del paso 2 |
| `VAPID_SUBJECT` | un `mailto:` tuyo, por ejemplo `mailto:<TU_CORREO>` |
| `PUSH_HOOK_SECRET` | una cadena aleatoria (`openssl rand -hex 24`) |

Y las 4 de Appwrite que seguían pendientes del paso 5 (`APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY`, `MICONTA_USER_ID`), en [paso5-puesta-en-marcha.md, sección 3](paso5-puesta-en-marcha.md#3-variables-de-entorno-en-vercel). Después **redespliega producción** para que las tomen.

## 4. Variables en Appwrite

En la consola de Appwrite: Functions › leer-cfdi › Settings › Variables. Agrega:

| Variable | Valor |
|---|---|
| `MICONTA_PUSH_URL` | `https://miconta.danaus.dev/api/push/aviso` |
| `MICONTA_PUSH_SECRET` | el mismo valor que `PUSH_HOOK_SECRET` |

Luego **redespliega la función** (`infra/setup.mjs` no maneja variables, por eso se hace a mano).

## 5. Instalar la app

En el celular, abre `https://miconta.danaus.dev` en Chrome › ⋮ › «Instalar app» (o «Agregar a pantalla principal»).

## 6. Activar

Dentro de la app: Configuración › «Notificaciones en este dispositivo» › «Activar». Acepta el permiso del sistema.

## 7. Probar

1. Revisa que la cajita esté registrada en Finanzas **como cajita de Nu**: un apartado cuya institución es Nu, o que cuelga de tu cuenta de Nu. Sin ninguna cajita de Nu registrada, el aviso se lista como «Cajita», no queda pendiente y **no llega notificación**.
2. Captura el saldo de tu cajita **un día antes** (un aviso del mismo día que el saldo no sale como pendiente).
3. Mete dinero a una cajita de Nu.
4. Llega la notificación, sin montos. Al tocarla se abre el pendiente en Finanzas. Si la sesión estaba cerrada, primero inicias sesión y luego se abre.

## 8. Samsung

Si las notificaciones llegan tarde: Ajustes › Batería › «Aplicaciones que nunca se suspenden» (agrega Chrome) y, en la batería de Chrome, «Sin restricciones».

## 9. Si no llega

- **El permiso**: en Configuración › «Notificaciones en este dispositivo» debe decir «Activadas en este dispositivo.». Si dice que las bloqueaste, permítelas en los permisos del sitio (en Chrome: el candado junto a la dirección › Permisos › Notificaciones) y pulsa «Activar» otra vez. Revisa también que Android no tenga apagadas las notificaciones de Chrome o de la app instalada.
- **La lista de dispositivos**: en ese mismo panel, bajo «Dispositivos con notificaciones», debe aparecer tu celular marcado con «(este)». Si no aparece, pulsa «Activar». Con el logging apagado, esa lista es la única señal que tienes de que el celular quedó registrado.
- **La cajita y el saldo**: la cajita debe estar registrada como cajita de Nu y su saldo capturado debe ser de un día anterior al aviso (paso 7).
- **`VAPID_SUBJECT`**: tiene que empezar con `mailto:` (o ser una dirección `https://`). Un correo solo, sin `mailto:`, o una llave VAPID mal pegada dejan las notificaciones sin salir: `/api/push/aviso` responde 500 «Revisa VAPID_SUBJECT, VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY: alguna está mal escrita.» y el aviso de Message487 se guarda igual. Corrige la variable en Vercel y redespliega.
- **Las variables**: revisa que estén las 4 de Vercel y las 2 de Appwrite, y que redesplegaste ambas cosas. Sin ellas la función no avisa (y el aviso de Message487 se guarda igual).
- **Logging apagado**: la función tiene `"logging": false`, así que los errores de la push no se ven en la consola de Appwrite. Puedes encenderlo para diagnosticar y apagarlo después.
- **Reintento (409)**: un aviso cuyo primer guardado perdió la respuesta llega como reintento y no notifica (una sola push por aviso, solo al crearse la fila).

## 10. Rendimiento diario

Cada mañana llega «Rendimiento de ayer» con cuánto generaron ayer tus apartados y cajitas con rendimiento, por ejemplo «Tus apartados generaron aprox. $3.56 ayer.» y, si tienes más de uno, los 3 que más generaron.

- **Es un estimado**: Nu y Mercado Pago no avisan del rendimiento. Se calcula con el **% anual que capturaste** en cada cuenta o apartado de Finanzas (y su tope, si lo tiene) sobre el saldo estimado al cierre de anteayer. Una cuenta sin % anual no cuenta; si nada llega a un centavo, no hay notificación.
- **Cuándo**: el cron de Vercel corre a las 14:00 UTC (8:00 en México). Vercel puede ejecutarlo en cualquier momento dentro de esa hora, así que puede llegar entre las 8:00 y las 8:59. Cada día reemplaza a la del día anterior.
- **Variable**: necesita `CRON_SECRET` en Vercel (Settings › Environment Variables, Production). Si aún no existe (la usa también el informe diario del consejero), créala con `openssl rand -hex 24`. Usa además las 4 de Appwrite y las 3 VAPID de la sección 3. Después **redespliega producción**: la primera notificación llega **la mañana siguiente**.
- **Apagarla**: en Configuración › «Notificaciones en este dispositivo», desmarca «Avisarme cada mañana cuánto rindieron mis apartados (estimado)». Vale para todos tus dispositivos; la notificación de cajita pendiente sigue igual.
- **Probar sin esperar** (opcional, desde tu computadora): pega el secreto sin que se vea y llama la ruta; responde `{"ok":true}` y, si ayer hubo al menos un centavo de rendimiento estimado, llega la notificación.

  ```sh
  read -rs CRON_SECRET
  curl -sS -H "Authorization: Bearer $CRON_SECRET" https://miconta.danaus.dev/api/push/rendimiento
  ```
