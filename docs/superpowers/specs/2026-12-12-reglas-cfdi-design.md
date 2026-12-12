# Reglas CFDI: complementos de pago, canceladas, efectivo y ZIP masivo del SAT

Fecha: 2026-12-12. Paso 2 de 4. Estado: aprobado por el usuario ("Apruebo, adelante con el paso 2").

## Intención

Que las cifras del cierre mensual y del libro anual salgan de los propios CFDI, sin capturas a mano:
- el complemento de pago marca la PPD como pagada;
- una factura cancelada deja de contar;
- miconta avisa de las compras en efectivo que pueden no ser deducibles;
- el ZIP de descarga masiva del SAT recupera los XML que falten y sincroniza las cancelaciones.

## Reglas

- **Pago en una sola exhibición:** decisión del usuario, "siempre se paga completa en un solo pago". Un complemento de pago (`TipoDeComprobante="P"`) marca como pagada cada factura relacionada (`DoctoRelacionado/@IdDocumento`) que exista en la cuenta:
  - `paidOn` = la fecha de `Pago/@FechaPago` (`YYYY-MM-DD`);
  - `payment` = `cobrada`.
  - Si el complemento indica parcialidad (`ImpSaldoInsoluto` > 0 o `NumParcialidad` > 1), no se marca pagada: se avisa "Pago parcial: captúralo a mano".
  - Si la factura ya tenía otra fecha de pago, se respeta la del complemento y se avisa del cambio.
- **El complemento no es un movimiento:** no crea fila en `facturas` ni suma a ningún total. Su XML se guarda como adjunto de cada factura relacionada (tipo `XML`, nombre `complemento-<uuid8>.xml`). Así aparece en el detalle y en el ZIP de respaldo.
  - Si ninguna factura relacionada existe en la cuenta, se rechaza con "Primero carga la factura <UUID>". No se guarda nada.
- **Canceladas:** `Details.cancelada?: { fecha: string }`. Una factura cancelada:
  - se conserva y se ve tachada con la etiqueta "Cancelada";
  - se excluye de todos los cálculos: totales del libro, IVA acumulado, cierre de IVA, ISR, libro anual y Excel. En el Excel aparece con estatus `Cancelada` e importes en 0.
  - Se marca o desmarca a mano en el detalle ("Marcar como cancelada"), o al importar los metadatos del SAT.
- **Efectivo:** `Fiscal.formaPago` (clave del CFDI, p. ej. `01`).
  - Una compra con forma de pago `01` y total en MXN mayor a $2,000 muestra el aviso "Pagada en efectivo por más de $2,000: puede no ser deducible ni acreditable".
  - Solo avisa: no la marca como no acreditable. El usuario decide con el control que ya existe.
  - Las facturas guardadas antes de este cambio no tienen `formaPago`. Se recupera con la acción existente que vuelve a leer el XML (`recoverTaxes`/`recoverPayment`).
- **ZIP masivo del SAT:** botón "Importar ZIP del SAT" en el diálogo de importación. El ZIP se abre en el navegador con `jszip`, que ya está instalado y se carga con `import()`.
  - **Cada `.xml`** se envía a la función `leer-cfdi` existente, de 3 en 3, sin duplicar el lector en TypeScript.
    - Se clasifica con el RFC de Configuración: si el emisor es el usuario, es venta; si es el receptor, compra; si no es ninguno, se omite ("No es tuyo").
    - Sin RFC en Configuración, el botón pide capturarlo.
    - Un UUID que ya existe se omite.
    - Las facturas nuevas se guardan como las de Muse: plataforma y categoría "Por revisar", y estado de pago según `paymentDefaults`.
    - Los complementos `P` se aplican con la regla de arriba, después de guardar las facturas del mismo ZIP.
  - **Archivo de metadatos** (`.txt` dentro del ZIP o suelto): se leen los renglones separados por `~` con encabezado. Columnas que se usan:
    - `Uuid`;
    - `Estatus` (`0` = cancelado);
    - `FechaCancelacion`.
    Cada UUID cancelado que exista en la cuenta se marca cancelado con esa fecha.
    - **Formato no verificado:** si el encabezado no trae esas columnas, se rechaza con "No reconozco este archivo de metadatos" y no se cambia nada.
  - Al terminar se muestra un resumen: nuevas, ya existentes, no tuyas, complementos aplicados, canceladas marcadas y errores, con el nombre de archivo de cada error.
- **API de Muse:** `POST /api/v1/facturas` acepta también complementos `P` y aplica la misma regla.
  - 200 `applied` con los UUID marcados.
  - 422 "Primero carga la factura …" si no existe ninguna factura relacionada.
  - El cambio de estado a cancelada por API queda para el paso 3.

## Enfoques considerados

1. **El complemento como adjunto de la factura pagada (elegido).** No toca totales ni el modelo de filas, y la factura queda con su comprobante de pago.
2. **El complemento como fila propia:** habría que excluirlo de todo cálculo y vincularlo. Es más código y más riesgo de contarlo dos veces.
3. **Leer los XML del ZIP en el navegador:** duplicaría el lector de Go en TypeScript y podría divergir. Se descarta. Llamar a la función gasta ejecuciones, pero el plan gratuito es suficiente para cientos de archivos (por verificar si alguna vez hay miles).

## Decisiones mías

- Monto límite del efectivo: más de $2,000 del **total** del comprobante en MXN, y solo en compras.
- Al quitar la cancelación a mano, la factura vuelve a contar.
- El ZIP masivo importa también facturas anteriores a la fecha de alta. El libro anual ya las separa.
- **Despliegue de la función Go:** el cambio en `functions/cfdi` requiere un nuevo despliegue en Appwrite. Lo hago al publicar, con aprobación. Hasta entonces la página nueva no debe publicarse, porque esperaría `formaPago` y el tipo `P`.

## No metas

- Pagos en parcialidades: solo se avisa.
- Validar ante el SAT el estatus de cada factura en línea.
- Cambios de estado por la API de Muse: paso 3.

## Anti-metas

- Sumar un complemento de pago como ingreso o gasto.
- Contar una factura cancelada en cualquier total o impuesto.
- Que el ZIP guarde facturas de otro RFC.
- Marcar canceladas con un archivo de metadatos que no se entiende.

## Restricciones

- Textos en español; permisos del dueño en cada fila y archivo creado.
- El lector Go devuelve montos como cadenas; la regla de pago (`paymentDefaults`) sigue coincidiendo en TS y en Go.
- La CSP no cambia: todo va a `*.cloud.appwrite.io`.
