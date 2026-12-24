# Metas (personal y negocio) y API de metas para Muse — diseño

Fecha: 2026-12-24. Estado: borrador para aprobación del dueño (revisado por un lector que lo tendría que construir).

## Intención

El dueño quiere anotar en miconta lo que quiere lograr en el año o en un mes y ver qué tan cerca va. Hay cuatro clases de metas en lo que dijo:

- **Compras con precio** (lista de deseos): constituir la empresa, registrar su marca en el IMPI, una Mac mini. Unas son del negocio y otras personales.
- **Ganancias del mes o del año**: «meta mensual es haberla cumplido al final del mes; esto incluye ganancias».
- **Hábitos y logros personales** sin dinero, como «hacer más ejercicio» o «mejorar mi físico»: algo que se cumple una vez (se palomea) o que se repite cierto número de veces en el mes o el año (botón +1; «Vas 7 de 12»).
- **Llegar a un número** que el dueño va actualizando, como su peso («bajar de 82 a 75 kg») o una distancia («correr 5 km»).

Cada meta es **Personal** o **Negocio**, porque hoy todo está mezclado y quiere empezar a distinguirlo.

Además quiere que **Muse** (el agente que ya sube sus facturas a la API de miconta y conoce sus objetivos) pueda **cargar y actualizar metas por API**. Quiere también el **prompt** para conectarlo.

Por qué (lectura confirmada en la conversación): planear sus compras grandes y saber si el negocio se sostiene solo o vive de su dinero personal.

## Metas y no metas

**Metas**

- Sección «Metas» con metas de tipo compra, ganancia, hábito o medida, cada una para un mes, para un año o para «algún día».
- Avance automático cuando hay con qué medirlo: el saldo de un apartado ligado para las compras, y el flujo libre o lo cobrado para las ganancias.
- Separación Personal / Negocio, con totales por lado.
- API `/api/v1/metas` para Muse (listar, crear sin duplicar, editar, borrar) con el mismo token de Muse.
- Cada meta es su propia fila en una tabla nueva `metas`, para que Muse y el navegador nunca se pisen y las metas no llenen las preferencias.
- Guía y prompt para Muse.

**No metas (en esta entrega)**

- Marcar cuentas, apartados, tarjetas o movimientos como personal o negocio. Es la segunda entrega acordada.
- Que el consejero (Telegram/MCP) lea las metas.
- Notificaciones de metas.
- Metas de gasto máximo por categoría: eso ya lo cubren los sobres.
- Metas en otra moneda que no sea MXN.

**Anti-metas (sería un fracaso aunque funcione)**

- Que Muse duplique metas al reintentar o al volver a mandar lo mismo.
- Que una escritura de Muse borre otras preferencias (finanzas, tokens), o que una pestaña del navegador borre lo que Muse acaba de escribir.
- Mostrar un avance como si fuera seguro cuando sale de un estimado o le faltan datos. Si el saldo es estimado o hay facturas fuera del cálculo, se dice.
- Que «Ganancia» se confunda con un cálculo fiscal: es el flujo libre de miconta, no la utilidad fiscal.

## Restricciones (del proyecto)

- Texto en español. CSP estricta: sin estilos ni scripts en línea; el atributo `style` solo vía props de React donde ya se usa.
- Estados nunca solo con color: chips con texto, de 12 px o más.
- Montos en millonésimas `bigint`, como en `cierre.ts`, `flujo.ts` y `finanzas.ts`; los montos tecleados pasan por `normalizarMonto`.
- Lógica pura y probada en `src/*.ts` (sin imports de Vite), UI en `.tsx`.
- Funciones de Vercel en `api-src/` → `npm run build` → `api/**/*.js` versionado (`tests/api-empaquetada.test.mjs`).
- Nada del dueño en pruebas ni en el arnés: datos falsos y genéricos.
- Las preferencias de un usuario de Appwrite tienen un máximo de 64 kB y ya guardan Finanzas, el historial del consejero, push y tokens. Por eso las metas **no** van en `prefs`.
- La regla de `vercel.json` para `/api/v1/facturas` y `/api/v1/movimientos` las reenvía a Appwrite. `/api/v1/metas` **no** debe reenviarse: es una función de Vercel.

