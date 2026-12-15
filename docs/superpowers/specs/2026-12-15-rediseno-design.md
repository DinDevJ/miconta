# Rediseño de miconta: estilo app de banco, modo claro y oscuro

Aprobado por el usuario el 2026-12-15 a partir de la maqueta `docs/maqueta-rediseno.html` ("Me gusta, adelante con el rediseño"). Él delegó las decisiones técnicas ("decide tú").

## Por qué

La app solo tiene modo oscuro, con una estética que el usuario quiere cambiar por una "más moderna tipo app de banco". Debe ser lo más fácil de usar posible, con instrucciones en los campos (por ejemplo, fecha de inicio de actividades). El Paso 4 (gastos extranjeros, flujo libre, categorías, finanzas personales) se construirá después sobre este diseño, así que el rediseño va primero.

## Metas

- Nueva paleta y modo claro + oscuro, con tema **Sistema / Claro / Oscuro**.
- Logo nuevo: una **C** relacionada con la contabilidad (pedido explícito del usuario).
- Pantalla **Inicio** tipo app de banco, como en la maqueta: tarjeta principal con lo que hay que pagar al SAT, lista "Termina de configurar tu cuenta", tres resúmenes, gráfica de ventas y compras de 6 meses, ventas por plataforma y movimientos recientes.
- Gráficas más bonitas con una biblioteca actual.
- Ayuda en cada campo que el usuario captura (texto bajo el campo; caja de nota cuando hace falta explicar consecuencias).
- Estados vacíos que dicen qué hacer.
- En celular: barra de pestañas inferior.

## No metas

- No cambia ninguna regla fiscal, cálculo, dato guardado ni la API de Muse. Todo `cierre.ts`, `anual.ts`, `model.ts`, `masivo.ts`, `complemento.ts`, `exportar.ts` queda igual salvo funciones puras nuevas para Inicio.
- No se agrega Paso 4 (la entrada "Mis finanzas" no aparece todavía).
- No se cambia el esquema de Appwrite.

## Anti-metas

- Que algo que hoy funciona deje de funcionar o desaparezca (todas las acciones actuales siguen disponibles).
- Romper la CSP de `vercel.json` (`style-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self' https://*.cloud.appwrite.io`). No se agregan CDNs ni estilos en línea en HTML; los estilos que React pone por CSSOM (`style={{…}}`) sí están permitidos.
- Usar el color solo para dar significado: cada estado lleva texto (Cobrada, Por pagar, Cancelada…).

## Enfoques considerados

1. **CSS propio con variables y `light-dark()`** (elegido): se reescribe `style.css` con tokens; los componentes conservan sus clases y estructura. Bajo riesgo, sin cambiar la lógica de cada pantalla, CSP intacta.
2. Tailwind CSS 4: obliga a reescribir el marcado de todos los componentes con clases utilitarias sin ganancia visible para el usuario.
3. Biblioteca de componentes completa (shadcn/Base UI + Tailwind): aún más reescritura y dependencias.

## Decisiones (del usuario y mías)

Del usuario: estilo app de banco, paleta nueva, claro y oscuro, gráficas más bonitas, bibliotecas actuales, iconos, ayudas en campos, logo con C contable, la maqueta tal como está.

Mías (versiones verificadas en npm el 2026-12-15):

- **Colores**: tokens de la maqueta (`--bg`, `--surface`, `--surface-2`, `--line`, `--ink`, `--ink-2`, `--brand`, `--brand-ink`, `--brand-soft`, `--good(-soft)`, `--warn(-soft)`, `--bad(-soft)`, `--s1..--s3`) con sus valores exactos de `docs/maqueta-rediseno.html`. Series de gráficas: azul `#257de0`/`#338ced`, naranja `#f47230`/`#e76624`, aqua `#00b894`/`#00a888` (validadas para daltonismo en ambos modos; en claro naranja y aqua quedan bajo 3:1, así que toda gráfica lleva leyenda y tooltip o etiquetas). Ventas = serie 1, compras = serie 2, siempre.
- **Tema**: preferencia `sistema | claro | oscuro` guardada en `localStorage` (clave `miconta-tema`), aplicada como `data-theme` en `<html>` antes del primer render para que no parpadee, también en la pantalla de acceso. Se cambia desde un botón en la barra superior y desde Configuración. (Mi call: por dispositivo y no en la cuenta, para que funcione antes de iniciar sesión.)
- **Letra**: Geist Variable (`@fontsource-variable/geist`), números tabulares en montos. Reemplaza DM Sans.
- **Iconos**: `lucide-react` actualizado a la versión 1.x vigente.
- **Gráficas**: Recharts 3, cargado con `React.lazy` solo donde hay gráficas. Barras con puntas redondeadas de 4 px, rejilla tenue, tooltip al pasar el mouse o tocar, leyenda.
- **Montos animados**: `@number-flow/react` solo si funciona con la CSP de producción; si no, se omite (no es requisito).
- **Logo**: SVG propio, mosaico redondeado color `--brand` con una "C" abierta cuyo interior lleva tres renglones de libro contable (líneas horizontales escalonadas). Se usa en la barra lateral, el acceso y como favicon.

## Pantallas

