# Paso 4: gastos extranjeros, línea de negocio, flujo libre y finanzas

Fecha: 2026-12-15. Estado: aprobado por el dueño en la conversación ("termina lo que ya teníamos pendiente"), pendiente de revisión del constructor.

## Intención

El dueño (persona física en RESICO 626, único usuario real) ya tiene su contabilidad fiscal en miconta. Ahora quiere saber **si va bien financieramente**, no solo cuánto paga al SAT:

- Cuánto dinero le queda de verdad cada mes después de pagar proveedores, servicios del extranjero e impuestos.
- Cuánto deja cada proyecto o línea de negocio.
- Cuánto tiene en sus cuentas (Nu, BBVA, Mercado Pago) y en sus apartados o cajas de ahorro.

La app se mostrará en la página web de su empresa como proyecto terminado, pero la sigue usando solo él. No se abre a otros usuarios en este paso.

## Metas

1. **Gastos extranjeros sin CFDI** (DigitalOcean, Vultr, dominios, APIs como Claude): capturarlos como gasto real, sin IVA acreditable y fuera de toda la base fiscal.
2. **Línea de negocio** en cada venta y compra (por ejemplo TornoFit SaaS, Instalación Hardware, Herramienta / Equipo, Infraestructura Cloud, Operativo / Gasolina), con filtro y un resumen de utilidad por línea.
3. **Flujo libre real** por mes y acumulado del año: cobrado − pagado a proveedores nacionales − gastos extranjeros − pagado al SAT.
4. **Finanzas**: cuentas y apartados con su saldo, capturados a mano, con total, monto apartado para impuestos y evolución mensual.

## No metas

- Conectar los bancos automáticamente. No hay una API pública y gratuita conocida para Nu, BBVA o Mercado Pago; los agregadores cobran y reciben las claves bancarias. (Esto puede haber cambiado; no se verificó en esta fecha.) Que Muse lea correos de notificación bancaria queda para después.
- Registro de movimientos bancarios uno por uno (presupuestos, gastos personales por categoría).
- Abrir la app a otros usuarios, registro público, aviso de privacidad.
- Cambiar cualquier regla fiscal existente.

## Anti-metas (sería un fracaso aunque funcione)

- Que un gasto extranjero cambie el IVA, el ISR, el cierre, el libro anual, el Excel fiscal o el ZIP. **Ninguna cifra fiscal puede moverse** por este paso.
- Que el flujo libre mezcle monedas o sume facturas canceladas, sin tipo de cambio o con impuestos pendientes sin decirlo.
- Pedir claves bancarias o guardar datos de tarjetas.
- Romper la CSP o la privacidad por usuario (permisos `Role.user(owner)`).

## Restricciones

- Las del proyecto (CLAUDE.md): todo en español; React 19 + Vite + Appwrite; CSP estricta; módulos puros probados con `node --test` e imports `.ts`; tokens de diseño del rediseño (ventas `--s1`, compras `--s2`, chips con texto, gráficas con leyenda y tooltip, Recharts solo en `Graficas.tsx` con lazy).
- Plan gratuito de Appwrite: máximo 2 funciones (ya se usan las dos); no agregar funciones.
- No poner datos personales del dueño en el código (RFC, nombres de proyectos): van en Configuración.
- `functions/` (API de Muse) no cambia en este paso. Muse no captura gastos extranjeros ni líneas de negocio.

## Enfoques considerados

El dueño delegó el "cómo"; estas son decisiones mías.

**Gastos extranjeros**
- (Elegido) **Fila normal de `facturas` con `direction = 'compra'` y una marca `Details.extranjero = true`**, capturada desde el diálogo de captura manual. Reutiliza listas, detalle, archivos y permisos. Costo: cada cálculo fiscal debe saltarla, igual que hoy salta las canceladas.
- Tabla nueva solo para gastos extranjeros: aislamiento total de la base fiscal, pero duplica lista, detalle, archivos y permisos. Descartado por costo.

**Línea de negocio**
- (Elegido) **Campo nuevo `Details.linea` (texto) y lista editable `lineas` en Configuración.** No reutiliza "plataforma": en compras la plataforma es la tienda (Mercado Libre, Amazon), no el proyecto.
- Reutilizar plataforma: sin migración, pero mezcla "dónde compré" con "para qué proyecto". Descartado.

**Finanzas (cuentas y saldos)**
- (Elegido) **Guardar en las preferencias de la cuenta (`prefs.finanzas`)**, igual que Configuración. Sin cambios de esquema ni despliegue en Appwrite; privado por usuario. Costo: las preferencias tienen un límite de tamaño (del orden de 64 KB, por verificar en la documentación de Appwrite), así que el historial se limita a **un saldo por cuenta por mes** (el último capturado gana).
- Tabla nueva `cuentas` en Appwrite: escala mejor, pero exige cambio de esquema, `setup.mjs` y un despliegue manual. Descartado para un solo usuario.

## Diseño

### 1. Gastos extranjeros

