# miconta

Libro mensual de compras y ventas para México. Cada persona entra con su correo y contraseña, conserva sus archivos originales y consulta únicamente sus facturas. La fecha de emisión determina el mes del registro.

## Uso

1. Activa la cuenta creada por tu administrador, entra con tu contraseña y selecciona **Importar factura**.
2. Elige compra o venta y carga los archivos de un comprobante. Se admite un XML CFDI 3.3 o 4.0 de ingreso o egreso, un PDF o ambos. Para un PDF solo, captura los datos manualmente.
3. Revisa los conceptos y selecciona producto, servicio o ambos. Elige Mercado Libre, Amazon, Syscom u otra plataforma.
4. En una venta, indica si fue a un cliente o al público en general. Las facturas de ingreso se pueden marcar por cobrar o cobradas.
5. Consulta el mes correspondiente, busca por contraparte, concepto, plataforma o UUID y abre el detalle para descargar los originales. Desde el detalle también puedes eliminar una factura importada por error y volver a cargarla.

Las notas de crédito restan del total de compras o ventas. Los totales se calculan por moneda. El seguimiento de cobro registra el estado de la factura completa. La importación extrae los datos del XML y conserva el original, sin hacer validación fiscal ante el SAT.

## Usuarios e impuestos

En **Usuarios**, el administrador crea cuentas con nombre y correo. Cada persona recibe un enlace para elegir su contraseña. Desde el inicio de sesión puede pedir otro enlace con **Activar o recuperar mi acceso**.

La tarjeta **IVA acumulado** suma el IVA trasladado en ventas y resta el de compras por mes de emisión y moneda. También resta el IVA que te retuvieron tus clientes y suma el que retuviste a tus proveedores. Su detalle separa el ISR retenido en ventas y compras. El lector usa los impuestos globales del CFDI y evita sumar dos veces los impuestos por concepto. En archivos PDF, un importe vacío sigue pendiente y un cero representa ausencia del impuesto.

### Pago mensual al SAT (IVA, ISR y saldo a favor)

La tarjeta **A pagar al SAT** y el panel **Pago mensual al SAT** (también desde *Impuestos del mes*) muestran el total a capturar en pesos enteros: IVA más ISR. El IVA se calcula por **fecha de pago** y en pesos. El libro y la tarjeta *IVA acumulado* siguen por fecha de emisión.

- Las facturas **PUE** cuentan como pagadas en su fecha de emisión. Las **PPD** quedan pendientes hasta que captures la fecha de cobro o pago en el detalle de la factura.
- Las facturas en otra moneda usan el `TipoCambio` del XML. Si falta, la factura no entra al cierre hasta que captures el tipo de cambio.
- Una compra marcada como **No acreditable** no suma IVA acreditable.
- El saldo a favor que pasa al mes siguiente sale de lo **declarado**: el campo *Saldo a favor que queda* del acuse, o el **Saldo a favor inicial** de Configuración para el primer mes. Si un mes no tiene acuse, miconta usa su propio cálculo y lo marca como provisional.
- **ISR RESICO (régimen 626 en Configuración):** ingresos cobrados en el mes sin IVA, por la tasa del art. 113-E LISR según el total del mes (1% hasta $25,000; 1.1% hasta $50,000; 1.5% hasta $83,333.33; 2% hasta $208,333.33; 2.5% hasta $3,500,000), menos el ISR que te retuvieron. Verifica las tasas con tu contador.
- **Un mes con acuse queda congelado:** se muestran el IVA, el ISR y el total del acuse. Si el acuse no trae ISR, se toma total − IVA (marcado "derivado del total"). Un IVA vacío en el acuse se muestra pendiente, no como $0.
- Si lo declarado difiere del cálculo en más de $1, el panel lo avisa. Verifica los nombres de los campos con tu contador o en el portal del SAT.

## Desarrollo

Frontend en React, TypeScript y Vite. Appwrite Cloud gestiona cuentas, filas privadas, archivos y la función Go que lee los CFDI. Requiere Node.js 22.12 o posterior y npm.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Usa el endpoint regional y el ID público de tu proyecto en `.env.local`. El proyecto predeterminado es miconta. Para usar otra instancia, registra el hostname del frontend como plataforma web en Appwrite. Activa el método de acceso por correo y contraseña.

```sh
npm run build
npm test
cd functions/cfdi
go test ./...
```

## Recursos en Appwrite

