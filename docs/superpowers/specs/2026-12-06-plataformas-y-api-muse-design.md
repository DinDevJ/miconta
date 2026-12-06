# Plataformas propias y API para Muse — diseño

Fecha: 2026-12-06. Entregas 1 y 2 de las mejoras fiscales de miconta. Las entregas 3 a 5 se resumen al final con lo ya decidido; cada una tendrá su propio diseño.

## Intención

El usuario (RESICO persona física, régimen 626) vende servicios propios y quiere:

1. Clasificar sus ventas por **sus servicios** en lugar de por marketplaces, y administrar esas listas.
2. Que **Muse**, un agente externo que revisa su Gmail una vez al día, suba automáticamente cada CFDI que encuentre, sin intervención manual.

Éxito: una factura recibida por correo aparece en el libro del mes correcto, sin duplicados, con datos leídos del XML. Las clasificaciones de venta reflejan sus servicios.

Antiobjetivos (fracaso aunque "funcione"):
- Que el token de Muse dé acceso a datos de otros usuarios.
- Que Muse pueda meter cifras que no salen del XML.
- Que una factura subida por la app y luego por Muse quede duplicada.
- Guardar una clave de API de Appwrite con permisos sobre todo el proyecto en un lugar fuera de Appwrite.

## Entrega 1. Plataformas editables y datos fiscales del usuario

### Comportamiento
- La lista de plataformas depende de la dirección:
  - **Venta**, valores iniciales: `Janua`, `Tornofit`, `Instalación general`, `Desarrollo de software`.
  - **Compra**, valores iniciales: `Mercado Libre`, `Amazon`, `Syscom`, `Otra`, como hoy.
- El selector de `ImportDialog` muestra la lista de la dirección elegida y cambia al alternar compra/venta. `Otra` conserva su campo de texto libre.
- Una vista **Configuración**, accesible desde el bloque de cuenta del panel lateral, permite:
  - agregar, quitar y reordenar plataformas de cada lista (mínimo una por lista; nombres de 1 a 60 caracteres sin duplicados, ignorando mayúsculas);
  - capturar el **RFC** propio (12 o 13 caracteres, validado con expresión regular, en mayúsculas);
  - elegir el **régimen**: por ahora solo "RESICO persona física (626)" o "Sin especificar". Lo usará la entrega 4.
- Quitar una plataforma **no modifica** las facturas existentes; solo deja de aparecer como opción. Las facturas conservan su texto.
- La gráfica por plataforma (`Analytics.tsx`) no cambia; agrupa por el texto guardado.

### Almacenamiento
Se usan las preferencias de cuenta de Appwrite (`account.getPrefs` / `account.updatePrefs`), sin cambios de esquema:

```json
{
  "rfc": "XAXX010101000",
  "regimen": "626",
  "plataformas": { "venta": ["Janua", "..."], "compra": ["Mercado Libre", "..."] },
  "apiToken": { "hash": "<sha256 hex>", "creado": "2026-12-06" }
}
```

- Si una clave no existe se usan los valores iniciales. Las cuentas actuales no necesitan migración.
- `updatePrefs` reemplaza el objeto completo: siempre leer, fusionar y escribir, nunca escribir solo una parte.
- Las preferencias las puede editar el propio usuario. Eso es aceptable porque solo afectan a su cuenta.

## Entrega 2. API para Muse

### Contrato (lo pidió Muse; se respeta salvo lo indicado)

`POST https://miconta.danaus.dev/api/v1/facturas`
- Encabezados: `Authorization: Bearer <token>` (también se acepta `X-Api-Key: <token>`), `Accept: application/json` y `X-Idempotency-Key: <UUID>`, que es opcional e informativo.
- Cuerpo `multipart/form-data`:
  - `xml`: archivo, obligatorio.
  - `pdf`: archivo, opcional.
  - Metadatos opcionales: `uuid`, `rfc_emisor`, `nombre_emisor`, `rfc_receptor`, `serie`, `folio`, `fecha`, `subtotal`, `iva`, `total`, `moneda`, `metodo_pago`, `origen`, `gmail_message_id`.
- También se acepta `application/json` con `xml_base64` y `pdf_base64`, más los mismos metadatos.

`GET https://miconta.danaus.dev/api/v1/facturas?uuid=<UUID>` responde `200 {"id","uuid","status":"exists"}` o `404 {"uuid","status":"not_found"}`.

