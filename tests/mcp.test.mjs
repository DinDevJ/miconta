import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import http from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { manejarMcp } from '../server/mcp.ts'
import { HERRAMIENTAS, ejecutarHerramienta } from '../server/consejero.ts'
import { consultarMetas, HERRAMIENTA_METAS } from '../server/metasConsulta.ts'
import { SIN_TABLA_METAS } from '../src/metasGuardado.ts'
import { consultarPrestamos, HERRAMIENTA_PRESTAMOS } from '../server/prestamosConsulta.ts'
import { SIN_TABLA_PRESTAMOS } from '../src/prestamosGuardado.ts'
import { readSettings } from '../src/settings.ts'
import { GET, POST } from '../api-src/mcp.ts'

const USUARIO = 'usuarioPrueba1'
const SECRETO = 'secreto-de-prueba_123'
const TOKEN = `mc_${USUARIO}_${SECRETO}`
const sha = (t) => createHash('sha256').update(t).digest('hex')
const PREFS = { mcpToken: { hash: sha(SECRETO), creado: '2026-12-01' }, regimen: '626' }

const NU = 'com.nu.production'
const datos = {
  settings: readSettings(PREFS),
  facturas: [],
  acuses: [],
  avisos: [
    {
      id: 'a1', month: '2026-12', fecha: '2026-12-06', fuente: NU, estado: 'nuevo',
      payload: { eventId: 'e1', tipoMensaje: 'notification', recibido: '2026-12-06T12:00:00Z', fuente: NU, titulo: 'Nu', texto: 'Compraste en Cafe Prueba por $40.00' },
    },
  ],
  hoy: '2026-12-16',
}
const METAS = [
  { id: 'm1', nombre: 'Correr demo', tipo: 'habito', ambito: 'personal', para: '2026-12', veces: 4, hechas: 1, creada: '2026-12-01T12:00:00.000Z' },
  { id: 'm2', nombre: 'Equipo demo', tipo: 'compra', ambito: 'negocio', para: '2026', monto: '9000.00', creada: '2026-12-01T12:00:00.000Z' },
]
const PRESTAMOS = [
  { id: 'p1', persona: 'Préstamo demo', monto: '10000.00', entregado: '2026-10-15', tasa: '12', meses: 6, dia: 'ultimo', primerPago: '2026-11', pagos: [{ no: 1, fecha: '2026-11-30', monto: '1725.48' }], creada: '2026-10-15T12:00:00.000Z' },
]

// Monta el manejador web (Request → Response) en un servidor HTTP local.
async function montar(extra = {}) {
  const registro = { prefs: 0, cargas: [], metas: 0, prestamos: 0 }
  const deps = {
    userId: USUARIO,
    hoy: '2026-12-16',
    leerPrefs: async () => { registro.prefs++; return PREFS },
    cargarDatos: async (desde, hasta, hoy) => { registro.cargas.push([desde, hasta, hoy]); return datos },
    leerMetas: async () => { registro.metas++; return METAS },
    leerPrestamos: async () => { registro.prestamos++; return PRESTAMOS },
    ...extra,
  }
  const servidor = http.createServer(async (req, res) => {
    const partes = []
    for await (const p of req) partes.push(p)
    const cuerpo = Buffer.concat(partes)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
    const peticion = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : cuerpo,
    })
    const r = await manejarMcp(peticion, deps)
    res.writeHead(r.status, Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
  const url = new URL(`http://127.0.0.1:${servidor.address().port}/api/mcp`)
  return { url, registro, cerrar: () => new Promise((ok) => servidor.close(ok)) }
}

async function conectar(url, token) {
  const cliente = new Client({ name: 'prueba', version: '1.0.0' })
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  await cliente.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }))
  return cliente
}

const inicializar = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } },
}
const postear = (url, token) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(inicializar),
  })