Las definiciones de la base, tabla, índice, bucket y función están en [infra/resources.json](infra/resources.json). La tabla y el bucket conceden creación a usuarios autenticados. La seguridad por fila y por archivo está activa y las cargas conceden lectura, actualización y eliminación al propietario. La función `leer-cfdi` lee el XML del CFDI para el navegador y también recibe las facturas que envía Muse. Las dos tareas comparten una sola función porque el plan Free de Appwrite solo permite dos. Por eso cualquiera puede ejecutarla (`execute: any`). Leer el XML no toca datos. La API exige un token válido y usa los scopes `users.read`, `rows.read`, `rows.write`, `files.read` y `files.write`. La función de altas solo acepta ejecuciones con la etiqueta de servidor `admin`, verifica la sesión de Appwrite y dispone de `users.read` y `users.write`. Las cuentas creadas desde el panel son usuarios normales.

En un proyecto nuevo de Appwrite, crea la primera cuenta desde **Auth → Users** y asigna la etiqueta `admin` a su ID. Configura la política `user-limit` en 1 para bloquear altas públicas mientras exista esa cuenta. La API de servidor `Users` permite al panel dar de alta a las demás personas. Desactiva los métodos de alta anónima, OTP, Magic URL, teléfono, invitaciones y passkey. Deja activos el acceso por contraseña y JWT. En el firewall del API configura una regla permanente de denegación con las condiciones `method = POST` y `path = /v1/account`. Registra el dominio de la aplicación para que Appwrite acepte los enlaces de recuperación.

Para instalar en un proyecto propio, define `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID` y `APPWRITE_API_KEY` en la terminal y ejecuta `node infra/setup.mjs`. El script requiere `tar` y permisos de lectura y creación de bases, tablas, columnas, índices, buckets, funciones y despliegues. Verifica los permisos de los recursos existentes y despliega la versión de la función incluida en el repositorio. La clave se usa únicamente durante el aprovisionamiento.

## API para Muse

En **Configuración** (engrane junto a tu cuenta) eliges tus plataformas de venta y compra, tu RFC y régimen, y generas el token para Muse. El token solo se muestra una vez. Miconta guarda su hash y no el token.

- Endpoint: `POST https://miconta.danaus.dev/api/v1/facturas`. Vercel lo reenvía a la función en `miconta-facturas.sfo.appwrite.run`.
- Encabezado: `Authorization: Bearer <token>` o `X-Api-Key: <token>`.
- Cuerpo `multipart/form-data`: `xml` (obligatorio, hasta 1 MB), `pdf` (opcional, hasta 10 MB), `uuid`, `origen` y `gmail_message_id`.
- Cuerpo JSON alternativo: `xml_base64`, `pdf_base64`, `uuid`, `origen` y `gmail_message_id`.
- Respuestas:
  - `201 created` y `200 duplicate`, con `id` (texto), `uuid` y, al crear, `total` (número).
  - `401` si el token no es válido.
  - `413` si un archivo supera el límite.
  - `415` si el `Content-Type` no es multipart ni JSON.
  - `422` si el XML no es un CFDI válido, no corresponde a tu RFC o el UUID no coincide.
- `GET /api/v1/facturas?uuid=<UUID>` responde `200 exists` o `404 not_found`.

Una regla del firewall de Appwrite limita la API a 60 peticiones por hora por IP. El límite es aproximado: Appwrite puede ver la IP de Vercel, así que puede compartirse entre todas las peticiones que pasan por Vercel. Bloquear una cuenta no revoca su token. Si bloqueas una cuenta, revoca también su token de Muse desde su Configuración o borra `apiToken` de sus preferencias en Appwrite. La URL `https://miconta.danaus.dev/api/v1/facturas` (`src/Settings.tsx`) y el destino de la reescritura `miconta-facturas.sfo.appwrite.run` (`vercel.json`) están fijos: quien instale en su propio proyecto debe cambiar ambos. Las facturas recibidas quedan con plataforma **Por revisar** hasta que las clasifiques.

## Frontend en Vercel

Importa el repositorio como proyecto Vite. El directorio raíz es la raíz del repositorio, el comando de compilación es `npm run build` y la salida está en `dist`. Si usas tu propio backend, configura las dos variables públicas de `.env.example`. Registra el hostname definitivo de Vercel como plataforma web en Appwrite.

En **Libro mensual → Declaración mensual del SAT** se guarda el PDF privado del acuse por periodo. Miconta propone el IVA a pagar, el importe total de la línea de captura, su referencia y la vigencia cuando identifica esos datos en el texto. Se pueden revisar o completar antes de guardar, incluso para un PDF escaneado. El mes concluido y el pago confirmado son estados independientes. La casilla de pago corresponde al último acuse cargado para ese periodo. Los acuses anteriores siguen disponibles.