- **Estructura**: barra lateral (≥ 900 px) con logo, secciones (Inicio, Libro mensual, Libro anual, Ventas, Compras, Por cobrar, Usuarios si es admin), Configuración y la cuenta abajo. En < 900 px, barra inferior con Inicio, Mensual, Anual, Cobros y Ajustes; Ventas y Compras quedan accesibles desde las tarjetas y desde el Libro mensual.
- **Inicio** (vista nueva y la que abre al entrar):
  - Saludo y selector de mes (mismo mes compartido con el Libro mensual).
  - Tarjeta principal "Tu próximo pago al SAT": el mes cuyo plazo sigue abierto según la fecha de hoy (no el mes seleccionado): si hoy es día 1–17, el mes anterior; si es 18 o después, el mes en curso. Muestra el total y el desglose IVA / ISR que hoy calcula `SaldoCard` (misma lógica, extraída a un hook reutilizable para no duplicarla), la fecha límite (la `dueDate` del acuse si existe; si no, día 17 del mes siguiente al declarado), cuántos días faltan, y "Ver cierre" abre el cierre de ese mes. Si el mes ya tiene acuse pagado, lo dice ("Pagado"). Si no se puede calcular, muestra el mismo motivo que da `SaldoCard`.
  - "Termina de configurar tu cuenta": pasos RFC, régimen 626, fecha de inicio de actividades, saldo a favor inicial y token de Muse, cada uno con su estado según `Settings`, y un botón que abre Configuración. Desaparece cuando todo está listo.
  - Tres resúmenes del mes: ventas, compras y por cobrar (mismas cifras que hoy usa el Libro mensual), con número de comprobantes.
  - Gráfica de barras ventas vs compras de los últimos 6 meses (total por mes en MXN, sin canceladas, notas de crédito restando, como `totals`). Cada mes se carga con `listMonth`.
  - Ventas por plataforma del mes (barra segmentada + lista con porcentaje y monto).
  - Movimientos recientes: últimas 5 facturas del mes con su estado; tocar una abre su detalle.
- **Libro mensual, Compras, Ventas, Por cobrar, Libro anual, Cierre, Acuses, Impuestos, Importar, Detalle, Configuración, Usuarios, Acceso**: mismo contenido y acciones, con el nuevo estilo (tarjetas, chips de estado, tablas legibles, botones de 40–44 px).
- **Analytics del mes**: se rehace con Recharts (actividad por día, estado de cobros, facturas por plataforma), mismas cifras.
- **Ayudas**: cada campo de Configuración (RFC, régimen, fecha de inicio de actividades, saldo a favor inicial, plataformas, ingresos adicionales, token de Muse), la captura manual de facturas, la fecha de pago, la fecha de cancelación y el registro de pago del acuse llevan una línea de ayuda que dice qué poner y de dónde sacarlo.

## Lo que queda al constructor

- El acomodo exacto de cada pantalla secundaria, respetando tokens y componentes de la maqueta.
- Textos de ayuda concretos (en español, cortos, sin inventar reglas fiscales; si una regla no está en el código o en estas notas, no se afirma).
- Las funciones puras nuevas para Inicio (`src/inicio.ts`) y su prueba.

## Verificación

- `npm test`, `npm run build` y `go test` siguen pasando.
- Capturas en claro y oscuro, escritorio y celular, de Inicio, Libro mensual, Libro anual, Configuración y Acceso.
- Prueba con la CSP de producción servida localmente sobre `dist/` (sin errores de CSP en consola).

## Respuestas a la revisión del diseño (mis calls)

1. **Gráfica de 6 meses y resúmenes de Inicio**: por **mes de emisión** (igual que el Libro mensual), en **MXN** con `rate`/`toMXN` de `cierre.ts`, monto **sin IVA** (`total − vat + vatWithheld + isr`, como la base del ISR), sin canceladas, notas de crédito (E) restando. Las facturas en otra moneda sin tipo de cambio no se suman y la gráfica dice cuántas quedaron fuera. Los tres resúmenes muestran la misma cifra que el Libro mensual (`totals` por moneda), para que nunca se contradigan.
2. **Próximo pago**: con la regla de días 1–17 / 18+. Del 18 en adelante el mes en curso aparece con la etiqueta "en curso · provisional". Si el mes del plazo ya tiene acuse pagado, la tarjeta dice "Pagado el <fecha>" y ofrece ver el cierre; no salta a otro mes. Sin acuse, la fecha límite se muestra como "17 de <mes> (si es inhábil, el siguiente día hábil)".
3. **SaldoCard**: sigue en el Libro mensual con el estilo nuevo. Su cálculo (monto, IVA, ISR, partes del texto) se extrae a una función pura reutilizable por la tarjeta de Inicio; el texto de las partes se conserva tal cual.
4. **Navegación en celular**: la barra inferior tiene Inicio, Mensual, Anual, Cobros (= Por cobrar) y Ajustes. Ajustes abre Configuración, que en celular también muestra la cuenta, el tema, cerrar sesión y, para admin, Usuarios. El Libro mensual gana un selector segmentado Todas / Ventas / Compras / Por cobrar en todas las pantallas.
5. **Lista de configuración**: pasos obligatorios = RFC válido, régimen 626, fecha de inicio de actividades, saldo a favor inicial capturado (cualquier monto, incluido 0). Muse es opcional, marcado "Opcional". La tarjeta desaparece al completar los obligatorios; también se puede ocultar (se recuerda en `localStorage`).
6. **Alcance del restyle**: pasada completa a todas las pantallas, conservando los nombres de clase cuando sirvan.
7. **Dependencias**: al subir lucide-react se corrigen los iconos renombrados. Si Recharts no pasara la prueba con la CSP, se vuelve a SVG propio con el nuevo estilo (bloqueante resolverlo antes de publicar). NumberFlow es opcional.
