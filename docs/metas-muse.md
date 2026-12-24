# Metas: API para Muse

Muse puede listar, crear, editar y borrar tus metas en miconta con la ruta `/api/v1/metas`. Usa el mismo token que ya usa para subir facturas. Esta guía trae la puesta en marcha, cada operación con un ejemplo `curl`, las respuestas y el prompt para Muse.

Todos los ejemplos usan marcadores como `mc_<tu-id>_<secreto>` y datos inventados («Laptop demo», «Ahorro Demo»). Reemplázalos por los tuyos solo en tu terminal o en Muse; nunca los pegues en el repositorio ni en el chat.

## 0. Puesta en marcha (solo el dueño)

1. **Publicar la rama.** La ruta solo existe en producción después de fusionar la rama a `main` (Vercel despliega desde ahí). Antes, `https://miconta.danaus.dev/api/v1/metas` responde 404.
2. **Crear la tabla `metas` en Appwrite.** Mientras falte, la vista Metas y la API dicen «Falta crear la tabla metas en Appwrite (ver la guía de metas).» (la API, con 500). Tienes dos formas:
   - **Consola** (recomendada en el proyecto que ya existe, porque no vuelve a desplegar las funciones de Go):
     1. Databases › `miconta` › Create table, con id `metas` y nombre `Metas`.
     2. En Settings, activa **Row security**.
     3. En Permissions, agrega el rol «All users» (`users`) solo con **Create**, sin Read, Update ni Delete.
     4. Crea las columnas `creada` (string, tamaño 30, requerida) y `payload` (mediumtext, requerida).
   - **`infra/setup.mjs`**: crea la tabla desde `infra/resources.json` (`metasTable`) y revisa sus permisos, pero **también vuelve a desplegar** `leer-cfdi` y `gestionar-usuarios`. Necesita una llave de administración temporal, como en el paso 1 de la [puesta en marcha del paso 5](paso5-puesta-en-marcha.md). Bórrala al terminar.
3. **Variables de Vercel.** Son las mismas del consejero y el MCP: `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_API_KEY` (la llave con `users.read` y `users.write`) y `MICONTA_USER_ID`. Si ya funciona `/api/mcp`, no hay que agregar nada. Mientras falte alguna, la ruta responde 500 `{"error":"Falta configurar …"}`.
4. **Token.** Es el «Token para Muse» de Configuración, el mismo de las facturas. Si Muse ya sube facturas, ya lo tiene.

`vercel.json` **no** reenvía `/api/v1/metas` a Appwrite (solo reenvía `/api/v1/facturas` y `/api/v1/movimientos`): es una función de Vercel (`api-src/v1/metas.ts`). No hay que redesplegar la función de Go.

## 1. Cómo funciona

- **Cada meta es una fila** de la tabla `metas`, con permisos solo para ti. Editar o borrar una meta toca solo su fila, así que Muse y el navegador no se pisan. Las metas no van en tus preferencias.
- **La función nunca escribe tus preferencias.** Con la llave solo lee el hash del token y tus cuentas de Finanzas (para resolver un apartado por nombre), y crea un JWT de corta duración de tu usuario. Las filas las lee y escribe **como tú**, con ese JWT, nunca con la llave. Así la seguridad por fila deja fuera las filas de otros usuarios. Además, solo cuentan las filas que tienen tu permiso de borrar.
- **Antes de revisar el token no lee ninguna meta.** Primero revisa el prefijo `mc_<tu-id>_`, luego compara el sha256 del secreto con el guardado, en tiempo constante.
- **Registros**: solo el método y el estado (por ejemplo `Metas: PATCH 502`), nunca el token ni el contenido de una meta.
- **Hoy** es la fecha de México (UTC−6), como en el resto de la app.

## 2. Autenticación

Manda el token en uno de estos encabezados:

```
Authorization: Bearer mc_<tu-id>_<secreto>
X-Api-Key: mc_<tu-id>_<secreto>
```

Solo vale el token de Muse. El token de los avisos del celular, el del conector MCP, un token de otro usuario o ningún token responden:

```
401 {"error":"Token inválido."}
```

Si no se pueden leer tus preferencias para revisar el token: `502 {"error":"No se pudo verificar el token."}`.

En los ejemplos, primero define el token en tu terminal:

```sh
TOKEN='mc_<tu-id>_<secreto>'
URL='https://miconta.danaus.dev/api/v1/metas'
```

## 3. La meta

Los campos que se mandan en POST y PATCH:

| Campo | Para qué tipo | Qué es |
|---|---|---|
| `nombre` | todos | 1 a 80 caracteres |
| `tipo` | todos | `compra`, `ganancia`, `habito` o `medida`; no cambia después de crearla |
| `ambito` | todos | `personal` o `negocio`; una ganancia siempre es `negocio` (si no lo mandas, se pone solo) |
| `para` | todos | `AAAA-MM` (meta del mes) o `AAAA` (meta del año); sin él, «algún día». Obligatorio en `ganancia` y en `habito` con `veces` |
| `monto` | `compra`, `ganancia` | MXN mayor que 0, con hasta 2 decimales (`"15000"`, `"$15,000.00"` o `15000`). En compra es el precio (opcional: sin él, «precio por definir»); en ganancia, el objetivo (obligatorio) |
| `medida` | `ganancia` | `flujoLibre` (si no lo mandas) o `cobrado` |
| `apartado` | `compra` | nombre de una cuenta o un apartado de Finanzas (nunca una tarjeta), sin distinguir mayúsculas, acentos ni espacios |
| `apartadoId` | `compra` | el id de esa cuenta, en lugar de `apartado` (no mandes los dos) |
| `nota` | todos | hasta 500 caracteres |
| `enlace` | todos | `http://` o `https://`, hasta 300 caracteres |
| `logrado` | `compra`, `habito` sin `veces` | `{"fecha":"AAAA-MM-DD","monto":"…"}` (`monto`, lo que costó, solo en compra; sin `fecha`, hoy), `true` (hoy) o `null` para deshacer |
| `veces` | `habito` | entero de 1 a 1000 en el periodo; sin él, el hábito es «una vez» |
| `hechas` | `habito` con `veces` | entero de 0 a 10000; mejor usa `sumar` |
| `inicial`, `objetivo` | `medida` | de dónde partes y a dónde quieres llegar: de 0 a 1,000,000, con hasta 2 decimales, distintos. Si el objetivo es menor, hay que bajar; si no, subir |
| `unidad` | `medida` | 1 a 12 caracteres (`kg`, `km`, `min`) |
| `registros` | `medida` | lista de `{"fecha":"AAAA-MM-DD","valor":88.5}`; mejor usa `registro` |

Solo en PATCH:

- `sumar`: `1` o `-1`. Solo en un hábito con veces; suma a `hechas` y nunca baja de 0.
- `registro`: `{"fecha":"AAAA-MM-DD","valor":88.5}`. Solo en una medida; sin `fecha`, hoy. Se guardan hasta 100 registros y se van los más viejos.

Más reglas:

- `id`, `creada` y `origen` los pone el servidor y se ignoran si llegan. Un campo desconocido responde 422 con la lista de campos.
- Un campo con `null` o `""` se quita (en PATCH, por ejemplo, `{"nota":null}` borra la nota).
- Los campos que no son del tipo de la meta no se guardan.
- Una ganancia, un hábito con veces y una medida **no** se marcan como logrados: su estado se calcula (con tu flujo, con las veces hechas o al anotar una medida que llega al objetivo).
- Lo que devuelve la API trae además `id`, `creada` (instante ISO UTC) y `origen: "muse"` si la creó Muse.

**Duplicados**: dos metas son la misma si tienen el mismo nombre (sin mayúsculas, acentos ni espacios repetidos) y el mismo `para` (o las dos son «algún día»). Una meta ya lograda también cuenta. Un POST que repite una meta guardada no crea otra: responde `200 exists` con la que ya estaba y **no la cambia**. Así, un reintento de Muse nunca duplica.

**Máximo**: 200 metas.

## 4. Operaciones

### Listar: `GET`

```sh
curl -sS "$URL" -H "Authorization: Bearer $TOKEN"
```

```json
200 {"metas":[{"id":"…","nombre":"Correr demo","tipo":"habito","ambito":"personal","para":"2026-12","origen":"muse","veces":12,"hechas":1,"creada":"2026-12-24T18:00:00.000Z"}]}
```

### Crear: `POST`

Una compra del negocio para 2027, ahorrando en un apartado:

```sh
curl -sS -X POST "$URL" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"nombre":"Laptop demo","tipo":"compra","ambito":"negocio","para":"2027","monto":"25,000","apartado":"ahorro demo"}'
```

```json
201 {"status":"created","meta":{"id":"…","nombre":"Laptop demo","tipo":"compra","ambito":"negocio","para":"2027","origen":"muse","monto":"25000","apartadoId":"…","creada":"…"}}
```

Mandar otra vez «laptop  DEMÓ» para 2027 responde `200 {"status":"exists","meta":{…}}` con la meta guardada, sin cambiarla.

Otros ejemplos de cuerpo:

```json
{"nombre":"Ganar demo","tipo":"ganancia","para":"2027-01","monto":50000}
{"nombre":"Ganar cobrado demo","tipo":"ganancia","para":"2027","monto":"600000","medida":"cobrado"}
{"nombre":"Correr demo","tipo":"habito","ambito":"personal","para":"2026-12","veces":12}
{"nombre":"Leer un libro demo","tipo":"habito","ambito":"personal"}
{"nombre":"Bajar demo","tipo":"medida","ambito":"personal","inicial":90,"objetivo":80,"unidad":"kg"}
```

Respuestas de error (422, con el mensaje en español):

```json
422 {"error":"Una meta de ganancia necesita el mes o el año."}
422 {"error":"No encontré el apartado «nada». Los disponibles: Cuenta Demo, Ahorro Demo."}
422 {"error":"Ya tienes 200 metas; borra alguna antes de agregar otra."}
```

Un apartado con el nombre repetido en Finanzas también da 422 («Hay más de una cuenta llamada …»).

### Editar: `PATCH ?id=<id>`