## Enfoques considerados

1. **Función de Vercel `/api/v1/metas` y tabla `metas` en Appwrite (elegido).**
   - Cada meta es una fila con permisos del dueño, como los gastos anotados a mano en `movimientos`.
   - Editar o borrar una meta toca solo su fila, así que Muse y el navegador no se pisan.
   - Las metas no ocupan las prefs, que tienen 64 kB y ya guardan Finanzas, el historial del consejero, push y tokens.
   - La función de Vercel verifica el token de Muse igual que `server/mcp.ts`: prefijo `mc_<userId>_` y sha256 del secreto contra `prefs.apiToken.hash`, en tiempo constante. Para esto se lee solo el hash.
   - Después lee y escribe las filas **como el dueño**, con un JWT de `crearJwt` y `X-Appwrite-JWT`, como ya hace `server/appwrite.ts`. Nunca usa la llave para las filas.
   - No hay que redesplegar la función de Go. La tabla se crea en Appwrite y se agrega a `infra/resources.json`.
2. **Metas en `prefs.metas`, escritas desde una función de Vercel.**
   - Se descartó.
   - Leer, cambiar y escribir las prefs completas (`guardarPrefs` y los guardados del navegador) pierde una de dos escrituras simultáneas, porque Appwrite no tiene escritura condicional sobre prefs.
   - 100 metas con notas y enlaces pueden pasar de 64 kB. Si se llenan las prefs, fallarían también Finanzas, push y el consejero.
3. **Ruta nueva en la función Go de Appwrite.**
   - Se descartó porque exige un redespliegue manual y no agrega nada frente a Vercel.

El dueño dejó el cómo a criterio. El revisor señaló los riesgos del 2 (espacio y escrituras simultáneas), así que se eligió el 1.

## Modelo de datos: tabla `metas`

Tabla `metas` en la base `miconta`, en `infra/resources.json` con los mismos permisos que `movimientos`: solo `create("users")`, y cada fila con read, update y delete para `user:<dueño>`.

- Columnas reales: `creada` (string, instante ISO) y `payload` (texto, JSON con la `Meta`; 8 KB alcanzan).
- El `id` de la meta es el `$id` de la fila (`ID.unique()`).
- Las listas usan `filaDelDueno`, como `movimientos`: solo cuentan las filas con `delete("user:<dueño>")`.
- Máximo **200** metas por usuario: la API y el diálogo cuentan las filas antes de crear.

```
Meta = {
  id: string              // $id de la fila
  nombre: string          // 1–80 caracteres, sin espacios a los lados
  tipo: 'compra' | 'ganancia' | 'habito' | 'medida'
  ambito: 'personal' | 'negocio'   // ganancia → siempre 'negocio'
  para?: string           // 'AAAA-MM' (meta del mes) | 'AAAA' (meta del año); ausente = «algún día»
  monto?: string          // MXN normalizado > 0. compra: precio (opcional: «precio por definir»);
                          // ganancia: objetivo (obligatorio); habito y medida: nunca
  medida?: 'flujoLibre' | 'cobrado'   // solo ganancia; ausente = 'flujoLibre'
  apartadoId?: string     // solo compra: id de una cuenta de Finanzas que no sea tarjeta
  nota?: string           // ≤ 500
  enlace?: string         // solo http(s), ≤ 300 (la página de la Mac mini)
  logrado?: { fecha: 'AAAA-MM-DD', monto?: string }   // compra o hábito «una vez»; monto solo en compra = lo que costó
  // Hábito:
  veces?: number          // solo habito: objetivo de veces en el periodo, entero 1–1000; ausente = «una vez»
  hechas?: number         // solo habito con veces: entero 0–10000 (se suma con +1 y se corrige con −1)
  // Medida (llegar a un número):
  inicial?: number        // solo medida: de dónde parte (0–1,000,000, hasta 2 decimales), obligatorio
  objetivo?: number       // solo medida: a dónde quiere llegar, obligatorio y distinto de inicial
  unidad?: string         // solo medida: 1–12 caracteres («kg», «km», «min»), obligatorio
  registros?: { fecha: 'AAAA-MM-DD', valor: number }[]   // solo medida: máximo 100, se van los más viejos
  creada: string          // instante ISO UTC
  origen?: 'muse'         // si la creó Muse
}
```

