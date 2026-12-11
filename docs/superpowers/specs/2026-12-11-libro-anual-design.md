# Libro anual RESICO, simulador de la declaración anual y descargas

Fecha: 2026-12-11. Paso 1 de 4 (después vienen las reglas CFDI, los cambios de Muse y el flujo libre o los gastos extranjeros). Estado: aprobado por el usuario ("Apruebo, usa la opción del último acuse pagado").

## Intención

El usuario presenta él mismo sus declaraciones de RESICO (626), la mensual y la anual. miconta debe darle, para cada año:

- el panorama de los 12 meses;
- la simulación del ISR anual que va a declarar en abril;
- los ingresos adicionales que también entran en la anual;
- un respaldo descargable de todo: Excel y ZIP con originales y acuses.

Es software personal, de uso propio, no se vende. Por eso se privilegia la exactitud y la simplicidad sobre la generalidad.

## Reglas fiscales (confirmadas por el usuario como definitivas)

- **ISR anual (art. 113-F LISR):** se aplica la tasa al total de ingresos anuales cobrados sin IVA, no por tramos.
  - hasta $300,000: 1.00 %
  - hasta $600,000: 1.10 %
  - hasta $1,000,000: 1.50 %
  - hasta $2,500,000: 2.00 %
  - hasta $3,500,000: 2.50 %
  - por encima: 2.50 % con el aviso "Superas el límite de RESICO".
- **Saldo anual estimado** = ISR anual causado − ISR retenido en el año − ISR mensual **pagado en banco**. Positivo es a cargo; negativo es a favor.
- **Pagos que se restan:** solo los meses cuyo último acuse está pagado, con fecha de pago en banco y folio de operación (art. 113-F). Un acuse presentado sin pago no se resta.
- **Retención del 1.25 % (art. 113-J):** la hacen las personas morales. Se distinguen por el RFC del receptor: 12 caracteres es persona moral; 13 es persona física, incluidos `XAXX010101000` y `XEXX010101000`.
- **Ingresos adicionales del año:** rendimientos financieros (Nu, bancos, CETES) y sueldos. Hay que registrarlos para la anual.

## Metas

1. **Configuración** gana **Fecha de alta en RESICO**, con valor inicial vacío; el usuario capturará `2026-05-01`.
   - Los meses anteriores a la fecha de alta tienen estatus `Antes del alta`. No generan avisos de acuse faltante ni en el libro anual ni en los avisos actuales del cierre (`missingDeclarations`).
   - Sin fecha de alta, se comporta como hoy.
2. **El acuse** gana dos columnas en `acuses`: `paidOn` (fecha de pago en banco, `YYYY-MM-DD`) y `folio` (folio de la operación bancaria, string 64).
   - Se capturan junto a la casilla "Pagado" que ya existe en Receipts.
   - Para el libro anual, el estatus de un mes es:
     - `Antes del alta`;
     - `Pendiente`: sin acuse;
     - `Presentada sin pago`: tiene acuse, pero `paid` es falso o falta la fecha o el folio;
     - `Pagada`: `paid`, fecha y folio.
3. **Vista "Libro anual"** en el menú, junto a "Libro mensual", con selector `‹ 2026 ›`. Contiene:
   - **Simulador del ISR anual:**
     - ingresos anuales;
     - tasa;
     - ISR causado;
     - ISR retenido;
     - ISR pagado en banco;
     - saldo estimado (a cargo o a favor).
     Todo en pesos enteros, con `roundPesos`.
   - **Barras de umbral:** progreso hacia $300,000 (aviso desde el 90 %, porque al cruzar sube la tasa de **todo** el año a 1.1 %) y referencia al tope de $3,500,000.
   - **Tabla enero–diciembre más una fila Total**, con las columnas:
     - Mes;
     - Estatus;
     - Ingresos PF sin IVA;
     - Ingresos PM sin IVA;
     - Total ingresos;
     - ISR pagado;
     - ISR retenido;
     - IVA declarado;
     - Saldo a favor IVA;
     - Compras del mes;
     - un botón que abre el panel "Pago mensual al SAT" de ese mes.
   - **Aviso al pie:** los meses desde la fecha de alta, ya concluidos, que siguen en `Pendiente` o `Presentada sin pago`.
   - **Ingresos adicionales del año:** alta, edición y borrado de constancias, con tipo (Intereses / Sueldos y salarios), quien las emite, monto bruto e ISR retenido. Se muestran en el simulador como información aparte. No entran en la base RESICO.
   - **Botones "Descargar Excel" y "Descargar respaldo ZIP".**
4. **Excel `MiConta_Anual_<año>.xlsx`**, generado en el navegador, con tres hojas:
   - `Resumen_Anual`: la tabla de 12 meses, el Total y la simulación del art. 113-F.
   - `Ingresos_Emitidos`: una fila por venta del año. Columnas:
     - fecha de emisión y fecha de cobro;
     - UUID;
     - RFC y nombre del cliente;
     - tipo de persona (PF/PM);
     - subtotal, IVA, ISR retenido y total;
     - moneda;
     - estatus (cobrada / por cobrar).
     Las notas de crédito van en negativo.
   - `Gastos_Recibidos`: una fila por compra o nota de crédito recibida del año. Columnas:
     - fecha;
     - UUID;
     - RFC y nombre del emisor;
     - plataforma y categoría;
     - subtotal, IVA acreditable y total;
     - acreditable (Sí/No, según `noAcreditable`).
     Las notas de crédito van en negativo.
