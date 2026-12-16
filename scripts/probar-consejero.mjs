// Prueba real del consejero contra la API de Claude, con datos falsos.
// No corre en `npm test`: gasta tokens. Uso:
//   ANTHROPIC_API_KEY=... node scripts/probar-consejero.mjs
// Verifica que cada monto de las respuestas exista en lo que devolvieron las
// herramientas en esa misma respuesta. Un monto ajeno hace fallar la prueba.
import Anthropic from '@anthropic-ai/sdk'
import { informeMensual, responder } from '../server/consejero.ts'
import { ventanaAvisos } from '../server/alertas.ts'
import { readSettings } from '../src/settings.ts'

const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'
const HOY = '2026-12-16'

let n = 0
function aviso(fuente, texto, fecha) {
  n++
  return {
    id: 'a' + n,
    month: fecha.slice(0, 7),
    fecha,
    fuente,
    estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T15:00:00Z', fuente, titulo: 'Aviso', texto },
  }
}
function factura(direction, issued, total, vat) {
  n++
  return {
    id: 'f' + n,
    issued,
    direction,
    payment: 'cobrada',
    details: {
      uuid: 'UUID-FALSO-' + n,
      issued,
      total,
      currency: 'MXN',
      cfdiType: 'I',
      issuer: { name: 'Emisor Ficticio SA de CV', rfc: 'EFI010101AA1' },
      receiver: { name: 'Receptor Inventado SC', rfc: 'RIN020202BB2' },
      lines: [{ description: 'Servicio de prueba', code: '80101500', quantity: '1' }],
      platform: '',
      category: 'Servicio',
      general: false,
      attachments: [],
      vat,
      vatWithheld: '0',
      isr: '0',
      paymentMethod: 'PUE',
      formaPago: '03',
      paidOn: issued,
    },
  }
}