Respuestas del POST:
- `201 {"id","uuid","status":"created","total"}`
- `200 {"id","uuid","status":"duplicate"}`
- Errores:
  - `401`: falta el token o es inválido.
  - `422`: falta el XML, el XML es inválido o el tipo no es I/E.
  - `413`: el XML supera 1 MB o el PDF supera 10 MB.
  - `429`: límite de frecuencia excedido.
  - `500`: error interno; Muse reintenta después.
- `total` se devuelve como número JSON con el valor exacto del XML (decisión del diseño: Muse lo pidió como número).
- Muse reintenta solo los `500` y los errores de red; los `401`, `413` y `422` los toma como definitivos. Por eso los casos que el usuario puede corregir se evitan antes de que ocurran (ver Dirección).
- Diferencia con lo pedido por Muse: **`id` es texto** (el ID de la fila en Appwrite), no un número. Hay que avisarle a Muse.
- Cuerpo de error: `{"error": "<mensaje en español>"}`.

### Reglas
- **El XML es la única fuente de verdad.** Los metadatos de Muse se ignoran para los cálculos. Si `uuid` viene y no coincide con el del XML, se responde `422`. Solo se guardan `origen` y `gmail_message_id` dentro del `payload`, en un objeto `fuente: { origen, gmailMessageId, recibido }`.
- **Identificador:** se usa el mismo `rowId` que la app (`sha256(userId + "|" + UUID)`, primeros 36 caracteres hex), así que la detección de duplicados funciona aunque la factura se haya subido a mano.
- **Dirección:** si el RFC emisor del XML es igual al RFC de las preferencias, es `venta`. Si el receptor es igual, es `compra`. Si no coincide ninguno, se responde `422`, porque la factura no es del usuario. No se adivina. Para que ninguna factura válida se pierda por falta de RFC, **la app no permite generar el token mientras no haya un RFC capturado** (decisión del diseño).
- **Duplicados contra capturas manuales desde PDF:** esas filas no tienen UUID. Antes de crear la fila, la función busca en el mes de emisión las filas del mismo usuario (comprobando que `$permissions` incluya `read("user:<id>")`) que no tengan UUID y coincidan en RFC emisor, RFC receptor, total y fecha de emisión. Si encuentra una, responde `200 duplicate` con el `id` de esa fila y no la modifica (decisión del diseño).
- **Campos que la app pide al importar y la API no conoce:**
  - `platform: "Por revisar"`, `category: "Por revisar"`;
  - `general`: verdadero si el receptor es `XAXX010101000`;
  - `payment`: `abierta` en ventas de tipo I y `na` en compras y notas de crédito, igual que la app.
  - En la app, las facturas con plataforma "Por revisar" muestran una etiqueta y se pueden editar desde el detalle (plataforma, clasificación y, en ventas, público en general). Eso requiere agregar edición de esos tres campos al detalle.
- **Archivos:** se guardan en el bucket `comprobantes` con permisos `read`, `update` y `delete` para `user:<userId>`, igual que la app. El PDF se valida por su firma `%PDF-`. Si falla la creación de la fila, se borran los archivos subidos.
- **Impuestos:** el `payload` incluye `vat`, `vatWithheld` e `isr` tal como los devuelve el lector, igual que una importación por XML desde la app.

### Autenticación con token personal
- Formato del token: `mc_<userId>_<secreto>`. Como base64url puede contener `_`, se separa por los dos primeros `_`. El secreto son 32 bytes aleatorios en base64url, generados en el navegador con `crypto.getRandomValues`.
- En Configuración, el botón "Generar token para Muse" crea el token y guarda en las preferencias **solo** `sha256(secreto)` en hexadecimal. El token se muestra una vez, con botón para copiar. "Revocar" borra `apiToken`. Generar uno nuevo reemplaza al anterior: un solo token activo por usuario.
- La función separa `userId` y secreto, lee las preferencias de ese usuario con la API de servidor (`GET /users/{id}/prefs`) y compara el hash en tiempo constante. Cualquier fallo responde `401` con el mismo mensaje, para no revelar si el usuario existe.
- La función **no escribe** en las preferencias. Así se evita la condición de carrera en la que revocar un token durante una llamada de Muse lo reviviría, y la función no necesita `users.write`. Configuración muestra el último uso a partir de la factura más reciente con `fuente.origen` (decisión del diseño).