- En "Subir factura", la captura manual de una **compra** tiene una casilla **"Gasto del extranjero (sin factura mexicana)"** con ayuda: "Servicios como servidores, dominios o APIs que te cobran desde otro país. Cuentan para tu flujo de dinero, pero no para tus impuestos."
- Al marcarla: se pide proveedor (nombre; RFC no aplica), fecha de cobro, total, moneda y tipo de cambio si no es MXN, y el comprobante en PDF (requisito actual de la captura manual). IVA, IVA retenido e ISR se guardan como `'0'` y `noAcreditable = true`; `payment = 'cobrada'`, `paidOn = issued`.
- `Details.extranjero = true`. Helper puro `isForeign(e)` en `model.ts`.
- **Exclusión fiscal**: guardia al inicio de cada bucle, junto a `isCancelled`, en `totals`, `monthlyTaxes`/`netVAT`, `monthClose`, `isrClose`, `annualMonths`, "Por cobrar", `cashWarning`, Analytics, `monthSeries`/`platformSplit` de Inicio, y filas fiscales de `exportar.ts` (el Excel la muestra como "Extranjero" con montos fiscales en 0, como las canceladas). Pruebas que lo fijen en cada función.
- En listas y detalle: chip **"Extranjero"** (con texto). Se puede quitar la marca desde el detalle.

### 2. Línea de negocio

- Configuración: sección **"Líneas de negocio"** con lista editable (1 a 60 caracteres, sin repetidos, puede estar vacía). Ayuda: "Los proyectos o áreas de tu negocio, por ejemplo TornoFit SaaS o Infraestructura Cloud. Te sirven para ver cuánto deja cada uno." Sin valores por defecto en el código.
- Cada venta y compra (incluidas extranjeras) tiene selector **"Línea de negocio"** opcional en la captura y en el detalle (mismo patrón que plataforma; guardado con `updateLabels` o equivalente). Sin valor = "Sin línea".
- Libro mensual: filtro por línea junto al buscador.
- Tarjeta **"Por línea de negocio"** (en Libro mensual, junto a las gráficas del mes): por línea, ingresos cobrados, gastos pagados (nacionales + extranjeros) y utilidad, en MXN, con el mismo criterio de caja que el flujo libre. Gráfica de barras (ingresos `--s1`, gastos `--s2`) con leyenda y tooltip.

### 3. Flujo libre real

Función pura `flujoLibre(rows, receipts, month)` en un módulo nuevo `src/flujo.ts`, con pruebas:

- **Criterio de caja**: cada factura cuenta en el mes de `paidDate(e)` (mismo helper que el cierre). Las abiertas (PPD sin pago) no cuentan.
- **Cobrado** = ventas pagadas, `total` en MXN (con IVA: es dinero que entró). Notas de crédito restan.
- **Pagado a proveedores** = compras nacionales pagadas, `total` en MXN. Notas de crédito restan.
- **Gastos extranjeros** = compras extranjeras, `total` en MXN.
- **Pagado al SAT** = acuses con `paid` + `paidOn` + `folio` cuyo `paidOn` cae en el mes; monto `amount`.
- **Flujo libre** = cobrado − proveedores − extranjeros − SAT.
- Canceladas fuera. Sin tipo de cambio → fuera y contadas (`excluded`), con nota como en Inicio. Los impuestos pendientes no afectan (se usa el total).
- Resultado: `{ cobrado, proveedores, extranjeros, sat, libre, excluded }` en centavos (`bigint`) o en el formato de montos que ya usa `cierre.ts`.
- **Inicio**: tarjeta "Flujo libre real" con el mes seleccionado y el acumulado del año, el desglose en texto ("Cobrado $X − Proveedores $Y − Extranjero $Z − SAT $W") y un chip "Positivo"/"Negativo" con texto. Gráfica pequeña de los últimos 6 meses (barras, verde/rojo con signo y etiqueta, no solo color).

### 4. Finanzas

- Vista nueva **"Finanzas"** en el menú lateral (icono de cartera) y accesible en celular. En la barra inferior no cabe una sexta pestaña: Ajustes muestra un acceso a Finanzas, o Finanzas reemplaza a Cobros si el constructor lo prefiere (decisión del constructor, documentada).
- **Cuentas**: nombre (ej. "Nu", "BBVA nómina"), institución (texto libre), tipo `cuenta` o `apartado`, cuenta madre opcional para apartados (cajas de Nu, apartados de BBVA), y la marca **"Apartado para impuestos"**.
- **Saldos**: botón "Actualizar saldos" que muestra todas las cuentas con su último saldo y fecha; el usuario escribe los nuevos montos (MXN) y guarda. Se conserva un saldo por cuenta por mes.
- **Resumen**: total de dinero, total en apartados, apartado para impuestos frente al **próximo pago al SAT** (de Inicio: "Te alcanza" / "Te faltan $X", con texto), y gráfica de evolución del total por mes.
- Datos en `prefs.finanzas = { cuentas: [{ id, nombre, institucion, tipo, madre?, impuestos?, saldos: [{ mes, fecha, monto }] }] }`, leídos y validados como `readSettings` (valores basura se descartan, nunca truenan). Lógica pura en `src/finanzas.ts` con pruebas.
- Ayuda en pantalla: "Escribe el saldo que ves en la app de tu banco. miconta no se conecta a tus bancos ni te pide tus claves."
- Montos en MXN únicamente (cuentas en dólares quedan fuera de este paso; anotarlo en la ayuda).

