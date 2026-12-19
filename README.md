# miconta

Libro mensual de compras y ventas para México. Cada persona entra con su correo y contraseña, conserva sus archivos originales y consulta únicamente sus facturas. La fecha de emisión determina el mes del registro.

## Uso

1. Activa la cuenta creada por tu administrador, entra con tu contraseña y selecciona **Importar factura**.
2. Elige compra o venta y carga los archivos de un comprobante. Se admite un XML CFDI 3.3 o 4.0 de ingreso o egreso, un PDF o ambos, o el XML de un complemento de pago (ver *Reglas CFDI*). Para un PDF solo, captura los datos manualmente.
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
- **ISR RESICO (régimen 626 en Configuración):** ingresos cobrados en el mes sin IVA, por la tasa del art. 113-E LISR según el total del mes (1% hasta $25,000; 1.1% hasta $50,000; 1.5% hasta $83,333.33; 2% hasta $208,333.33; 2.5% hasta el límite de RESICO: $3,500,000 en 2026 o antes, $5,000,000 desde 2027 por el DOF 13-11-2026, según el año del mes), menos el ISR que te retuvieron. Verifica las tasas con tu contador.
- **Un mes con acuse queda congelado:** se muestran el IVA, el ISR y el total del acuse. Si el acuse no trae ISR, se toma total − IVA (marcado "derivado del total"). Un IVA vacío en el acuse se muestra pendiente, no como $0.
- Si lo declarado difiere del cálculo en más de $1, el panel lo avisa. Verifica los nombres de los campos con tu contador o en el portal del SAT.

## Libro anual

La vista **Libro anual**, junto a *Libro mensual*, muestra el año elegido con el selector `‹ 2026 ›`. Es para preparar la declaración anual de RESICO (régimen 626). Verifica las cifras con tu contador.

- **Fecha de inicio de actividades:** se captura en Configuración. Los meses anteriores aparecen en gris con el estatus *Antes del alta* y no entran en el Total, la base, la tasa ni el simulador, ni generan avisos de acuse faltante. Si hubo ventas en esos meses, el libro lo avisa. Sin fecha de alta, ningún mes queda fuera.
- **Estatus de cada mes:** *Pendiente* (sin acuse), *Presentada sin pago* (el acuse no está marcado como pagado o le falta la fecha de pago o el folio) y *Pagada*. Cuenta siempre el **último acuse** del mes. Un mes con dos o más acuses lleva la marca "Más de un acuse: revisa".
- **Pago del acuse:** en el panel *Declaración mensual del SAT* del libro mensual, al marcar **Ya pagué este mes** se capturan la fecha de pago en banco y el folio de operación. Sin los dos, el mes no cuenta como pagado. Las columnas `paidOn` y `folio` de la tabla `acuses` se crean a mano en un proyecto existente de Appwrite.
- **Tabla de enero a diciembre:** ingresos cobrados sin IVA separados en persona física y persona moral (RFC del receptor de 13 o 12 caracteres), ISR, ISR retenido, IVA declarado, saldo a favor de IVA y compras del mes. Los ingresos de cada mes son la base del panel *Pago mensual al SAT*, así que ambos cuadran. En los meses, la columna *ISR del acuse* muestra el ISR declarado con su estatus. La fila **Total** de esa columna suma solo el ISR de los meses *Pagada* (marcado "pagado"). Sin acuse, el IVA sale del cálculo y se marca como provisional.
- **Simulador del ISR anual (art. 113-F LISR):** la tasa se aplica al total de ingresos del año, no por tramos: 1.00 % hasta $300,000; 1.10 % hasta $600,000; 1.50 % hasta $1,000,000; 2.00 % hasta $2,500,000; 2.50 % hasta el límite de RESICO ($3,500,000 en 2026 o antes; $5,000,000 desde 2027 por el DOF 13-11-2026). Por encima del límite del año elegido avisa "Superas el límite de RESICO". El saldo estimado es el ISR causado menos el retenido menos el ISR mensual **pagado en banco**, en pesos enteros: a cargo, a favor o sin saldo. Un acuse presentado sin pago nunca se resta. Una barra avisa desde el 90 % de $300,000, porque al pasarlos sube la tasa de todo el año.
- **Ingresos adicionales del año:** intereses y sueldos, con quien los emite, el monto y el ISR retenido. Se capturan en Configuración y se muestran aparte: no entran en la base de RESICO.
- **Descargas:** se generan en el navegador, sin pasar por otro servidor.
  - **Excel** `MiConta_Anual_<año>.xlsx`, con las hojas `Resumen_Anual` (tabla, Total y simulación), `Ingresos_Emitidos` y `Gastos_Recibidos` (facturas emitidas en el año; notas de crédito en negativo). En gastos, una compra no acreditable conserva su IVA y acredita $0.
  - **Respaldo ZIP** `MiConta_Respaldo_<año>.zip`, con una carpeta por mes de emisión (`05_Mayo`) y las subcarpetas `01_Emitidas_XML_PDF`, `02_Recibidas_XML_PDF` y `03_Acuses_y_Pagos_SAT` (acuses y `pagos.txt` con la fecha y el folio de pago). Un archivo que no se descarga no corta el respaldo: se anota en `errores.txt` y se avisa al terminar.