test('sin token: 401 con WWW-Authenticate y sin leer datos', async () => {
  const s = await montar()
  try {
    const r = await postear(s.url)
    assert.equal(r.status, 401)
    assert.equal(r.headers.get('www-authenticate'), 'Bearer')
    assert.match((await r.json()).error, /token/i)
    await assert.rejects(conectar(s.url))
    assert.equal(s.registro.prefs, 0)
    assert.equal(s.registro.cargas.length, 0)
  } finally {
    await s.cerrar()
  }
})

test('token de otro usuario: 401 sin leer datos', async () => {
  const s = await montar()
  try {
    const r = await postear(s.url, `mc_otroUsuario_${SECRETO}`)
    assert.equal(r.status, 401)
    assert.equal(r.headers.get('www-authenticate'), 'Bearer')
    await assert.rejects(conectar(s.url, `mc_otroUsuario_${SECRETO}`))
    assert.equal(s.registro.prefs, 0)
    assert.equal(s.registro.cargas.length, 0)
  } finally {
    await s.cerrar()
  }
})

test('secreto equivocado o token revocado: 401 sin cargar datos', async () => {
  const s = await montar()
  try {
    assert.equal((await postear(s.url, `mc_${USUARIO}_otro`)).status, 401)
    assert.equal((await postear(s.url, `mc_${USUARIO}_`)).status, 401)
    assert.equal((await postear(s.url, `Basic ${TOKEN}`)).status, 401)
  } finally {
    await s.cerrar()
  }
  const sinToken = await montar({ leerPrefs: async () => ({ regimen: '626' }) })
  try {
    assert.equal((await postear(sinToken.url, TOKEN)).status, 401)
    assert.equal(sinToken.registro.cargas.length, 0)
  } finally {
    await sinToken.cerrar()
  }
})

test('si no se pueden leer las preferencias responde 502 sin detalles', async () => {
  const s = await montar({ leerPrefs: async () => { throw new Error('llave-secreta-filtrada') } })
  try {
    const r = await postear(s.url, TOKEN)
    assert.equal(r.status, 502)
    const cuerpo = await r.text()
    assert.match(cuerpo, /No se pudo verificar el token/)
    assert.ok(!cuerpo.includes('llave-secreta-filtrada'))
  } finally {
    await s.cerrar()
  }
})

test('token válido: listTools da las 6 herramientas de solo lectura con el mismo inputSchema', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    assert.equal(cliente.getServerVersion().name, 'miconta')
    const { tools } = await cliente.listTools()
    assert.deepEqual(tools.map((t) => t.name), ['panorama', 'movimientos', 'facturas', 'comparar', 'metas', 'prestamos'])
    for (const h of [...HERRAMIENTAS, HERRAMIENTA_METAS, HERRAMIENTA_PRESTAMOS]) {
      const t = tools.find((x) => x.name === h.name)
      assert.equal(t.description, h.description)
      assert.deepEqual(t.inputSchema, h.input_schema)
      assert.equal(t.annotations.readOnlyHint, true)
    }
    await cliente.close()
    assert.equal(s.registro.cargas.length, 0)
    assert.equal(s.registro.metas, 0)
    assert.equal(s.registro.prestamos, 0)
  } finally {
    await s.cerrar()
  }
})

test('callTool metas: las metas con su avance, con la ventana de avisos de Finanzas', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    const r = await cliente.callTool({ name: 'metas', arguments: { ambito: 'personal' } })
    assert.ok(!r.isError)
    const salida = JSON.parse(r.content[0].text)
    assert.deepEqual(salida, JSON.parse(JSON.stringify(consultarMetas(METAS, datos, { ambito: 'personal' }))))
    assert.equal(salida.cuantas, 1)
    assert.equal(salida.grupos[0].metas[0].avance, 'Vas 1 de 4')
    assert.equal(s.registro.metas, 1)
    const [desde, hasta, hoy] = s.registro.cargas.at(-1)
    assert.ok(desde <= '2025-12')
    assert.deepEqual([hasta, hoy], ['2026-12', '2026-12-16'])
    const malo = await cliente.callTool({ name: 'metas', arguments: { ambito: 'otro' } })
    assert.equal(malo.isError, true)
    assert.deepEqual(JSON.parse(malo.content[0].text), { error: 'Ámbito inválido' })
    await cliente.close()
  } finally {
    await s.cerrar()
  }
})

