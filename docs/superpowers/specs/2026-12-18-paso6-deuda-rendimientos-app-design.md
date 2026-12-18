# Paso 6: deuda de tarjetas, rendimiento de cajitas, app con avisos, gráfica, calendario y mapa de cuentas

Fecha: 2026-12-18. Estado: diseño escrito tras la conversación con el dueño ("Escribe el diseño"). Ya pasó la revisión del constructor y una verificación contra el código. Falta la aprobación del dueño. Las decisiones que tomé yo tras la revisión llevan la marca **(decisión mía)**.

## Intención

El dueño ya registró sus cuentas reales en Finanzas: Nu débito con seis cajitas, Nu crédito, Mercado Pago débito con un apartado, Mercado Pago crédito, BBVA cuenta y BBVA crédito. Hoy Finanzas le dice cuánto **tiene**, pero no cuánto **debe**. Tampoco le dice cuánto le **generan** sus cajitas, ni si va **para arriba o para abajo**. Lo que pidió, en sus palabras:

- "A lo primero que salga cuánto debo en total de las 3 cuentas juntas y obviamente desglosado ya después." Incluye la deuda actual de Mercado Pago (todavía sin estado de cuenta) y los meses sin intereses de BBVA.
- Cuánto rendimiento le generan las cajitas. La Turbo de Nu da 13% anual y las demás 6–8%. Como no hay manera de que se actualicen solas, miconta debe calcularlo con la misma fórmula que usan Nu y Mercado Pago.
- Nu avisa cuando mete o saca dinero de una cajita, pero el aviso no trae el monto. Quiere que miconta lo detecte y le pida el dato rápido, con una notificación push en una app de miconta (PWA): "le picas y lo ingresas rápidamente".
- Una gráfica de lo que ganó cada mes, con una línea de tendencia, para ver si va subiendo o bajando, y "tienes $1,000 más que antes".
- Un calendario tipo GitHub con los días en que gastó más y los días en que le toca pagar. Al pasar el cursor debe salir el día escrito, por ejemplo "jueves 17 de diciembre de 2026".
- Ver sus cuentas por columnas, como un mapa mental: débito, luego los apartados conectados a su cuenta, y al final las tarjetas de crédito, en el orden que él quiera.

Sigue siendo una app de un solo usuario real (persona física en RESICO 626).

## Hallazgos que fijan el diseño (verificados el 2026-12-18)

**Avisos reales de Nu** (filas en la tabla `movimientos`, leídas con permiso del dueño):
- Retiro: título `Retiraste dinero de tu Cajita 🤑`, texto `Tus ahorros ya están disponibles para ti en el saldo de tu Cuenta.`
- Depósito: título `Agregaste dinero a tu Cajita 💰`, texto `¡Tu dinero ya está trabajando para ti! Lo haremos crecer y podrás cumplir tus propósitos más rápido.`
- Ninguno de los dos trae monto ni nombre de cajita. Los dos llegaron a miconta en unos 2 s. Hoy los dos acaban como `ignorado`, porque `leerAviso` devuelve `ignorado` antes de probar los lectores cuando no hay `$` (`src/movimientos.ts:240-246`).
- No se han visto avisos de apartados de Mercado Pago.

