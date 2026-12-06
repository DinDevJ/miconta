# Cierre mensual de IVA con saldo a favor acumulado

Fecha: 2026-12-06. Estado: listo para aprobación.

## Intención

Que la declaración mensual de IVA sea "entrar al SAT y capturar lo que dice miconta". miconta calcula el IVA del mes por flujo de efectivo. Le resta el saldo a favor que viene arrastrando de meses anteriores y muestra las cifras listas para capturar. El arrastre oficial sale de lo que el usuario **realmente declaró**: nunca del cálculo de miconta, para no proponer un saldo que el SAT no reconoce. Ejemplo del usuario: en noviembre debe verse la tarjeta "Saldo a favor de octubre: $404".

Este cierre es también la base para la declaración anual, que queda fuera de este diseño.

## Metas

- Calcular el IVA del mes por **flujo de efectivo**:
  - IVA trasladado de ventas cobradas en el mes;
  - menos el IVA de compras pagadas en el mes;
  - menos el IVA que retuvieron los clientes;
  - más el IVA que el usuario retuvo a sus proveedores.
- Arrastrar el **saldo a favor** al mes siguiente y acreditarlo hasta agotarlo. El usuario siempre lo acredita: no hay devoluciones.
- El saldo arrastrado sale de lo **declarado**:
  - del acuse del mes anterior;
  - para el primer mes, de un saldo inicial capturado una sola vez.
- Avisar cuando el cálculo de miconta para un mes ya declarado no coincida con lo declarado: "Declaraste $X, miconta calcula $Y". El arrastre no cambia por eso.
- Leer el **método de pago** del CFDI:
  - **PUE** cuenta como pagada en su fecha de emisión;
  - **PPD** queda pendiente hasta que el usuario capture la fecha de cobro (ventas) o de pago (compras).
- Una tarjeta en el libro: "Saldo a favor de <mes anterior>: $N".

## No metas

- Devoluciones de saldo a favor.
- ISR (RESICO 626): es otra entrega.
- Declaración anual.
- Leer complementos de pago (REP) automáticamente: es otra entrega. Mientras tanto la fecha de pago de una PPD se captura a mano.
- Presentar declaraciones ante el SAT por API: a futuro, con aprobación previa. Hasta donde sabemos no hay una API pública del SAT para presentarlas; está por verificar.

## Anti-metas

- Que miconta proponga un saldo a favor que no coincide con lo declarado.
- Que cambie un saldo arrastrado en silencio.
- Que adivine un dato del acuse cuando es ambiguo. Se deja vacío y el usuario lo confirma, como hoy (`parseReceipt.ts`).
- Que cuente una factura PPD sin fecha de pago como cobrada o pagada.

## Enfoques considerados

- **A. Flujo de efectivo con fecha de pago (elegido por el usuario).** Se lee PUE/PPD del XML; las PUE usan su fecha de emisión y las PPD esperan una fecha capturada. Es correcto para declarar. Costo: hay que tocar la función `leer-cfdi`, con su redespliegue manual, y agregar el estado de pago a las compras.
- **B. Tratar todo como PUE por ahora.** Es más rápido, pero da cifras incorrectas en meses con PPD. Va contra la anti-meta principal.
- **C. Solo guardar lo declarado, sin calcular.** No cumple la intención.

## Decisiones

### Datos

- **Método de pago.** `leer-cfdi` devuelve `paymentMethod` (`PUE`/`PPD`) leído de `MetodoPago`. Se guarda en `Details` del payload como `paymentMethod`. No cambia el esquema de `facturas`.
- **Fecha de pago.** `Details.paidOn?: string` (YYYY-MM-DD).
  - PUE: se toma la fecha de emisión al importar.
  - PPD: queda vacía hasta que el usuario la capture.
  - Al marcar una venta como cobrada se pide la fecha; por defecto es hoy.