test('callTool metas: sin la tabla dice qué falta; otro error, sin detalles', async () => {
  const sinTabla = await montar({ leerMetas: async () => { throw new Error(SIN_TABLA_METAS) } })
  const errores = console.error
  console.error = () => {}
  try {
    const cliente = await conectar(sinTabla.url, TOKEN)
    const r = await cliente.callTool({ name: 'metas', arguments: {} })
    assert.equal(r.isError, true)
    assert.deepEqual(JSON.parse(r.content[0].text), { error: SIN_TABLA_METAS })
    await cliente.close()
  } finally {
    await sinTabla.cerrar()
  }
  const roto = await montar({ leerMetas: async () => { throw new Error('llave-secreta-filtrada') } })
  try {
    const cliente = await conectar(roto.url, TOKEN)
    const r = await cliente.callTool({ name: 'metas', arguments: {} })
    assert.equal(r.isError, true)
    assert.match(r.content[0].text, /No se pudieron leer tus metas/)
    assert.ok(!r.content[0].text.includes('llave-secreta-filtrada'))
    await cliente.close()
  } finally {
    console.error = errores
    await roto.cerrar()
  }
})

test('callTool prestamos: los préstamos con su tabla, sin cargar avisos ni facturas', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    const r = await cliente.callTool({ name: 'prestamos', arguments: {} })
    assert.ok(!r.isError)
    const salida = JSON.parse(r.content[0].text)
    assert.deepEqual(salida, JSON.parse(JSON.stringify(consultarPrestamos(PRESTAMOS, '2026-12-16'))))
    assert.equal(salida.prestamos[0].persona, 'Préstamo demo')
    assert.equal(salida.prestamos[0].tabla.length, 6)
    assert.equal(s.registro.prestamos, 1)
    assert.equal(s.registro.cargas.length, 0)
    await cliente.close()
  } finally {
    await s.cerrar()
  }
})

test('callTool prestamos: sin la tabla dice qué falta; otro error, sin detalles', async () => {
  const sinTabla = await montar({ leerPrestamos: async () => { throw new Error(SIN_TABLA_PRESTAMOS) } })
  const errores = console.error
  console.error = () => {}
  try {
    const cliente = await conectar(sinTabla.url, TOKEN)
    const r = await cliente.callTool({ name: 'prestamos', arguments: {} })
    assert.equal(r.isError, true)
    assert.deepEqual(JSON.parse(r.content[0].text), { error: SIN_TABLA_PRESTAMOS })
    await cliente.close()
  } finally {
    await sinTabla.cerrar()
  }
  const roto = await montar({ leerPrestamos: async () => { throw new Error('llave-secreta-filtrada') } })
  try {
    const cliente = await conectar(roto.url, TOKEN)
    const r = await cliente.callTool({ name: 'prestamos', arguments: {} })
    assert.equal(r.isError, true)
    assert.deepEqual(JSON.parse(r.content[0].text), { error: 'No se pudieron leer tus préstamos de miconta; intenta de nuevo.' })
    assert.ok(!r.content[0].text.includes('llave-secreta-filtrada'))
    await cliente.close()
  } finally {
    console.error = errores
    await roto.cerrar()
  }
})

