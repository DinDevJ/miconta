# Préstamos («Te deben»)

miconta lleva los préstamos que haces de tu bolsa, como la tabla en papel con sus casillas «Pagado»: cuánto te deben, qué pagos van, cuál se atrasó y cuánto has cobrado de intereses. El préstamo no se mezcla con tus gastos, tus ingresos, «Tengo», el Neto, «Por cobrar» ni ninguna cifra fiscal.

Los ejemplos de esta guía usan datos inventados («Préstamo demo», $10,000 al 12% a 6 meses). Tus datos reales viven solo en tu cuenta de Appwrite, nunca en el repositorio.

## 0. Puesta en marcha (solo el dueño)

1. **Publicar la rama.** La sección solo aparece en producción después de fusionar la rama a `main` (Vercel despliega desde ahí).
2. **Crear la tabla `prestamos` en Appwrite.** Mientras falte, Finanzas dice «Falta crear la tabla prestamos en Appwrite (ver la guía de préstamos).» en «Te deben», y el resto de Finanzas sigue igual. Es igual que la tabla `metas`; tienes dos formas:
   - **Consola** (recomendada en el proyecto que ya existe, porque no vuelve a desplegar las funciones de Go):
     1. Databases › `miconta` › Create table, con id `prestamos` y nombre `Préstamos`.
     2. En Settings, activa **Row security**.
     3. En Permissions, agrega el rol «All users» (`users`) solo con **Create**, sin Read, Update ni Delete.
     4. Crea las columnas `creada` (string, tamaño 30, requerida) y `payload` (mediumtext, requerida).
   - **`infra/setup.mjs`**: crea la tabla desde `infra/resources.json` (`prestamosTable`) y revisa sus permisos, pero **también vuelve a desplegar** `leer-cfdi` y `gestionar-usuarios`. Necesita una llave de administración temporal, como en el paso 1 de la [puesta en marcha del paso 5](paso5-puesta-en-marcha.md). Bórrala al terminar.
3. **Nada más.** No hay variables nuevas en Vercel ni hay que redesplegar la función de Go. La herramienta `prestamos` del conector MCP usa las mismas variables que `/api/mcp`.

## 1. Cómo funciona

- **Cada préstamo es una fila** de la tabla `prestamos`, con permisos solo para ti (como las metas). Marcar un pago toca solo la fila de ese préstamo, sobre lo guardado en ese momento, así que dos pestañas no se pisan. Los préstamos no van en tus preferencias.
- **La tabla de pagos no se guarda: se calcula** siempre de los datos del préstamo (monto, tasa anual, plazo, día de pago y mes del primer pago). Es de pago fijo con interés sobre saldo, con centavos redondeados a la mitad hacia arriba, y el último pago absorbe el redondeo: la misma regla de la tabla en papel. Con tasa 0%, pagos iguales y el último se lleva el resto.
- **Lo que se guarda** es lo que marcas: un registro por pago marcado, con la fecha y el monto que de verdad llegaron.

## 2. Qué hace cada parte

### Finanzas › «Te deben»

Va justo después de «Tarjetas: por pagar y deuda». Una tarjeta por préstamo con:

- la persona, **«Te deben $X»** (total programado − lo que marcaste, nunca menos de $0) y la barra de lo pagado con su porcentaje en texto;
- el **próximo pago** (fecha y monto);
- el chip **«Atrasado»** si un pago con fecha pasada no está marcado (el del día de hoy todavía no), o **«Liquidado»** cuando lo marcado cubre el total;
- **«Ver tabla»** y, arriba, **«Agregar préstamo»**.

En el panel de la deuda sale **«Te deben $X»** aparte de Tengo, Debo y Neto: ese dinero no ha regresado, así que no se suma a ninguno.

### «Agregar préstamo»

A quién, monto, fecha en que prestaste, tasa anual (0 si no cobras intereses), plazo (1 a 120 meses), día de pago (el último del mes o un día fijo del 1 al 28), mes del primer pago (por defecto el siguiente a la entrega), de qué cuenta salió (opcional; nunca una tarjeta) y una nota. Mientras escribes ves el pago mensual y el total.

### «Ver tabla»

La tabla como la del papel: No., Fecha de pago, Monto del mes, Interés, Saldo restante y una **casilla «Pagado»** por fila, con el total y los intereses abajo.

- **Marcar** pone la fecha de hoy (México) y el monto del mes. **«Cambiar»** corrige la fecha y el monto que de verdad llegó; si es distinto, la fila lo dice («Pagaron $X; faltan $Y» o «$Y de más»). La tabla no se recalcula si pagan distinto, adelantan o abonan a capital.
- **Desmarcar** quita el pago.
- **«Intereses cobrados en <año>»**: el interés de la fila de cada pago marcado, por el año de la fecha en que se marcó. Es para tu contador.
- Desde ahí editas o eliminas el préstamo. El plazo no puede quedar por debajo de un pago ya marcado.

### Avisos del banco

En el detalle de un aviso de Movimientos, «¿Es de un préstamo?»:

- una **salida** (la transferencia con la que prestaste) se liga como la **entrega**;
- una **entrada** se liga a un **pago** (por defecto el primero sin marcar) y lo marca con la fecha y el monto del aviso.

Un aviso ligado queda como traspaso «Préstamo · <persona>»: fuera de gastos, ingresos, sobres, categorías, el calendario de gastos, la deuda de tarjetas y el panorama del consejero. **Desligar** (o desmarcar ese pago en la tabla) quita las dos marcas. Si borras un préstamo, sus avisos quedan sin marca de préstamo.

### Calendario de Finanzas

Los días de pago pendientes se marcan como los de tarjeta, con «Préstamo: <persona> $X».

### Tu asistente (MCP)

El conector MCP de solo lectura (`/api/mcp`) tiene la herramienta `prestamos`: por préstamo, la persona, las condiciones, cuánto te deben, lo pagado, el próximo pago, los atrasados, los intereses cobrados por año y la tabla, sin ids internos. No puede cambiar nada. Ver [Conectar tu propio asistente](mcp-asistente-propio.md).

## 3. Impuestos

miconta **no calcula impuestos** de los intereses que cobras. Los intereses de un préstamo pueden causar ISR (y otras obligaciones según tu régimen), aunque sea a un familiar. Pregúntale a tu contador cómo declararlos; «Intereses cobrados en <año>» en «Ver tabla» es la cifra para dársela.

## 4. Lo que no hace (todavía)

- Préstamos que **tú recibes** (deudas): solo los que das.
- Recalcular la tabla con pagos distintos, adelantos o abonos a capital.
- Otra moneda que no sea MXN, imprimir la tabla o generar un pagaré.
- Exponer los préstamos a la API de Muse.