5. **ZIP `MiConta_Respaldo_<año>.zip`**, generado en el navegador, que descarga los archivos ya guardados en el bucket `comprobantes`.
   - Una carpeta por mes con contenido (`05_Mayo` … `12_Diciembre`), con subcarpetas:
     - `01_Emitidas_XML_PDF`;
     - `02_Recibidas_XML_PDF`;
     - `03_Acuses_y_Pagos_SAT`.
   - Un archivo que falla al descargar no aborta el ZIP: se anota en `errores.txt` en la raíz y se avisa al terminar.
   - Se muestra el progreso ("Descargando 34 de 120").

## Definiciones (decisiones mías)

- **Ingresos de un mes:** la base de `isrClose(entries, mes)`, que ya existe: ventas cobradas en el mes, `total − vat + vatWithheld + isr` en MXN, con las notas de crédito restando. Se separa PF/PM según el RFC del receptor. Los ingresos anuales son la suma de los 12 meses. Así el libro anual cuadra con el panel mensual.
- **ISR pagado del mes:** se toma de `declaredPayment` del último acuse (ISR declarado, o el derivado del total), y solo cuenta si el estatus es `Pagada`. Con declaración complementaria (dos o más acuses en el mes) también se toma **el último acuse**, si está pagado; no se suman los anteriores. El libro anual marca esos meses con "Más de un acuse: revisa", por decisión del usuario. La columna muestra el ISR declarado en cualquier mes con acuse; el simulador solo resta los pagados.
- **ISR retenido del mes:** `isrClose(...).withheld`. Las ventas con impuestos pendientes quedan fuera, igual que en el cálculo mensual, y se avisan.
- **IVA declarado y saldo a favor IVA:** salen del acuse (`vat`, `favor`). Sin acuse, se usa el cálculo de `carryChain` marcado "provisional" en gris.
- **Compras del mes:** compras pagadas en el mes según `paidDate`, sin IVA (`total − vat + vatWithheld + isr`), en MXN, con las notas de crédito restando.
- **Redondeo:** `roundPesos` (art. 20 CFF: hasta 0.50 baja, de 0.51 sube), el mismo de los pagos mensuales, en lugar de ROUND_HALF_UP. Solo difieren en un 0.50 exacto. Si te equivoco, el costo es $1 en ese caso.
- **Dónde se guardan los ingresos adicionales:** en las preferencias de la cuenta (`ingresosAdicionales`, una lista `{id, anio, tipo, emisor, rfc, monto, isrRetenido}`), igual que `saldoInicial`. No hace falta tabla nueva, permisos ni recursos de Appwrite.
- **Librerías:** SheetJS en su versión oficial de `cdn.sheetjs.com` (0.20.x). No uso la 0.18.5 de npm, que no recibe correcciones; solo se escribe, no se leen archivos ajenos. Para el ZIP, `jszip`. Las dos se cargan con `import()` dinámico al pulsar el botón, para no engordar la carga inicial. No requiere cambios en la CSP: las descargas son a `*.cloud.appwrite.io` (ya permitido) y el archivo se entrega como blob.
- **Lógica pura** en un módulo nuevo `src/anual.ts`, probado en `tests/anual.test.mjs`. Reutiliza `isrClose`, `declaredPayment`, `latestByMonth`, `roundPesos`, `paidDate`, `rate` y `toMXN` de `cierre.ts`, sin duplicarlos. La vista va en `src/Anual.tsx` y las descargas en `src/exportar.ts`.

## Más decisiones mías (revisión del constructor)

- **Meses antes del alta:** se muestran en la tabla en gris, con sus cifras, pero **no** entran en el Total, la base anual, la tasa ni el simulador. Antes del alta no eras RESICO. Si hubo ventas en esos meses, el panel lo avisa: "Hay ingresos antes de tu alta en RESICO: revísalos con tu contador".
- **Meses sin ingresos después del alta:** siguen requiriendo acuse (declaración en ceros). Sin acuse aparecen como `Pendiente` y entran en el aviso. No lo tengo verificado; si no te aplica, es un aviso de más, no un error de montos.
- **Hojas de detalle del Excel:** incluyen las facturas **emitidas en el año**, que es el registro fiscal. Cada fila lleva la fecha de emisión, la fecha de pago o cobro, el mes que cuenta para impuestos, la moneda, el tipo de cambio, los importes originales y el total en MXN. El Resumen es por flujo de efectivo; la columna "mes que cuenta" permite cuadrarlo con un filtro.
- **ZIP:** las facturas se archivan por **mes de emisión** y entran las emitidas en el año. La carpeta `03_Acuses_y_Pagos_SAT` lleva los PDF de los acuses del mes, más `pagos.txt` con la fecha de pago en banco y el folio capturados. No se sube comprobante bancario aparte.

## No metas (pasos siguientes)

- Complementos de pago (tipo P), facturas canceladas, el ZIP de descarga masiva del SAT y el aviso de compras en efectivo: paso 2.
- Cambios a la API de Muse: paso 3.
- Gastos extranjeros, flujo libre real y categorías por línea de negocio: paso 4.
- Calcular el ISR de sueldos o intereses en la anual, y presentarla.

## Anti-metas

- Restar del ISR anual un pago mensual sin confirmar en banco.
- Avisar de acuses faltantes en meses anteriores al alta.
- Un respaldo ZIP que se corta en silencio: todo archivo faltante se reporta.
- Duplicar el cálculo mensual en el libro anual.

## Restricciones

- Textos en español, tema oscuro y estilos actuales (`style.css`).
- Aritmética `bigint` con `units()`; imports `.ts` en módulos probados.
- Las columnas nuevas de `acuses` van en `infra/resources.json` y se crean a mano en Appwrite; los acuses existentes las tienen vacías.
- Las filas y archivos siguen creándose con los permisos del dueño.
