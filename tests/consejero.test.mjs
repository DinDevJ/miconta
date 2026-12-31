import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HERRAMIENTAS,
  SISTEMA,
  ejecutarHerramienta,
  informeMensual,
  responder,
} from '../server/consejero.ts'
import { FUENTES, panorama } from '../server/panorama.ts'
import { readSettings } from '../src/settings.ts'

const NU = 'com.nu.production'

let n = 0
function aviso(texto, fecha) {
  n++
  return {
    id: 'a' + n,
    month: fecha.slice(0, 7),
    fecha,
    fuente: NU,
    estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente: NU, titulo: 'Nu', texto },
  }
}
function factura(o = {}) {
  const {
    direction = 'venta',
    issued = '2026-12-05',
    total = '11600',
    vat = '1600',
    cfdiType = 'I',
    cancelada,
    extranjero,
  } = o
  n++
  return {
    id: 'f' + n,
    issued,
    direction,
    payment: 'cobrada',
    details: {
      uuid: 'U' + n,
      issued,
      total,
      currency: 'MXN',
      cfdiType,
      issuer: { name: 'Proveedora Ficticia SA', rfc: 'PFI010101AB1' },
      receiver: { name: 'Fulano Inventado Pérez', rfc: 'FUIP800101AB2' },
      lines: [{ description: 'Consultoría', code: '80101500', quantity: '1' }],
      platform: '',
      category: '',
      general: false,
      attachments: [],
      vat,
      vatWithheld: '0',
      isr: '0',
      paymentMethod: 'PUE',
      paidOn: issued,
      ...(cancelada ? { cancelada: { fecha: issued } } : {}),
      ...(extranjero ? { extranjero: true } : {}),
    },
  }
}
const prefs = {
  rfc: 'XAXX010101000',
  regimen: '626',
  fechaAlta: '2026-01-01',
  finanzas: {
    cuentas: [
      { id: 'tc', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 13, limite: 3, saldos: [] },
    ],
  },
}
const datos = (o = {}) => ({
  settings: readSettings(prefs),
  facturas: [
    factura(),
    factura({ direction: 'compra', total: '1160', vat: '160' }),
    factura({ direction: 'compra', total: '580', vat: '80', cancelada: true }),
    factura({ direction: 'compra', total: '300', vat: '0', extranjero: true }),
    factura({ issued: '2026-11-20', total: '5800', vat: '800' }),
  ],
  acuses: [],
  avisos: [
    aviso('Compraste en Uber Eats con tu tarjeta con terminación 1234 por $150.00', '2026-12-03'),
    aviso('Compraste en Rappi con tu tarjeta con terminación 1234 por $90.00', '2026-12-05'),
    aviso('Compraste en OXXO con tu tarjeta con terminación 1234 por $120.50', '2026-12-04'),
    aviso('Recibiste $5,000.00 en tu Cuenta Nu', '2026-12-08'),
    aviso('Compraste en Uber Eats con tu tarjeta con terminación 1234 por $300.00', '2026-11-10'),
  ],
  hoy: '2026-12-16',
  ...o,
})

// Cliente falso: devuelve las respuestas en orden (la última se repite) y
// guarda una copia de cada petición.
function clienteFalso(respuestas) {
  const llamadas = []
  return {
    llamadas,
    beta: {
      messages: {
        create: async (params) => {
          llamadas.push(structuredClone(params))
          return respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)]
        },
      },
    },
  }
}
const pideHerramienta = (name, input, id = 't1') => ({
  stop_reason: 'tool_use',
  content: [
    { type: 'thinking', thinking: '', signature: 'firma-' + id },
    { type: 'tool_use', id, name, input },
  ],
})
const texto = (t) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] })

