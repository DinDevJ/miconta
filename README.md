# miconta

Libro mensual de compras y ventas para México. Cada persona entra con su correo y contraseña, conserva sus archivos originales y consulta únicamente sus facturas. La fecha de emisión determina el mes del registro.

## Uso

1. Crea una cuenta y selecciona **Importar factura**.
2. Elige compra o venta y carga los archivos de un comprobante. Se admite un XML CFDI 3.3 o 4.0 de ingreso o egreso, un PDF o ambos. Para un PDF solo, captura los datos manualmente.
3. Revisa los conceptos y selecciona producto, servicio o ambos. Elige Mercado Libre, Amazon, Syscom u otra plataforma.
4. En una venta, indica si fue a un cliente o al público en general. Las facturas de ingreso se pueden marcar por cobrar o cobradas.
5. Consulta el mes correspondiente, busca por contraparte, concepto, plataforma o UUID y abre el detalle para descargar los originales.

Las notas de crédito restan del total de compras o ventas. Los totales se calculan por moneda. El seguimiento de cobro registra el estado de la factura completa. La importación extrae los datos del XML y conserva el original, sin hacer validación fiscal ante el SAT.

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
cd functions/cfdi
go test ./...
```

## Recursos en Appwrite

Las definiciones de la base, tabla, índice, bucket y función están en [infra/resources.json](infra/resources.json). La tabla y el bucket conceden creación a usuarios autenticados. La seguridad por fila y por archivo está activa y las cargas conceden lectura, actualización y eliminación al propietario. La función se ejecuta con una sesión autenticada y carece de permisos administrativos.

Para instalar en un proyecto propio, define `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID` y `APPWRITE_API_KEY` en la terminal y ejecuta `node infra/setup.mjs`. El script requiere `tar` y permisos de lectura y creación de bases, tablas, columnas, índices, buckets, funciones y despliegues. Verifica los permisos de los recursos existentes y despliega la versión de la función incluida en el repositorio. La clave se usa únicamente durante el aprovisionamiento.

## Frontend en Vercel

Importa el repositorio como proyecto Vite. El directorio raíz es la raíz del repositorio, el comando de compilación es `npm run build` y la salida está en `dist`. Si usas tu propio backend, configura las dos variables públicas de `.env.example`. Registra el hostname definitivo de Vercel como plataforma web en Appwrite.