### Arquitectura (enfoque A, elegido por el usuario)
- **Nueva función de Appwrite `recibir-factura`** en Go (`functions/recibir/`, paquete `handler`, runtime `go-1.26`), igual que las existentes.
  - `execute: ["any"]`: la autenticación la hace la función con el token.
  - Scopes mínimos: `users.read`, `rows.read`, `rows.write`, `files.read`, `files.write`, `execution.write`.
  - Usa la clave dinámica `x-appwrite-key` que Appwrite inyecta en cada ejecución. No se guarda ninguna clave.
  - `logging: false`, `timeout: 30`.
- **Lectura del CFDI:** la función ejecuta `leer-cfdi` vía la API de ejecuciones (síncrona) para no duplicar el parser. `leer-cfdi` debe permitir esa ejecución con clave de servidor; si `execute: ["users"]` lo impide, se agrega la ejecución desde la clave de servidor sin abrirla a `any`. El constructor decide la forma más simple que funcione y que no amplíe quién puede ejecutar `leer-cfdi`.
- **Exposición en el dominio:**
  - La función se publica en un dominio de función de Appwrite.
  - `vercel.json` agrega un `rewrite` de `/api/v1/facturas` hacia ese dominio, de modo que la URL pública sea la que pidió Muse.
  - También debe funcionar en `miconta.vercel.app`, porque el rewrite aplica a todos los dominios del proyecto.
- **Entorno conocido:** el plan de Appwrite es el gratuito (`tier-0`). El proyecto ya tiene WAF activo con una regla. `miconta.danaus.dev` ya sirve el build de producción de este proyecto en Vercel.
- **Riesgos que hay que verificar al desplegar:**
  - Que Appwrite entregue el encabezado `Authorization` a la función; si no, documentar `X-Api-Key` para Muse.
  - El límite de tamaño del cuerpo del rewrite de Vercel y de la ejecución de Appwrite: 10 MB de PDF más el XML debe caber; si no, bajar el límite del PDF y responder `413`.
- **Límite de frecuencia:** una regla WAF de Appwrite con rate limit sobre la función (por ejemplo, 60 peticiones por hora por IP), si el plan lo permite. Si no, se documenta como pendiente.
- `infra/resources.json` y `infra/setup.mjs` incluyen la nueva función, igual que las otras dos.

### Pruebas
- Tests de Go para:
  - extraer el token de ambos encabezados;
  - multipart y JSON;
  - determinar la dirección por RFC;
  - el error `422` por UUID distinto;
  - los códigos de respuesta.
  - Las llamadas HTTP a Appwrite se sustituyen por un servidor falso (`httptest`), como en `functions/usuarios/main_test.go`.
- Prueba manual en vivo con `curl` usando el ejemplo de Muse y una factura de prueba en la cuenta del usuario, borrándola después.

## Entregas siguientes (decidido, sin diseño detallado aún)

3. **Parser CFDI 4.0:**
   - leer subtotal, descuento, `MetodoPago` y `FormaPago`;
   - complementos de pago tipo P, guardados como registros ligados al UUID de la factura, que cuentan en el mes de `FechaPago`;
   - notas de crédito restan en su mes;
   - canceladas: estatus desde los metadatos de la Descarga Masiva y marca manual; la consulta al webservice del SAT queda para después; se excluyen de los totales sin borrarse;
   - extranjeros: captura manual sin IVA acreditable;
   - bandera "Acreditada en SAT".
   - Las facturas existentes se vuelven a leer de su XML automáticamente.
4. **Cierre mensual (enfoque B):**
   - el libro sigue por fecha de emisión;
   - el cierre fiscal se calcula por cobro y pago;
   - ISR RESICO con los 5 tramos del art. 113-E (falta confirmar con un contador el ajuste de centavos del art. 20 del CFF);
   - resta del ISR retenido por personas morales;
   - foto del cierre en una tabla nueva `cierres` cuando el usuario cierra el mes, con saldo a favor de IVA arrastrado al mes siguiente;
   - tarjeta "Total a pagar al SAT" con fecha límite el día 17;
   - comparación con el acuse guardado.
5. **Importación masiva:** carpeta o ZIP de la Descarga Masiva con XMLs y archivo de metadatos.

## Lo que queda al constructor
- Diseño visual de la vista Configuración, siguiendo el estilo actual.
- Nombre exacto del dominio de función y configuración del rewrite.
- Cómo ejecutar `leer-cfdi` desde `recibir-factura` (ver Arquitectura).
- Mensajes de error exactos, en español.