- **Compras.** Ganan el mismo estado de pago que las ventas, con la etiqueta "Pagada" en lugar de "Cobrada".
  - Mi decisión: reusar la columna `payment` (`abierta`/`cobrada`/`na`) con la etiqueta según la dirección, en vez de cambiar el esquema.
  - Una compra PUE se importa como `cobrada`, con `paidOn` igual a la emisión; una compra PPD, como `abierta`.
- **Facturas ya guardadas sin método.** Se vuelven a leer de su XML guardado, igual que hace hoy `recoverTaxes`. Si no tienen XML (capturas manuales con PDF), cuentan como PUE con un aviso "Revisa el método de pago".
- **Moneda.**
  - El cierre es en MXN.
  - Las facturas en otra moneda usan el `TipoCambio` del XML, que `leer-cfdi` devuelve como `exchangeRate`.
  - Si falta, la factura no entra al cierre y aparece un aviso para capturarlo.
  - Mi decisión: para PPD en otra moneda también se usa el `TipoCambio` del XML hasta que existan los complementos de pago. Va con aviso, porque el tipo de cambio correcto podría ser el de la fecha de pago (por verificar con el contador).
- **Saldo inicial.** Se guarda en las preferencias de la cuenta, junto a los demás ajustes de `src/settings.ts`, como `saldoInicial: { mes: 'YYYY-MM', monto: '404.00' }`: saldo a favor al cierre de ese mes. Se captura en Configuración.
- **Lo declarado.** La tabla `acuses` gana la columna `favor`: el saldo a favor resultante del periodo, decimal en texto, opcional.
  - Junto con la columna `vat` (IVA a pagar) que ya existe, define el resultado declarado del mes.
  - `parseReceipt.ts` intenta leer "saldo a favor" / "cantidad a favor" del acuse y lo deja vacío si es ambiguo.
  - El usuario lo confirma o lo corrige en el formulario del acuse.
  - Cambio de esquema en `infra/resources.json`; la columna se crea a mano en el proyecto existente.

### Cálculo del cierre del mes M

1. Facturas del mes por fecha de pago (`paidOn` en M), no por emisión.
   - Las notas de crédito (tipo `E`) restan, como hoy.
   - Las PPD sin `paidOn` no entran y se listan como "pendientes de fecha de pago".
2. Resultado del periodo:
   - IVA trasladado cobrado;
   - menos IVA retenido por clientes;
   - menos IVA acreditable pagado;
   - más IVA retenido a proveedores.
   - Usa la misma fórmula que `netVAT` en `model.ts`, pero filtrando por `paidOn`.
3. Saldo a favor que se trae a M:
   - si el mes anterior tiene acuse con `favor`, ese valor;
   - si el mes anterior es el del saldo inicial, el saldo inicial;
   - si el mes anterior no está declarado, se usa el cálculo de miconta para ese mes, marcado como **provisional**, con el aviso "Falta declarar <mes>".
4. Acreditamiento:
   - si el resultado es a cargo, se le resta el saldo que se trae, sin pasar de cero;
   - si el resultado es a favor, se suma al saldo que se trae.
5. Resultado: "IVA a cargo $X" o "Saldo a favor para el siguiente mes $Y".
6. Si M ya tiene acuse y lo declarado difiere del cálculo en más de $1, aparece el aviso de diferencia (umbral por redondeo, mi decisión). Lo declarado manda para el arrastre.

### Interfaz

- **Tarjeta en el libro:** "Saldo a favor de <mes anterior>: $N", con la etiqueta "provisional" cuando no viene de un acuse.
- **Panel "Cierre de IVA"** en la vista de impuestos. Muestra los conceptos en el orden en que se capturan en el SAT:
  - IVA trasladado cobrado;
  - IVA acreditable pagado;
  - retenciones;
  - saldo a favor de periodos anteriores acreditado;
  - resultado.
  - Además, la lista de facturas que afectan el mes y de las pendientes de fecha de pago.
  - Los nombres exactos de los campos del formulario del SAT están por verificar con el contador o con el portal. Se usarán textos claros y se ajustarán.
- **Marcar cobrada/pagada** pide la fecha. El detalle de la factura muestra el método (PUE/PPD) y la fecha de pago, editable.
- **Configuración:** campo "Saldo a favor inicial" (mes y monto).