## Finanzas del negocio

Estas herramientas responden si el negocio va bien, no cuánto pagas al SAT. Ninguna cambia una cifra fiscal.

- **Gastos del extranjero:** en **Subir factura**, elige compra, carga el PDF del cobro y marca **Gasto del extranjero (sin factura mexicana)**. Sirve para servidores, dominios o APIs que te cobran desde otro país. Captura el proveedor, el concepto, la fecha del cobro y el total. La moneda es MXN por omisión (captura lo que te cobró tu banco en pesos); si eliges otra, escribe el total en esa moneda y el tipo de cambio que te aplicó tu banco (obligatorio). Al marcar la casilla, la plataforma pasa a *Otra* y la clasificación a *Servicio*; puedes cambiarlas. Se guarda como compra pagada en esa fecha, sin IVA ni ISR, no acreditable y con el chip **Extranjero**.
  - Cuenta para tu flujo de dinero, pero queda fuera de todo cálculo fiscal: total de Compras, IVA acumulado, pago mensual al SAT (IVA e ISR), libro anual, simulador y gráficas del mes y de Inicio. Bajo el total de Compras (Libro mensual e Inicio) se muestra aparte: "Gastos del extranjero: … (fuera de impuestos)", y no entra en el conteo de comprobantes.
  - En el Excel aparece con estatus `Extranjero` e importes en 0. En el respaldo ZIP sus archivos van en la carpeta `04_Gastos_extranjero` del mes.
  - La marca no se puede quitar ni poner después de capturar. Para corregir, borra el gasto y captúralo de nuevo.
  - Siempre está pagado: en el detalle puedes cambiar la fecha de pago, pero no volver a marcarlo por pagar. El detalle lo muestra como *Gasto del extranjero*, sin método de pago, y nunca pide completar impuestos.