Reglas:

- **Ganancia** exige `para`, porque una ganancia «algún día» no se puede medir.
- **Hábito con `veces`** exige `para` (las veces se cuentan dentro de un mes o un año). Sin `veces` es «una vez» y puede ser «algún día».
- **Medida**: `para` opcional. La dirección se deduce: si `objetivo` < `inicial`, hay que bajar; si no, subir. Los valores son números con hasta 2 decimales.
- **Lectura tolerante** (`readMeta(fila)` por fila, como `readFinanzas`):
  - una fila con `payload` ilegible se omite de la lista sin tronar;
  - recorta nombres largos a 80 caracteres;
  - ignora campos que no corresponden al tipo;
  - un `apartadoId` que no existe se conserva, pero la UI dice «Apartado borrado» y no da avance.
- **`metaError(meta, metas, finanzas)`** valida y devuelve el mensaje en español, o `null`. La usan el diálogo y la API.
- **Duplicado** (se revisa contra la lista al crear; dos creaciones exactamente simultáneas podrían duplicar y se acepta): misma clave `nombre` normalizado (sin mayúsculas, acentos ni espacios repetidos) + `para` (o «algún día»). Una meta ya lograda también cuenta como duplicado.

## Avance (puro, `src/metas.ts`)

**Compra con `apartadoId`**

- Avance = saldo del apartado según `estimados` (el mismo de Finanzas), tope en el precio.
- Lleva el chip de estado del saldo (capturado, estimado o desactualizado).
- «Te faltan $X».
- Con `para` futura, además: «~$Y al mes para llegar en <mes>».
  - Y = faltan ÷ meses que quedan, contando el mes en curso hasta el mes objetivo inclusive. Para una meta de año, hasta diciembre.
- Si el mismo apartado está ligado a varias metas, cada una muestra el saldo completo y avisa «Este apartado también es de: <otras>». No se reparte.

**Compra sin apartado o sin precio**

- Sin avance: solo precio (o «precio por definir») y «Ya lo compré».

**Ganancia**

- Medida `flujoLibre`: `flujoLibre` de `flujo.ts` del mes (cobrado − proveedores − extranjeros − SAT pagado), con las mismas facturas que `useFlujo`.
- Medida `cobrado`: el `cobrado` de ese mismo cálculo.
- Una meta de año suma los meses del año hasta el mes en curso.
- Estados:

  | Cuándo | Estado |
  |---|---|
  | El periodo no ha empezado | «Aún no empieza» |
  | El periodo está en curso | «Vas en $X de $Y», con chip «en curso» |
  | Ya terminó y llegó | «Cumplida», con lo que logró |
  | Ya terminó y no llegó | «No se cumplió · $X de $Y» |

- Si hay facturas fuera del cálculo (sin tipo de cambio), se usa la `notaExcluidas` existente (`tendencia.ts`). El flujo usa `total` con IVA, así que los impuestos pendientes no cambian la cifra y no llevan nota.
- Las metas de ganancia **no** se marcan como logradas a mano: su estado se calcula siempre.

**Hábito**

- «Una vez»: sin avance; «Ya lo logré».
- Con `veces`: «Vas N de M» con +1 y −1 (nunca menos de 0).
  - En curso: chip «en curso».
  - Periodo terminado: «Cumplida» si `hechas` ≥ `veces`; si no, «N de M».
  - El estado se calcula, no se marca a mano.
  - Un periodo futuro dice «Aún no empieza» y no ofrece +1.