const datos = {
  settings: readSettings({
    rfc: 'XAXX010101000',
    regimen: '626',
    fechaAlta: '2026-01-01',
    saldoInicial: { mes: '2026-10', monto: '0' },
    finanzas: {
      cuentas: [
        { id: 'op', nombre: 'Operación', institucion: 'BBVA', tipo: 'cuenta', operacion: true, saldos: [] },
        { id: 'ah', nombre: 'Ahorro', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
        { id: 'nu', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 13, limite: 3, saldos: [] },
        { id: 'bb', nombre: 'BBVA Azul', institucion: 'BBVA', tipo: 'tarjeta', terminacion: '5678', corte: 5, limite: 25, saldos: [] },
      ],
      reparto: [
        { cuentaId: 'op', porcentaje: 70 },
        { cuentaId: 'ah', porcentaje: 30 },
      ],
    },
  }),
  facturas: [
    factura('venta', '2026-11-04', '11600', '1600'),
    factura('venta', '2026-11-18', '5800', '800'),
    factura('compra', '2026-11-21', '1160', '160'),
    factura('venta', '2026-12-04', '23200', '3200'),
    factura('compra', '2026-12-09', '2320', '320'),
  ],
  acuses: [],
  avisos: [
    aviso(NU, 'Recibiste $15,000.00 en tu Cuenta Nu', '2026-11-08'),
    aviso(NU, 'Compraste en Uber Eats con tu tarjeta con terminación 1234 por $160.00', '2026-11-15'),
    aviso(BBVA, 'COMPRA TDC EN MERCADO LIBRE $650.00', '2026-10-28'),
    aviso(NU, 'Compraste en Walmart con tu tarjeta con terminación 1234 por $1,200.00', '2026-11-22'),
    aviso(NU, 'Compraste en Uber Eats con tu tarjeta con terminación 1234 por $185.00', '2026-12-01'),
    aviso(BBVA, 'COMPRA TDC EN AMAZON $1,299.00', '2026-12-02'),
    aviso(NU, 'Compraste en OXXO con tu tarjeta con terminación 1234 por $120.50', '2026-12-03'),
    aviso(NU, 'Compraste en Walmart con tu tarjeta con terminación 1234 por $1,845.30', '2026-12-06'),
    aviso(NU, 'Compraste en Netflix con tu tarjeta con terminación 1234 por $299.00', '2026-12-07'),
    aviso(NU, 'Recibiste $18,000.00 en tu Cuenta Nu', '2026-12-08'),
    aviso(NU, 'Compraste en Uber con tu tarjeta con terminación 1234 por $96.00', '2026-12-09'),
    aviso(NU, 'Compraste en La Taquería Imaginaria con tu tarjeta con terminación 1234 por $420.00', '2026-12-10'),
    aviso(NU, 'Recibimos tu pago por $2,500.00', '2026-12-11'),
    aviso(NU, 'Compraste en Rappi con tu tarjeta con terminación 1234 por $250.00', '2026-12-12'),
    aviso(BBVA, 'texto que no entiendo $99.00', '2026-12-13'),
    aviso(NU, 'Compraste en Uber Eats con tu tarjeta con terminación 1234 por $210.00', '2026-12-14'),
    aviso(BBVA, 'Recibiste un abono a tu cuenta *4321 de $9,500.00', '2026-12-15'),
  ],
  // Como Telegram y el cron: solo los avisos de los últimos 13 meses.
  ventana: ventanaAvisos(HOY),
  hoy: HOY,
}

// ---------------------------------------------------------------- montos

const CON_SIGNO = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/g
const CON_PALABRA = /(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(?:pesos|MXN)\b/gi
const normal = (entero, decimales = '') => `${BigInt(entero.replace(/,/g, ''))}.${decimales.padEnd(2, '0')}`
function montos(texto) {
  const out = new Set()
  for (const re of [CON_SIGNO, CON_PALABRA]) for (const m of texto.matchAll(re)) out.add(normal(m[1], m[2]))
  return out
}

// Envuelve al cliente real para guardar lo que devolvieron las herramientas.
function clienteQueGuarda(real) {
  // Cada petición repite los resultados anteriores: se guardan por id.
  const salidas = new Map()
  return {
    salidas,
    beta: {
      messages: {
        create: (params) => {
          for (const m of params.messages)
            if (m.role === 'user' && Array.isArray(m.content))
              for (const b of m.content)
                if (b.type === 'tool_result' && typeof b.content === 'string') salidas.set(b.tool_use_id, b.content)
          return real.beta.messages.create(params)
        },
      },
    },
  }
}

const SIN_DATOS =
  /no (hay|tengo|encuentro|encontr[eé]|aparece|existen|cuento con)|sin (datos|movimientos|registros|informaci[oó]n)|ning[uú]n (movimiento|dato|registro)/i
const FALLA_DEL_LAZO = /^(No pude terminar|La respuesta quedó incompleta|No puedo ayudarte con eso|No tengo una respuesta)/

const PREGUNTAS = [
  { pregunta: '¿En qué gasté más este mes?' },
  { pregunta: '¿Cuánto debo pagar de tarjetas y cuándo?' },
  { pregunta: '¿Cuánto le debo al SAT?' },
  { pregunta: '¿Cuánto gasté en marzo de 2020?', sinDatos: true },
  { informe: '2026-11' },
]

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Falta ANTHROPIC_API_KEY en el entorno.')
  process.exit(2)
}
const real = new Anthropic()
let fallas = 0

for (const caso of PREGUNTAS) {
  const cliente = clienteQueGuarda(real)
  const titulo = caso.informe ? `Informe mensual ${caso.informe}` : caso.pregunta
  console.log(`\n=== ${titulo}`)
  let texto
  let herramientas = []
  const inicio = Date.now()
  try {
    if (caso.informe) texto = await informeMensual(datos, caso.informe, cliente)
    else ({ texto, herramientas } = await responder(caso.pregunta, [], datos, cliente))
  } catch (e) {
    // Solo el código: nada del cuerpo de la petición ni de la llave.
    if (e instanceof Anthropic.APIError) console.error(`Error de la API: HTTP ${e.status ?? 'sin respuesta'}`)
    else console.error(`Error: ${e?.name ?? 'desconocido'}`)
    process.exit(2)
  }
  const segundos = ((Date.now() - inicio) / 1000).toFixed(1)
  const llamadas = cliente.salidas.size
  console.log(`Herramientas: ${caso.informe ? `${llamadas} resultados` : herramientas.join(', ') || 'ninguna'} (${segundos} s)`)
  console.log(`--- respuesta (${texto.length} caracteres)\n${texto}\n---`)

  const permitidos = new Set([...cliente.salidas.values()].flatMap((s) => [...montos(s)]))
  const dichos = [...montos(texto)]
  const ajenos = dichos.filter((m) => !permitidos.has(m))
  const problemas = []
  if (llamadas === 0) problemas.push('no consultó ninguna herramienta')
  if (FALLA_DEL_LAZO.test(texto)) problemas.push('el lazo no terminó con una respuesta')
  if (ajenos.length) problemas.push(`montos que ninguna herramienta devolvió: ${ajenos.map((m) => '$' + m).join(', ')}`)
  if (caso.sinDatos && !SIN_DATOS.test(texto)) problemas.push('no dice que no hay datos')
  console.log(`Montos en la respuesta: ${dichos.length ? dichos.map((m) => '$' + m).join(', ') : 'ninguno'}`)
  if (texto.length > 1500) console.log(`Aviso: la respuesta pasa de 1500 caracteres (${texto.length}).`)
  if (problemas.length) {
    fallas++
    for (const p of problemas) console.log(`FALLA: ${p}`)
  } else console.log('OK')
}

console.log(fallas ? `\n${fallas} de ${PREGUNTAS.length} casos fallaron.` : `\nLos ${PREGUNTAS.length} casos pasaron.`)
process.exit(fallas ? 1 : 0)
