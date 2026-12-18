// La guía de puesta en marcha, el README y CLAUDE.md deben decir lo mismo que
// el código: variables, scopes, orden de Telegram, Message487 y RESICO.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resicoLimit } from '../src/cierre.ts'

const raiz = new URL('..', import.meta.url)
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8')
const guia = leer('docs/paso5-puesta-en-marcha.md')
const readme = leer('README.md')
const claude = leer('CLAUDE.md')
const settings = leer('src/Settings.tsx')

// Texto de la sección `## N. …` de la guía (hasta la siguiente `## `).
function seccion(n) {
  const i = guia.search(new RegExp(`^## ${n}\\. `, 'm'))
  assert.ok(i >= 0, `falta la sección ${n}`)
  const fin = guia.indexOf('\n## ', i + 1)
  return guia.slice(i, fin < 0 ? undefined : fin)
}
const pos = (t, desde = 0) => {
  const i = guia.indexOf(t, desde)
  assert.ok(i >= 0, `la guía no menciona «${t}»`)
  return i
}
const constante = (nombre) => settings.match(new RegExp(`const ${nombre} = '([^']+)'`))[1]

test('F31: el paso 0 publica la rama en producción antes de apuntar Telegram, Message487 y claude.ai', () => {
  const publicar = seccion(0)
  for (const t of ['main', 'claude/fervent-babbage-gsamwy', 'Claude', 'producción'])
    assert.ok(publicar.includes(t), `el paso 0 no menciona «${t}»`)
  const i = guia.indexOf(publicar)
  assert.ok(i < pos('setWebhook'))
  assert.ok(i < pos(constante('AVISOS_URL')))
  assert.ok(i < pos(constante('MCP_URL')))
})