- **Líneas de negocio:** son los proyectos o áreas de tu negocio. Se definen en **Configuración › Líneas de negocio** (de 1 a 60 caracteres, sin repetidas; la lista puede quedar vacía). **Sin línea** está reservado: es el nombre de las facturas sin línea. Si al pulsar **Guardar** dejaste texto en la caja de agregar, se agrega antes de guardar (lo mismo en Plataformas). Cada venta y compra, extranjeras incluidas, tiene un selector **Línea de negocio** opcional en la captura y en el detalle; sin valor queda en **Sin línea**. En el Libro mensual, el filtro junto al buscador solo reduce la lista: los totales del mes no cambian. Si borras una línea de Configuración, las facturas que ya la tienen la conservan.
- **Por línea de negocio** (Libro mensual, con las gráficas del mes): por cada línea, los ingresos cobrados y los gastos pagados en el mes, sin IVA y en MXN (un gasto extranjero cuenta por su total), y la utilidad. Usa la fecha de pago, como el cierre de IVA: un anticipo cobrado antes de emitir la factura cuenta en el mes del cobro. Las facturas sin tipo de cambio o con impuestos pendientes no se suman y se avisa cuántas son. El pago al SAT no se reparte entre líneas.
- **Flujo libre real** (Inicio): lo que te quedó en el mes después de pagar: Cobrado − Proveedores − Extranjero − SAT, en MXN, con el chip **Positivo** o **Negativo** (**Sin movimientos** si en el mes no hubo cobros, pagos ni pagos al SAT), el acumulado de enero al mes elegido y una gráfica de los últimos 6 meses.
  - Usa el total con IVA, porque es el dinero que entró o salió, en el mes de la fecha de pago (aunque la factura se haya emitido en otro mes, antes o después). Las facturas por cobrar o por pagar no cuentan, las notas de crédito restan y las canceladas quedan fuera.
  - Las facturas en otra moneda sin tipo de cambio no se suman y se avisa cuántas son.
  - **SAT** suma cada acuse marcado como pagado con fecha de pago y folio, incluidas las complementarias, en el mes de su pago en banco.
- **Finanzas** (menú lateral; en celular reemplaza a *Cobros* en la barra inferior, y *Por cobrar* sigue en el selector del Libro mensual y en Inicio): tus cuentas y apartados (cajitas) con el saldo que ves en la app de tu banco. miconta no se conecta a tus bancos ni te pide tus claves. Solo pesos mexicanos.
  - Cada cuenta tiene nombre, institución y tipo (cuenta o apartado). Un apartado puede tener cuenta madre, que solo lo agrupa en pantalla. La marca **Apartado para impuestos** señala el dinero guardado para el SAT.
  - **Actualizar saldos** pide el mes (el actual por omisión; no acepta meses futuros) y un monto por cuenta; acepta montos como `1,000.50`, `$1,000` o con espacios. Un monto inválido se marca en su campo, con el nombre de la cuenta. Se guarda un saldo por cuenta por mes. En una cuenta con apartados escribe el saldo disponible, sin contar sus apartados: cada uno se suma aparte.
  - El resumen muestra el total, lo que está en apartados y el apartado para impuestos frente al próximo pago al SAT de Inicio: "Te alcanza" o "Te faltan $X", marcado "provisional" si el mes del pago sigue en curso o su saldo a favor es provisional. Sin régimen RESICO (626) y sin acuse no compara y pide configurarlo; sin ninguna cuenta marcada como *Apartado para impuestos*, solo muestra la ayuda para marcar una.
  - La evolución del total cubre hasta 12 meses. Un mes sin saldo usa el último de cada cuenta, y una cuenta empieza a contar desde su primer saldo.
  - Borrar una cuenta borra su historial; sus apartados se quedan, sin cuenta madre. Todo se guarda en las preferencias de tu cuenta de Appwrite (`prefs.finanzas`).
  - Cada cambio se aplica sobre lo último guardado, así que una pestaña abierta desde antes no borra los saldos o cuentas que capturaste en otro dispositivo.
