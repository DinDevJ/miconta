# Préstamos que hace el dueño («Te deben»)

## Para qué

El dueño presta dinero de su bolsa a familiares: el primero es un préstamo a plazo fijo con interés anual sobre saldo y pago el último día de cada mes. Hoy lleva la tabla en papel con casillas «Pagado» (los datos reales no van en el repositorio). Quiere llevarla en miconta y dejar el papel: saber cuánto le deben, qué pagos van, cuál se atrasó, y que el préstamo no ensucie sus gastos ni sus ingresos.

## Metas

- Registrar un préstamo y generar su tabla de pagos **idéntica a la del papel** (ver «Cálculo»).
- Marcar cada pago como pagado (con la fecha y el monto que de verdad llegó), igual que la casilla del papel, y desmarcarlo.
- Ver en Finanzas «Te deben $X», el avance y el próximo pago; chip «Atrasado» si un pago vencido no está marcado.
- Ligar avisos del banco: la transferencia con la que salió el dinero y cada pago recibido. Un aviso ligado no cuenta como gasto ni como ingreso.
- Marcar en el calendario de Finanzas los días de pago pendientes.
- Que su asistente (MCP) pueda leer sus préstamos.

## No metas

- Cálculo de impuestos de los intereses. Solo se muestran «Intereses cobrados en <año>» para dárselos a su contador.
- Préstamos que el dueño **recibe** (deudas); solo los que da.
- Recalcular la tabla si pagan distinto, adelantan o abonan a capital (v1: la tabla queda fija; ver «Pagos distintos»).
- Otra moneda que no sea MXN. Imprimir o generar un pagaré.
- Exponer préstamos a la API de Muse (después, si lo pide).

## Anti-metas

- Que la transferencia del préstamo aparezca como gasto o que los pagos aparezcan como ingreso (sobres, categorías, calendario de gastos, panorama del consejero).
- Que «Te deben» se sume a «Tengo» o al Neto: ese dinero no ha regresado.
- Que se mezcle con «Por cobrar» (facturas) o con cualquier cifra fiscal.
- Cifras distintas a las del papel.

## Cálculo (amortización con pago fijo, centavos con redondeo a la mitad hacia arriba)

- `r = tasa / 12` (tasa anual en %, p. ej. 12 → 0.12/12).
- `pago = redondear(P · r / (1 − (1 + r)^−n))` a centavos.
- Para cada mes i: `interés_i = redondear(saldo · r)`; `pago_i = pago` salvo el último, que es `saldo + interés_n` (absorbe el redondeo); `saldo = saldo + interés_i − pago_i`.
- Tasa 0% → pagos iguales `P / n` redondeados hacia abajo, el último absorbe el resto, interés 0.
- La tabla en papel del dueño (hecha con esta misma regla) se reproduce centavo por centavo; se comprobó fuera del repositorio. Las pruebas usan condiciones falsas con su tabla calculada aparte ($10,000 al 12% a 6 meses: pago $1,725.48, intereses $100.00, $83.75, $67.33, $50.75, $34.00, $17.08; saldos $8,374.52, $6,732.79, $5,074.64, $3,399.91, $1,708.43, $0.00; último pago $1,725.51; total $10,352.91; intereses $352.91).
- Montos en millonésimas `bigint` como el resto de miconta; tasa como texto decimal.
- Fechas: «último día del mes» o un día fijo 1–28; el primer pago es un mes AAAA-MM elegido (por defecto el mes siguiente a la entrega).

## Datos (decisión del constructor: tabla propia, como `metas`)

- Tabla Appwrite `prestamos` (`creada` + `payload` mediumtext, `rowSecurity`, solo `create("users")`, permisos del dueño por fila, listas con `filaDelDueno`). Se crea en producción como se hizo con `metas` y se agrega a `infra/resources.json`/`setup.mjs`.
- `Prestamo`: `id`, `persona` (texto, máx. 80), `monto`, `entregado` (fecha), `tasa` (% anual, 0–100, hasta 2 decimales), `meses` (1–120), `dia` (`'ultimo'` o 1–28), `primerPago` (AAAA-MM), `cuentaId?` (de dónde salió), `nota?`, `salidaId?` (aviso de la transferencia), `pagos: { no, fecha, monto, movimientoId? }[]` (un registro por pago marcado; `no` 1..n), `creada`.
- La tabla de pagos **no se guarda**: se calcula siempre de los datos del préstamo.
- Lógica pura en `src/prestamos.ts` con pruebas; lectura tolerante como `readMeta`.

## Pagos distintos (v1)

- Marcar pone por defecto la fecha de hoy (México) y el monto del pago del mes; ambos se pueden cambiar.
- «Te deben» = total programado − suma de lo marcado (nunca < 0). Capital pendiente e intereses salen de la tabla según los pagos marcados.
- Si lo marcado difiere del pago del mes, la fila lo dice («Pagaron $X; faltan $Y» o «$Y de más»). La tabla no se recalcula.
- Pagado completo cuando la suma marcada ≥ total programado: chip «Liquidado».

## Avisos del banco

- Desde el detalle de un aviso en Movimientos: «Es del préstamo a <persona>»: una salida se liga como la entrega (`salidaId`); un ingreso se liga a un pago (por defecto el primero sin marcar) y lo marca con la fecha y el monto del aviso.
- El aviso ligado se clasifica como traspaso con la etiqueta «Préstamo · <persona>» (marca en el `payload` del aviso, como la respuesta de una cajita), así queda fuera de gastos, ingresos, sobres, categorías y calendario de gastos, y de la deuda de tarjetas. Desligar o desmarcar quita las dos marcas.
- Un préstamo borrado deja sus avisos sin marca de préstamo.

## Interfaz

- Finanzas: sección «Te deben» (después de `DeboCard`), una tarjeta por préstamo: persona, «Te deben $X», `<progress>` de lo pagado con su porcentaje en texto, próximo pago (fecha y monto), chip «Atrasado» (pago con fecha pasada sin marcar) o «Liquidado», y «Ver tabla». Botón «Agregar préstamo». En `DeboCard`, línea «Te deben $X» aparte de Tengo/Debo/Neto.
- «Ver tabla»: diálogo con la tabla como el papel (No., Fecha de pago, Monto del mes, Interés, Saldo restante, Pagado) con una casilla real por fila, total e intereses, y «Intereses cobrados en <año>». Editar y eliminar el préstamo desde ahí.
- Diálogo «Agregar préstamo» con vista previa del pago mensual y del total mientras se escribe.
- Calendario de Finanzas: días de pago pendientes marcados como los de tarjeta, con «Préstamo: <persona> $X».
- Mismo sistema de diseño (chips con texto, ≥ 12 px, sin atributo `style`, CSP intacta, accesible con teclado), en español.

## MCP

- Herramienta de solo lectura `prestamos` en `/api/mcp`: por préstamo, persona, condiciones, te deben, pagado, intereses cobrados por año, próximo pago, atrasados y la tabla. Sin ids internos.

## Restricciones

- Las del proyecto (CLAUDE.md): español, permisos del dueño en cada fila, `filaDelDueno`, módulos puros probados, `npm run build` y `api/` versionado, arnés visual tras cambios de UI, datos de prueba falsos (nada del dueño real: ni nombres ni sus montos o condiciones; usar «Préstamo demo» y montos genéricos).

## Lo que queda al constructor

Nombres de funciones y componentes, cómo se guarda la cola (como `useMetas`), dónde exactamente va la marca en el aviso, el texto fino de los mensajes y la distribución del diálogo en celular.