Manda solo los campos que cambian. Todo se aplica sobre la meta **tal como está guardada justo antes**, no sobre una copia vieja. Así un +1 de Muse y uno del navegador seguidos suman los dos.

```sh
# Cambiar el nombre o la nota
curl -sS -X PATCH "$URL?id=<id>" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"nota":"Comparar precios en enero"}'

# +1 a un hábito con veces (−1 para corregir)
curl -sS -X PATCH "$URL?id=<id>" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"sumar":1}'

# Anotar una medida (sin fecha, hoy en México)
curl -sS -X PATCH "$URL?id=<id>" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"registro":{"valor":88.5}}'

# Marcar una compra como lograda, con lo que costó
curl -sS -X PATCH "$URL?id=<id>" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"logrado":{"fecha":"2026-12-20","monto":"24,500"}}'

# Deshacer el logro
curl -sS -X PATCH "$URL?id=<id>" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"logrado":null}'
```

```json
200 {"status":"updated","meta":{…}}
404 {"status":"not_found"}
422 {"error":"No se puede cambiar el tipo de una meta; bórrala y crea otra."}
422 {"error":"Solo un hábito con veces se puede sumar."}
422 {"error":"Solo una medida lleva registros."}
```

Una meta de otro usuario, o una fila sin tu permiso de borrar, responde 404 como si no existiera.

### Borrar: `DELETE ?id=<id>`

```sh
curl -sS -X DELETE "$URL?id=<id>" -H "Authorization: Bearer $TOKEN"
```

```json
200 {"status":"deleted"}
404 {"status":"not_found"}
```

## 5. Respuestas

Toda respuesta es JSON.

| Código | Cuándo |
|---|---|
| 200 | `{"metas":[…]}` (GET), `exists` (POST repetido), `updated` (PATCH) o `deleted` (DELETE) |
| 201 | `created` (POST) |
| 400 | cuerpo que no es JSON válido o no es un objeto, o falta `?id=` |
| 401 | `{"error":"Token inválido."}` |
| 404 | `{"status":"not_found"}`: no existe o no es tuya |
| 405 | otro método; trae `Allow: GET, POST, PATCH, DELETE` |
| 413 | cuerpo de más de 32 KB |
| 415 | POST o PATCH sin `Content-Type: application/json` |
| 422 | `{"error":"…"}`: un dato no sirve; el mensaje dice cuál |
| 500 | `Falta configurar …` (variables de Vercel) o `Falta crear la tabla metas en Appwrite (ver la guía de metas).` |
| 502 | no se pudo verificar el token, o leer o guardar las metas en Appwrite; intenta de nuevo |

## 6. Prompt para Muse

Pégalo en las instrucciones de Muse:

> Tienes acceso a la API de metas de miconta en `https://miconta.danaus.dev/api/v1/metas` con el mismo token de miconta que usas para facturas (`Authorization: Bearer <token>`). Toda respuesta es JSON.
>
> - **Antes de crear**, haz `GET` para ver las que ya existen (`{"metas":[…]}`, cada una con su `id`).
> - **Crea** cada meta con `POST` y JSON (`Content-Type: application/json`):
>   - `nombre` (hasta 80 caracteres) y `tipo`:
>     - `compra`, con `monto` = precio si lo sabes;
>     - `ganancia`, con `monto` = objetivo y `para` obligatorio (opcional `medida`: `flujoLibre` o `cobrado`);
>     - `habito`, para algo personal como hacer ejercicio, con `veces` si se repite en el periodo, y entonces `para` obligatorio;
>     - `medida`, para llegar a un número, con `inicial`, `objetivo` y `unidad`, como el peso en kg.
>   - `ambito`: `personal` o `negocio` (una ganancia siempre es `negocio`).
>   - `para`: `AAAA-MM` para una meta del mes, `AAAA` para el año; omítelo para «algún día».
>   - Opcionales: `nota`, `enlace` (http o https) y `apartado` (nombre del apartado de Finanzas con el que ahorra para esa compra).
> - Si responde `exists`, ya estaba: no insistas ni la vuelvas a crear con otro nombre.
> - **Para cambiar algo** usa `PATCH ?id=<id>` con solo los campos que cambian:
>   - para sumar una vez a un hábito manda `{"sumar":1}` (`{"sumar":-1}` para corregir);
>   - para anotar una medida, `{"registro":{"valor":78.5}}` (la fecha es opcional: `"fecha":"AAAA-MM-DD"`);
>   - para marcar lograda una compra o un hábito de una vez, `{"logrado":{"fecha":"AAAA-MM-DD","monto":"…"}}` (`monto`, lo que costó, solo en compras); `{"logrado":null}` lo deshace. Las ganancias, los hábitos con veces y las medidas no se marcan: miconta calcula si se cumplieron.
>   - El `tipo` no se puede cambiar.
> - **Para borrar**, `DELETE ?id=<id>`.
> - No inventes precios: si no lo sabes, omite `monto`.
> - Respeta los mensajes de error en español (`{"error":"…"}`) y corrige el dato que piden. Si el apartado no existe, el error lista los disponibles: usa uno de esos nombres o no mandes `apartado`.