- **Deuda, rendimientos y cajitas** (Finanzas): arriba de Finanzas, **Por pagar en <mes>** dice lo que pagas de tarjetas en el mes más próximo, contando cada tarjeta en el mes de su **corte** aunque su fecha límite caiga el mes siguiente (también en Inicio): los pagos de ese mes, los siguientes abajo, un pago vencido con chip *Vencido* y una tarjeta sin datos como *sin monto*. Debajo, la **deuda total con compras a meses**: tócala (o usa Enter) para desplegar la deuda de cada tarjeta, que empieza cerrada. A la derecha (debajo en celular), **Tengo**, **Debo**, **Neto** con **+$X vs el mes pasado** (solo con saldos capturados) y lo que te generan tus cajitas al mes.
  - Orden de Finanzas: arriba **Total**, **En apartados** y **Apartado para impuestos**; luego **Tarjetas: por pagar y deuda**, **Tus gastos por día**, **Tarjetas**, **Sobres**, **Gastos por categoría**, **¿Vas para arriba?**, **Evolución del total**, **Cuentas** y, al final, **Movimientos**. Los pendientes de cajita, si hay, van antes de todo.
  - Nu, BBVA y Mercado Pago se muestran con su logotipo (en `public/bancos/`, tomados de Wikimedia Commons y de `simple-icons`); el de Mercado Pago es solo un ícono y va acompañado de «MP». Los demás bancos, Banco del Bienestar incluido, con su insignia de texto.
  - La deuda de una tarjeta es la que capturas en **Actualizar saldos**; ya incluye lo que falta de tus **compras a meses**. Estas solo informan ("de eso, $X a meses por facturar") y ajustan **Pagar ~$X**. Se agregan con **Compras a meses** (concepto, monto, meses, fecha, primer mes y, opcional, la **mensualidad del banco**: el «pago requerido» de tu estado de cuenta, porque algunos bancos la redondean y la última mensualidad se lleva el resto), y puedes ligarlas al aviso de la compra.
  - **Anotar lo de mi próximo pago** (en cada tarjeta con día de corte y de pago) guarda la cifra de tu banco para el periodo por pagar. Hasta el día del corte anota lo que llevas gastado: se le suman las compras que lleguen con aviso después y tus mensualidades a meses. Después del corte anota el «pago para no generar intereses» de tu estado de cuenta: sale como **Pagar $X** con chip *capturado* (menos los pagos que ya hiciste) y, si es mayor que tus avisos y compras a meses registradas, se dice cuánto no tiene aviso.
  - En una cuenta o apartado puedes capturar el **rendimiento** anual (`13`, `13%` o `13.5`; con coma da error). El saldo se estima día a día y lleva un chip: **estimado**, **desactualizado** o **capturado**.
  - Los avisos de cajita de Nu ("Agregaste/Retiraste dinero de tu cajita") traen el monto oculto: aparecen como **Pendientes**, donde tecleas el monto y la cajita, o eliges **Ya está en mi saldo** o **No era de mis cajitas**. Nunca cuentan como gasto ni ingreso.
  - Solo cuentan los avisos posteriores a la fecha de tu último saldo capturado.
- **Tus gastos por día** (Finanzas): un calendario tipo GitHub de un año, con cada día coloreado según lo que gastaste (solo gastos que llegan por avisos del celular) y los días en que toca pagar una tarjeta o al SAT marcados con ◇. Llega hasta el fin del mes siguiente. Al pasar el cursor sale el día escrito («jueves 17 de diciembre de 2026») con lo que gastaste; al tocarlo, la lista de gastos.
- **¿Vas para arriba?** (Finanzas): el flujo libre de los últimos 12 meses con una línea de tendencia de los meses cerrados y la frase «Tu flujo libre va subiendo/bajando ~$X al mes» o «va estable».

## Movimientos, sobres y consejero

Los avisos bancarios del celular (Message487) entran como movimientos clasificados en Finanzas, con tarjetas, sobres y un consejero con Claude (Telegram, informe diario y conector MCP). Un gasto del que el banco no avisó (por ejemplo, una compra con la tarjeta de Mercado Pago) se anota con **Agregar gasto** (arriba en Inicio y en Finanzas, junto a «Actualizar saldos», o en Movimientos; «Guardar y anotar otro» anota varios seguidos) y cuenta como cualquier otro gasto; con una tarjeta de crédito se puede anotar **a meses**, sin o con intereses, y queda en «Compras a meses» ligada al gasto (un aviso de compra con tarjeta se marca igual desde su detalle con «Fue a meses»); para eso la tabla `movimientos` da permiso de crear a los usuarios (ver la guía del paso 5). Los pasos de instalación, variables y tokens están en [docs/paso5-puesta-en-marcha.md](docs/paso5-puesta-en-marcha.md). Las funciones de Vercel se escriben en `api-src/` y `npm run build` las empaqueta en `api/` (versionado).