test('responder ejecuta la herramienta pedida, reenvía el turno completo y devuelve el texto final', async () => {
  const d = datos()
  const primera = pideHerramienta('panorama', { mes: '2026-12' })
  const cliente = clienteFalso([primera, texto('Gastaste $270.50 en Comida.')])
  const r = await responder(
    '¿En qué gasté más?',
    [
      { rol: 'usuario', texto: 'Hola' },
      { rol: 'consejero', texto: '¿Qué quieres saber?' },
    ],
    d,
    cliente,
  )
  assert.deepEqual(r, { texto: 'Gastaste $270.50 en Comida.', herramientas: ['panorama'] })
  assert.equal(cliente.llamadas.length, 2)

  const p = cliente.llamadas[0]
  assert.equal(p.model, 'claude-opus-5-5')
  assert.equal(p.max_tokens, 16000)
  assert.deepEqual(p.thinking, { type: 'adaptive' })
  assert.deepEqual(p.output_config, { effort: 'medium' })
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01'])
  assert.equal(p.fallbacks, 'default')
  assert.equal(p.tool_choice, undefined)
  assert.deepEqual(p.tools, HERRAMIENTAS)
  assert.equal(p.system[0].text, SISTEMA)
  assert.match(p.system[1].text, /2026-12-16/)
  assert.deepEqual(
    p.messages.map((m) => m.role),
    ['user', 'assistant', 'user'],
  )
  assert.equal(p.messages[2].content, '¿En qué gasté más?')

  const segunda = cliente.llamadas[1].messages
  assert.deepEqual(segunda[3], { role: 'assistant', content: primera.content })
  const [resultado] = segunda[4].content
  assert.equal(segunda[4].role, 'user')
  assert.equal(resultado.type, 'tool_result')
  assert.equal(resultado.tool_use_id, 't1')
  assert.equal(resultado.is_error, undefined)
  assert.deepEqual(JSON.parse(resultado.content), ejecutarHerramienta('panorama', { mes: '2026-12' }, d))
})

test('responder contesta todas las herramientas de una vuelta en un solo mensaje', async () => {
  const cliente = clienteFalso([
    {
      stop_reason: 'tool_use',
      content: [
        { type: 'tool_use', id: 'a', name: 'panorama', input: { mes: '2026-12' } },
        { type: 'tool_use', id: 'b', name: 'nada', input: {} },
      ],
    },
    texto('Listo.'),
  ])
  const r = await responder('Hola', [], datos(), cliente)
  assert.deepEqual(r.herramientas, ['panorama', 'nada'])
  const ultimo = cliente.llamadas[1].messages.at(-1)
  assert.deepEqual(
    ultimo.content.map((b) => [b.tool_use_id, b.is_error]),
    [
      ['a', undefined],
      ['b', true],
    ],
  )
  assert.deepEqual(JSON.parse(ultimo.content[1].content), { error: 'Herramienta desconocida' })
})

test('el historial empieza siempre con el usuario', async () => {
  const cliente = clienteFalso([texto('Ok.')])
  await responder('¿Y ahora?', [{ rol: 'consejero', texto: 'Resumen del día' }, { rol: 'usuario', texto: 'Gracias' }], datos(), cliente)
  assert.deepEqual(
    cliente.llamadas[0].messages.map((m) => m.role),
    ['user', 'user'],
  )
})

test('corta a las 8 vueltas', async () => {
  const cliente = clienteFalso([pideHerramienta('panorama', { mes: '2026-12' })])
  const r = await responder('Analiza todo', [], datos(), cliente)
  assert.equal(cliente.llamadas.length, 8)
  assert.equal(r.texto, 'No pude terminar el análisis; intenta una pregunta más concreta.')
  assert.equal(r.herramientas.length, 8)
})

test('con stop_reason refusal devuelve un mensaje amable y no ejecuta nada', async () => {
  const cliente = clienteFalso([
    { stop_reason: 'refusal', content: [{ type: 'tool_use', id: 'x', name: 'panorama', input: { mes: '2026-12' } }] },
  ])
  const r = await responder('???', [], datos(), cliente)
  assert.deepEqual(r.herramientas, [])
  assert.equal(cliente.llamadas.length, 1)
  assert.match(r.texto, /^No puedo ayudarte con eso/)
})