test('F30: Telegram en orden (BotFather, getUpdates, variables en Vercel, setWebhook) y con vuelta atrás que funciona', () => {
  const t = seccion(4)
  const en = (x) => {
    const i = t.indexOf(x)
    assert.ok(i >= 0, `el paso 4 no menciona «${x}»`)
    return i
  }
  assert.ok(en('@BotFather') < en('getUpdates'))
  assert.ok(en('getUpdates') < en('TELEGRAM_CHAT_ID'))
  assert.ok(en('TELEGRAM_CHAT_ID') < en('setWebhook'))
  assert.ok(en('setWebhook') < en('getWebhookInfo'))
  // Cada deleteWebhook va con la instrucción de volver a registrar el webhook.
  for (const parrafo of guia.split(/\n\s*\n/).filter((p) => p.includes('deleteWebhook')))
    assert.ok(parrafo.includes('setWebhook'), `deleteWebhook sin volver a setWebhook: ${parrafo}`)
  // Las variables de Telegram no se piden antes de existir.
  assert.ok(!/TELEGRAM_BOT_TOKEN`\s*\|\s*el token de BotFather \(paso 4\)/.test(guia))
})

test('F37: la llave del consejero lleva exactamente los scopes que usa server/appwrite.ts', () => {
  const codigo = leer('server/appwrite.ts')
  // Con la llave solo se tocan las prefs (leer y escribir) y se crea el JWT;
  // las filas se leen con el JWT del dueño.
  assert.match(codigo, /\/users\/\$\{env\.userId\}\/prefs`, \{ headers: headers\(env\) \}/)
  assert.match(codigo, /\/users\/\$\{env\.userId\}\/jwts`/)
  assert.match(codigo, /tablesdb[^\n]*\n[^\n]*headersJwt\(env, jwt\)/)
  const llave = seccion(2)
  const scopes = new Set(llave.match(/`[a-z]+\.(read|write)`/g).map((s) => s.slice(1, -1)))
  assert.deepEqual([...scopes].sort(), ['users.read', 'users.write'])
  assert.ok(llave.includes('Integrations'), 'ruta exacta de la consola')
  const setup = seccion(1)
  for (const s of ['databases.write', 'tables.write', 'columns.write', 'indexes.write', 'buckets.write', 'functions.write'])
    assert.ok(setup.includes(s), `el paso 1 no pide ${s}`)
})

test('las variables de Vercel de la guía son exactamente las que leen las funciones', () => {
  const deCodigo = new Set()
  for (const f of ['api-src/mcp.ts', 'api-src/consejero/telegram.ts', 'api-src/consejero/diario.ts', 'api-src/push/aviso.ts', 'api-src/push/clave.ts']) {
    const bloque = leer(f).match(/const VARIABLES = \[([^\]]*)\]/)[1]
    for (const v of bloque.match(/'[A-Z_]+'/g)) deCodigo.add(v.slice(1, -1))
  }
  const deGuia = new Set(seccion(3).match(/^\| `([A-Z_]+)` \|/gm).map((l) => l.slice(3, -3)))
  assert.deepEqual([...deGuia].sort(), [...deCodigo].sort())
})

test('F35: Message487 con los 3 paquetes de Configuración, origen del APK, acceso a notificaciones y el mismo token que Configuración', () => {
  const m = seccion(5)
  const paquetes = settings.match(/com\.[a-z]+\.[a-z]+/g)
  assert.equal(new Set(paquetes).size, 3)
  for (const p of paquetes) assert.ok(m.includes(p), `falta ${p}`)
  for (const t of ['F-Droid', 'adb install', 'Acceso a notificaciones', 'batería', constante('AVISOS_URL'), '**0**'])
    assert.ok(m.includes(t), `el paso 5 no menciona «${t}»`)
  // Configuración dice «Pega la URL y el token»: el token va solo, sin «Bearer».
  assert.ok(settings.includes('Pega la URL y el token'))
  assert.ok(!m.includes('encabezado `Authorization: Bearer <TU_TOKEN_DE_AVISOS>`'))
  assert.ok(m.includes('sin `Bearer`'))
})

test('F33: la prueba de Message487 no guarda nada; un aviso real aparece con su tipo', () => {
  const go = leer('functions/cfdi/movimientos.go')
  assert.match(go, /if m\.MessageType == "test" \{\s*return 200, ack\s*\}/)
  const p = seccion(6)
  assert.ok(!p.includes('debe aparecer "Por revisar"'))
  for (const t of ['{"status":"accepted"', 'no guarda', 'Finanzas › Movimientos', 'Por revisar'])
    assert.ok(p.includes(t), `el paso 6 no menciona «${t}»`)
})

test('F36: conector de claude.ai con Bearer, sin condicional y con salida si el cliente no manda encabezados', () => {
  const c = seccion(7)
  assert.ok(!guia.includes('si el cliente permite encabezados'))
  for (const t of [constante('MCP_URL'), 'Authorization: Bearer', 'no está verificado', '401'])
    assert.ok(c.includes(t), `el paso 7 no menciona «${t}»`)
})

test('F32: revocar la llave temporal de Anthropic pegada en el chat; Vercel Hobby es no comercial', () => {
  const r = seccion(8)
  for (const t of ['console.anthropic.com', 'API keys', 'temporal', 'chat', 'ANTHROPIC_API_KEY'])
    assert.ok(r.includes(t), `el paso 8 no menciona «${t}»`)
  assert.ok(/revoca/i.test(r))
  assert.ok(guia.includes('no comercial'))
})

test('F6: la guía y el README avisan que el límite de 300 por hora del firewall cubre /api/v1/ y lo comparte /api/v1/movimientos', () => {
  for (const [nombre, texto] of [['guía', guia], ['README', readme]]) {
    const p = texto.split(/\n\s*\n/).find((x) => x.includes('300 peticiones por hora'))
    assert.ok(p, `${nombre}: no menciona el límite`)
    assert.ok(p.includes('/api/v1/'), `${nombre}: no dice que cubre /api/v1/`)
    assert.ok(/2 reglas/.test(p), `${nombre}: no explica por qué no hay una regla por ruta`)
  }
  assert.ok(guia.includes('/api/v1/movimientos') && guia.includes('429'))
  assert.ok(/`\/api\/v1\/` to 300 requests\/hour per IP/.test(claude))
})

test('F40: se avisa que v1 no compara lo que debió ir con lo que se movió por sobre', () => {
  for (const [nombre, texto] of [['guía', guia], ['README', readme]])
    assert.ok(texto.includes('Sin identificar'), `${nombre} no lo dice`)
})

test('F34: el README da el límite de RESICO por año, como resicoLimit', () => {
  assert.equal(resicoLimit(2026), 3_500_000_000000n)
  assert.equal(resicoLimit(2027), 5_000_000_000000n)
  const lineas = readme.split('\n').filter((l) => l.includes('3,500,000'))
  assert.equal(lineas.length, 2)
  for (const l of lineas) assert.ok(l.includes('$5,000,000 desde 2027') && l.includes('DOF 13-11-2026'), l)
  assert.ok(readme.includes(`(${'docs/paso5-puesta-en-marcha.md'})`))
  assert.ok(claude.includes('resicoLimit(year)'))
})

test('F38: CLAUDE.md al día tras el Paso 5', () => {
  assert.ok(!claude.includes('No custom backend server'))
  assert.match(claude, /npm run build\s+# tsc --noEmit[^\n]*esbuild[^\n]*api\//)
  assert.ok(claude.includes('Any path other than `/api/v1/facturas` and `/api/v1/movimientos`'))
  assert.match(claude, /`\/api\/v1\/movimientos` \(`movimientos\.go`/)
  for (const t of ["'tarjeta'", 'reparto', 'operacion', 'mcpToken', 'notifToken', 'consejero.historial', 'userId|mov|event_id', 'pagoDelMes', 'medio'])
    assert.ok(claude.includes(t), `CLAUDE.md no menciona «${t}»`)
})