Limitación de esta versión: cada sobre muestra lo que debió ir según tu reparto, pero no lo compara con lo que de verdad se movió; todos los traspasos salen como «Sin identificar».

## App y notificaciones

miconta se puede instalar en el celular (Chrome › ⋮ › «Instalar app»). En Configuración › «Notificaciones en este dispositivo» › «Activar» recibes una notificación, sin montos, por cada aviso de cajita de Nu que queda pendiente; al tocarla se abre Finanzas en ese pendiente. Puesta en marcha en [docs/paso6-app-y-notificaciones.md](docs/paso6-app-y-notificaciones.md).

## Apariencia

La app sigue el diseño de una app de banco y tiene modo claro y oscuro. La preferencia de tema (`Sistema`, `Claro` u `Oscuro`) se guarda solo en el dispositivo (`localStorage['miconta-tema']`), se cambia con el botón de la barra superior o en **Configuración › Apariencia**, y se aplica antes de que cargue React para evitar parpadeos.

La pantalla **Inicio** muestra el próximo pago al SAT del mes que vence (cuando ese mes ya está pagado, con fecha y folio, o va en $0 por pagar con todas sus cifras, se reduce a una tarjeta chica **Estás al corriente con el SAT** con el IVA a favor para el mes siguiente, si hay, y *Ver cierre*), los pasos pendientes de configuración, ventas, compras y por cobrar, la gráfica de los últimos 6 meses, las ventas por plataforma y los movimientos recientes. Las facturas con impuestos pendientes o en moneda extranjera sin tipo de cambio no se suman en las gráficas y se avisa cuántas quedaron fuera.

### Capturas de revisión visual

Con la app compilada, el arnés `tests/visual/` sirve `dist/` con los mismos encabezados (CSP) de `vercel.json`, simula Appwrite con datos falsos y guarda capturas en claro y oscuro, en escritorio (1360 px) y celular (390 px). Falla si la consola registra una violación de CSP o un error, o si una vista no se puede abrir. Requiere Playwright (preinstalado en el entorno de desarrollo; no es dependencia del proyecto).

```sh
npm run build
node tests/visual/capturas.mjs /ruta/de/salida                 # todas las vistas
node tests/visual/capturas.mjs /ruta/de/salida inicio mensual  # solo algunas
COMPLETA=1 node tests/visual/capturas.mjs /ruta/de/salida      # página completa
SIN_EXTRANJERO=1 node tests/visual/capturas.mjs /ruta/de/salida # datos sin gastos del extranjero
node tests/visual/capturas.mjs --cifras                         # cifras fiscales visibles, en JSON
node tests/visual/capturas.mjs --comprobar                      # cifras idénticas con y sin extranjeros
```