**Medida (llegar a un número)**

- Actual = el último registro por fecha (si hay dos el mismo día, el último agregado), o `inicial` sin registros.
- Avance = (inicial − actual) ÷ (inicial − objetivo), entre 0 % y 100 %.
- Texto: «Vas en 78.5 kg · te faltan 3.5 kg», o «Llegaste a 75 kg» cuando alcanza el objetivo (≤ al bajar, ≥ al subir).
- «Anotar medida» agrega un registro con la fecha de hoy en México (editable). Se muestra el historial de los últimos registros.
- Cumplida: se calcula al alcanzar el objetivo, con la fecha del registro que lo alcanzó. Un periodo vencido sin alcanzarlo va a «Pasadas»: «No se cumplió · llegaste a X».
- Datos de salud (peso): son privados como todo lo demás (filas con permisos del dueño). Nunca en registros del servidor ni en pruebas; el arnés usa valores falsos.

**Lograda**

- Una compra o un hábito «una vez» con `logrado` pasa a «Logradas», con la fecha y lo que costó si se anotó. También van a «Logradas» los hábitos con veces y las medidas cumplidas (calculadas) cuyo periodo ya terminó o, en medidas, que alcanzaron su objetivo.
- «Deshacer» la regresa.

**Totales por ámbito**

Por Personal y por Negocio hay dos cifras:

- **Este mes**: compras con `para` igual al mes en curso.
- **Este año**: compras con `para` del año en curso, sea el año o cualquiera de sus meses. Incluye las del mes.

Cada cifra es lo que falta, en tres pasos:

1. Se suman los precios de las compras no logradas con precio.
2. Se restan los saldos de sus apartados ligados, cada apartado **una sola vez**. Un apartado aporta como máximo la suma de los precios de las metas suyas de ese grupo.
3. El resultado nunca baja de $0.

Ejemplo: «Negocio: te faltan $X para tus compras de 2027». Si algún saldo usado es estimado, el total lleva el chip «estimado».

## Interfaz

**Sección «Metas»**

- En la barra lateral (escritorio). En el celular, la `TabBar` no cambia (ya tiene 5); se llega desde la tarjeta de Inicio.
- Encabezado con «Agregar meta» y un filtro segmentado: Todas / Personal / Negocio.
- Grupos en este orden, cada meta como fila con nombre, chip de ámbito, monto y avance:
  1. **Este mes** (`para` = mes en curso).
  2. **Este año** (`para` = año en curso, o un mes posterior del año en curso).
  3. **Más adelante** (meses o años posteriores).
  4. **Algún día**.
  5. **Logradas**.
  6. **Pasadas** (ganancias, hábitos y medidas de periodos terminados sin cumplir, y compras u hábitos «una vez» no logrados de periodos vencidos, con «venció en <mes>»). Las ganancias cumplidas de periodos terminados van a Logradas.
- **Diálogo** «Agregar meta» / «Editar meta»:
  - tipo, nombre, ámbito, para (Este mes / mes elegido / Este año / año elegido / Algún día);
  - monto (precio u objetivo), medida (solo ganancia), apartado (solo compra; lista de cuentas y apartados de Finanzas), veces (solo hábito: «Una vez» o «N veces»), inicial/objetivo/unidad (solo medida), nota, enlace;
  - «Eliminar meta» al editar.
- **Inicio**: tarjeta «Tus metas de <mes>» con hasta 3 metas del mes en curso y su avance (un hábito con veces lleva su +1 ahí mismo), y el enlace «Ver todas». Sin metas: «Agrega tu primera meta» con el botón. Se puede ocultar si el dueño nunca usa Metas: lo decide quien construye, sin estorbar la tarjeta del SAT.
- **Guardado**:
  - desde el navegador, en `api.ts`: `listMetas`, `crearMeta` (id pedido una vez al abrir el diálogo y reutilizado en reintentos; un 409 es que ya se guardó, como en los gastos manuales), `editarMeta` (actualiza solo el `payload` de esa fila) y `borrarMeta`;
  - las filas se crean con `ownerPermissions`.