**Rendimiento** (fuentes públicas; pueden cambiar):
- Nu dice que la tasa anual "se calcula y se suma cada día" al saldo de cada cajita ([blog Nu](https://blog.nu.com.mx/productos-nu/cuenta-nu/ahorro-nu-cambios-del-mercado/)). Mercado Pago explica el mismo cálculo, tasa ÷ 100 ÷ 365 × saldo del día ([ayuda MP Argentina](https://www.mercadopago.com.ar/ayuda/37645)).
- La Turbo se publica con 13% y GAT nominal 13.88% ([Xataka](https://www.xataka.com.mx/banca-digital/nu-vuelve-a-bajar-rendimientos-sus-cajitas-mexico-termine-ano)). (1 + 0.13/365)^365 − 1 = 13.88%, lo que confirma el interés compuesto diario.
- Según la prensa, Nu bajó la 24/7 a 6.25% el 1-dic-2026. Las tasas cambian, y el dueño las edita a mano.
- ISR: según [Expansión](https://expansion.mx/finanzas-personales/2026/08/11/cajitas-nu-pagan-isr-nubank), las cajitas 24/7 no retienen ISR por debajo de un umbral (5 UMA anuales de saldo promedio). No está verificado en los términos oficiales, así que el cálculo es **antes de impuestos**.

**Código** (recon del 2026-12-18):
- `readFinanzas` reconstruye cada cuenta desde una lista fija de campos y **borra cualquier campo nuevo** (`src/finanzas.ts:129-168`). `saveFinanzas` relee las prefs y aplica un cambio a lo guardado (`prefsConFinanzas`).
- `readSaldos` solo acepta montos sin signo (`^\d{1,15}(\.\d{1,2})?$`), uno por mes. `Saldo.fecha` es siempre el día en que se capturó, aunque el mes sea pasado (`src/Finanzas.tsx:329-359`).
- `resumen()` salta las tarjetas. El saldo de una cuenta madre **no** incluye sus apartados. `desdePrimerSaldo` sí mira los saldos de todas las cuentas.
- `SaldosDialog` no pide nada para las tarjetas.
- La fecha de pago de una tarjeta es el campo `limite` y el día de corte es `corte`.
- `aPagarEstimado` suma los gastos de tarjeta del periodo (avisos) y resta los pagos a la tarjeta hechos después del corte. `proximosPagos` lo usan Finanzas, Inicio, el consejero y el panorama. El servidor empaqueta `src/` en `api/**/*.js`, que se versiona.
- `TipoMov` es una unión cerrada que se repite en cuatro lugares: `TIPOS` en `movimientos.ts`, la tabla de `Movimientos.tsx` (con aserción `!`, así que un tipo desconocido rompe la lista), el filtro de la lista y el enum de la herramienta del consejero.
- `Correccion` no tiene monto ni cuenta.
- El navegador solo carga avisos **de un mes a la vez** (`listMovimientos`). El servidor sí carga un rango (`Query.between`, 13 meses).
- La ruta Go responde el mismo ACK a 200, 201 y 409 (reintento). Solo 201 significa que el aviso es nuevo. No tiene variables propias. Su límite de tiempo es 30 s.
- El plan Free de Appwrite permite 2 funciones y ya se usan las dos. El cron de Vercel Hobby corre una vez al día.
- La CSP ya permite un service worker y un manifiesto del mismo origen (`worker-src 'self' blob:`, `default-src 'self'`). Un `fetch` a `/api/...` pasa por `connect-src 'self'`.
- No hay router: la vista vive en `useState`. Solo se lee `?userId=&secret=`, que se usa para recuperar la contraseña. No hay ruta comodín (*catch-all*) a `index.html`, así que un enlace profundo debe ser `/?pendiente=<id>`.
- `public/` solo tiene `favicon.svg` y `tema.js`. No hay íconos PNG, manifiesto ni service worker.
- `server/appwrite.ts` lee las prefs con la llave del servidor y las filas con un JWT del dueño. Puede **escribir** prefs (`guardarPrefs`, que lee, modifica y escribe).
- `flujoLibre` es la utilidad de caja del negocio: cobrado − proveedores − extranjeros − SAT, con IVA. Inicio la muestra 6 meses (`FlujoMeses`, pensada para 6 etiquetas).
- `resumenMovimientos` solo cuenta como gasto el `tipo 'gasto'` con monto.
- `dueMonth`/`defaultDue` ponen el SAT el día 17 sin calendario de días hábiles.
- `fullDate` usa `timeZone: 'UTC'`. Con `weekday: 'long'` da `jueves, 17 de diciembre de 2026` (con coma).

## Metas

1. **Deuda de tarjetas**:
   - "Debo en total" arriba de Finanzas, con el desglose por tarjeta y **Tengo / Debo / Neto**.
   - Deuda capturada por tarjeta, más compras a meses sin intereses (MSI).
2. **Rendimiento de cajitas**:
   - Tasa anual por cuenta o apartado, con saldo estimado por interés compuesto diario y "Tus cajitas te generan ~$X al mes".
   - Los avisos de cajita de Nu se vuelven **pendientes** que piden monto y cajita y ajustan el estimado.
3. **App instalable (PWA) con notificaciones push**: un aviso de cajita pendiente manda una notificación al celular. Al tocarla se abre miconta directo en el formulario.
4. **Gráfica "¿Vas para arriba?"**: flujo libre del negocio por mes (12 meses) con línea de tendencia, más el cambio del Neto contra el mes pasado.
5. **Calendario de gastos tipo GitHub**: un año de días coloreados por gasto, con los próximos pagos marcados.
6. **Mapa de cuentas**: tres columnas en computadora (débito, apartados conectados a su cuenta, tarjetas), orden libre y una columna en el celular.

Cada meta se publica en el orden de **Entregas** (abajo), y solo con la aprobación del dueño en cada publicación.

## No metas

- Conectar bancos o leer saldos automáticamente. Tampoco agregadores ni claves bancarias.
- Actualizar tasas solas. El dueño las edita.
- Calcular o restar el ISR de los rendimientos, o meterlos en el cálculo fiscal. Ninguna cifra fiscal cambia.
- App nativa o en la Play Store. La PWA es la misma página.
- Contestar el monto dentro de la notificación. La Web Push no permite escribir texto ahí, así que se toca y se abre el formulario.
- Lectores para apartados de Mercado Pago o para otros bancos sin ver sus avisos reales.
- Multimoneda: Finanzas sigue solo en MXN.
- Reconstruir hacia atrás saldos estimados de meses pasados.

## Anti-metas (sería un fracaso aunque funcione)

- **Contar dos veces la deuda de meses sin intereses**. Por ejemplo, sumar la deuda capturada más lo que falta de MSI cuando la deuda capturada ya lo incluye.
- **Contar como gasto o ingreso** un movimiento entre la cuenta y su cajita. Es dinero que solo cambia de lugar.
- **Presentar un estimado como si fuera real.** Todo saldo calculado dice "estimado", y si hay un pendiente dice "desactualizado".
- Que el estimado se guarde como saldo capturado y contamine "Evolución del total" o el arrastre de saldos.
- Que la notificación filtre montos o datos personales, o que un reintento de Message487 mande la notificación dos veces.
- Que el service worker deje al dueño con una versión vieja de miconta o guarde respuestas de Appwrite.
- Que un pendiente de cajita infle "N movimientos por revisar" en la página, en Telegram o en el consejero.
- Romper la CSP, los permisos por usuario o mover cualquier cifra fiscal (`--comprobar` debe seguir idéntico).

## Restricciones

- Las del proyecto (CLAUDE.md):
  - todo en español;
  - módulos puros probados con `node --test` e imports `.ts`;
  - Recharts solo en `Graficas.tsx` con `lazy`;
  - toda gráfica con leyenda y tooltip;
  - ningún estado comunicado solo con color;
  - CSP estricta (`style-src 'self'`: nada de `<style>` inyectado; las props `style` de React sí);
  - montos en millonésimas `bigint`.
- Appwrite Free: nada de funciones nuevas. Las prefs se reemplazan completas, así que todo escritor lee, aplica un cambio y escribe.
- `api/**/*.js` se regenera y se sube cada vez que cambian `server/`, `api-src/` o lo que importan.
- Datos falsos y genéricos en pruebas y capturas.

## Enfoques considerados

El dueño delegó el "cómo". Hay **una forma sensata**, porque el proyecto ya tiene casi todas las piezas.

- **Datos de deuda, MSI, tasas y orden** (elegido): en `prefs.finanzas`, igual que hoy, sin tablas nuevas.
  - Alternativa: una tabla nueva de cuentas, que escala mejor pero exige esquema, `setup.mjs` y permisos. Descartada para un usuario.
- **Monto de un aviso de cajita** (elegido): se guarda **en la misma fila del aviso** (`payload.cajita`), como hoy se guardan las correcciones.
  - Alternativa: crear un movimiento nuevo. Descartada porque se duplicaría y lo podría emparejar `emparejarTraspasos`.
- **Envío de la push** (elegido):
  1. La función Go, solo cuando la fila es **nueva (201)**, llama a una función de Vercel.
  2. Vercel clasifica el aviso con el mismo `movimientos.ts` y manda la Web Push con la librería `web-push`. Hay un solo lector.
  - Alternativa: duplicar la regla en Go y mandar desde Go. Descartada porque habría dos lectores y Go no tiene librería de Web Push.
  - Alternativa: un cron en Vercel. Descartada porque Hobby corre una vez al día.
  - Alternativa: poner Vercel delante de `/api/v1/movimientos`. Descartada porque cambia el ACK y el WAF.
- **Calendario** (elegido): componente propio con cuadritos y clases CSS. Recharts no tiene un mapa de calor de calendario.
- **Reordenar cuentas** (elegido): orden del arreglo, cambiado con una función aplicada a lo guardado. En computadora se arrastra (HTML5 nativo); en todos los tamaños hay flechas ↑↓.
  - Alternativa: librería de arrastre. Descartada porque pesa y no resuelve mejor el celular.
- **Línea de tendencia** (elegido): regresión lineal por mínimos cuadrados en TS puro, dibujada como `Line` sobre las barras (`ComposedChart`).

## Diseño

### 1. Modelo (`src/finanzas.ts`, puro)

Campos nuevos en `Cuenta`. `readFinanzas` debe conservarlos, con validación tolerante, y descartar lo malo sin tronar:

- `rendimiento?: number`:
  - % anual, `0 < r ≤ 100`, con máximo 2 decimales;
  - solo en `cuenta` y `apartado`;
  - en el formulario de cuenta se llama "Rendimiento anual (%)", es opcional, y vacío significa que no rinde.
- `msi?: Msi[]`, solo en `tarjeta`, máximo 60. `Msi = { id, concepto, monto, meses, fecha, primerMes, movimientoId? }`:
  - `concepto`: texto de máximo 60 caracteres;
  - `monto`: total de la compra en pesos, string con el formato de `readSaldos`;
  - `meses`: entero de 2 a 48;
  - `fecha`: fecha de la compra (`YYYY-MM-DD`);
  - `primerMes`: `YYYY-MM` del corte que cobra la primera mensualidad. El formulario lo propone automáticamente como el mes del corte del periodo que contiene `fecha` (con `corte` de la tarjeta), y el dueño puede cambiarlo si su estado de cuenta dice otra cosa;
  - `movimientoId`: opcional, el aviso de esa compra, si el dueño lo liga.
- **Deuda de tarjeta** = los `saldos` de una cuenta `tipo 'tarjeta'` (mismo formato, uno por mes, sin signo). Se interpreta como "lo que debes en total en esa tarjeta, **incluyendo lo que falta de tus compras a meses**":
  - `SaldosDialog` agrega las tarjetas con ese texto de ayuda;
  - `resumen()` ya salta las tarjetas, y por eso `evolucion`, que se calcula sobre `resumen`, también. **Solo `desdePrimerSaldo` cambia**. Una prueba confirma que `evolucion` ignora la deuda de una tarjeta.
- **Los campos se conservan al editar una cuenta**, no solo al leer:
  - `rendimiento` entra en `DatosCuenta`: se valida en `cuentaError`, se copia en `limpia` y el diálogo lo carga al abrir;
  - `conCuenta`/`editarCuenta` conservan `previa.msi` mientras la cuenta siga siendo `tarjeta`;
  - al cambiar el tipo **hacia o desde `tarjeta`**, se borran `saldos` y `msi`, previa confirmación ("Se borrarán los saldos de esta cuenta"). Así, un saldo nunca se vuelve deuda ni al revés.
  - Prueba: editar el corte de una tarjeta conserva sus MSI.

El orden de las cuentas es el orden del arreglo `cuentas`, sin campo nuevo.

**Qué es una "cajita de Nu"** (se usa en §3 y §4): un `apartado` cuya institución es Nu (`bancoTarjeta`) o cuya madre es una `cuenta` con institución Nu.

**Compatibilidad:** una pestaña vieja, abierta antes de publicar, borraría los campos nuevos al guardar, porque su `readFinanzas` no los conoce. Para mitigarlo:
- cada entrega amplía `readFinanzas` en la misma publicación que empieza a escribir esos campos;
- la guía de pruebas le pide al dueño recargar miconta (y la app) después de cada publicación.

### 2. Deuda y meses sin intereses (`src/deuda.ts`, puro, más `tarjetas.ts`)

**Deuda de cada tarjeta:**
- **Deuda estimada hoy** = última deuda capturada + gastos con `medio 'tarjeta'` de ese banco (avisos) con fecha **posterior** a la captura − pagos a esa tarjeta **cuya cuenta de origen se conoce** (ver abajo), posteriores a la captura. Mínimo 0.
  - Para el emparejamiento por banco y terminación se usa el mismo criterio que `aPagarEstimado`.
- **Pagos a la tarjeta, y por qué solo los de origen conocido (decisión mía):** pagar la tarjeta mueve dinero, no cambia el Neto. Si un pago bajara Debo sin bajar Tengo, el Neto subiría de mentira.
  - Por eso un pago solo se resta de Debo si es un aviso del lado de la cuenta (`pagoTarjeta` con `medio 'cuenta'`) y la cuenta que pagó se identifica, porque hay una sola `cuenta` de ese banco. En ese caso se resta **también** del saldo estimado de esa cuenta (§3).
  - Un aviso solo del lado de la tarjeta, como "Recibimos tu pago" de Nu, no se resta. Pone la nota "Pagaste tu tarjeta: actualiza tus saldos" y marca la tarjeta como "desactualizado" hasta la siguiente captura.
- **Mismo día (decisión mía):** se considera que una captura ya incluye los avisos de ese mismo día. Solo cuentan los avisos con fecha **estrictamente posterior** a la fecha base. El error posible se limita a un día, y `Saldo` no cambia de formato.
- Sin deuda capturada, la tarjeta sale como "Sin deuda capturada" y **no** entra en "Debo en total". Una nota dice "N tarjetas sin deuda capturada".
- Si el banco de la tarjeta no tiene lector de compras con tarjeta (hoy Mercado Pago), la deuda sale como **"capturado"**, con "Sin avisos de compras de esta tarjeta", y nunca como "estimado".
- La fecha base de una captura es `min(fecha, último día de su mes)`, para que una captura atrasada de un mes pasado no se cuente desde hoy.

**Compras a meses sin intereses (MSI):**
- `mensualidad(k)`, para `k = 1..meses`: `monto / meses` en centavos. El residuo va en la última.
- La mensualidad k se cobra en el estado de cuenta con corte en el mes `primerMes + k − 1`.
- **Facturadas** = las mensualidades cuyo mes de corte es ≤ el mes del último corte cerrado (`periodoTarjeta`).
- **Por facturar** = la suma de las no facturadas.
- **Termina** = `primerMes + meses − 1`.
- "Debo" **no suma** las MSI. Solo informan: "(de eso, $X a meses por facturar)". Así no se cuentan dos veces.

**"Pagar ~$X antes del <fecha>"** (cambio a `aPagarEstimado`; misma firma, lee `t.msi`):
- Excluye el aviso ligado (`movimientoId`) de cualquier compra MSI.
- Suma las mensualidades cuyo mes de corte es el del periodo por pagar.
- **Excepción, para no contar dos veces:** si la compra MSI **no** tiene aviso ligado y su `fecha` cae dentro del periodo por pagar, no se suma su mensualidad de ese periodo. El aviso completo ya está sumado. Se muestra "Liga el aviso de <concepto> para no contarla completa".
- Para facilitar el ligado, el formulario de MSI lista los gastos de esa tarjeta en ±3 días de `fecha` con monto dentro de ±1%.
- Pruebas: una MSI ligada y una sin ligar en el mismo periodo, y una sin ligar de un periodo anterior.

**Encabezado de Finanzas**, primera tarjeta de la página:
- **"Debo en total"**: la suma de las deudas estimadas.
- Una fila por tarjeta: nombre, deuda, "(de eso $X a meses)", fecha de pago y chip de vencimiento existente.
- Debajo, **Tengo / Debo / Neto**:
  - Tengo = suma de saldos (estimados donde aplique, ver §3) de cuentas y apartados;
  - Neto = Tengo − Debo.

Cada tarjeta tiene en su detalle la lista de compras a meses: agregar, editar y borrar, con concepto, monto, meses, primer mes y aviso ligado opcional.

El panorama del servidor y `/resumen` añaden `deudaTotal`, que se calcula igual:
- solo en la rama del mes en curso (`enCurso`); fuera de ella es `null`, cubierto por `SOLO_MES_EN_CURSO`;
- si una captura es anterior a `ventana.desde`, se devuelve con la nota "incompleto".

### 3. Rendimiento y saldo estimado (`src/rendimiento.ts`, puro)

`saldoEstimado(cuenta, eventos, hoy)` → `{ monto, base, estado: 'capturado'|'estimado'|'desactualizado', rendimientoMes, rendimiento30d }`. Aplica a cuentas con `rendimiento` y a cualquier cuenta afectada por movimientos de cajita:

**Cálculo:**
- **Base:** el último saldo capturado, con la fecha base de §2.
- **Interés:** desde la base hasta `hoy`, se capitaliza a diario con `factor = (1 + r/36500)^días`.
  - Se calcula con números de punto flotante y se convierte a millonésimas al aplicarlo (`monto × round(factor × 1e9) / 1e9`). Es un estimado.
  - Se usa la tasa actual para todo el tramo (aproximación documentada).
- **Movimientos de cajita respondidos** después de la base, aplicados en su fecha, en orden:
  - depósito: + a la cajita, − a su madre;
  - retiro: − a la cajita, + a su madre.
  - Después de cada uno se sigue capitalizando sobre el nuevo saldo.
  - La madre es `apartado.madre`. Si no tiene, es la cuenta `tipo 'cuenta'` de Nu, si hay exactamente una; si no, solo se ajusta la cajita.
  - **Límite en la madre (decisión mía):** la madre solo se ajusta con movimientos de cajita y con los pagos a tarjeta de origen conocido (§2), no con sus otros ingresos y gastos. Por eso su estimado puede quedar por debajo de 0. En ese caso se deja en 0, la madre pasa a "desactualizado" con "Actualiza el saldo de <madre>", y Tengo dice "incompleto". Va con prueba.
- **Pagos a tarjeta de origen conocido** (§2) posteriores a la base: se restan de la cuenta que pagó.
- **`rendimientoMes`:** lo generado desde `max(inicio del mes, base)` hasta hoy.
- **`rendimiento30d`:** el saldo estimado × (factor de 30 días − 1).
- **Estado:**
  - `estimado` si hubo interés o ajustes;
  - `desactualizado` si existe un pendiente de cajita de Nu (§4) **con fecha posterior a la base de esa cuenta** y la cuenta es una cajita de Nu o su madre. También en los casos de límite de §2 y §3;
  - `capturado` si no aplica nada de lo anterior.

**Uso:**
- La lista de cuentas muestra el estimado, con chip "estimado" o "desactualizado", y "+$X este mes".
- El encabezado (§2) usa los estimados en **Tengo** y agrega "Tus cajitas te generan ~$Z al mes" (suma de `rendimiento30d`).
- **No cambian:**
  - `resumen()`, "Evolución del total" y el arrastre de saldos usan solo lo capturado;
  - `ImpuestosCard` sigue con lo capturado, pero muestra "desactualizado" si la cuenta de impuestos lo está.
- Una captura nueva reemplaza la base y el estimado vuelve a empezar.

### 4. Avisos de cajita pendientes (`src/movimientos.ts` y UI)

**Clasificación:**
- `TipoMov` gana `'cajita'`, actualizado en los cuatro lugares que repiten la lista.
- Un tipo propio queda fuera **sin tocarlos** de:
  - `resumenMovimientos`;
  - sobres;
  - `aPagarEstimado`;
  - `emparejarTraspasos`;
  - el emparejador de acuses del SAT;
  - el conteo "por revisar".

  Todos ellos filtran por otros tipos. El constructor verifica cada uno con una prueba.
- **Lector de cajita:**
  - se aplica **antes de los dos retornos tempranos** de `leerAviso`: el de "cuerpo vacío u oculto → revisar" y el de "sin `$` → ignorado". Solo necesita el título; va con prueba de texto vacío y de texto oculto;
  - banco Nu;
  - **título** que coincide con `^(Agregaste|Retiraste) dinero (a|de) tu Cajita` (sin distinguir mayúsculas ni acentos);
  - da `tipo 'cajita'`, `clase 'cajita'` (nueva) y `direccion: 'entrada'|'salida'` (entrada = dinero que entra a la cajita).
- **Solo el lector produce `cajita`:**
  - las reglas del dueño (`aplicar`) no cambian el tipo de un aviso de cajita;
  - `cajita` **no** se puede elegir en reglas ni en correcciones. Hay una lista aparte de tipos elegibles, usada por `reglaError`, `readReglas` y el select del diálogo, mientras la tabla de etiquetas y el enum del consejero sí lo incluyen;
  - "pendiente" exige `clase === 'cajita'`;
  - prueba: `readReglas` descarta `tipo: 'cajita'`.

**Respuesta:**
- Se guarda en la fila: `payload.cajita = { monto, cuentaId }` y `estado 'revisado'`, con una función nueva de `api.ts` que relee la fila como `corregirMovimiento`.
- Al leerla, `Movimiento.monto` = ese monto y `Movimiento.cajita = cuentaId`.
- **Pendiente** = `clase 'cajita'` sin `payload.cajita` **y con fecha posterior a la base** de alguna cajita de Nu o de su madre.
  - Un aviso igual o anterior a esa base ya está reflejado en el saldo capturado. No es pendiente, ni para la página, ni para la push, ni para el servidor. Esto incluye los dos avisos reales de hoy, si el dueño captura después.
  - Prueba: un aviso viejo, anterior a la captura, no cuenta.
- **Otras salidas del pendiente:**
  - "Ya está en mi saldo": guarda `payload.cajita = { enSaldo: true }` y deja de ser pendiente sin ajustar nada;
  - "No era de mis cajitas": corrección a `ignorado`;
  - "Eliminar aviso".

**UI:**
- Tarjeta **"Pendientes"** arriba en Finanzas, solo si hay alguno. Cada pendiente se ve así: "Agregaste dinero a una cajita de Nu · jueves 17 de diciembre de 2026", con campo de monto, lista de cajitas de Nu (la última usada ya elegida) y "Guardar".
- En la lista de movimientos, el chip del tipo dice "Cajita" o "Cajita · falta monto".

**Servidor:**
- El panorama, la alerta diaria y `/resumen` dicen "N movimientos de cajita sin registrar", por separado de "por revisar".
- La herramienta `movimientos` del consejero:
  - acepta el tipo `cajita`;
  - lo deja **fuera de `suma`**, o lo separa en entradas y salidas;
  - devuelve `direccion` en las filas.
- El prompt del sistema aclara que un movimiento de cajita no es gasto ni ingreso.

**Carga:**
- Los estimados necesitan los avisos desde la base más vieja. Se agrega `listMovimientosRango(desde, hasta)` en `api.ts` (`Query.between('month', …)`, paginado como hoy).
- Un hook carga el rango y corre `movimientosDe` **una sola vez** sobre todo el rango, igual que el servidor.
- **Una sola fuente en Finanzas (decisión mía):** Tarjetas, Sobres, Gastos por categoría, deuda, estimados y calendario leen de ese resultado. Así el emparejamiento es el mismo en todas partes, y `useMovimientosRecientes` deja de usarse en Finanzas (Inicio puede seguir con él).
- Responder un pendiente, corregir o eliminar un aviso recarga ese hook.
- Rango por defecto: desde el mes del primer día del calendario (§7) hasta el mes actual, unos 13 meses. Una base más vieja se trata como "estimado sin ajustes anteriores", con una nota.

### 5. App instalable y notificaciones (Entrega 2)

**Archivos estáticos** (`public/`, JS plano, sin bundle):
- `manifest.webmanifest`:
  - `name`/`short_name` "miconta";
  - `start_url` "/";
  - `display` "standalone";
  - colores claros por defecto;
  - íconos PNG 192, 512 y 512 *maskable*, generados una vez desde `favicon.svg` (el constructor elige cómo; se versionan los PNG).
- `index.html`: `<link rel="manifest">` y `apple-touch-icon`.
- `sw.js`:
  - solo maneja `push` (`showNotification` con ícono y `data.url`) y `notificationclick` (enfoca una ventana abierta y navega, o abre `data.url`);
  - **no intercepta `fetch` ni guarda caché**;
  - se registra desde `main` y usa `skipWaiting`/`clients.claim`.
- `vercel.json`:
  - `/sw.js` con `Cache-Control: no-cache`;
  - el manifiesto con `Content-Type: application/manifest+json`;
  - la regla global de CSP se queda igual (ya permite ambos).
- El arnés visual sirve `.webmanifest` y `.png` con su tipo MIME.

**Suscripción:**
- En Configuración: sección "Notificaciones en este dispositivo", con "Activar" y "Desactivar" y el estado actual. "Activar":
  1. pide permiso con `Notification.requestPermission`;
  2. lee la llave pública en `GET /api/push/clave` (pública, sin auth);
  3. llama `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`;
  4. guarda la suscripción en `prefs.push.suscripciones = [{ endpoint, keys: { p256dh, auth }, creada, nombre }]` con lectura-cambio-escritura (máximo 5; al pasar de 5 se borra la más vieja).
- "Desactivar" borra la de este dispositivo y llama `unsubscribe()`.
- Sin soporte de push, o con el permiso negado, se muestra la razón en texto.

**Disparo** (Go, `functions/cfdi/movimientos.go`):
- Solo cuando Appwrite crea la fila (**200 o 201**) y **nunca en 409**, que es el reintento. Ocurre después de guardar y antes del ACK. Hay prueba de esa separación.
- Hace `POST {MICONTA_PUSH_URL}` con `{"id": rowId}` y `Authorization: Bearer {MICONTA_PUSH_SECRET}`, con **timeout de 3 s**. Cualquier error se registra sin secretos y se ignora. El ACK nunca depende de la push.
- Sin esas dos variables no hace nada.
- Las variables se ponen en la consola de Appwrite (`setup.mjs` no maneja variables de función). Después se redespliega la función.

**Envío** (Vercel, `api-src/push/aviso.ts` + `server/push.ts`):
- Valida el secreto (`secretoIgual`) y responde 202 enseguida. El trabajo va en `waitUntil`:
  1. lee la fila como el dueño (helper nuevo de lectura de una fila en `server/appwrite.ts`, con JWT);
  2. lee las prefs;
  3. clasifica con `movimientosDe` (con reglas);
  4. si queda como **pendiente de cajita** (misma definición de §4, con las bases de las cuentas), manda una Web Push a cada suscripción con `web-push`. La librería va en `dependencies`, porque esbuild la deja externa, y `@types/web-push` va en `devDependencies`, porque `tsc` estricto revisa `server/`.
- Contenido: título "Movimiento en una cajita de Nu", cuerpo "¿Cuánto y en cuál? Toca para registrarlo.", `url` `/?pendiente=<id>`. **Sin montos.** TTL de 1 día.
- Una respuesta 404 o 410 borra esa suscripción con `guardarPrefs`.
- Variables nuevas de Vercel: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` genérico que elige el dueño) y `PUSH_HOOK_SECRET` (igual a `MICONTA_PUSH_SECRET`). También necesita las cuatro de Appwrite que ya usa el consejero, que hoy siguen **pendientes del dueño**. Se agregan a la tabla de la guía y a la lista de archivos de `tests/guia-paso5.test.mjs`.

**Enlace profundo:**
- La app lee `?pendiente=<id>` **después** de que hay sesión, así que si pide login el parámetro se conserva.
- Abre Finanzas con el formulario de ese pendiente y luego limpia el parámetro con `history.replaceState`.
- El nombre no choca con `userId`/`secret`.
- Si el pendiente ya se respondió o no existe, avisa "Ese movimiento ya está registrado".

**Pasos del dueño** (no se hacen sin él):
- generar las llaves VAPID y poner las variables en Vercel;
- poner las dos variables en Appwrite y redesplegar;
- instalar la app desde Chrome ("Instalar app" o "Agregar a pantalla principal");
- activar las notificaciones en Configuración;
- en Samsung, si llegan tarde, quitar miconta del ahorro de batería.

Se documentan en una guía nueva, `docs/paso6-app-y-notificaciones.md`.

### 6. Gráfica "¿Vas para arriba?" (Entrega 3; `src/tendencia.ts` puro + `Graficas.tsx`)

**Nombre (decisión mía):** se mantiene el término que ya usa Inicio, **"Flujo libre"**: cobrado − proveedores − extranjeros − SAT, con IVA. Es lo que el dueño llamó "lo que gané". En la app, "utilidad" ya significa otra cosa (por línea, sin IVA), así que no se repite esa palabra.

**Datos:**
- `flujoLibre` por mes de los últimos 12 meses, con las filas de `useFlujo(mesActual)` **directamente, sin `conLibro`**. Finanzas no recibe las filas del libro, y `conLibro` con un libro vacío borraría las facturas del mes.
- La serie empieza en el primer mes con actividad.
- Se reporta `excluded` del total de la serie (nota "N facturas sin tipo de cambio fuera de la gráfica").

**Tendencia:**
- `tendencia(puntos)` → `{ pendiente, intercepto } | null`, por mínimos cuadrados.
- **Solo usa meses cerrados**: termina en el mes anterior. El mes en curso se dibuja como barra marcada "mes en curso", pero no entra en la línea ni en la frase. Da `null` con menos de 3 meses cerrados.
- Frase:
  - "Tu flujo libre va subiendo ~$X al mes" o "va bajando ~$X al mes" (pendiente redondeada a pesos);
  - "Tu flujo libre va estable" si `|pendiente| < $100`.

**Gráfica `FlujoTendencia`:**
- `ComposedChart` con barras coloreadas como `FlujoMeses` (positivo/negativo/cero) y una `Line` punteada con la tendencia.
- Leyenda "Flujo libre positivo / negativo / Tendencia" y tooltip con mes, flujo libre y valor de la tendencia.
- Sin `LabelList` (12 etiquetas no caben en 390 px).
- Va en Finanzas, sección "¿Vas para arriba?". Inicio sigue con sus 6 meses sin cambios.

**Neto contra el mes pasado:**
- Junto a Neto (§2): "+$X vs el mes pasado" (decisión mía, tras la revisión).
- **Se calcula solo con valores capturados**, sin estimados, en los dos lados, arrastrados como `saldoEn`: Neto capturado de este mes − Neto capturado del mes anterior.
- Solo entran las cuentas y tarjetas que tienen valor en **los dos** meses. Las demás se mencionan: "N cuentas nuevas no entran en la comparación".
- Así, empezar a capturar deudas este mes no fabrica una caída, y pagar una tarjeta no fabrica una ganancia. El rendimiento de las cajitas aparece en cuanto el dueño captura su saldo.
- Se oculta si no hay ninguna cuenta comparable. Si este mes no tiene capturas, dice "Actualiza tus saldos para comparar".
- El signo va en el texto, no solo en el color.

### 7. Calendario de gastos (Entrega 3; `src/calendario.ts` puro + `Calendario.tsx`)

**Rejilla:**
- Columnas = semanas, filas = lunes a domingo.
- **53 semanas** hasta la semana de hoy, más **5 semanas futuras**.
- Las celdas se identifican por el string `YYYY-MM-DD`. Todas las fechas se formatean con `timeZone: 'UTC'`, para no correr un día.

**Gasto por día:**
- Suma de `tipo 'gasto'` con monto, por `m.fecha`, sobre el rango cargado (§4). Ese rango empieza en el mes del primer día de la rejilla. Un día fuera del rango cargado se muestra como "Sin datos", no como "Sin gastos".
- No suma facturas (se contarían dos veces) ni traspasos, pagos de tarjeta, cajitas, impuestos, ignorados o "por revisar".

**Niveles:**
- 0 = sin gasto.
- 1–4 por cuartiles de los días con gasto de la ventana.
- Con menos de 4 días con gasto, todos los días con gasto son nivel 2.
- Colores: clases `.heat-0..4` con `color-mix` sobre `--s2`.
- Leyenda "Menos ▢▣■ Más".

**Marcas futuras:**
- La fecha de pago de cada tarjeta que tenga `corte` y `limite`, con el mismo filtro que `proximosPagos`, porque `periodoTarjeta` truena sin ellos. Las demás tarjetas van en una nota: "N tarjetas sin día de pago".
- Las fechas límite de los periodos que caen en las 5 semanas se calculan llamando a `periodoTarjeta` con fechas de la ventana (o exportando el helper interno).
- El pago al SAT, tomado de `useProximoPago` (mes, acuse, fecha):
  - no se marca si el mes es anterior a `fechaAlta` (`beforeAlta`) o si su acuse ya está pagado (`satPagado`);
  - fecha: `dueDate` del acuse si existe, si no `defaultDue`, con la nota "(si es inhábil, el siguiente día hábil)";
  - si caen dos días 17 en la ventana, se marcan ambos.
- Forma ◇ con borde, más el texto en el tooltip.
- Hoy lleva un contorno.
- La leyenda incluye "◇ Toca pagar" y "Hoy".

**Etiqueta de cada día** (`etiquetaDia`):
- "jueves 17 de diciembre de 2026": `Intl` es-MX con `weekday: 'long'`, sin la coma.
- Debajo:
  - "Gastaste $1,240 · 3 gastos", o "Sin gastos" (días pasados);
  - "Toca pagar: Crédito BBVA" y/o "Pago al SAT".
- Los días futuros sin pago no muestran gasto.

**Interacción:**
- Tooltip al pasar el cursor.
- Al **tocar o hacer clic**, el día se fija y debajo aparece su lista de gastos (comercio, banco · cuenta, monto).
- Teclado: la rejilla tiene `role="grid"` y foco móvil con flechas. Enter fija el día. Cada celda lleva `aria-label` con la etiqueta completa.
- Con menos ancho, la rejilla se desplaza en horizontal y empieza mostrando las semanas más recientes.

**Nota fija:** "Cuenta los gastos que llegan por avisos del celular desde el <primer aviso>. Lo que no avisa tu banco no aparece."

**Ubicación:** Finanzas, sección "Tus gastos por día". Puede ir junto a "Gastos por categoría".

### 8. Mapa de cuentas (Entrega 4; `src/mapa.ts` puro + UI)

**Computadora (≥ 900 px):** reemplaza la lista "Cuentas" con tres columnas:
- **Débito**: cuentas `tipo 'cuenta'`;
- **Apartados**: cada grupo alineado a la altura de su madre, con una línea de conexión en CSS (pseudo-elementos, sin medir el DOM). Los apartados sin madre van al final, en el grupo "Sin cuenta madre";
- **Tarjetas**.

Cada tarjeta de cuenta muestra:
- nombre e institución;
- saldo o deuda con su chip (estimado, desactualizado o capturado);
- rendimiento ("13% anual · +$107 este mes");
- en tarjetas: fecha de pago y "a meses".

**Celular:** una columna en este orden:
1. cada cuenta, seguida de sus apartados con sangría;
2. los apartados sin madre;
3. las tarjetas.

**Orden:**
- `moverCuenta(f, id, destino)` es una función pura que reordena el arreglo y se aplica con `saveFinanzas` sobre lo guardado.
  - `destino` es `'arriba' | 'abajo'` (flechas) o `{ antesDe: idVecino }` (arrastre). Se resuelve **dentro de** `moverCuenta` contra el arreglo guardado, nunca con un índice de la pestaña.
  - Si el vecino ya no existe, se mueve al final del grupo.
- Solo se mueve dentro de su grupo:
  - cuentas entre cuentas;
  - tarjetas entre tarjetas;
  - apartados entre apartados de la misma madre;
  - los apartados sin madre forman su propio grupo.
- Si el id ya no existe, lanza `CuentaBorrada`.
- Controles:
  - arrastrar con HTML5 nativo (solo puntero fino);
  - botones ↑↓ en todos los tamaños, con `aria-label` "Subir <nombre>" y "Bajar <nombre>", que funcionan con teclado.
- `agrupar` respeta el nuevo orden.

## Entregas (cada una se prueba y se publica por separado)

1. **Deuda, rendimientos y pendientes de cajitas**: §1, §2, §3, §4 y lo del servidor (panorama, alerta, `/resumen`, herramienta).
2. **App y notificaciones**: §5. Depende de que el dueño haya puesto las variables de Appwrite en Vercel, que ya están pendientes del paso 5.
3. **Gráfica y calendario**: §6 y §7.
4. **Mapa de cuentas**: §8.

## Pruebas y verificación

- **Pruebas puras nuevas o ampliadas:**
  - `finanzas` (campos nuevos, tolerancia, `desdePrimerSaldo` sin tarjetas, `moverCuenta`);
  - `deuda` (deuda estimada, MSI, facturadas/por facturar, residuo en la última);
  - `tarjetas` (`aPagarEstimado` con MSI y aviso ligado);
  - `rendimiento`: 13% por 365 días da 13.88%; también depósito y retiro a mitad del tramo, ajuste a la madre y estados;
  - `movimientos`: los dos textos reales de Nu → `cajita`, con dirección, antes del retorno "sin `$`"; las reglas no lo cambian; queda fuera de gastos, sobres, emparejamiento, acuses y "por revisar";
  - `tendencia`;
  - `calendario` (rejilla, niveles, etiqueta "jueves 17 de diciembre de 2026", marcas de pago);
  - `push` (contenido sin montos, limpieza de 404 y 410);
  - Go (la llamada solo en 201, timeout, sin variables no hace nada).
- `api/` reconstruido y `tests/api-empaquetada.test.mjs` en verde.
- **Arnés visual** (`tests/visual`):
  - los datos falsos se amplían a 12 meses de avisos, avisos de cajita, MSI y tasas;
  - capturas de Finanzas en claro y oscuro, en celular y computadora;
  - hover del calendario y de la gráfica nueva;
  - cero errores de CSP;
  - `--comprobar` idéntico.
- `npm test`, `tsc` y `npm run build` en verde antes de cada publicación.

## Lo que queda al constructor

- Nombres internos, la división exacta en archivos dentro de lo indicado y la forma de generar los PNG.
- El texto fino de ayudas y vacíos, en español y en el tono actual.
- Cómo se ve el formulario de MSI y el de pendientes, dentro de los componentes existentes (`Dialog`, `Segmented`).
- Si la línea de conexión del mapa usa bordes o pseudo-elementos, siempre que no mida el DOM.

## Aún no verificado (decirlo al dueño)

- **Compras con débito Nu (el dueño confirmó el 2026-12-18 que sí compra con débito).**
  - Hoy el lector "Compraste en … por $" no está confirmado con avisos reales. Lo trata siempre como `medio 'tarjeta'` (crédito), así que una compra con débito inflaría Debo.
  - **Antes de construir la parte de deuda de la entrega 1** se leen un aviso real de compra con débito Nu y uno con crédito Nu. Según lo que traigan:
    - si el texto los distingue, hay dos lectores: el de débito da `medio 'cuenta'` y `clase 'compra'`, cuenta como gasto y no toca Debo;
    - si solo los distingue la terminación, se agrega `terminacion` (4 dígitos, opcional) también a las cuentas `tipo 'cuenta'` (la tarjeta de débito), y la compra va a la cuenta o a la tarjeta con esa terminación;
    - si no los distingue nada, una compra de Nu sin terminación **no** suma a Debo. Queda como gasto, con la nota "No sé si fue con débito o crédito", y Debo se corrige con la siguiente captura.

- Qué cifra de deuda muestran las apps de Nu, BBVA y Mercado Pago, y si incluye lo que falta de los meses sin intereses. El diseño pide la deuda **total** y el texto de ayuda lo dice. Si una app muestra otra cosa, se ajusta el texto. Se confirma con los estados de cuenta que ofreció el dueño.
- Si Chrome en su Samsung ofrece "Instalar app" con un service worker sin `fetch`. Mi entendimiento es que ya no se exige, pero no lo he probado en su equipo. La push funciona aunque solo se agregue a la pantalla principal.
- Los avisos de apartados de Mercado Pago y si el saldo principal de Mercado Pago rinde. Por eso el campo de rendimiento también existe en cuentas.
- Las tasas vigentes de cada cajita (cambian; el dueño las revisa en su app).