Vistas: `acceso`, `inicio`, `mensual` (incluye `mensual-graficas-*`), `anual`, `finanzas` y `configuracion`. `inicio` también captura `inicio-al-corriente-*`: el mes del pago al SAT con su acuse pagado, que debe dar la tarjeta chica «Estás al corriente con el SAT» y no la grande. `finanzas` siempre se captura en página completa; también abre **Actualizar saldos** (`finanzas-saldos-*`) y guarda un saldo, que la simulación de las preferencias conserva en memoria. También anota un gasto a mano con **Agregar gasto** (`finanzas-gasto-*`: el diálogo, la fila sembrada con «Anotado a mano», el detalle al corregir y Mercado Pago Demo con «Solo lo que anotaste a mano»), lo corrige y lo elimina, revisando el POST con los permisos del dueño, el PATCH y el DELETE. El «Agregar gasto» del título de Finanzas (`finanzas-titulo-*`, `finanzas-gasto-titulo-*`) y el de Inicio (`inicio-gasto-*`, visible sin hacer scroll) anotan dos gastos seguidos con «Guardar y anotar otro»: dos POST con ids distintos, el diálogo abierto tras el primero con «Gasto anotado …», la misma cuenta y fecha y el monto vacío, y al cerrar el aviso «Anotaste 2 gastos …» y los avisos recargados. Después anota un gasto **a meses con intereses** (`finanzas-gasto-meses-*`): con débito el campo no sale y al cambiar a débito se quita con aviso, la mensualidad es obligatoria, el texto en vivo da mensualidades, total e intereses, y al guardar hay exactamente 1 POST y 1 PATCH /account/prefs con la compra ligada por `movimientoId`, «Pagar ~$X» sube solo la mensualidad, «Debo» dice cuánto son intereses (`finanzas-debo-intereses-*`), «Compras a meses» lo lista con total e intereses (`finanzas-msi-intereses-*`), editar lo precarga (`finanzas-gasto-meses-editar-*`) y volver a De contado lo borra tras confirmar. «Fue a meses» (`finanzas-fue-a-meses-*`) marca a 3 meses un aviso de compra con tarjeta del mes anterior con un solo PATCH, y un gasto desde la cuenta (pago de CFE) no ofrece el botón. En Inicio (`inicio-gasto-meses-reintentar-*`) el PATCH de las prefs falla a propósito: debe avisar «El gasto se guardó, pero no pude guardar la compra a meses: …» y el reintento deja 1 POST, 1 PATCH correcto y la compra ligada. Al final de Inicio, otra sesión borra Mercado Pago Demo antes de guardar un gasto a meses: el gasto se guarda (1 POST), el diálogo lo dice y no ofrece un reintento imposible. En Finanzas también revisa que el texto en vivo y «Quité "a meses"» estén montados antes de llenarse, que eliminar un gasto sin compra a meses no escriba las prefs y que eliminar uno que otra sesión puso a meses borre esa compra. Además captura el mapa de cuentas (`finanzas-mapa-*`), revisa que los apartados queden a la altura de su cuenta madre (escritorio) o con sangría debajo de ella (celular) y pulsa «Bajar Cuenta Demo»: el orden nuevo debe verse, guardarse y dejar el foco en un botón de esa cuenta. Luego, con GET y PATCH /account/prefs lentos (400 ms), pulsa tres veces seguidas «Subir» en la última tarjeta: la vista debe cambiar antes de que termine el primer guardado, hacer tres PATCH en orden con el último en el orden final y dejar el foco en «Bajar»; después un «Bajar» con el PATCH fallando debe mover la tarjeta al instante, avisar el error y regresarla a su lugar. En las capturas de página completa en celular, la barra inferior fija aparece a media página: es un artefacto de la captura. Además, `pendiente` y `pendiente-registrado` abren el enlace `/?pendiente=<id>` de la notificación sin sesión (un pendiente por contestar y uno ya registrado). `movimientos` (solo celular, 390 px, con pantalla táctil) desliza con el dedo un aviso ignorado de Movimientos, captura la fila abierta con «Eliminar» (`movimientos-deslizar-*`), revisa que un gasto no se desliza ni un scroll vertical la abre, y elimina el aviso (primero con el borrado fallando, que debe mostrar el error). En `configuracion` también captura «Notificaciones en este dispositivo» (`configuracion-*-notificaciones`) y revisa que la casilla del rendimiento diario esté marcada por defecto, se desmarque guardando con PATCH /account/prefs y vuelva a marcarse. El servidor del arnés sirve `.webmanifest` como `application/manifest+json` y `.png` como `image/png`, igual que Vercel.

Los datos falsos traen dos líneas de negocio, un gasto extranjero en USD con tipo de cambio y otro en MXN, un acuse pagado con folio, y una cuenta con un apartado hijo y un apartado para impuestos, con saldos en 3 meses. `--cifras` lee las cifras fiscales que se ven en pantalla: Inicio (próximo pago al SAT, Ventas, Compras, Por cobrar), Compras, Ventas, IVA acumulado y A pagar al SAT de los 6 meses del Libro mensual, y la tabla, el simulador y los avisos del Libro anual. No lee los conteos de comprobantes, porque un gasto extranjero se lista entre las compras. `--comprobar` corre `--cifras` con y sin `SIN_EXTRANJERO=1` y falla si alguna cifra cambia o si los datos no traen gastos extranjeros.