- **Avance**:
  - las compras usan `estimados`, con los mismos avisos que Finanzas (`useMovimientosRango`);
  - las ganancias usan `useFlujo`;
  - mientras cargan, «Calculando…» sin cifras.

## API para Muse: `/api/v1/metas` (función de Vercel)

Archivo `api-src/v1/metas.ts`, con la lógica en `server/metas.ts` (puro e inyectable, con pruebas como `server/mcp.ts`).

**Autenticación**

- `Authorization: Bearer mc_<userId>_<secreto>` o `X-Api-Key: mc_<userId>_<secreto>`.
- Solo vale el token de Muse (`prefs.apiToken`), comparado en tiempo constante. Sin token válido: 401 `{"error":"Token inválido."}`.
- Antes de autenticar solo se revisa el prefijo y se lee el hash de las prefs. No se lee ni una fila de metas ni nada más.
- Error al leer las prefs: 502.

**Operaciones**

| Método | Qué hace | Respuestas |
|---|---|---|
| `GET` | Lista las metas guardadas | 200 `{"metas":[...]}` |
| `POST` (JSON con una meta) | Crea la meta | 201 `{"status":"created","meta":{...}}`; 200 `{"status":"exists","meta":{...}}` si ya hay una con la misma clave (no la cambia); 422 `{"error":"..."}` |
| `PATCH ?id=<id>` (JSON parcial) | Edita los campos enviados | 200 `{"status":"updated","meta":{...}}`; 404 `not_found`; 422 |
| `DELETE ?id=<id>` | Borra la meta | 200 `{"status":"deleted"}`; 404 |

- Sin `id` en POST: el servidor lo genera. Al crear, `origen: 'muse'`.
- En PATCH no se puede cambiar el `tipo`. `logrado` acepta `{ fecha, monto? }` o `null` para deshacer.
- Hábito con veces: PATCH `{"sumar": 1}` (o −1) suma a `hechas` sobre lo guardado justo antes, sin bajar de 0; `hechas` también se puede fijar.
- Medida: PATCH `{"registro": {"fecha": "AAAA-MM-DD", "valor": 78.5}}` agrega un registro (fecha opcional: hoy en México).
- En vez de `apartadoId`, POST y PATCH aceptan `apartado` (nombre). Se resuelve contra las cuentas de Finanzas que no son tarjeta, sin distinguir mayúsculas, acentos ni espacios. Si no existe o es ambiguo: 422 con los nombres disponibles.
- Más de 200 metas: 422 «Ya tienes 200 metas; borra alguna antes de agregar otra.»

**Límites y formato**

- Cuerpo de hasta 32 KB (413).
- Solo `application/json` en POST y PATCH (415).
- Otros métodos: 405 con `Allow`.
- Toda respuesta es JSON.

**Escritura**

- Filas de `metas` como el dueño: JWT de `crearJwt` y `X-Appwrite-JWT`.
- Al crear, permisos `read`, `update` y `delete` para `user:<MICONTA_USER_ID>`.
- PATCH y DELETE solo tocan filas que pasan `filaDelDueno`. Una fila ajena responde 404.
- Las prefs nunca se escriben.

**Registros**

- Sin secretos ni contenido de las metas: solo el método y el estado.

**Variables de Vercel**

- Las del MCP: `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY` (con `users.read` y `users.write` para el hash y el JWT) y `MICONTA_USER_ID`. Sin ellas: 500 `Falta configurar …`, como las otras rutas.

**Infraestructura**

- Crear la tabla `metas` en el proyecto de Appwrite con sus columnas y permisos, y agregarla a `infra/resources.json` para que `setup.mjs` la cree en un proyecto nuevo.
- Quien construye la crea con las herramientas de Appwrite disponibles en la sesión, o deja el paso documentado para el dueño en `docs/metas-muse.md`.