### Pantallas afectadas

Subir factura (captura manual), detalle de factura, Libro mensual (filtro, tarjeta por línea), Inicio (tarjeta de flujo libre), Configuración (líneas de negocio), vista nueva Finanzas, menú y barra inferior, arnés visual (`datos.mjs` con un gasto extranjero, líneas y cuentas; vista `finanzas`).

## Respuestas a la revisión del constructor (decisiones mías)

1. **Apartados y cuenta madre.** Cada cuenta y apartado se suma por separado. En la cuenta madre se captura el **saldo disponible sin sus apartados**; la ayuda lo dice junto al campo: "Escribe el saldo disponible, sin contar tus cajitas o apartados; esos van aparte." La cuenta madre solo agrupa en pantalla. Un apartado sin madre es dinero independiente.
2. **Próximo pago al SAT en Finanzas.** Se usa el mismo monto que la tarjeta de Inicio: `saldoSummary(...).total` (IVA + ISR) del mes `dueMonth(hoy)`. "Apartado para impuestos" = suma de las cuentas marcadas así. Si el total es `null` (configuración incompleta o sin datos), se muestra el motivo de Inicio y no se compara. Si es provisional (mes en curso), la comparación lleva la etiqueta "provisional".
3. **Evolución mensual con huecos.** Se arrastra el último saldo conocido de cada cuenta. Una cuenta empieza a contar desde su primer saldo. Al borrar una cuenta se borra su historial (con confirmación). "Actualizar saldos" permite elegir el mes (por defecto el actual); no se aceptan meses futuros.
4. **Flujo libre y utilidad por línea.** El flujo libre usa `total` (con IVA): es dinero que entra y sale. La **utilidad por línea** usa montos **sin IVA**: ventas `total − vat + vatWithheld + isr` (base de `saleBase`), compras nacionales igual, extranjeros su total. En ambos casos el criterio es de caja (mes de `paidDate`). Las facturas con impuestos pendientes quedan fuera de la utilidad y se cuentan con nota. El pago al SAT no se reparte entre líneas. La fila "Sin línea" aparece en la tarjeta y en la gráfica.
5. **Moneda de gastos extranjeros.** La moneda por defecto es MXN, con la ayuda "Captura lo que te cobró tu banco en pesos". Si se elige otra moneda, el tipo de cambio es **obligatorio** al capturar.
6. **Quitar la marca de extranjero.** No se puede quitar ni poner la marca después de capturar. Para corregir, se borra la factura (acción existente) y se captura de nuevo. Así ninguna compra entra o sale de la base fiscal por un clic.
7. **Forma de la fila extranjera.** `cfdiType 'I'`, `paymentMethod 'PUE'`, `uuid ''` (la identidad sale del hash del PDF, como hoy), `issuer.rfc ''`, `vat/vatWithheld/isr '0'`, `noAcreditable true`, `payment 'cobrada'`, `paidOn = issued`. Los cargadores que releen XML (`recoverTaxes`, `recoverPayment`, el relector del cierre) y el aviso de efectivo saltan las filas extranjeras. Muse y el ZIP del SAT no las tocan: no tienen UUID.
8. **Pagado al SAT en el flujo.** Se suman **todos** los acuses con `paid` + `paidOn` + `folio` cuyo `paidOn` cae en el mes, incluidas las complementarias, porque cada uno fue dinero que salió. El acumulado del año va de enero al mes seleccionado.
9. **Filtro por línea.** Solo filtra la lista; los totales fiscales del mes no cambian. Una línea borrada de Configuración se conserva en las facturas que ya la tienen y aparece en la tarjeta, igual que las plataformas (`platformOptions`).

## Lo que queda al constructor

- Nombres exactos de componentes y módulos, siempre que la lógica pura quede en módulos probados.
- Dónde exactamente se muestra el filtro por línea y la tarjeta por línea, siguiendo la maqueta del rediseño.
- Cómo se llega a Finanzas en el celular (ver arriba), documentando la decisión.
- Validaciones de captura siguiendo los patrones existentes (`platformError`, `readDate`, `taxAmount`).

## Verificación esperada

- Pruebas puras: exclusión fiscal de extranjeros en cada función listada; `flujoLibre` (caja, E resta, canceladas, sin tipo de cambio, acuse sin folio no cuenta); `finanzas` (lectura tolerante, un saldo por mes, totales, apartado vs. próximo pago); validación de líneas.
- Cifras fiscales del arnés idénticas antes y después (Compras, Ventas, IVA acumulado, A pagar al SAT, libro anual) con un gasto extranjero agregado a los datos.
- `npm test`, `npm run build`, `(cd functions/cfdi && go test ./...)` y el arnés visual sin errores ni violaciones de CSP.