## Desarrollo

Frontend en React, TypeScript y Vite. Appwrite Cloud gestiona cuentas, filas privadas, archivos y la función Go que lee los CFDI. Requiere Node.js 22.13 o posterior y npm.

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

## Reglas CFDI

- **Complemento de pago (tipo `P`):** al importar su XML (en el diálogo normal, en el ZIP del SAT o desde Muse) marca como cobrada o pagada cada factura relacionada que ya esté en tu cuenta, con la fecha de `FechaPago`. No se guarda como movimiento ni suma a ningún total: su XML se adjunta a cada factura pagada como `complemento-<8 primeros del UUID>.xml`. Si la factura ya tenía otra fecha de pago, se usa la del complemento y se avisa "Cambió la fecha de pago de <UUID>: <antes> → <después>" (Muse no muestra este aviso). Si ninguna factura relacionada existe, se rechaza con "Primero carga la factura <UUID>".
- **Parcialidades:** un pago con `NumParcialidad` mayor a 1 o con `ImpSaldoInsoluto` mayor a 0 no marca la factura como pagada; solo avisa "Pago parcial: captúralo a mano". Captura la fecha en el detalle cuando quede liquidada.
- **Canceladas:** se marcan en el detalle (**Cancelada en el SAT**, con la fecha) o con los metadatos del SAT. Una factura cancelada se conserva tachada, pero queda fuera de todo: totales del libro, IVA acumulado, pago mensual al SAT (IVA e ISR), libro anual, simulador y Excel (donde aparece con estatus `Cancelada` e importes en 0). Al quitar la marca vuelve a contar.
- **Efectivo:** una compra de ingreso (tipo `I`) con forma de pago `01` y total mayor a $2,000 en pesos muestra el aviso "Pagada en efectivo por más de $2,000: puede no ser deducible ni acreditable". Solo avisa: decide tú si la marcas como no acreditable.
- **Forma de pago en facturas anteriores:** las facturas guardadas antes de esta regla no tienen forma de pago. Al cargar el pago mensual al SAT (la tarjeta *A pagar al SAT* del libro mensual), miconta vuelve a leer una vez el XML de las compras de ingreso que no la tienen. En cualquier factura con XML puedes pulsar **Leer forma de pago del XML** en el detalle.
- **Importar ZIP del SAT:** en **Importar factura**, el botón de descarga masiva acepta el `.zip` que descargas del portal del SAT o un archivo de metadatos `.txt` suelto. Requiere tu RFC en Configuración.
  - El ZIP puede traer los XML en cualquier carpeta (máximo 2,000 XML por archivo) y uno o más `.txt` de metadatos. Se ignoran carpetas, archivos ocultos y otros tipos.
  - Cada XML se lee con la función `leer-cfdi`. Si lo emitiste tú es venta, si lo recibiste es compra, y si no es de tu RFC se omite. Las facturas nuevas quedan **Por revisar**, con el estado de pago según el método (PUE pagada en su fecha, PPD por pagar). Un UUID que ya existe no se toca.
  - Los complementos de pago se aplican después de guardar las facturas del mismo ZIP, y los metadatos al final.
  - Metadatos: renglones separados por `~` con encabezado. Se usan las columnas `Uuid`, `Estatus` (`0` = cancelada) y `FechaCancelacion`, sin distinguir mayúsculas. Si falta alguna, se rechaza con "No reconozco este archivo de metadatos" y no se cancela nada.
  - Al terminar se muestra un resumen: nuevas, ya existentes, no tuyas, complementos aplicados, canceladas marcadas, fechas de pago cambiadas y errores con el nombre de cada archivo.

## API para Muse

En **Configuración** (engrane junto a tu cuenta) eliges tus plataformas de venta y compra, tu RFC y régimen, y generas el token para Muse. El token solo se muestra una vez. Miconta guarda su hash y no el token.