**Guía**

- `docs/metas-muse.md` con ejemplos `curl` y el prompt para Muse (abajo), sin datos reales.

## Prompt para Muse (borrador; se ajusta al API final)

> Tienes acceso a la API de metas de miconta en `https://miconta.danaus.dev/api/v1/metas` con el mismo token de miconta que usas para facturas (`Authorization: Bearer <token>`). Antes de crear, haz `GET` para ver las que ya existen. Crea cada meta con `POST` y JSON: `nombre`, `tipo` (`compra` con `monto` = precio si lo sabes; `ganancia` con `monto` = objetivo y `para` obligatorio; `habito` para algo personal como hacer ejercicio, con `veces` si se repite en el periodo, y entonces `para` obligatorio; `medida` para llegar a un número, con `inicial`, `objetivo` y `unidad`, como el peso en kg), `ambito` (`personal` o `negocio`), `para` (`AAAA-MM` para una meta del mes, `AAAA` para el año; omítelo para «algún día»), y opcionalmente `nota`, `enlace` y `apartado` (nombre del apartado de Finanzas con el que ahorra para esa compra). Si responde `exists`, ya estaba: no insistas. Para cambiar algo usa `PATCH ?id=`; para sumar una vez a un hábito manda `{"sumar":1}` y para anotar una medida `{"registro":{"valor":78.5}}`; para marcarla lograda manda `logrado: {"fecha":"AAAA-MM-DD","monto":"…"}`. No inventes precios: si no lo sabes, omite `monto`. Respeta los mensajes de error en español y corrige el dato que piden.

## Pruebas

- `tests/metas.test.mjs`:
  - `readMeta` tolerante (fila ilegible omitida);
  - `metaError`: cada regla y la de duplicados;
  - avance de compra con apartado (estimado, tope en el precio, «al mes» con meses que quedan, apartado compartido, apartado borrado);
  - ganancia del mes y del año con `flujoLibre` y con `cobrado`, sus cuatro estados y la nota de excluidas;
  - hábito una vez y con veces (en curso, cumplido, no cumplido, futuro; −1 sin bajar de 0);
  - medida al bajar y al subir (actual, avance acotado, cumplida con la fecha del registro, registros del mismo día, máximo 100);
  - agrupación (este mes, este año, más adelante, algún día, logradas, pasadas) y totales por ámbito, incluido un apartado compartido por dos metas (contado una vez y con tope).
- `tests/metas-api.test.mjs`, con prefs simuladas:
  - 401 sin token, con token de otro usuario y con el token de notificaciones o del MCP;
  - GET;
  - POST 201, `exists` y 422;
  - `apartado` por nombre: resuelto, desconocido y ambiguo;
  - PATCH y DELETE con 404; `sumar` y `registro` en el tipo correcto y 422 en otro tipo;
  - 413, 415 y 405;
  - que nunca se escriban prefs;
  - que antes de autenticar solo se lea el hash;
  - que las filas se lean y escriban con JWT (nunca con la llave) y con permisos del dueño;
  - que una fila sin `delete("user:<dueño>")` no aparezca ni se pueda editar.
- Arnés visual:
  - captura `metas-<tema>-<tamaño>.png` y la tarjeta de Inicio, con metas falsas de los tres tipos y de los dos ámbitos;
  - revisa el diálogo con teclado, los chips con texto de 12 px o más y que no haya atributo `style`.
- `--comprobar` debe seguir con todas las cifras fiscales idénticas: Metas no toca cálculos fiscales.

## Lo que queda a criterio de quien construye

- Íconos, orden exacto de los campos del diálogo y textos de ayuda, siguiendo el tono de la app.
- Si la tarjeta de Inicio se oculta cuando no hay ninguna meta guardada.
- Forma exacta de la barra de avance (con texto, nunca solo color).
- Paginación o límite de lista en la UI si hay muchas metas en un grupo.