test('callTool panorama devuelve el JSON de los datos falsos', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    const r = await cliente.callTool({ name: 'panorama', arguments: { mes: '2026-12' } })
    assert.ok(!r.isError)
    assert.equal(r.content.length, 1)
    assert.equal(r.content[0].type, 'text')
    const esperado = JSON.parse(JSON.stringify(ejecutarHerramienta('panorama', { mes: '2026-12' }, datos)))
    assert.deepEqual(JSON.parse(r.content[0].text), esperado)
    assert.match(r.content[0].text, /\$40\.00/)
    // Avisos de la ventana del consejero (los últimos 13 meses).
    assert.deepEqual(s.registro.cargas, [['2025-12', '2026-12', '2026-12-16']])
    await cliente.close()
  } finally {
    await s.cerrar()
  }
})

test('callTool de un mes viejo amplía la ventana de avisos; mes inválido da isError', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    await cliente.callTool({ name: 'comparar', arguments: { mesA: '2025-03', mesB: '2026-12' } })
    assert.deepEqual(s.registro.cargas.at(-1), ['2025-03', '2026-12', '2026-12-16'])
    const malo = await cliente.callTool({ name: 'movimientos', arguments: { mes: '2026-13' } })
    assert.equal(malo.isError, true)
    assert.deepEqual(JSON.parse(malo.content[0].text), { error: 'Mes inválido' })
    await cliente.close()
  } finally {
    await s.cerrar()
  }
})

test('herramienta desconocida da isError sin cargar datos', async () => {
  const s = await montar()
  try {
    const cliente = await conectar(s.url, TOKEN)
    const r = await cliente.callTool({ name: 'borrar', arguments: {} })
    assert.equal(r.isError, true)
    assert.equal(s.registro.cargas.length, 0)
    await cliente.close()
  } finally {
    await s.cerrar()
  }
})

test('si falla la carga de datos la herramienta da isError en español sin detalles', async () => {
  const s = await montar({ cargarDatos: async () => { throw new Error('llave-secreta-filtrada') } })
  const errores = console.error
  console.error = () => {}
  try {
    const cliente = await conectar(s.url, TOKEN)
    const r = await cliente.callTool({ name: 'panorama', arguments: { mes: '2026-12' } })
    assert.equal(r.isError, true)
    assert.match(r.content[0].text, /No se pudieron leer tus datos/)
    assert.ok(!r.content[0].text.includes('llave-secreta-filtrada'))
    await cliente.close()
  } finally {
    console.error = errores
    await s.cerrar()
  }
})

test('GET con token válido da 405 (sin SSE)', async () => {
  const s = await montar()
  try {
    const r = await fetch(s.url, { headers: { authorization: `Bearer ${TOKEN}`, accept: 'text/event-stream' } })
    assert.equal(r.status, 405)
    assert.equal(r.headers.get('allow'), 'POST')
  } finally {
    await s.cerrar()
  }
})

const VARS = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID']
async function conEntorno(valores, fn) {
  const antes = {}
  for (const v of VARS) { antes[v] = process.env[v]; delete process.env[v] }
  Object.assign(process.env, valores)
  try {
    return await fn()
  } finally {
    for (const v of VARS) antes[v] === undefined ? delete process.env[v] : (process.env[v] = antes[v])
  }
}

test('api/mcp: variable faltante da 500; token de otro usuario da 401', async () => {
  await conEntorno({}, async () => {
    const r = await POST(new Request('http://x/api/mcp', { method: 'POST', body: '{}' }))
    assert.equal(r.status, 500)
    assert.equal((await r.json()).error, 'Falta configurar APPWRITE_ENDPOINT.')
  })
  const completo = Object.fromEntries(VARS.map((v) => [v, 'x-' + v]))
  await conEntorno({ ...completo, MICONTA_USER_ID: USUARIO }, async () => {
    const r = await POST(new Request('http://x/api/mcp', { method: 'POST', body: '{}', headers: { authorization: `Bearer mc_otro_${SECRETO}` } }))
    assert.equal(r.status, 401)
    assert.equal(r.headers.get('www-authenticate'), 'Bearer')
    assert.equal((await GET(new Request('http://x/api/mcp'))).status, 401)
  })
})