- Endpoint: `POST https://miconta.danaus.dev/api/v1/facturas`. Vercel lo reenvía a la función en `miconta-facturas.sfo.appwrite.run`.
- Encabezado: `Authorization: Bearer <token>` o `X-Api-Key: <token>`.
- Cuerpo `multipart/form-data`: `xml` (obligatorio, hasta 1 MB), `pdf` (opcional, hasta 10 MB), `uuid`, `origen` y `gmail_message_id`.
- Cuerpo JSON alternativo: `xml_base64`, `pdf_base64`, `uuid`, `origen` y `gmail_message_id`.
- Respuestas:
  - `201 created` y `200 duplicate`, con `id` (texto), `uuid` y, al crear, `total` (número).
  - `200 pdf_added` si la factura ya existía sin PDF y la petición trae uno: se adjunta. Si ya tenía PDF, responde `duplicate` sin cambiar nada.
  - `200 applied` para un complemento de pago (tipo `P`), con `uuid` y las listas `applied` (facturas marcadas como pagadas), `missing` (no están en tu cuenta) y `partial` (parcialidades, no se marcan). No crea fila.
  - `401` si el token no es válido.
  - `413` si un archivo supera el límite.
  - `415` si el `Content-Type` no es multipart ni JSON.
  - `422` si el XML no es un CFDI válido, no corresponde a tu RFC o el UUID no coincide, y en un complemento de pago si ninguna factura relacionada existe ("Primero carga la factura …").
- `GET /api/v1/facturas?uuid=<UUID>` responde `200 exists` o `404 not_found`.
- `PATCH /api/v1/facturas?uuid=<UUID>` con JSON `{"estatus": "cancelada", "fecha": "AAAA-MM-DD"}` marca la factura como cancelada en el SAT (sale de todos los cálculos, igual que la casilla del detalle). `fecha` es opcional: sin ella se conserva la fecha de una cancelación previa o, si no la hay, se usa la de hoy en México (UTC−6). `{"estatus": "vigente"}` quita la cancelación. Responde `200 cancelled`, `200 restored` o `200 unchanged` (con `id`, `uuid` y, al cancelar, `fecha`), `404 not_found` si el UUID no está en tu cuenta y `422` si el estatus o la fecha no son válidos.

Una regla del firewall de Appwrite limita todo lo que empieza con `/api/v1/` (facturas y avisos del celular) a 300 peticiones por hora por IP. El límite es aproximado: Appwrite puede ver la IP de Vercel, así que puede compartirse entre todas las peticiones que pasan por Vercel. Message487 reintenta un 429, pero Muse puede no hacerlo. El plan Free permite solo 2 reglas, por eso no hay una por ruta (ver [docs/paso5-puesta-en-marcha.md](docs/paso5-puesta-en-marcha.md), paso 5). Bloquear una cuenta no revoca su token. Si bloqueas una cuenta, revoca también su token de Muse desde su Configuración o borra `apiToken` de sus preferencias en Appwrite. La URL `https://miconta.danaus.dev/api/v1/facturas` (`src/Settings.tsx`) y el destino de la reescritura `miconta-facturas.sfo.appwrite.run` (`vercel.json`) están fijos: quien instale en su propio proyecto debe cambiar ambos. Las facturas recibidas quedan con plataforma **Por revisar** hasta que las clasifiques.

## Frontend en Vercel

Importa el repositorio como proyecto Vite. El directorio raíz es la raíz del repositorio, el comando de compilación es `npm run build` y la salida está en `dist`. Si usas tu propio backend, configura las dos variables públicas de `.env.example`. Registra el hostname definitivo de Vercel como plataforma web en Appwrite.

En **Libro mensual → Declaración mensual del SAT** se guarda el PDF privado del acuse por periodo. Miconta propone el IVA a pagar, el importe total de la línea de captura, su referencia y la vigencia cuando identifica esos datos en el texto. Se pueden revisar o completar antes de guardar, incluso para un PDF escaneado. El mes concluido y el pago confirmado son estados independientes. La casilla de pago corresponde al último acuse cargado para ese periodo. Los acuses anteriores siguen disponibles.