### Decisiones tras la revisión del constructor (marcadas como decisión de Claude salvo que se indique)

- **Libro y cierre conviven** (decisión del usuario, opción B anterior).
  - El libro, la tarjeta "IVA acumulado" y los análisis siguen por fecha de emisión.
  - El cierre por flujo de efectivo es una vista aparte en Impuestos, más la tarjeta de saldo a favor.
- **Significado de `favor`.** Es el saldo a favor que queda para el siguiente mes, después de acreditar el saldo anterior. El arrastre es igual a `favor`, y el aviso de diferencia compara contra el paso 5. Reglas al leer un acuse:
  - `vat` > 0 con `favor` vacío: se declaró a cargo, el arrastre es 0;
  - `vat` = 0 con `favor` vacío: el arrastre es desconocido, se usa el provisional con aviso para completar el acuse;
  - ambos vacíos: también desconocido.
- **Varios acuses en un mes.** Cuenta el último cargado, que normalmente es la complementaria. Es la regla que ya usa la casilla de pago.
- **Saldo inicial.**
  - Si un mes tiene acuse y además es el mes del saldo inicial, manda el acuse.
  - Los meses anteriores a `saldoInicial.mes` se ignoran.
  - Sin saldo inicial, la cadena empieza en el primer mes con facturas, con saldo 0 y el aviso "Captura tu saldo a favor inicial".
- **Datos existentes.** No se migran en lote. Se derivan al leer y se guardan cuando el usuario edita o cuando se vuelve a leer el XML, como `recoverTaxes`:
  - el método sale del XML guardado;
  - una venta ya `cobrada` y PUE toma `paidOn` = emisión;
  - una venta ya `cobrada` y PPD sin `paidOn` aparece como pendiente de fecha;
  - las compras con `na` toman `cobrada` si son PUE o `abierta` si son PPD.
  - Para el cierre, "pagada" significa tener `paidOn`. Al desmarcar una factura como cobrada o pagada se borra su `paidOn`.
- **Notas de crédito (tipo `E`).** Siguen la misma regla de método y fecha de pago. Los tipos `P` y `T` no entran al cierre. Las facturas con tasa 0% o exentas aportan IVA 0, sin trato especial por ahora.
- **Compras no acreditables** (decisión del usuario).
  - `Details.noAcreditable?: boolean` en compras, desmarcado por defecto.
  - Se cambia con una casilla "No acreditable" en el detalle de la factura.
  - Una compra marcada no suma IVA acreditable al cierre ni retenciones a proveedores, y se lista aparte en el panel.
  - La tarjeta "IVA acumulado" del libro no cambia.
- **Capturas manuales (solo PDF).** El formulario pide el método, con PUE por defecto, y la fecha de pago, que por defecto es la emisión si es PUE. Una manual PPD sin fecha queda pendiente.
- **API de Muse.** La función deriva la dirección por RFC, como ya hace, y el estado y `paidOn` a partir del método, con la misma regla que el navegador.

## Restricciones

- Textos, errores y commits en español.
- Toda nueva fila o archivo conserva los permisos del dueño.
- Cambiar `functions/cfdi` exige un despliegue manual en Appwrite y conservar la ruta de la API de Muse.
- La API de Muse también debe guardar `paymentMethod`, `paidOn` y `exchangeRate`, para que lo que entra por Muse sea igual a lo importado en el navegador.
- Los montos son decimales en texto. Se calculan con aritmética exacta (centavos o racionales), nunca con `number` flotante para sumas fiscales.

## Para el constructor

- Cómo leer `favor` del texto del acuse: hay que ver ejemplos reales. Si no hay patrón seguro, el campo queda manual.
- Diseño visual del panel y de la tarjeta, siguiendo el estilo actual.
- Pruebas: fixtures de CFDI PUE y PPD, en moneda extranjera, y una cadena de 3 meses con saldo inicial, mes declarado, mes sin declarar y diferencia.