test('con stop_reason max_tokens la respuesta se trata como incompleta', async () => {
  const cliente = clienteFalso([{ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Gastaste $1' }] }])
  const r = await responder('Resume', [], datos(), cliente)
  assert.equal(r.texto, 'La respuesta quedó incompleta; intenta una pregunta más concreta.')
})

test('movimientos filtra por categoría, tipo y texto', () => {
  const d = datos()
  const comida = ejecutarHerramienta('movimientos', { mes: '2026-12', categoria: 'Comida' }, d)
  assert.deepEqual(
    comida.filas.map((f) => [f.fecha, f.comercio, f.monto, f.categoria]),
    [
      ['2026-12-05', 'Rappi', '$90.00', 'Comida'],
      ['2026-12-03', 'Uber Eats', '$150.00', 'Comida'],
    ],
  )
  assert.equal(comida.encontrados, 2)
  assert.deepEqual(comida.suma, { gasto: '$240.00' })
  assert.equal(comida.recortado, false)
  // Sin distinguir mayúsculas ni acentos.
  assert.equal(ejecutarHerramienta('movimientos', { mes: '2026-12', categoria: 'súper' }, d).filas[0].comercio, 'OXXO')
  assert.deepEqual(
    ejecutarHerramienta('movimientos', { mes: '2026-12', tipo: 'ingreso' }, d).filas.map((f) => f.monto),
    ['$5,000.00'],
  )
  assert.deepEqual(
    ejecutarHerramienta('movimientos', { mes: '2026-12', texto: 'uber' }, d).filas.map((f) => f.comercio),
    ['Uber Eats'],
  )
  assert.deepEqual(ejecutarHerramienta('movimientos', { mes: '2026-12', tipo: 'otro' }, d), { error: 'Tipo inválido' })
})

test('movimientos devuelve como máximo 100 filas y avisa que recortó', () => {
  const muchos = Array.from({ length: 130 }, (_, i) =>
    aviso(`Compraste en OXXO con tu tarjeta con terminación 1234 por $${i + 1}.00`, '2026-12-0' + (1 + (i % 9))),
  )
  const r = ejecutarHerramienta('movimientos', { mes: '2026-12' }, datos({ avisos: muchos }))
  assert.equal(r.filas.length, 100)
  assert.equal(r.encontrados, 130)
  assert.equal(r.recortado, true)
  assert.deepEqual(r.suma, { gasto: '$8,515.00' })
})

test('cualquier herramienta con mes inválido responde Mes inválido', () => {
  const d = datos()
  for (const [nombre, input] of [
    ['panorama', { mes: '2026-13' }],
    ['movimientos', { mes: 'diciembre' }],
    ['facturas', {}],
    ['comparar', { mesA: '2026-11', mesB: '26-12' }],
    ['panorama', null],
  ])
    assert.deepEqual(ejecutarHerramienta(nombre, input, d), { error: 'Mes inválido' }, nombre)
})

test('panorama de un mes sin datos dice que no hay movimientos y no trae cifras inventadas', () => {
  const d = datos()
  const r = ejecutarHerramienta('panorama', { mes: '2020-03' }, d)
  assert.deepEqual(r, { ...panorama(d, '2020-03'), totalTarjetas: r.totalTarjetas })
  assert.equal(r.gastos, '$0.00')
  assert.deepEqual(r.porCategoria, [])
  assert.deepEqual(r.topComercios, [])
  assert.equal(r.flujoLibre, null)
  assert.ok(r.avisos.includes('No hay movimientos registrados en el mes.'))
  // F13: nada de tarjetas, SAT, sobres ni liquidez de hoy en otro mes.
  assert.equal(r.tarjetas, null)
  assert.equal(r.totalTarjetas, null)
  assert.equal(r.pagoSat, null)
  assert.equal(r.sobres, null)
  assert.equal(r.liquidez, null)
})

test('F15: fuera de los meses cargados las herramientas de avisos dicen que no hay datos, no $0', () => {
  const d = datos({ ventana: { desde: '2025-12', hasta: '2026-12' } })
  const sinDatos = { error: 'Sin datos cargados para ese mes' }
  for (const [nombre, input] of [
    ['panorama', { mes: '2025-11' }],
    ['movimientos', { mes: '2020-03' }],
    ['comparar', { mesA: '2025-08', mesB: '2026-12' }],
    ['comparar', { mesA: '2026-11', mesB: '2027-01' }],
  ])
    assert.deepEqual(ejecutarHerramienta(nombre, input, d), sinDatos, nombre)
  // Dentro de la ventana sí responden; las facturas se cargan completas.
  assert.equal(ejecutarHerramienta('panorama', { mes: '2025-12' }, d).gastos, '$0.00')
  assert.equal(ejecutarHerramienta('comparar', { mesA: '2026-11', mesB: '2026-12' }, d).diferencia.gastos, '$60.50')
  assert.ok(!('error' in ejecutarHerramienta('facturas', { mes: '2020-03' }, d)))
})

test('panorama agrega el total de tarjetas para que el consejero no sume', () => {
  const d = datos()
  const r = ejecutarHerramienta('panorama', { mes: '2026-12' }, d)
  assert.equal(r.tarjetas.length, 1)
  assert.equal(r.totalTarjetas, r.tarjetas[0].monto)
})

test('facturas resume compras y ventas sin RFC ni nombres', () => {
  const r = ejecutarHerramienta('facturas', { mes: '2026-12' }, datos())
  const json = JSON.stringify(r)
  for (const prohibido of ['PFI010101AB1', 'FUIP800101AB2', 'Proveedora', 'Fulano', 'Consultoría', 'XAXX010101000'])
    assert.ok(!json.includes(prohibido), prohibido)
  assert.deepEqual(r.ventas, { facturas: 1, total: ['$11,600.00 MXN'] })
  assert.deepEqual(r.compras, { facturas: 1, total: ['$1,160.00 MXN'] })
  assert.equal(r.canceladas, 1)
  assert.deepEqual(r.extranjero, ['$300.00 MXN'])
  assert.equal(r.filas.length, 4)
  assert.deepEqual(r.filas[0], {
    fecha: '2026-12-05',
    tipo: 'venta',
    documento: 'Factura',
    total: '$11,600.00',
    iva: '$1,600.00',
    pago: 'cobrada',
    cancelada: false,
    extranjero: false,
    linea: 'Sin línea',
  })
  assert.equal(r.filas.find((f) => f.cancelada).total, '$580.00')
})

test('comparar da ambos meses y la diferencia ya calculada', () => {
  const r = ejecutarHerramienta('comparar', { mesA: '2026-11', mesB: '2026-12' }, datos())
  assert.equal(r.mesA.mes, '2026-11')
  assert.equal(r.mesA.gastos, '$300.00')
  assert.equal(r.mesB.gastos, '$360.50')
  assert.equal(r.diferencia.gastos, '$60.50')
  assert.equal(r.diferencia.ingresos, '$5,000.00')
  assert.deepEqual(
    r.diferencia.porCategoria.find((c) => c.categoria === 'Comida'),
    { categoria: 'Comida', mesA: '$300.00', mesB: '$240.00', diferencia: '−$60.00' },
  )
  assert.deepEqual(
    r.diferencia.porCategoria.find((c) => c.categoria === 'Súper'),
    { categoria: 'Súper', mesA: '$0.00', mesB: '$120.50', diferencia: '$120.50' },
  )
})

test('informeMensual pide el informe del mes y devuelve el texto', async () => {
  const cliente = clienteFalso([pideHerramienta('panorama', { mes: '2026-11' }), texto('Informe de noviembre.')])
  const t = await informeMensual(datos(), '2026-11', cliente)
  assert.equal(t, 'Informe de noviembre.')
  assert.match(cliente.llamadas[0].messages[0].content, /2026-11/)
})

test('las herramientas declaradas son las cuatro de solo lectura', () => {
  assert.deepEqual(
    HERRAMIENTAS.map((h) => h.name),
    ['panorama', 'movimientos', 'facturas', 'comparar'],
  )
  for (const h of HERRAMIENTAS) assert.equal(h.input_schema.type, 'object')
  assert.match(SISTEMA, /herramienta/)
  assert.match(SISTEMA, /113-G/)
  assert.match(SISTEMA, /1500/)
  assert.match(SISTEMA, /Sin datos cargados para ese mes/)
  assert.match(SISTEMA, /pagado/)
  assert.match(SISTEMA, /provisional/)
  assert.match(SISTEMA, /tarjetas por pagar traen estado: capturado/)
  assert.match(HERRAMIENTAS[0].description, /Solo en el mes en curso/)
})

test('E2E: el prompt no ceba «$0» y las herramientas explican las fuentes', () => {
  assert.ok(!/\$\s?0\b/.test(SISTEMA), 'SISTEMA no debe citar $0')
  assert.match(SISTEMA, /sin citar ninguna cifra/)
  const desc = (n) => HERRAMIENTAS.find((h) => h.name === n).description
  assert.ok(desc('panorama').includes(FUENTES))
  assert.match(desc('comparar'), /avisos bancarios/)
  assert.match(desc('comparar'), /facturas/)
  assert.equal(ejecutarHerramienta('panorama', { mes: '2026-12' }, datos()).fuentes, FUENTES)
})

test('movimientos: los de cajita se filtran por tipo, no entran en suma y traen su dirección', () => {
  const cajita = (titulo, fecha) => {
    const a = aviso('Contenido sensible oculto', fecha)
    a.payload.titulo = titulo
    return a
  }
  const respondida = cajita('Retiraste dinero de tu Cajita 🤑', '2026-12-09')
  respondida.payload.cajita = { monto: '700.00', cuentaId: 'cj' }
  const d = datos({ avisos: [...datos().avisos, cajita('Agregaste dinero a tu Cajita 💰', '2026-12-10'), respondida] })
  const todos = ejecutarHerramienta('movimientos', { mes: '2026-12' }, d)
  // Con monto contestado ($700.00) tampoco cuenta en ninguna suma.
  assert.deepEqual(todos.suma, { gasto: '$360.50', ingreso: '$5,000.00' })
  const r = ejecutarHerramienta('movimientos', { mes: '2026-12', tipo: 'cajita' }, d)
  assert.equal(r.encontrados, 2)
  assert.deepEqual(r.suma, {})
  assert.deepEqual(
    r.filas.map((f) => [f.fecha, f.tipo, f.direccion, f.monto]),
    [
      ['2026-12-10', 'cajita', 'entrada', null],
      ['2026-12-09', 'cajita', 'salida', '$700.00'],
    ],
  )
  // Un movimiento que no es de cajita no trae dirección.
  assert.ok(!('direccion' in todos.filas.find((f) => f.tipo === 'gasto')))
  const tipos = HERRAMIENTAS.find((h) => h.name === 'movimientos').input_schema.properties.tipo.enum
  assert.deepEqual(tipos, ['gasto', 'ingreso', 'traspaso', 'impuestos', 'ignorado', 'revisar', 'cajita'])
})

test('movimientos: un aviso ligado a un préstamo es traspaso, trae la persona y no suma como gasto', () => {
  const ligado = aviso('Enviaste $2,000.00 a CUENTA DEMO.', '2026-12-11')
  ligado.payload.prestamo = { prestamoId: 'p1', persona: 'Préstamo demo', tipo: 'entrega' }
  const d = datos({ avisos: [...datos().avisos, ligado] })
  const todos = ejecutarHerramienta('movimientos', { mes: '2026-12' }, d)
  assert.equal(todos.suma.gasto, '$360.50')
  assert.equal(todos.suma.traspaso, '$2,000.00')
  const fila = todos.filas.find((f) => f.prestamo)
  assert.deepEqual([fila.tipo, fila.monto, fila.prestamo], ['traspaso', '$2,000.00', 'Préstamo demo'])
  assert.equal(todos.filas.filter((f) => 'prestamo' in f).length, 1)
  assert.ok(SISTEMA.includes('es dinero que el dueño prestó a esa persona o un pago que esa persona le hizo al dueño de ese préstamo'))
})

test('el prompt dice que la cajita no es gasto ni ingreso y panorama trae la deuda total', () => {
  assert.ok(
    SISTEMA.includes('- Los movimientos de cajita mueven dinero entre su cuenta y sus cajitas: no son gastos ni ingresos.'),
  )
  assert.match(HERRAMIENTAS[0].description, /deuda total/)
  // La tarjeta de los datos no tiene deuda capturada: no hay cifra (no "$0.00") y se avisa.
  const p = ejecutarHerramienta('panorama', { mes: '2026-12' }, datos())
  assert.equal(p.deudaTotal, null)
  assert.ok(p.avisos.includes('1 tarjeta sin deuda capturada: no entra en la deuda total.'), p.avisos.join('|'))
  assert.ok(
    SISTEMA.includes('- Si deudaTotal viene en null, no hay deuda capturada: di que falta capturarla, no que no debe nada. Si un aviso dice que la deuda está incompleta, desactualizada o que hay tarjetas sin deuda capturada, dilo junto con la cifra; no la presentes como final.'),
  )
  assert.equal(ejecutarHerramienta('panorama', { mes: '2026-11' }, datos()).deudaTotal, null)
})
