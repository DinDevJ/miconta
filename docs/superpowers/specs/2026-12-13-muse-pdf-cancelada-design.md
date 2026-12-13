# Paso 3: Muse adjunta PDF a facturas existentes y marca canceladas

Aprobado por el usuario el 2026-12-13.

## Por qué

Muse sube las facturas que encuentra en Gmail. Hoy, si la factura ya existe (por ejemplo, entró por el ZIP del SAT, que solo trae XML), la API responde `duplicate` y descarta el PDF. Además, Muse no tiene forma de avisar que una factura se canceló.

## Diseño

Todo va en la ruta existente `/api/v1/facturas` (`functions/cfdi/api.go`), para no tocar la reescritura de Vercel ni el límite del firewall. El frontend no cambia.

### POST con UUID existente

- Si la fila existente (por `rowId`, o la captura manual equivalente) no tiene adjunto `PDF` y la petición trae PDF: se sube con permisos del dueño, se agrega a `attachments` y responde `200 {status: "pdf_added", id, uuid}`.
- Si ya tenía PDF o no llegó PDF: `200 duplicate`, sin cambios. Reenviar el mismo PDF no lo duplica.
- Si falla la actualización de la fila, se borra el archivo subido y responde 502.

### PATCH /api/v1/facturas?uuid=…

- Cuerpo JSON `{"estatus": "cancelada", "fecha": "AAAA-MM-DD"}` o `{"estatus": "vigente"}`.
- `cancelada` guarda `cancelada: {fecha}` en el payload (igual que la casilla del detalle y los metadatos del ZIP). `fecha` es opcional; sin ella se conserva la fecha de una cancelación previa o, si no la hay, se usa la de hoy en México (UTC−6, sin horario de verano). Con `vigente` se ignora.
- `vigente` quita `cancelada`.
- Respuestas: `200 cancelled`, `200 restored`, `200 unchanged`, `404 not_found`, `422` si el estatus o la fecha no son válidos.
- No se recalcula nada en el servidor: la app calcula al abrirse; los meses con acuse conservan lo declarado.

## Fuera de alcance

- Si llega el XML de una captura manual (solo PDF), sigue siendo `duplicate`: no se adjunta ni se reemplazan los datos.
