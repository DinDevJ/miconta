// Datos falsos para el arnés de capturas. No son datos reales.
export const usuario = {
  $id: 'usuario-demo',
  $createdAt: '2026-01-01T00:00:00.000+00:00',
  $updatedAt: '2026-01-01T00:00:00.000+00:00',
  name: 'Ana Demo',
  email: 'ana@example.com',
  emailVerification: true,
  status: true,
  labels: ['admin'],
  prefs: {},
  registration: '2026-01-01T00:00:00.000+00:00',
  passwordUpdate: '2026-01-01T00:00:00.000+00:00',
  phoneVerification: false,
  mfa: false,
  accessedAt: '2026-12-01T00:00:00.000+00:00',
}

const pad = (n) => String(n).padStart(2, '0')
export function mesesRecientes(n, hoy = new Date()) {
  const lista = []
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - i, 1))
    lista.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }
  return lista.reverse()
}

function mesSiguiente(hoy) {
  const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

// Líneas y cuentas genéricas: nada del dueño real.
export function preferencias(hoy = new Date()) {
  const [m1, m2, m3] = mesesRecientes(3, hoy)
  const saldos = (montos) => [m1, m2, m3].map((mes, i) => ({ mes, fecha: `${mes}-01`, monto: montos[i] }))
  return {
    rfc: 'XAXX010101000',
    regimen: '626',
    fechaAlta: '2026-05-01',
    lineas: ['Proyecto Demo', 'Infraestructura'],
    finanzas: {
      cuentas: [
        { id: 'cuenta-demo', nombre: 'Cuenta Demo', institucion: 'Nu', tipo: 'cuenta', saldos: saldos(['18500.00', '21300.50', '24750.00']) },
        // Con tope de rendimiento y ya en su tope: «hasta $6,000.00», «En su tope» y deshabilitada para una entrada.
        { id: 'cajita-demo', nombre: 'Fondo de emergencia', institucion: 'Nu', tipo: 'apartado', madre: 'cuenta-demo', rendimiento: 13, tope: '6000.00', saldos: saldos(['5000.00', '5500.00', '6000.00']) },
        { id: 'cajita-viaje-demo', nombre: 'Viaje Demo', institucion: 'Nu', tipo: 'apartado', madre: 'cuenta-demo', rendimiento: 6.25, saldos: saldos(['800.00', '900.00', '1000.00']) },
        { id: 'impuestos-demo', nombre: 'Para el SAT', institucion: 'Banco Demo', tipo: 'apartado', impuestos: true, saldos: saldos(['2000.00', '2500.00', '3000.00']) },
        // Cuenta donde cae el dinero del negocio y un apartado más para el reparto 15/25/60.
        { id: 'operacion-demo', nombre: 'Operación Demo', institucion: 'Banco Demo', tipo: 'cuenta', operacion: true, saldos: saldos(['9000.00', '9500.00', '10200.00']) },
        { id: 'ahorro-demo', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'operacion-demo', saldos: saldos(['1000.00', '1500.00', '2000.00']) },
        // Cuenta de débito sin apartados ni saldo: el mapa deja alineado lo que sigue.
        // De Banco del Bienestar: su insignia es de texto (sin logotipo), revisada en `revisarDeuda`.
        { id: 'debito-demo', nombre: 'Débito Demo', institucion: 'Banco del Bienestar', tipo: 'cuenta', saldos: [] },
        { id: 'tarjeta-bbva-demo', nombre: 'BBVA Demo', institucion: 'BBVA', tipo: 'tarjeta', terminacion: '0000', corte: 13, limite: 3, saldos: [] },
        // Deuda capturada (incluye lo que falta de las compras a meses) con una MSI
        // ligada a un aviso de compra y otra sin ligar.
        {
          id: 'credito-demo',
          nombre: 'Crédito Demo',
          institucion: 'BBVA',
          tipo: 'tarjeta',
          terminacion: '2222',
          corte: 13,
          limite: 4,
          saldos: [{ mes: m3, fecha: `${m3}-01`, monto: '9600.00' }],
          msi: [
            { id: 'msi-demo-1', concepto: 'Pantalla Demo', monto: '6000.00', meses: 6, fecha: `${m2}-10`, primerMes: m3, movimientoId: 'aviso-demo-002' },
            // Con la mensualidad del banco: 2 × $850.00 y la última de $700.00.
            { id: 'msi-demo-2', concepto: 'Mueble Demo', monto: '2400.00', meses: 3, fecha: `${m2}-20`, primerMes: m3, mensualidad: '850.00' },
          ],
        },
        { id: 'tarjeta-nu-demo', nombre: 'Nu Demo', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1111', corte: 20, limite: 10, saldos: [] },
        // Tarjeta nueva con límite mayor que el corte (se paga el mismo mes) y su primer corte el mes que entra.
        // Con lo que lleva su primer periodo anotado el día 1 («Anotar lo de mi próximo pago»):
        // «Pagar ~$X» parte de ahí, con chip «estimado» y «Partiendo de lo que anotaste…».
        {
          id: 'tarjeta-mp-demo',
          nombre: 'Mercado Pago Demo',
          institucion: 'Mercado Pago',
          tipo: 'tarjeta',
          corte: 7,
          limite: 18,
          primerCorte: mesSiguiente(hoy),
          pagosCapturados: [{ corte: mesSiguiente(hoy), fecha: `${m3}-01`, monto: '1250.00' }],
          saldos: [],
        },
      ],
      reparto: [
        { cuentaId: 'cajita-demo', porcentaje: 15 },
        { cuentaId: 'ahorro-demo', porcentaje: 25 },
        { cuentaId: 'operacion-demo', porcentaje: 60 },
      ],
    },
  }
}

let contador = 0
function fila(month, dia, direction, o) {
  contador++
  const issued = `${month}-${pad(dia)}`
  const uuid = `AAAAAAAA-0000-4000-8000-${String(contador).padStart(12, '0')}`
  const venta = direction === 'venta'
  const total = o.total ?? '1160.00'
  const iva = o.iva ?? (Number(total) - Number(total) / 1.16).toFixed(2)
  const details = {
    uuid,
    issued,
    total,
    currency: o.currency ?? 'MXN',
    cfdiType: o.cfdiType ?? 'I',
    issuer: venta
      ? { name: 'Ana Demo', rfc: 'XAXX010101000' }
      : { name: o.nombre ?? 'Proveedor Demo SA', rfc: 'PDE010101AB1' },
    receiver: venta
      ? { name: o.nombre ?? 'Cliente Demo SA', rfc: 'CDE010101AB1' }
      : { name: 'Ana Demo', rfc: 'XAXX010101000' },
    lines: [{ description: o.concepto ?? 'Servicio de desarrollo', code: '81111500', quantity: '1' }],
    platform: venta ? 'Desarrollo de software' : 'Amazon',
    category: '',
    general: false,
    attachments: [],
    vat: iva,
    vatWithheld: '0',
    isr: '0',
    paymentMethod: o.paymentMethod ?? 'PUE',
    ...(o.exchangeRate ? { exchangeRate: o.exchangeRate } : {}),
    ...(o.cancelada ? { cancelada: { fecha: issued } } : {}),
    ...(o.paidOn ? { paidOn: o.paidOn } : {}),
    ...(o.linea ? { linea: o.linea } : {}),
  }
  return {
    $id: uuid.replaceAll('-', '').slice(0, 36),
    $createdAt: `${issued}T12:00:00.000+00:00`,
    $updatedAt: `${issued}T12:00:00.000+00:00`,
    month,
    issued,
    direction,
    payment: o.payment ?? (venta ? 'cobrada' : 'na'),
    payload: JSON.stringify(details),
  }
}

// Gasto del extranjero con la forma que guarda la captura (foreignDetails):
// sin UUID ni RFC, sin impuestos, no acreditable, pagado en su fecha.
function extranjera(month, dia, o) {
  const issued = `${month}-${pad(dia)}`
  const details = {
    uuid: '',
    issued,
    total: o.total,
    currency: o.currency,
    cfdiType: 'I',
    issuer: { name: o.nombre, rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [{ description: o.concepto, code: '', quantity: '1' }],
    paymentMethod: 'PUE',
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    platform: 'Otra',
    category: '',
    general: false,
    attachments: [],
    noAcreditable: true,
    extranjero: true,
    paidOn: issued,
    ...(o.exchangeRate ? { exchangeRate: o.exchangeRate } : {}),
    linea: 'Infraestructura',
  }
  return {
    $id: `extranjero-${month}-${pad(dia)}`,
    $createdAt: `${issued}T12:00:00.000+00:00`,
    $updatedAt: `${issued}T12:00:00.000+00:00`,
    month,
    issued,
    direction: 'compra',
    payment: 'cobrada',
    payload: JSON.stringify(details),
  }
}

// Con SIN_EXTRANJERO=1 no hay gastos del extranjero; todo lo demás es idéntico
// (van al final para no mover la numeración de los UUID).
export function filas(hoy = new Date(), { extranjeros = process.env.SIN_EXTRANJERO !== '1' } = {}) {
  contador = 0
  const meses = mesesRecientes(6, hoy)
  const rows = []
  meses.forEach((m, i) => {
    rows.push(fila(m, 3, 'venta', { total: String(11600 + i * 2320), paidOn: `${m}-05`, linea: 'Proyecto Demo' }))
    rows.push(fila(m, 9, 'venta', { total: '5800.00', nombre: 'Taller Los Pinos', paidOn: `${m}-12` }))
    rows.push(fila(m, 6, 'compra', { total: String(2900 + i * 580), nombre: 'Amazon México', linea: 'Infraestructura' }))
    rows.push(fila(m, 14, 'compra', { total: '1740.00', nombre: 'Syscom', concepto: 'Cable y conectores' }))
  })
  const actual = meses.at(-1)
  rows.push(fila(actual, 20, 'venta', { total: '23200.00', paymentMethod: 'PPD', payment: 'abierta', nombre: 'Constructora Norte' }))
  rows.push(fila(actual, 21, 'venta', { total: '3480.00', cancelada: true, nombre: 'Cliente cancelado' }))
  rows.push(fila(actual, 22, 'venta', { total: '1000.00', iva: '137.93', currency: 'USD', exchangeRate: '17.2500', paidOn: `${actual}-22`, nombre: 'Client Inc.' }))
  rows.push(fila(actual, 23, 'venta', { total: '800.00', iva: '110.34', currency: 'USD', paidOn: `${actual}-23`, nombre: 'Otro Client LLC' }))
  if (extranjeros) {
    rows.push(extranjera(actual, 10, { total: '48.00', currency: 'USD', exchangeRate: '17.9500', nombre: 'Cloud Servers Inc.', concepto: 'Servidores virtuales' }))
    rows.push(extranjera(meses.at(-3), 8, { total: '350.00', currency: 'MXN', nombre: 'Domains Ltd.', concepto: 'Renovación de dominio' }))
  }
  return rows
}

export function acuses(hoy = new Date()) {
  const mes = mesesRecientes(2, hoy)[0]
  return [
    {
      $id: 'acuse-demo-1',
      $createdAt: `${mes}-18T12:00:00.000+00:00`,
      $updatedAt: `${mes}-18T12:00:00.000+00:00`,
      month: mes,
      fileId: 'archivo-demo',
      filename: 'acuse-demo.pdf',
      amount: '1250',
      vat: '800',
      favor: '',
      isr: '450',
      captureLine: '0123456789ABCDEF0123',
      dueDate: `${mes}-17`,
      paid: true,
      paidOn: `${mes}-16`,
      folio: '123456789',
    },
  ]
}

// Avisos bancarios del celular (tabla `movimientos`): textos genéricos con la
// forma de los de la Tarea 3, comercios inventados y terminaciones 0000/1111.
// Las fechas salen de `hoy` para que el mes actual y el anterior siempre
// tengan datos; las del mes actual nunca pasan de hoy.
const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'
const MP = 'com.mercadopago.wallet'
const plantillas = [
  [NU, 'Compra aprobada por $155.00', 'Compraste en CAFE DEMO con tu tarjeta con terminación 1111 por $155.00.'],
  [BBVA, 'BBVA', 'COMPRA TDC EN SUPER DEMO $276.00 15 mayo 02:19h'],
  [NU, 'Compra aprobada por $89.50', 'Compraste en TIENDA DEMO con tu tarjeta con terminación 1111 por $89.50.'],
  [BBVA, 'BBVA', 'Compra con TDD 0000 en OXXO DEMO $89.50 15 mayo 02:19h'],
  [MP, 'Mercado Pago', 'Pagaste $120.00 a TIENDA EN LINEA DEMO'],
  [NU, 'Tu pago a CFE fue exitoso', 'El pago de $450.00 a CFE fue exitoso.'],
  [NU, 'Compra aprobada por $320.00', 'Compraste en RESTAURANTE DEMO con tu tarjeta con terminación 1111 por $320.00.'],
  [BBVA, 'BBVA', 'COMPRA TDC EN GASOLINERA DEMO $600.00 15 mayo 02:19h'],
  [MP, 'Mercado Pago', 'Recibiste $300.00'],
  [NU, 'Transferencia exitosa', 'Enviaste $1,000.00 a CONTACTO DEMO.'],
]
const ingresos = [
  [NU, '¡Recibiste una transferencia!', 'Recibiste $2,500.00 en tu Cuenta Nu.'],
  [BBVA, 'BBVA', 'Tienes un abono a tu cuenta *0000 de $5,000.00. Consulta tu saldo.'],
]
const raros = [
  [NU, 'Nu', 'Recibiste $ 1 234,56 en tu Cuenta Nu.'],
  [NU, 'Oferta', 'Aprovecha nuestras promociones de temporada.'],
  [NU, 'Pago recibido', 'Recibimos tu pago por $3,000.00'],
  // Como llega de verdad: la frase y el monto en el título, un agradecimiento en el cuerpo.
  [NU, 'Recibimos tu pago por $1,200.00', '¡Muchas gracias! Con tu pago a tiempo cuidas tu historial…'],
]
// Los permisos con que la función Go y el navegador crean las filas del dueño:
// la app descarta toda fila de `movimientos` sin el delete del dueño (`filaDelDueno`).
export const permisosDueno = [`read("user:${usuario.$id}")`, `update("user:${usuario.$id}")`, `delete("user:${usuario.$id}")`]
export function avisos(hoy = new Date()) {
  const [anterior, actual] = mesesRecientes(2, hoy)
  const diaHoy = Math.max(1, hoy.getUTCDate())
  const filas = []
  let n = 0
  const nuevo = (mes, dia, [fuente, titulo, texto]) => {
    n++
    const fecha = `${mes}-${pad(dia)}`
    const id = `aviso-demo-${String(n).padStart(3, '0')}`
    // Hora de llegada variada (14:00–23:59 UTC = 08:00–17:59 en México, el
    // mismo día) para que la lista muestre horas y se ordene por ellas.
    const recibido = `${fecha}T${pad(14 + ((n * 7) % 10))}:${pad((n * 13) % 60)}:00Z`
    filas.push({
      $id: id,
      $permissions: permisosDueno,
      $createdAt: `${fecha}T12:00:00.000+00:00`,
      $updatedAt: `${fecha}T12:00:00.000+00:00`,
      month: mes,
      fecha,
      fuente,
      estado: 'nuevo',
      payload: JSON.stringify({ eventId: `evento-demo-${n}`, tipoMensaje: 'notification', recibido, fuente, titulo, texto }),
    })
  }
  // Un gasto cada dos días del mes anterior y del actual, rotando comercios.
  for (let d = 1, i = 0; d <= 28; d += 2, i++) nuevo(anterior, d, plantillas[i % plantillas.length])
  for (let d = 1, i = 3; d <= diaHoy; d += 2, i++) nuevo(actual, d, plantillas[i % plantillas.length])
  // Ingresos y avisos raros en ambos meses (siempre ≤ hoy en el actual).
  nuevo(anterior, 5, ingresos[0])
  nuevo(anterior, 12, ingresos[1])
  nuevo(actual, Math.min(2, diaHoy), ingresos[0])
  nuevo(actual, Math.min(4, diaHoy), ingresos[1])
  nuevo(actual, Math.min(3, diaHoy), raros[0])
  nuevo(actual, Math.min(3, diaHoy), raros[1])
  nuevo(actual, Math.min(5, diaHoy), raros[2])
  nuevo(actual, Math.min(6, diaHoy), raros[3])
  // Avisos de cajita de Nu: uno posterior al saldo capturado (pendiente de
  // contestar) y uno ya respondido. El saldo capturado del mes cae el día 1.
  const cajita = (mes, dia, titulo, respuesta) => {
    nuevo(mes, dia, [NU, titulo, ''])
    if (respuesta) {
      const f = filas[filas.length - 1]
      f.payload = JSON.stringify({ ...JSON.parse(f.payload), cajita: respuesta })
    }
  }
  cajita(actual, Math.max(2, diaHoy), 'Agregaste dinero a tu cajita', null)
  cajita(anterior, 8, 'Retiraste dinero de tu cajita', { monto: '300.00', cuentaId: 'cajita-demo' })
  // Un gasto anotado a mano («Agregar gasto») con la tarjeta de Mercado Pago
  // Demo, que no avisa sus compras. Se anota ahora; las fechas van en hora de
  // México (UTC−6), como la app. Su fecha es ayer, así que no lleva hora
  // (`recibido` vacío); el día 1 no hay «ayer» en el mes y cae hoy, con hora.
  // capturas.mjs deduce de la fila qué esperar (hora y si entra en el primer
  // periodo de la tarjeta). Lo crea el navegador con los permisos del dueño.
  {
    const enMx = (ms) => new Date(ms - 6 * 3600_000).toISOString().slice(0, 10)
    const hoyMx = enMx(hoy.getTime())
    const ayerMx = enMx(hoy.getTime() - 86_400_000)
    const fecha = ayerMx.startsWith(actual) ? ayerMx : hoyMx.startsWith(actual) ? hoyMx : `${actual}-01`
    const capturado = hoy.toISOString()
    filas.push({
      $id: 'gasto-manual-demo',
      $permissions: permisosDueno,
      $createdAt: capturado,
      $updatedAt: capturado,
      month: actual,
      fecha,
      fuente: 'manual',
      estado: 'revisado',
      payload: JSON.stringify({
        eventId: 'gasto-manual-demo',
        tipoMensaje: 'manual',
        fuente: 'manual',
        fuenteNombre: 'Anotado a mano',
        recibido: fecha === hoyMx ? capturado : '',
        titulo: '',
        texto: '',
        manual: {
          monto: '640.00',
          comercio: 'Tienda en línea Demo',
          categoria: 'Compras en línea',
          cuentaId: 'tarjeta-mp-demo',
          banco: 'Mercado Pago',
          medio: 'tarjeta',
          capturado,
        },
      }),
    })
  }
  // Gastos de 3 a 12 meses atrás para el calendario de Finanzas: días y montos
  // variados (todos los niveles). Son anteriores a cualquier saldo capturado y
  // a los periodos de las tarjetas, así que no mueven ninguna otra cifra.
  const historicos = mesesRecientes(13, hoy).slice(0, 10)
  historicos.forEach((mes, k) => {
    for (let j = 0; j < 9; j++) {
      const dia = 1 + ((k * 5 + j * 3) % 28)
      const monto = (35 + ((k * 37 + j * 53) % 9) * 95 + (j % 3) * 410).toLocaleString('en-US', { minimumFractionDigits: 2 })
      const comercio = ['CAFE DEMO', 'SUPER DEMO', 'FARMACIA DEMO', 'CINE DEMO'][(k + j) % 4]
      nuevo(mes, dia, j % 2
        ? [NU, `Compra aprobada por $${monto}`, `Compraste en ${comercio} con tu tarjeta con terminación 1111 por $${monto}.`]
        : [MP, 'Mercado Pago', `Pagaste $${monto} a ${comercio}`])
    }
  })
  return filas
}

// Metas falsas (tabla `metas`), de los 4 tipos y los 2 ámbitos, con los
// permisos del dueño (la app descarta las filas sin su delete, `filaDelDueno`).
// Del mes en curso: un hábito con veces (Inicio lleva su +1), una ganancia y
// una compra del negocio sin apartado. Del año: una compra ligada al apartado
// Ahorro Demo y una medida. Más una de «algún día», una lograda y una pasada.
// Nombres y números genéricos: nada del dueño real.
export function metas(hoy = new Date()) {
  const [anterior, actual] = mesesRecientes(2, hoy)
  const ano = actual.slice(0, 4)
  const dia = pad(Math.max(2, Math.min(28, hoy.getUTCDate())))
  const fila = (id, creada, payload) => ({
    $id: id,
    $permissions: permisosDueno,
    $createdAt: creada,
    $updatedAt: creada,
    creada,
    payload: JSON.stringify(payload),
  })
  const t = (n) => `${actual}-01T1${n}:00:00.000Z`
  return [
    fila('meta-habito-demo', t(0), { nombre: 'Ir al gimnasio demo', tipo: 'habito', ambito: 'personal', para: actual, veces: 12, hechas: 7 }),
    fila('meta-ganancia-demo', t(1), { nombre: 'Ganancia del mes demo', tipo: 'ganancia', ambito: 'negocio', para: actual, monto: '20000' }),
    fila('meta-letrero-demo', t(2), {
      nombre: 'Letrero demo',
      tipo: 'compra',
      ambito: 'negocio',
      para: actual,
      monto: '3500',
      nota: 'Cotizar con dos proveedores.',
      enlace: 'https://ejemplo.test/letrero',
    }),
    fila('meta-laptop-demo', t(3), { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', para: ano, monto: '15000', apartadoId: 'ahorro-demo' }),
    fila('meta-correr-demo', t(4), {
      nombre: 'Correr más lejos demo',
      tipo: 'medida',
      ambito: 'personal',
      para: ano,
      inicial: 3,
      objetivo: 5,
      unidad: 'km',
      registros: [
        { fecha: `${actual}-01`, valor: 3.5 },
        { fecha: `${actual}-${dia}`, valor: 4 },
      ],
    }),
    fila('meta-viaje-demo', t(5), { nombre: 'Viaje demo', tipo: 'compra', ambito: 'personal' }),
    fila('meta-curso-demo', t(6), { nombre: 'Terminar un curso demo', tipo: 'habito', ambito: 'personal', logrado: { fecha: `${actual}-01` } }),
    fila('meta-llamadas-demo', `${anterior}-01T10:00:00.000Z`, {
      nombre: 'Llamar a clientes demo',
      tipo: 'habito',
      ambito: 'negocio',
      para: anterior,
      veces: 8,
      hechas: 3,
    }),
  ]
}

// Préstamos (tabla `prestamos`), con los permisos del dueño (`filaDelDueno`).
// «Préstamo demo»: $10,000 al 12% a 6 meses, pago el último día de cada mes,
// el primero el mes pasado (ya marcado) y el segundo a fin de este mes, así
// «Te deben» y el calendario tienen algo que mostrar sin atrasos.
// «Préstamo atrasado demo»: $2,000 sin intereses en 2 pagos, el último día de
// hace dos meses (marcado) y del mes pasado (sin marcar): un solo pago vencido,
// para el chip «Atrasado», y ninguno de hoy en adelante (no cambia el
// calendario). Nada del dueño real: ni nombres ni sus montos o condiciones.
export function prestamos(hoy = new Date()) {
  const [antes, anterior] = mesesRecientes(3, hoy)
  const finDe = (mes) => {
    const [a, m] = mes.split('-').map(Number)
    return `${mes}-${pad(new Date(Date.UTC(a, m, 0)).getUTCDate())}`
  }
  const finAnterior = finDe(anterior)
  const creada = `${antes}-15T12:00:00.000Z`
  const creadaAtrasado = `${antes}-16T12:00:00.000Z`
  return [
    {
      $id: 'prestamo-demo',
      $permissions: permisosDueno,
      $createdAt: creada,
      $updatedAt: creada,
      creada,
      payload: JSON.stringify({
        persona: 'Préstamo demo',
        monto: '10000',
        entregado: `${antes}-15`,
        tasa: '12',
        meses: 6,
        dia: 'ultimo',
        primerPago: anterior,
        pagos: [{ no: 1, fecha: finAnterior, monto: '1725.48' }],
      }),
    },
    {
      $id: 'prestamo-atrasado-demo',
      $permissions: permisosDueno,
      $createdAt: creadaAtrasado,
      $updatedAt: creadaAtrasado,
      creada: creadaAtrasado,
      payload: JSON.stringify({
        persona: 'Préstamo atrasado demo',
        monto: '2000',
        entregado: `${antes}-01`,
        tasa: '0',
        meses: 2,
        dia: 'ultimo',
        primerPago: antes,
        pagos: [{ no: 1, fecha: finDe(antes), monto: '1000' }],
      }),
    },
  ]
}
