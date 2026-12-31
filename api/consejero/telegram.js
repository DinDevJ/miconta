// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.

// api-src/consejero/telegram.ts
import Anthropic from "@anthropic-ai/sdk";
import { waitUntil } from "@vercel/functions";

// src/model.ts
var isCancelled = (e) => !!e.details.cancelada;
var isForeign = (e) => e.direction === "compra" && e.details.extranjero === true;
var lineaLabel = (e) => e.details.linea || "Sin l\xEDnea";
var formaPagoOf = (f) => typeof f.formaPago === "string" && /^\d{2}$/.test(f.formaPago) ? { formaPago: f.formaPago } : {};
var monthLabel = (m) => new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(
  /* @__PURE__ */ new Date(m + "-15T12:00:00")
);
function units(amount) {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}
function money(value, currency) {
  const abs2 = value < 0n ? -value : value;
  const fraction = String(abs2 % 1000000n).padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return (value < 0n ? "\u2212" : "") + "$" + (abs2 / 1000000n).toLocaleString("es-MX") + "." + fraction + " " + currency;
}
function currencyTotals(rows, counts) {
  const amounts = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (!counts(row)) continue;
    const { currency, total, cfdiType } = row.details;
    amounts.set(
      currency,
      (amounts.get(currency) ?? 0n) + units(total) * (cfdiType === "E" ? -1n : 1n)
    );
  }
  return [...amounts].sort(([a], [b]) => a.localeCompare(b)).map(([code, value]) => money(value, code));
}
var totals = (rows) => currencyTotals(rows, (e) => !isCancelled(e) && !isForeign(e));
var foreignTotals = (rows) => currencyTotals(rows, (e) => !isCancelled(e) && isForeign(e));
var taxAmount = /^\d{1,18}(\.\d{1,6})?$/;
var CASH_LIMIT = 2000n * 1000000n * 1000000n;
function cleanDetails(d) {
  const valid = (v) => v && taxAmount.test(v) ? v : void 0;
  const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const method = d.paymentMethod;
  const paidOn = d.paidOn;
  const cancelada = d.cancelada;
  const fecha = cancelada && typeof cancelada === "object" ? cancelada.fecha : void 0;
  const {
    paymentMethod,
    exchangeRate,
    paidOn: _paidOn,
    noAcreditable,
    cancelada: _cancelada,
    formaPago,
    linea,
    ...rest
  } = d;
  void paymentMethod, void exchangeRate, void _paidOn, void noAcreditable;
  void _cancelada;
  return {
    ...rest,
    ...method === "" || method === "PUE" || method === "PPD" ? { paymentMethod: method } : {},
    ...valid(d.exchangeRate) ? { exchangeRate: d.exchangeRate } : {},
    ...isDate(paidOn) ? { paidOn } : {},
    ...d.noAcreditable === true ? { noAcreditable: true } : {},
    ...isDate(fecha) ? { cancelada: { fecha } } : {},
    ...formaPagoOf({ formaPago }),
    ...typeof linea === "string" && linea.trim() ? { linea: linea.trim() } : {},
    total: valid(d.total) ?? "0",
    vat: valid(d.vat),
    vatWithheld: valid(d.vatWithheld),
    isr: valid(d.isr),
    lines: Array.isArray(d.lines) ? d.lines : [],
    attachments: Array.isArray(d.attachments) ? d.attachments : []
  };
}

// src/movimientos.ts
var CATEGORIAS = [
  "Comida",
  "S\xFAper",
  "Transporte",
  "Suscripciones",
  "Compras en l\xEDnea",
  "Servicios",
  "Salud",
  "Negocio",
  "Entretenimiento",
  "Efectivo",
  "Otros"
];
var TIPOS_ELEGIBLES = ["gasto", "ingreso", "traspaso", "impuestos", "ignorado", "revisar"];
function marcaPrestamoValida(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.prestamoId !== "string" || !o.prestamoId.trim()) return null;
  if (typeof o.persona !== "string" || !o.persona.trim()) return null;
  if (o.tipo !== "entrega" && o.tipo !== "pago") return null;
  return { prestamoId: o.prestamoId, persona: o.persona.trim().slice(0, 80), tipo: o.tipo };
}
var FUENTE_MANUAL = "manual";
function leerPayload(raw) {
  if (typeof raw !== "string") return null;
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const p = v;
  const out = { ...p, texto: typeof p.texto === "string" ? p.texto : "" };
  if ("titulo" in p && typeof p.titulo !== "string") out.titulo = "";
  return out;
}
function avisoDeFila(row) {
  const payload = leerPayload(row.payload);
  if (!payload) return null;
  return {
    id: row.$id,
    month: row.month,
    fecha: row.fecha,
    fuente: row.fuente,
    estado: row.estado === "revisado" ? "revisado" : "nuevo",
    payload
  };
}
function esManual(a) {
  return a.fuente === FUENTE_MANUAL || a.payload.manual !== void 0;
}
function filaDelDueno(row, userId) {
  return !!userId && Array.isArray(row.$permissions) && row.$permissions.includes(`delete("user:${userId}")`);
}
var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;
var MEXICO = -6 * 36e5;
function enMexico(recibido) {
  if (typeof recibido !== "string" || !ISO.test(recibido.trim())) return null;
  const instante = Date.parse(recibido.trim());
  if (!Number.isFinite(instante)) return null;
  const local = new Date(instante + MEXICO).toISOString();
  return { instante, fecha: local.slice(0, 10), hora: local.slice(11, 16) };
}
function compararMovimientos(a, b) {
  if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
  const ia = a.instante;
  const ib = b.instante;
  if (ia !== ib) {
    if (ia === void 0) return 1;
    if (ib === void 0) return -1;
    return ib - ia;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
function cajitaRespondida(m) {
  return m.monto !== null || m.enSaldo === true;
}
function normalizarTexto(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
var PAQUETES = {
  "com.nu.production": "Nu",
  "com.bancomer.mbanking": "BBVA",
  "com.mercadopago.wallet": "Mercado Pago",
  "com.citibanamex.banamexmobile": "Banamex"
};
var DOMINIOS = [
  ["nu.com.mx", "Nu"],
  ["bbva.mx", "BBVA"],
  ["mercadopago.com", "Mercado Pago"]
];
function bancoDe(fuente) {
  const f = fuente.trim().toLowerCase();
  if (PAQUETES[f]) return PAQUETES[f];
  if (f.includes("@")) {
    const dominio = f.slice(f.lastIndexOf("@") + 1).replace(/[^a-z0-9.-]/g, "");
    for (const [d, banco] of DOMINIOS) {
      if (dominio === d || dominio.endsWith("." + d)) return banco;
    }
    return "Correo";
  }
  return "Otro";
}
var MONTO = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/;
var TOKEN_MONTO = /\$\s*\d/;
function leerMonto(texto2) {
  const m = MONTO.exec(texto2);
  if (!m) return null;
  const resto = texto2.slice(m.index + m[0].length);
  if (/^([,.]?\d|\s\d{3}(?!\d))/.test(resto)) return null;
  return units(m[1].replace(/,/g, "") + (m[2] ? "." + m[2] : ""));
}
var LECTORES = [
  // Nu
  {
    banco: "Nu",
    texto: /^Compraste en (?<c>.+?)(?: con tu tarjeta(?: con terminaci[oó]n (?<t>\d{3,4}))?)? por \$/i,
    tipo: "gasto",
    medio: "tarjeta",
    clase: "compra"
  },
  { banco: "Nu", texto: /^Recibiste \$.* en tu Cuenta Nu/i, tipo: "ingreso", medio: "cuenta", clase: "transferencia" },
  { banco: "Nu", texto: /^Enviaste \$\s?[\d,.]+ a (?<c>.+?)\.?$/i, tipo: "gasto", medio: "cuenta", clase: "transferencia" },
  // La tarjeta Nu recibió un pago.
  { banco: "Nu", texto: /^Recibimos tu pago por \$/i, tipo: "traspaso", medio: "tarjeta", clase: "pagoTarjeta" },
  { banco: "Nu", texto: /^El pago de \$\s?[\d,.]+ a (?<c>.+?) fue exitoso/i, tipo: "gasto", medio: "cuenta", clase: "pago" },
  // BBVA
  { banco: "BBVA", texto: /^COMPRA TDC EN (?<c>.+?) \$/i, tipo: "gasto", medio: "tarjeta", clase: "compra" },
  { banco: "BBVA", texto: /^Compra con TDD (?<t>\d{4}) en (?<c>.+?) \$/i, tipo: "gasto", medio: "tarjeta", clase: "compra", debito: true },
  { banco: "BBVA", texto: /abono a tu cuenta \*?(?<t>\d{4}) de \$/i, tipo: "ingreso", medio: "cuenta", clase: "transferencia" },
  // En BBVA el dueño solo tiene la tarjeta: lo que deposita en la cuenta sale
  // para pagarla (traspaso) o para el SAT (lo marca el acuse). Un traspaso a
  // otro banco se empareja con su ingreso.
  { banco: "BBVA", texto: /cargo a tu cuenta \*?(?<t>\d{4}) de \$/i, tipo: "traspaso", medio: "cuenta", clase: "pagoTarjeta" },
  // Mercado Pago: sin confirmar con avisos reales
  { banco: "Mercado Pago", texto: /^Recibiste \$/i, tipo: "ingreso", medio: "cuenta", clase: "transferencia" },
  // sin confirmar con avisos reales
  { banco: "Mercado Pago", texto: /^Te enviaron \$/i, tipo: "ingreso", medio: "cuenta", clase: "transferencia" },
  // sin confirmar con avisos reales
  { banco: "Mercado Pago", texto: /^Pagaste \$\s?[\d,.]+ a (?<c>.+?)\.?$/i, tipo: "gasto", medio: "cuenta", clase: "pago" }
  // sin confirmar con avisos reales
];
function bancoConComprasTarjeta(b) {
  return LECTORES.some((l) => l.banco === b && l.medio === "tarjeta" && l.clase === "compra");
}
var CAJITA = /^(agregaste|retiraste) dinero (a|de) tu cajita/;
var MONTO_CAJITA = /^\d{1,15}(\.\d{1,2})?$/;
function montoCajitaError(monto) {
  return MONTO_CAJITA.test(monto) && units(monto) > 0n ? null : "El monto debe ser mayor que 0, sin signo y con hasta 2 decimales, como 1,000.50.";
}
function respuestaCajita(r) {
  if (!r || typeof r !== "object") return { monto: null };
  const o = r;
  if (typeof o.monto === "string" && montoCajitaError(o.monto) === null && typeof o.cuentaId === "string" && o.cuentaId) {
    return { monto: units(o.monto), cajita: o.cuentaId };
  }
  if (o.enSaldo === true) return { monto: null, enSaldo: true };
  return { monto: null };
}
var OCULTO = /contenido sensible|contenido oculto|contenido de la notificaci[oó]n/i;
var PUBLICIDAD = /\b(gana|ganas|invita|invitas|invitar|promo|promocion|descuento|descuentos|cashback|oferta|ofertas|participa|sorteo|regalo|premio|cupon|aprovecha|obten|referido|referidos|meses sin intereses)\b/;
var CLAVES = [
  [/\b(uber eats|didi food|rappi)\b/, "Comida"],
  [/\b(oxxo|walmart|soriana|chedraui)\b/, "S\xFAper"],
  [/\b(uber|didi)\b/, "Transporte"],
  [/\b(netflix|spotify|apple|google)\b/, "Suscripciones"],
  [/\b(mercado libre|mercadolibre|amazon|aliexpress)\b/, "Compras en l\xEDnea"],
  [/\b(cfe|telmex|totalplay)\b/, "Servicios"]
];
var EFECTIVO = /retiro (en|de) (cajero|efectivo)/;
function categoriaDe(comercio, texto2 = "") {
  const c = normalizarTexto(comercio);
  for (const [re, cat] of CLAVES) if (re.test(c)) return cat;
  if (EFECTIVO.test(normalizarTexto(texto2))) return "Efectivo";
  return "Otros";
}
function limpiar(s) {
  return (s ?? "").trim().replace(/\.+$/, "").trim();
}
var BANCOS_MOV = ["Nu", "BBVA", "Mercado Pago", "Banamex", "Correo", "Otro"];
var textoNoVacio = (v) => typeof v === "string" && v.trim() !== "";
function leerManual(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.monto !== "string" || montoCajitaError(o.monto) !== null) return null;
  if (!textoNoVacio(o.comercio) || !textoNoVacio(o.cuentaId)) return null;
  if (o.medio !== "tarjeta" && o.medio !== "cuenta") return null;
  if (o.categoria !== void 0 && typeof o.categoria !== "string") return null;
  return {
    monto: units(o.monto),
    comercio: o.comercio.trim(),
    categoria: typeof o.categoria === "string" ? o.categoria : "",
    banco: typeof o.banco === "string" && BANCOS_MOV.includes(o.banco) ? o.banco : "Otro",
    medio: o.medio,
    nota: typeof o.nota === "string" ? o.nota : "",
    cuentaId: o.cuentaId
  };
}
function leerAviso(a) {
  const titulo = typeof a.payload.titulo === "string" ? a.payload.titulo : "";
  const texto2 = typeof a.payload.texto === "string" ? a.payload.texto : "";
  const banco = bancoDe(a.fuente);
  const base = {
    id: a.id,
    fecha: a.fecha,
    banco,
    tipo: "ignorado",
    monto: null,
    comercio: "",
    terminacion: "",
    categoria: "",
    origen: "lector",
    texto: titulo && titulo !== texto2 ? `${titulo} \u2014 ${texto2}` : texto2,
    nota: ""
  };
  const cuando = enMexico(a.payload.recibido);
  if (cuando) {
    base.instante = cuando.instante;
    base.hora = cuando.hora;
  }
  if (esManual(a)) {
    const g = leerManual(a.payload.manual);
    if (!g) return { ...base, tipo: "revisar", monto: null, manual: true };
    return { ...base, ...g, tipo: "gasto", clase: "compra", terminacion: "", texto: "", manual: true };
  }
  const cajita = banco === "Nu" ? CAJITA.exec(normalizarTexto(titulo)) : null;
  if (cajita) {
    return {
      ...base,
      tipo: "cajita",
      clase: "cajita",
      direccion: cajita[1] === "agregaste" ? "entrada" : "salida",
      ...respuestaCajita(a.payload.cajita)
    };
  }
  const conocido = banco !== "Otro" && banco !== "Correo";
  const cuerpo = texto2.trim();
  if (conocido && (cuerpo === "" || OCULTO.test(cuerpo))) return { ...base, tipo: "revisar" };
  const fuenteMonto = TOKEN_MONTO.test(cuerpo) ? cuerpo : titulo;
  const hayMonto = TOKEN_MONTO.test(fuenteMonto);
  if (!hayMonto) return base;
  const monto = leerMonto(fuenteMonto);
  const enCuerpo = leerCon(cuerpo, monto, base);
  if (enCuerpo) return enCuerpo;
  const publicidad = PUBLICIDAD.test(normalizarTexto(`${titulo} ${cuerpo}`));
  const enTitulo = leerCon(titulo.trim(), leerMonto(titulo), base);
  if (enTitulo) {
    if (PUBLICIDAD.test(normalizarTexto(titulo))) return base;
    if (publicidad)
      return { ...base, tipo: "revisar", monto: enTitulo.monto, ...enTitulo.sentido ? { sentido: enTitulo.sentido } : {} };
    return enTitulo;
  }
  if (publicidad) return base;
  return { ...base, tipo: "revisar", monto };
}
function sentidoDe(l) {
  if (l.medio === "cuenta") {
    if (l.tipo === "ingreso") return "entra";
    if (l.tipo === "gasto" || l.tipo === "traspaso") return "sale";
    return void 0;
  }
  return l.debito ? "sale" : void 0;
}
function leerCon(fuente, monto, base) {
  if (!fuente) return null;
  for (const l of LECTORES) {
    if (l.banco !== base.banco) continue;
    const m = l.texto.exec(fuente);
    if (!m) continue;
    const comercio = limpiar(m.groups?.c);
    const terminacion = m.groups?.t ?? "";
    const sentido = sentidoDe(l);
    const lectura = {
      ...base,
      comercio,
      terminacion,
      medio: l.medio,
      clase: l.clase,
      ...l.debito ? { debito: true } : {},
      ...sentido ? { sentido } : {}
    };
    if (monto === null) return { ...lectura, tipo: "revisar" };
    return {
      ...lectura,
      tipo: l.tipo,
      monto,
      categoria: l.tipo === "gasto" ? categoriaDe(comercio, fuente) : ""
    };
  }
  return null;
}
function aplicar(m, a, reglas) {
  if (m.manual) return { ...m };
  if (m.clase === "cajita") {
    const c2 = a.payload.correccion;
    if (!c2) return { ...m };
    const r2 = { ...m, nota: c2.nota ?? m.nota };
    return c2.tipo === "ignorado" ? { ...r2, tipo: "ignorado", origen: "correccion" } : r2;
  }
  const marca = marcaPrestamoValida(a.payload.prestamo);
  if (marca) {
    return {
      ...m,
      tipo: "traspaso",
      categoria: "",
      origen: "correccion",
      prestamo: marca.persona,
      nota: a.payload.correccion?.nota ?? m.nota
    };
  }
  let r = { ...m };
  const t = normalizarTexto(`${a.payload.titulo ?? ""} ${a.payload.texto ?? ""}`);
  for (const x of reglas) {
    const clave = normalizarTexto(x.texto);
    if (clave && t.includes(clave)) {
      r = { ...r, tipo: x.tipo ?? r.tipo, categoria: x.categoria ?? r.categoria, origen: "regla" };
      break;
    }
  }
  const c = a.payload.correccion;
  if (!c) return r;
  r.nota = c.nota ?? r.nota;
  const tipo = c.tipo && TIPOS_ELEGIBLES.includes(c.tipo) ? c.tipo : void 0;
  if (tipo || c.categoria !== void 0) {
    r = { ...r, tipo: tipo ?? r.tipo, categoria: c.categoria ?? r.categoria, origen: "correccion" };
  }
  return r;
}
function reglaError(r) {
  const n = r.texto.trim().length;
  if (n < 2 || n > 80) return "El texto de la regla debe tener entre 2 y 80 caracteres.";
  if (r.categoria !== void 0 && !CATEGORIAS.includes(r.categoria)) {
    return "Elige una categor\xEDa de la lista.";
  }
  if (r.tipo !== void 0 && !TIPOS_ELEGIBLES.includes(r.tipo)) return "Elige un tipo v\xE1lido.";
  return null;
}
function readReglas(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) {
    if (out.length >= 200) break;
    if (!x || typeof x !== "object") continue;
    const o = x;
    if (typeof o.texto !== "string") continue;
    const regla = { texto: o.texto.trim() };
    if (typeof o.tipo === "string" && TIPOS_ELEGIBLES.includes(o.tipo)) regla.tipo = o.tipo;
    if (typeof o.categoria === "string") regla.categoria = o.categoria;
    if (o.tipo !== void 0 && regla.tipo === void 0 && regla.categoria === void 0) continue;
    if (reglaError(regla)) continue;
    out.push(regla);
  }
  return out;
}
function dias(a, b) {
  const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.abs(t(a) - t(b)) / 864e5;
}
var salidaDeCuenta = (m) => m.medio === "cuenta" && (m.clase === "transferencia" && m.tipo === "gasto" || m.clase === "pagoTarjeta" && m.tipo === "traspaso");
var entradaACuenta = (m) => m.medio === "cuenta" && m.clase === "transferencia" && m.tipo === "ingreso";
function emparejarTraspasos(movs, acuses) {
  const out = movs.map((m) => ({ ...m }));
  const libre = (m) => !m.manual && m.origen !== "correccion" && m.monto !== null;
  const usados = /* @__PURE__ */ new Set();
  for (const g of out) {
    if (!libre(g) || !salidaDeCuenta(g)) continue;
    let mejor = null;
    let distancia = 3;
    for (const i of out) {
      if (!libre(i) || !entradaACuenta(i) || usados.has(i.id)) continue;
      if (i.monto !== g.monto || i.banco === g.banco) continue;
      const d = dias(i.fecha, g.fecha);
      if (d <= 2 && d < distancia) {
        mejor = i;
        distancia = d;
      }
    }
    if (!mejor) continue;
    usados.add(mejor.id);
    g.tipo = mejor.tipo = "traspaso";
    g.categoria = mejor.categoria = "";
    g.origen = mejor.origen = "pareja";
  }
  const pagos = acuses.filter((r) => /^\d+(\.\d+)?$/.test(r.amount) && /^\d{4}-\d{2}-\d{2}/.test(r.paidOn)).map((r) => ({ monto: units(r.amount), fecha: r.paidOn.slice(0, 10) }));
  const egreso = (m) => libre(m) && m.origen !== "pareja" && (m.tipo === "gasto" || m.tipo === "traspaso" && m.clase === "pagoTarjeta" && m.medio === "cuenta");
  const marcados = /* @__PURE__ */ new Set();
  for (const p of pagos) {
    let mejor = null;
    let rango = Infinity;
    for (const m of out) {
      if (!egreso(m) || marcados.has(m.id) || m.monto !== p.monto) continue;
      const d = dias(p.fecha, m.fecha);
      if (d > 3) continue;
      const r = (m.medio === "cuenta" ? 0 : 10) + d;
      if (r < rango) {
        mejor = m;
        rango = r;
      }
    }
    if (!mejor) continue;
    marcados.add(mejor.id);
    mejor.tipo = "impuestos";
    mejor.categoria = "";
  }
  return out;
}
function movimientosDe(avisos, reglas, acuses) {
  const movs = avisos.map((a) => aplicar(leerAviso(a), a, reglas));
  return emparejarTraspasos(movs, acuses).sort(compararMovimientos);
}
function resumenMovimientos(movs, mes) {
  let ingresos = 0n;
  let gastos = 0n;
  let revisar = 0;
  let ignorados = 0;
  const cats = /* @__PURE__ */ new Map();
  const bancos = /* @__PURE__ */ new Map();
  for (const m of movs) {
    if (m.fecha.slice(0, 7) !== mes) continue;
    if (m.tipo === "revisar") revisar++;
    else if (m.tipo === "ignorado") ignorados++;
    else if ((m.tipo === "gasto" || m.tipo === "ingreso") && m.monto !== null) {
      const b = bancos.get(m.banco) ?? { banco: m.banco, gastos: 0n, ingresos: 0n };
      if (m.tipo === "ingreso") {
        ingresos += m.monto;
        b.ingresos += m.monto;
      } else {
        gastos += m.monto;
        b.gastos += m.monto;
        const cat = m.categoria || "Otros";
        cats.set(cat, (cats.get(cat) ?? 0n) + m.monto);
      }
      bancos.set(m.banco, b);
    }
  }
  const desc = (a, b) => a < b ? 1 : a > b ? -1 : 0;
  return {
    ingresos,
    gastos,
    porCategoria: [...cats].map(([categoria, monto]) => ({ categoria, monto })).sort((a, b) => desc(a.monto, b.monto)),
    porBanco: [...bancos.values()].sort((a, b) => desc(a.gastos, b.gastos)),
    revisar,
    ignorados
  };
}
function ultimoAvisoPorBanco(avisos) {
  const out = /* @__PURE__ */ new Map();
  for (const a of avisos) {
    if (esManual(a)) continue;
    const b = bancoDe(a.fuente);
    const previo = out.get(b);
    if (!previo || a.fecha > previo) out.set(b, a.fecha);
  }
  return out;
}

// src/tarjetas.ts
var MS_DIA = 864e5;
var pad = (n) => String(n).padStart(2, "0");
var fechaDe = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
var diasDelMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
var parte = (f) => ({ y: +f.slice(0, 4), m: +f.slice(5, 7), d: +f.slice(8, 10) });
var utc = (f) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
function sumaDias(f, n) {
  return new Date(utc(f) + n * MS_DIA).toISOString().slice(0, 10);
}
function mesMas(y, m, n) {
  const i = y * 12 + (m - 1) + n;
  return { y: Math.floor(i / 12), m: i % 12 + 1 };
}
var diaDelMes = (y, m, dia) => fechaDe(y, m, Math.min(dia, diasDelMes(y, m)));
function datosCorte(t) {
  if (t.corte === void 0 || t.limite === void 0)
    throw new Error("La tarjeta necesita d\xEDa de corte y d\xEDa l\xEDmite de pago.");
  return { corte: t.corte, limite: t.limite };
}
function periodoQueTermina(t, hasta) {
  const { corte, limite } = datosCorte(t);
  const { y, m } = parte(hasta);
  const ant = mesMas(y, m, -1);
  const sig = mesMas(y, m, 1);
  const mismoMes = diaDelMes(y, m, limite);
  return {
    desde: sumaDias(diaDelMes(ant.y, ant.m, corte), 1),
    hasta,
    fechaLimite: mismoMes > hasta ? mismoMes : diaDelMes(sig.y, sig.m, limite)
  };
}
function mensualidades(m) {
  const total = units(m.monto);
  const cada = m.mensualidad !== void 0 ? units(m.mensualidad) : total / BigInt(m.meses) / 10000n * 10000n;
  const y = +m.primerMes.slice(0, 4);
  const mes = +m.primerMes.slice(5, 7);
  return Array.from({ length: m.meses }, (_, k) => {
    const { y: yk, m: mk } = mesMas(y, mes, k);
    return {
      mes: `${yk}-${pad(mk)}`,
      monto: k === m.meses - 1 && !m.intereses ? total - cada * BigInt(m.meses - 1) : cada
    };
  });
}
function costoMsi(m) {
  const precio = units(m.monto);
  if (!m.intereses || m.mensualidad === void 0) return { total: precio, intereses: 0n };
  const total = units(m.mensualidad) * BigInt(m.meses);
  return { total, intereses: total - precio };
}
function periodoTarjeta(t, hoy) {
  const { corte } = datosCorte(t);
  const { y, m } = parte(hoy);
  let hasta = diaDelMes(y, m, corte);
  if (hasta > hoy) {
    const ant = mesMas(y, m, -1);
    hasta = diaDelMes(ant.y, ant.m, corte);
  }
  return periodoQueTermina(t, hasta);
}
function periodoPorPagar(t, hoy) {
  const p = periodoPorPagarSinPrimerCorte(t, hoy);
  const primero = fechaPrimerCorte(t);
  return primero !== null && p.hasta < primero ? periodoQueTermina(t, primero) : p;
}
function periodoPorPagarSinPrimerCorte(t, hoy) {
  const { corte } = datosCorte(t);
  let actual = periodoTarjeta(t, hoy);
  if (actual.fechaLimite < hoy) {
    const { y, m } = parte(actual.hasta);
    const sig = mesMas(y, m, 1);
    return periodoQueTermina(t, diaDelMes(sig.y, sig.m, corte));
  }
  for (; ; ) {
    const { y, m } = parte(actual.hasta);
    const ant = mesMas(y, m, -1);
    const previo = periodoQueTermina(t, diaDelMes(ant.y, ant.m, corte));
    if (previo.fechaLimite < hoy) return actual;
    actual = previo;
  }
}
function fechaPrimerCorte(t) {
  if (t.primerCorte === void 0) return null;
  return diaDelMes(+t.primerCorte.slice(0, 4), +t.primerCorte.slice(5, 7), t.corte ?? 31);
}
var BANCOS = {
  nu: { insignia: "Nu", nombre: "Nu", aviso: "Nu" },
  bbva: { insignia: "BBVA", nombre: "BBVA", aviso: "BBVA" },
  mp: { insignia: "MP", nombre: "Mercado Pago", aviso: "Mercado Pago" },
  banamex: { insignia: "Banamex", nombre: "Banamex", aviso: "Banamex" },
  santander: { insignia: "Santander", nombre: "Santander" },
  banorte: { insignia: "Banorte", nombre: "Banorte" },
  hsbc: { insignia: "HSBC", nombre: "HSBC" },
  azteca: { insignia: "Azteca", nombre: "Banco Azteca" },
  bienestar: { insignia: "Bienestar", nombre: "Banco del Bienestar" },
  spin: { insignia: "Spin", nombre: "Spin by OXXO" },
  hey: { insignia: "Hey", nombre: "Hey Banco" },
  stori: { insignia: "Stori", nombre: "Stori" },
  klar: { insignia: "Klar", nombre: "Klar" },
  didi: { insignia: "DiDi", nombre: "DiDi" },
  inbursa: { insignia: "Inbursa", nombre: "Inbursa" },
  scotiabank: { insignia: "Scotia", nombre: "Scotiabank" }
};
function bancoDe2(institucion) {
  const i = ` ${normalizarTexto(institucion).replace(/[^a-z0-9]+/g, " ")} `.replace(/(?<= [a-z]) (?=[a-z] )/g, "");
  const junto = i.replace(/ /g, "");
  const palabra = (...ps) => ps.some((p) => i.includes(` ${p} `));
  if (palabra("nu") || junto.includes("nubank")) return "nu";
  if (junto.includes("bbva") || palabra("bancomer")) return "bbva";
  if (junto.includes("mercadopago") || palabra("mp")) return "mp";
  if (junto.includes("banamex") || palabra("banco nacional de mexico")) return "banamex";
  if (junto.includes("santander")) return "santander";
  if (junto.includes("banorte")) return "banorte";
  if (junto.includes("hsbc")) return "hsbc";
  if (palabra("azteca") || junto.includes("bancoazteca")) return "azteca";
  if (palabra("bienestar") || junto.includes("bancodelbienestar")) return "bienestar";
  if (palabra("spin") || junto.includes("spinbyoxxo")) return "spin";
  if (palabra("hey") || junto.includes("heybanco")) return "hey";
  if (palabra("stori")) return "stori";
  if (palabra("klar")) return "klar";
  if (palabra("didi")) return "didi";
  if (junto.includes("inbursa")) return "inbursa";
  if (junto.includes("scotiabank") || palabra("scotia")) return "scotiabank";
  return null;
}
function bancoTarjeta(t) {
  const clave = bancoDe2(t.institucion);
  return (clave && BANCOS[clave].aviso) ?? null;
}
function esDeLaTarjeta(m, t, unicaDelBanco) {
  if (m.debito) return false;
  if (m.cuentaId) return m.cuentaId === t.id;
  const banco = bancoTarjeta(t);
  if (banco === null || m.banco !== banco) return false;
  return m.terminacion ? m.terminacion === t.terminacion : unicaDelBanco;
}
function aPagarEstimado(t, movs, hoy, unicaDelBanco, cuentas = [t], periodoDado) {
  const periodo = periodoDado ?? periodoPorPagar(t, hoy);
  const msi = t.msi ?? [];
  const ligados = new Set(msi.flatMap((c) => c.movimientoId ? [c.movimientoId] : []));
  const mesCorte = periodo.hasta.slice(0, 7);
  const capturado = t.pagosCapturados?.find((p) => p.corte === mesCorte) ?? null;
  const despuesDelCorte = capturado !== null && capturado.fecha > periodo.hasta;
  const llevas = capturado && !despuesDelCorte ? { mes: capturado.fecha.slice(0, 7), fecha: capturado.fecha, monto: capturado.monto, capturado: capturado.capturado } : null;
  const delPeriodo = [];
  for (const m of movs) {
    if (m.monto === null || m.tipo !== "gasto" || m.medio !== "tarjeta") continue;
    if (m.fecha < periodo.desde || m.fecha > periodo.hasta) continue;
    if (!esDeLaTarjeta(m, t, unicaDelBanco) || ligados.has(m.id)) continue;
    delPeriodo.push({ id: m.id, monto: m.monto, fecha: m.fecha, instante: m.instante, ...m.manual ? { manual: true } : {} });
  }
  let pagado = 0n;
  for (const p of pagosDeTarjeta(movs, cuentas).values()) {
    if (p.tarjeta?.id !== t.id || p.fechaTarjeta <= periodo.hasta || p.fechaTarjeta > hoy) continue;
    pagado += p.monto;
  }
  const conAvisos = (sumados2) => {
    let meses2 = 0n;
    const sinLigar2 = [];
    const usados = /* @__PURE__ */ new Set();
    for (const c of msi) {
      if (!c.movimientoId && c.fecha >= periodo.desde && c.fecha <= periodo.hasta) {
        const total = units(c.monto);
        const aviso = sumados2.find((a) => {
          const dif = a.monto > total ? a.monto - total : total - a.monto;
          return !usados.has(a.id) && dif * 100n <= total;
        });
        if (aviso) {
          usados.add(aviso.id);
          sinLigar2.push(c);
          continue;
        }
      }
      for (const k of mensualidades(c)) if (k.mes === mesCorte) meses2 += k.monto;
    }
    const compras2 = sumados2.reduce((s, a) => s + a.monto, 0n);
    return { compras: compras2, meses: meses2, sinLigar: sinLigar2, avisos: sumados2.length, manuales: sumados2.filter((a) => a.manual).length };
  };
  const sinNegativo = (v) => v > 0n ? v : 0n;
  if (capturado && despuesDelCorte) {
    const anotado = units(capturado.monto);
    const todo = conAvisos(delPeriodo);
    const resto = anotado - todo.compras - todo.meses;
    return {
      monto: sinNegativo(anotado - pagado),
      periodo,
      avisos: 0,
      pagado,
      meses: 0n,
      sinLigar: [],
      capturado,
      sinAviso: todo.avisos > 0 && resto > 0n ? resto : null,
      manuales: 0
    };
  }
  const sumados = llevas ? delPeriodo.filter((a) => avisoDespuesDelSaldo(a, llevas)) : delPeriodo;
  const { compras, meses, sinLigar, avisos, manuales } = conAvisos(sumados);
  const inicio = capturado ? units(capturado.monto) : 0n;
  return {
    monto: sinNegativo(inicio + compras + meses - pagado),
    periodo,
    avisos,
    pagado,
    meses,
    sinLigar,
    capturado,
    sinAviso: null,
    manuales
  };
}
var diasEntre = (a, b) => Math.abs(utc(a) - utc(b)) / MS_DIA;
function tarjetaDelPago(m, cuentas) {
  let tarjetas = cuentas.filter((c) => c.tipo === "tarjeta" && bancoTarjeta(c) === m.banco);
  if (tarjetas.length > 1) tarjetas = m.terminacion ? tarjetas.filter((t) => t.terminacion === m.terminacion) : [];
  return tarjetas.length === 1 ? tarjetas[0] : null;
}
function cuentaDelBanco(banco, cuentas) {
  const propias = cuentas.filter((c) => c.tipo === "cuenta" && bancoTarjeta(c) === banco);
  return propias.length === 1 ? propias[0] : null;
}
var esPagoDeTarjeta = (m) => m.tipo === "traspaso" && m.clase === "pagoTarjeta" && m.monto !== null && m.origen !== "pareja" && !m.prestamo;
function pagosDeTarjeta(movs, cuentas) {
  const pagos = movs.filter(esPagoDeTarjeta);
  const ladoCuenta = pagos.filter((m) => m.medio === "cuenta");
  const ladoTarjeta = pagos.filter((m) => m.medio === "tarjeta");
  const parejas = [];
  for (const c of ladoCuenta)
    for (const t of ladoTarjeta) {
      const d = diasEntre(c.fecha, t.fecha);
      if (c.monto === t.monto && d <= 2) parejas.push({ d, c, t });
    }
  const porId = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  parejas.sort((a, b) => a.d - b.d || porId(a.c.id, b.c.id) || porId(a.t.id, b.t.id));
  const conPareja = /* @__PURE__ */ new Map();
  const usados = /* @__PURE__ */ new Set();
  for (const { c, t } of parejas) {
    if (conPareja.has(c.id) || usados.has(t.id)) continue;
    conPareja.set(c.id, t);
    usados.add(t.id);
  }
  const out = /* @__PURE__ */ new Map();
  for (const m of pagos) {
    const monto = m.monto;
    if (m.medio === "cuenta") {
      const t = conPareja.get(m.id);
      out.set(m.id, {
        cuenta: cuentaDelBanco(m.banco, cuentas),
        tarjeta: tarjetaDelPago(t ?? m, cuentas),
        monto,
        fecha: m.fecha,
        fechaTarjeta: t?.fecha ?? m.fecha,
        ladoCuenta: m,
        ladoTarjeta: t ?? null
      });
    } else if (m.medio === "tarjeta" && !usados.has(m.id)) {
      out.set(m.id, {
        cuenta: cuentaDelBanco(m.banco, cuentas),
        tarjeta: tarjetaDelPago(m, cuentas),
        monto,
        fecha: m.fecha,
        fechaTarjeta: m.fecha,
        ladoCuenta: null,
        ladoTarjeta: m
      });
    }
  }
  return out;
}
function proximosPagos(cuentas, movs, hoy) {
  const tarjetas = conCorte(cuentas);
  return tarjetas.map((tarjeta) => pagoDeTarjeta(tarjeta, tarjetas, cuentas, movs, hoy, hoy)).sort((a, b) => a.fechaLimite.localeCompare(b.fechaLimite));
}
var conCorte = (cuentas) => cuentas.filter((c) => c.tipo === "tarjeta" && c.corte !== void 0 && c.limite !== void 0);
function pagoDeTarjeta(tarjeta, tarjetas, cuentas, movs, desde, hoy, periodoDado) {
  const banco = bancoTarjeta(tarjeta);
  const unica = banco !== null && tarjetas.filter((o) => bancoTarjeta(o) === banco).length === 1;
  const { monto, periodo, avisos, pagado, capturado, sinAviso, manuales, meses } = aPagarEstimado(
    tarjeta,
    movs,
    desde,
    unica,
    cuentas,
    periodoDado
  );
  const exacto = capturado !== null && capturado.fecha > periodo.hasta && pagado === 0n;
  const sinLector = banco === null || !bancoConComprasTarjeta(banco);
  const anotado = manuales > 0 || meses > 0n;
  return {
    tarjeta,
    monto,
    avisos,
    estado: exacto ? "capturado" : "estimado",
    capturado,
    sinAviso,
    sinDatos: capturado === null && sinLector && !anotado,
    soloManual: capturado === null && sinLector && anotado,
    fechaCorte: periodo.hasta,
    fechaLimite: periodo.fechaLimite,
    dias: Math.round((utc(periodo.fechaLimite) - utc(hoy)) / MS_DIA)
  };
}

// src/finanzas.ts
var tipos = ["cuenta", "apartado", "tarjeta"];
var terminacionValida = /^\d{4}$/;
var diaValido = (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 31;
var mesValido = /^\d{4}-(0[1-9]|1[0-2])$/;
var saldoMonto = /^\d{1,15}(\.\d{1,2})?$/;
var rendimientoValido = (r) => typeof r === "number" && r > 0 && r <= 100 && Math.abs(Math.round(r * 100) - r * 100) < 1e-6;
var MAX_MSI = 60;
var MAX_MESES = 60;
var MENSUALIDAD_OBLIGATORIA = "Con intereses, anota la mensualidad que te da el banco.";
var MAX_PAGOS_CAPTURADOS = 24;
function saldoError(monto) {
  return saldoMonto.test(monto) ? null : "El saldo debe ser un n\xFAmero sin signo con hasta 2 decimales.";
}
var topeValido = (t) => typeof t === "string" && saldoError(t) === null && units(t) > 0n;
function msiError(m) {
  const concepto = m.concepto.trim();
  if (concepto.length < 1 || concepto.length > 60) return "El concepto debe tener de 1 a 60 caracteres.";
  if (saldoError(m.monto) !== null) return "El monto debe ser un n\xFAmero sin signo con hasta 2 decimales.";
  if (!Number.isInteger(m.meses) || m.meses < 2 || m.meses > MAX_MESES) return "Los meses deben ser de 2 a 60.";
  if (!readDate(m.fecha)) return "La fecha de compra no es v\xE1lida.";
  if (!mesValido.test(m.primerMes)) return "El primer mes no es v\xE1lido.";
  if (m.intereses === true) {
    if (m.mensualidad === void 0) return MENSUALIDAD_OBLIGATORIA;
    if (saldoError(m.mensualidad) !== null) return "La mensualidad debe ser un n\xFAmero sin signo con hasta 2 decimales.";
    if (units(m.mensualidad) * BigInt(m.meses) < units(m.monto) || units(m.mensualidad) <= 0n)
      return "Con intereses, las mensualidades deben sumar al menos el precio.";
  } else if (m.mensualidad !== void 0) {
    if (saldoError(m.mensualidad) !== null) return "La mensualidad debe ser un n\xFAmero sin signo con hasta 2 decimales.";
    const cada = units(m.mensualidad);
    if (cada <= 0n || cada * BigInt(m.meses - 1) >= units(m.monto)) return "La mensualidad no cuadra con el monto y los meses.";
  }
  return null;
}
function repartoError(r, cuentas) {
  const vistas = /* @__PURE__ */ new Set();
  let suma = 0;
  for (const x of r) {
    if (!cuentas.some((c) => c.id === x.cuentaId)) return "El reparto usa una cuenta que no existe.";
    if (vistas.has(x.cuentaId)) return "Una cuenta aparece m\xE1s de una vez en el reparto.";
    vistas.add(x.cuentaId);
    if (!Number.isInteger(x.porcentaje) || x.porcentaje < 0 || x.porcentaje > 100)
      return "Cada porcentaje debe ser un entero de 0 a 100.";
    suma += x.porcentaje;
  }
  return suma === 100 ? null : "Los porcentajes deben sumar 100.";
}
function readReparto(value, cuentas) {
  if (!Array.isArray(value)) return void 0;
  const r = [];
  for (const x of value) {
    if (!x || typeof x !== "object") return void 0;
    const o = x;
    if (typeof o.cuentaId !== "string" || typeof o.porcentaje !== "number") return void 0;
    r.push({ cuentaId: o.cuentaId, porcentaje: o.porcentaje });
  }
  return repartoError(r, cuentas) === null ? r : void 0;
}
function readSaldos(value) {
  if (!Array.isArray(value)) return [];
  const porMes = /* @__PURE__ */ new Map();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    if (typeof r.mes !== "string" || !mesValido.test(r.mes)) continue;
    if (typeof r.monto !== "string" || saldoError(r.monto) !== null) continue;
    const fecha = readDate(r.fecha);
    if (!fecha) continue;
    const s = { mes: r.mes, fecha, monto: r.monto };
    if (typeof r.capturado === "string" && enMexico(r.capturado)?.fecha === fecha) s.capturado = r.capturado;
    const previo = porMes.get(r.mes);
    if (!previo || fecha > previo.fecha) porMes.set(r.mes, s);
  }
  return [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}
function readMsi(value) {
  if (!Array.isArray(value)) return [];
  const msi = [];
  for (const raw of value) {
    if (msi.length >= MAX_MSI) break;
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    if (typeof r.id !== "string" || !r.id || msi.some((m2) => m2.id === r.id)) continue;
    if (typeof r.concepto !== "string" || typeof r.monto !== "string" || typeof r.meses !== "number") continue;
    if (typeof r.fecha !== "string" || typeof r.primerMes !== "string") continue;
    const m = {
      id: r.id,
      concepto: r.concepto,
      monto: r.monto,
      meses: r.meses,
      fecha: r.fecha,
      primerMes: r.primerMes
    };
    if (msiError(m) !== null) continue;
    if (typeof r.movimientoId === "string" && r.movimientoId) m.movimientoId = r.movimientoId;
    const mensualidad = typeof r.mensualidad === "string" ? r.mensualidad : void 0;
    if (r.intereses === true && msiError({ ...m, intereses: true, mensualidad }) === null) {
      m.mensualidad = mensualidad;
      m.intereses = true;
    } else if (r.intereses !== true && mensualidad !== void 0 && msiError({ ...m, mensualidad }) === null)
      m.mensualidad = mensualidad;
    msi.push(m);
  }
  return msi;
}
var recortarPagos = (pagos) => [...pagos].sort((a, b) => a.corte.localeCompare(b.corte)).slice(-MAX_PAGOS_CAPTURADOS);
function readPagosCapturados(value) {
  if (!Array.isArray(value)) return [];
  const porCorte = /* @__PURE__ */ new Map();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    if (typeof r.corte !== "string" || !mesValido.test(r.corte)) continue;
    if (typeof r.monto !== "string" || saldoError(r.monto) !== null) continue;
    const fecha = readDate(r.fecha);
    if (!fecha) continue;
    const p = { corte: r.corte, fecha, monto: r.monto };
    if (typeof r.capturado === "string" && enMexico(r.capturado)?.fecha === fecha) p.capturado = r.capturado;
    porCorte.set(r.corte, p);
  }
  return recortarPagos([...porCorte.values()]);
}
function readFinanzas(value) {
  const v = value && typeof value === "object" ? value : {};
  if (!Array.isArray(v.cuentas)) return { cuentas: [] };
  const cuentas = [];
  const madres = /* @__PURE__ */ new Map();
  for (const raw of v.cuentas) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    if (typeof r.id !== "string" || !r.id || cuentas.some((c2) => c2.id === r.id)) continue;
    if (typeof r.nombre !== "string" || typeof r.tipo !== "string" || !tipos.includes(r.tipo)) continue;
    const corto = (t) => t.trim().slice(0, 60).trim();
    const c = {
      id: r.id,
      nombre: corto(r.nombre),
      institucion: typeof r.institucion === "string" ? corto(r.institucion) : "",
      tipo: r.tipo,
      saldos: readSaldos(r.saldos)
    };
    if (c.nombre.length < 1) continue;
    if (r.impuestos === true) c.impuestos = true;
    if (c.tipo === "tarjeta") {
      if (typeof r.terminacion === "string" && terminacionValida.test(r.terminacion)) c.terminacion = r.terminacion;
      if (diaValido(r.corte)) c.corte = r.corte;
      if (diaValido(r.limite)) c.limite = r.limite;
      if (typeof r.primerCorte === "string" && mesValido.test(r.primerCorte)) c.primerCorte = r.primerCorte;
      const msi = readMsi(r.msi);
      if (msi.length) c.msi = msi;
      const pagos = readPagosCapturados(r.pagosCapturados);
      if (pagos.length) c.pagosCapturados = pagos;
    } else if (rendimientoValido(r.rendimiento)) {
      c.rendimiento = r.rendimiento;
      if (topeValido(r.tope)) c.tope = r.tope;
    }
    if (r.operacion === true && !cuentas.some((o) => o.operacion)) c.operacion = true;
    madres.set(c.id, r.madre);
    cuentas.push(c);
  }
  for (const c of cuentas) {
    const madre = madres.get(c.id);
    if (c.tipo === "apartado" && cuentas.some((o) => o.id === madre && o.tipo === "cuenta"))
      c.madre = madre;
  }
  const reparto2 = readReparto(v.reparto, cuentas);
  return reparto2 ? { cuentas, reparto: reparto2 } : { cuentas };
}
function ultimoSaldo(c, mes) {
  let ultimo = null;
  for (const s of c.saldos) if (s.mes <= mes && (!ultimo || s.mes > ultimo.mes)) ultimo = s;
  return ultimo;
}
function fechaBase(s) {
  const y = +s.mes.slice(0, 4);
  const m = +s.mes.slice(5, 7);
  const ultimo = `${s.mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  return s.fecha < ultimo ? s.fecha : ultimo;
}
function avisoDespuesDelSaldo(aviso, s) {
  const base = fechaBase(s);
  if (s.capturado && typeof aviso.instante === "number" && base === s.fecha) {
    const capturado = Date.parse(s.capturado);
    if (Number.isFinite(capturado)) return aviso.instante > capturado;
  }
  return aviso.fecha > base;
}
function esCajitaNu(c, cuentas) {
  if (c.tipo !== "apartado") return false;
  if (bancoTarjeta(c) === "Nu") return true;
  const madre = cuentas.find((o) => o.id === c.madre && o.tipo === "cuenta");
  return !!madre && bancoTarjeta(madre) === "Nu";
}
function madreDe(c, cuentas) {
  const madre = c.madre ? cuentas.find((o) => o.id === c.madre && o.tipo === "cuenta") : void 0;
  if (madre) return madre;
  if (!esCajitaNu(c, cuentas)) return null;
  const nu = cuentas.filter((o) => o.tipo === "cuenta" && bancoTarjeta(o) === "Nu");
  return nu.length === 1 ? nu[0] : null;
}

// src/settings.ts
var tiposIngreso = ["Intereses", "Sueldos y salarios"];
var defaultPlatforms = {
  venta: ["Janua", "Tornofit", "Instalaci\xF3n general", "Desarrollo de software"],
  compra: ["Mercado Libre", "Amazon", "Syscom", "Otra"]
};
function normalizeRFC(rfc) {
  return rfc.trim().toUpperCase();
}
function rfcError(rfc) {
  return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(normalizeRFC(rfc)) ? null : "El RFC debe tener 12 o 13 caracteres con el formato del SAT.";
}
function namesError(list, messages) {
  const seen = /* @__PURE__ */ new Set();
  for (const raw of list) {
    const name = raw.trim();
    if (name.length < 1 || name.length > 60) return messages.length;
    const key = name.toLowerCase();
    if (seen.has(key)) return messages.repeated;
    seen.add(key);
  }
  return null;
}
function platformError(list) {
  if (list.length === 0) return "Debe haber al menos una plataforma.";
  return namesError(list, { length: "Cada plataforma debe tener de 1 a 60 caracteres.", repeated: "Hay plataformas repetidas." });
}
var esSinLinea = (name) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").toLowerCase() === "sinlinea";
function lineasError(list) {
  if (list.some(esSinLinea))
    return "\xABSin l\xEDnea\xBB es el nombre de las facturas sin l\xEDnea; elige otro nombre.";
  return namesError(list, { length: "Cada l\xEDnea debe tener de 1 a 60 caracteres.", repeated: "Hay l\xEDneas repetidas." });
}
function readLineas(value) {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return [];
  const list = value.filter((v) => !esSinLinea(v));
  return lineasError(list) === null ? list.map((v) => v.trim()) : [];
}
function readDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const d = /* @__PURE__ */ new Date(value + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : "";
}
function ingresoError(i) {
  if (!/^\d{4}$/.test(i.anio)) return "El a\xF1o debe tener 4 d\xEDgitos.";
  if (!tiposIngreso.includes(i.tipo)) return "Elige el tipo de ingreso.";
  if (!i.emisor.trim() || i.emisor.trim().length > 120)
    return "Escribe qui\xE9n emite la constancia (hasta 120 caracteres).";
  if (i.rfc && rfcError(i.rfc)) return rfcError(i.rfc);
  if (!taxAmount.test(i.monto)) return "El monto debe ser un n\xFAmero positivo con hasta 6 decimales.";
  if (i.isrRetenido && !taxAmount.test(i.isrRetenido))
    return "El ISR retenido debe ser un n\xFAmero positivo con hasta 6 decimales, o quedar vac\xEDo.";
  return null;
}
function readIngresos(value) {
  if (!Array.isArray(value)) return [];
  const list = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    const keys = ["id", "anio", "tipo", "emisor", "rfc", "monto", "isrRetenido"];
    if (!keys.every((k) => typeof r[k] === "string") || !r.id) continue;
    const i = {
      id: r.id,
      anio: r.anio,
      tipo: r.tipo,
      emisor: r.emisor.trim(),
      rfc: normalizeRFC(r.rfc),
      monto: r.monto,
      isrRetenido: r.isrRetenido
    };
    if (ingresoError(i) === null) list.push(i);
  }
  return list;
}
function readList(value, fallback) {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return [...fallback];
  const list = value;
  return platformError(list) === null ? list.map((v) => v.trim()) : [...fallback];
}
function readToken(value) {
  const t = value && typeof value === "object" ? value : null;
  return t && typeof t.hash === "string" && typeof t.creado === "string" ? { hash: t.hash, creado: t.creado } : null;
}
function readSettings(prefs) {
  const p = prefs && typeof prefs === "object" ? prefs : {};
  const pl = p.plataformas && typeof p.plataformas === "object" ? p.plataformas : {};
  const tok = p.apiToken && typeof p.apiToken === "object" ? p.apiToken : null;
  const saldo = p.saldoInicial && typeof p.saldoInicial === "object" ? p.saldoInicial : null;
  return {
    rfc: typeof p.rfc === "string" ? normalizeRFC(p.rfc) : "",
    regimen: p.regimen === "626" ? "626" : "",
    plataformas: {
      venta: readList(pl.venta, defaultPlatforms.venta),
      compra: readList(pl.compra, defaultPlatforms.compra)
    },
    apiToken: tok && typeof tok.hash === "string" && typeof tok.creado === "string" ? { hash: tok.hash, creado: tok.creado } : null,
    saldoInicial: saldo && typeof saldo.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(saldo.mes) && typeof saldo.monto === "string" && taxAmount.test(saldo.monto) ? { mes: saldo.mes, monto: saldo.monto } : null,
    fechaAlta: readDate(p.fechaAlta),
    ingresosAdicionales: readIngresos(p.ingresosAdicionales),
    lineas: readLineas(p.lineas),
    finanzas: readFinanzas(p.finanzas),
    notifToken: readToken(p.notifToken),
    mcpToken: readToken(p.mcpToken),
    reglas: readReglas(p.movimientos && typeof p.movimientos === "object" ? p.movimientos.reglas : void 0)
  };
}

// src/prestamos.ts
var MAX_PRESTAMOS = 100;

// src/prestamosGuardado.ts
var LIMITE_PRESTAMOS = `Ya tienes ${MAX_PRESTAMOS} pr\xE9stamos; borra alguno para agregar otro.`;

// server/appwrite.ts
var PAGINA = 100;
var BASE_DATOS = "miconta";
var DURACION_JWT = 900;
var headers = (env, json2 = false) => ({
  "X-Appwrite-Project": env.project,
  "X-Appwrite-Key": env.key,
  ...json2 ? { "Content-Type": "application/json" } : {}
});
var headersJwt = (env, jwt, json2 = false) => ({
  "X-Appwrite-Project": env.project,
  "X-Appwrite-JWT": jwt,
  ...json2 ? { "Content-Type": "application/json" } : {}
});
var consulta = (method, attribute, values) => JSON.stringify({ method, ...attribute ? { attribute } : {}, ...values ? { values } : {} });
var SinTabla = class extends Error {
};
async function leerJson(res, recurso) {
  if (!res.ok) throw new Error(`No se pudo leer ${recurso} de Appwrite (HTTP ${res.status}).`);
  try {
    return await res.json();
  } catch {
    throw new Error(`Appwrite devolvi\xF3 una respuesta ilegible al leer ${recurso}.`);
  }
}
async function crearJwt(env, fetchImpl = fetch) {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/jwts`, {
    method: "POST",
    headers: headers(env, true),
    body: JSON.stringify({ duration: DURACION_JWT })
  });
  const cuerpo = await leerJson(res, "el acceso del usuario");
  if (!cuerpo || typeof cuerpo.jwt !== "string" || !cuerpo.jwt)
    throw new Error("Appwrite no devolvi\xF3 el acceso del usuario.");
  return cuerpo.jwt;
}
async function filas(env, jwt, tabla, filtros, orden, fetchImpl) {
  const todas = [];
  let cursor = "";
  for (; ; ) {
    const queries = [...filtros, orden, consulta("limit", void 0, [PAGINA])];
    if (cursor) queries.push(consulta("cursorAfter", void 0, [cursor]));
    const params = new URLSearchParams();
    for (const q of queries) params.append("queries[]", q);
    params.set("total", "false");
    const url = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/${tabla}/rows?${params}`;
    const res = await fetchImpl(url, { headers: headersJwt(env, jwt) });
    if (res.status === 404) throw new SinTabla(`No se pudo leer la tabla ${tabla} de Appwrite (HTTP 404).`);
    const cuerpo = await leerJson(res, `la tabla ${tabla}`);
    const rows = Array.isArray(cuerpo.rows) ? cuerpo.rows : [];
    todas.push(...rows);
    if (rows.length < PAGINA) return todas;
    cursor = rows[rows.length - 1].$id;
  }
}
var entrada = (row) => ({
  id: row.$id,
  issued: row.issued,
  direction: row.direction,
  payment: row.payment,
  details: cleanDetails(JSON.parse(row.payload))
});
var acuse = (row) => ({
  id: row.$id,
  fileId: row.fileId,
  filename: row.filename,
  month: row.month,
  amount: row.amount,
  vat: row.vat || "",
  favor: row.favor || "",
  isr: row.isr || "",
  paid: row.paid === true,
  captureLine: row.captureLine || "",
  dueDate: row.dueDate || "",
  paidOn: row.paidOn || "",
  folio: row.folio || ""
});
async function leerPrefs(env, fetchImpl = fetch) {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, { headers: headers(env) });
  const prefs = await leerJson(res, "las preferencias del usuario");
  return prefs && typeof prefs === "object" && !Array.isArray(prefs) ? prefs : {};
}
async function cargarDatos(env, desde, hasta, hoy, fetchImpl = fetch) {
  const [prefs, jwt] = await Promise.all([leerPrefs(env, fetchImpl), crearJwt(env, fetchImpl)]);
  const [facturas, acuses, avisos] = await Promise.all([
    filas(env, jwt, "facturas", [consulta("between", "month", ["0000-01", "9999-12"])], consulta("orderAsc", "$id"), fetchImpl),
    filas(env, jwt, "acuses", [consulta("between", "month", ["0000-01", "9999-12"])], consulta("orderDesc", "$createdAt"), fetchImpl),
    avisosConJwt(env, jwt, desde, hasta, fetchImpl)
  ]);
  return {
    settings: readSettings(prefs),
    facturas: facturas.map(entrada),
    acuses: acuses.map(acuse),
    avisos,
    ventana: { desde, hasta },
    hoy
  };
}
async function avisosConJwt(env, jwt, desde, hasta, fetchImpl) {
  const rows = await filas(env, jwt, "movimientos", [consulta("between", "month", [desde, hasta])], consulta("orderAsc", "$id"), fetchImpl);
  return rows.filter((r) => filaDelDueno(r, env.userId)).map(avisoDeFila).filter((a) => a !== null);
}
async function guardarPrefs(env, cambio, fetchImpl = fetch) {
  const actuales = await leerPrefs(env, fetchImpl);
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, {
    method: "PATCH",
    headers: headers(env, true),
    body: JSON.stringify({ prefs: cambio(actuales) })
  });
  if (!res.ok) throw new Error(`No se pudieron guardar las preferencias del usuario en Appwrite (HTTP ${res.status}).`);
}

// src/cajitas.ts
function cajitasNu(f) {
  return f.cuentas.filter((c) => esCajitaNu(c, f.cuentas));
}
function saldosNu(f, hoy) {
  const mes = hoy.slice(0, 7);
  const cuentas = /* @__PURE__ */ new Set();
  for (const c of cajitasNu(f)) {
    cuentas.add(c);
    const madre = madreDe(c, f.cuentas);
    if (madre) cuentas.add(madre);
  }
  const saldos = [];
  for (const c of cuentas) {
    const s = ultimoSaldo(c, mes);
    if (!s) return null;
    saldos.push(s);
  }
  return saldos;
}
function pendientesCajita(movs, f, hoy) {
  if (cajitasNu(f).length === 0) return [];
  const saldos = saldosNu(f, hoy);
  const posterior = (m) => saldos === null || saldos.some((s) => avisoDespuesDelSaldo(m, s));
  return movs.filter((m) => m.clase === "cajita" && m.tipo === "cajita" && !cajitaRespondida(m) && posterior(m)).sort((a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.id < b.id ? 1 : -1);
}

// src/rendimiento.ts
var MS_DIA2 = 864e5;
var utc2 = (f) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
var dias2 = (desde, hasta) => Math.max(0, Math.round((utc2(hasta) - utc2(desde)) / MS_DIA2));
function factor(r, dias3) {
  return (1 + r / 36500) ** dias3;
}
var conFactor = (monto, f) => monto * BigInt(Math.round(f * 1e9)) / 1000000000n;
function capitaliza(monto, r, n, tope) {
  if (n <= 0) return monto;
  if (tope === void 0) return conFactor(monto, factor(r, n));
  let dia = 0;
  if (monto < tope) {
    while (dia < n && conFactor(monto, factor(r, dia + 1)) < tope) dia++;
    if (dia === n) return conFactor(monto, factor(r, n));
    dia++;
    monto = conFactor(monto, factor(r, dia));
  }
  const diario = conFactor(tope, factor(r, 1)) - tope;
  return monto + BigInt(n - dia) * diario;
}
function sinAjustesAnteriores(base, avisosDesde) {
  return avisosDesde !== void 0 && dias2(base, avisosDesde + "-01") > 1;
}
function estimados(f, movs, hoy, avisosDesde) {
  const mes = hoy.slice(0, 7);
  const inicioMes = `${mes}-01`;
  const eventos = /* @__PURE__ */ new Map();
  const agrega = (c, aviso, fecha, delta) => {
    if (!c) return;
    const lista = eventos.get(c.id) ?? [];
    lista.push({ fecha, instante: aviso?.instante, delta });
    eventos.set(c.id, lista);
  };
  for (const m of movs) {
    if (m.monto === null || m.fecha > hoy) continue;
    if (m.clase === "cajita" && m.tipo === "cajita" && m.cajita) {
      const cajita = f.cuentas.find((c) => c.id === m.cajita && c.tipo === "apartado");
      if (!cajita) continue;
      const signo = m.direccion === "salida" ? -1n : 1n;
      agrega(cajita, m, m.fecha, signo * m.monto);
      agrega(madreDe(cajita, f.cuentas), m, m.fecha, -signo * m.monto);
    }
  }
  const pagos = pagosDeTarjeta(movs, f.cuentas);
  const deCuenta = [];
  for (const m of movs) {
    if (!m.sentido || m.manual || m.monto === null || m.fecha > hoy) continue;
    if (m.tipo === "ignorado" || m.tipo === "revisar" || esPagoDeTarjeta(m)) continue;
    const cuenta = cuentaDelBanco(m.banco, f.cuentas);
    if (cuenta) deCuenta.push({ m, cuenta, monto: m.monto });
  }
  const parejas = [];
  for (const p of pagos.values()) {
    if (p.ladoCuenta || !p.ladoTarjeta) continue;
    const tarjeta = p.ladoTarjeta;
    for (const { m, cuenta } of deCuenta) {
      if (m.sentido !== "sale" || m.origen === "pareja" || m.prestamo) continue;
      if (m.clase !== "transferencia" && m.clase !== "pago") continue;
      const clave = bancoDe2(m.comercio);
      const alBanco = clave !== null && BANCOS[clave].aviso === tarjeta.banco;
      if (cuenta !== p.cuenta && !alBanco) continue;
      const d = Math.abs(utc2(m.fecha) - utc2(tarjeta.fecha)) / MS_DIA2;
      if (m.monto === p.monto && d <= 2) parejas.push({ d, salida: m, cuenta, tarjeta });
    }
  }
  const porId = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  parejas.sort((a, b) => a.d - b.d || porId(a.salida.id, b.salida.id) || porId(a.tarjeta.id, b.tarjeta.id));
  const salidaDelPago = /* @__PURE__ */ new Map();
  const salidasUsadas = /* @__PURE__ */ new Set();
  for (const { salida, cuenta, tarjeta } of parejas) {
    if (salidaDelPago.has(tarjeta.id) || salidasUsadas.has(salida.id)) continue;
    salidaDelPago.set(tarjeta.id, { salida, cuenta });
    salidasUsadas.add(salida.id);
  }
  for (const { m, cuenta, monto } of deCuenta)
    if (!salidasUsadas.has(m.id)) agrega(cuenta, m, m.fecha, m.sentido === "entra" ? monto : -monto);
  for (const p of pagos.values()) {
    const deSalida = p.ladoTarjeta ? salidaDelPago.get(p.ladoTarjeta.id) : void 0;
    const lado = p.ladoCuenta ?? deSalida?.salida ?? p.ladoTarjeta;
    const cuenta = deSalida?.cuenta ?? p.cuenta;
    const fecha = lado?.fecha ?? p.fecha;
    if (cuenta && fecha <= hoy) agrega(cuenta, lado, fecha, -p.monto);
  }
  for (const m of movs) {
    if (!m.manual || m.tipo !== "gasto" || m.monto === null || !m.cuentaId || m.fecha > hoy) continue;
    const cuenta = f.cuentas.find((c) => c.id === m.cuentaId && c.tipo !== "tarjeta");
    agrega(cuenta, m, m.fecha, -m.monto);
  }
  const pendientes = pendientesCajita(movs, f, hoy);
  const deNu = /* @__PURE__ */ new Set();
  for (const c of f.cuentas) {
    if (!esCajitaNu(c, f.cuentas)) continue;
    deNu.add(c.id);
    const madre = madreDe(c, f.cuentas);
    if (madre) deNu.add(madre.id);
  }
  const out = /* @__PURE__ */ new Map();
  for (const c of f.cuentas) {
    if (c.tipo === "tarjeta") continue;
    const s = ultimoSaldo(c, mes);
    if (!s) continue;
    const base = fechaBase(s);
    const r = c.rendimiento;
    const tope = c.tope === void 0 ? void 0 : units(c.tope);
    let monto = units(s.monto);
    let rendimientoMes = 0n;
    let interes = false;
    let ajustes = false;
    let enCero = false;
    const crece = (desde, hasta) => {
      if (r === void 0 || dias2(desde, hasta) === 0) return;
      interes = true;
      if (desde < inicioMes && inicioMes < hasta) {
        monto = capitaliza(monto, r, dias2(desde, inicioMes), tope);
        desde = inicioMes;
      }
      const antes = monto;
      monto = capitaliza(monto, r, dias2(desde, hasta), tope);
      if (desde >= inicioMes) rendimientoMes += monto - antes;
    };
    let cursor = base;
    const porDia = /* @__PURE__ */ new Map();
    for (const e of eventos.get(c.id) ?? []) {
      if (!avisoDespuesDelSaldo(e, s)) continue;
      const dia = e.fecha < base ? base : e.fecha;
      porDia.set(dia, (porDia.get(dia) ?? 0n) + e.delta);
    }
    for (const [fecha, delta] of [...porDia].sort((a, b) => a[0].localeCompare(b[0]))) {
      crece(cursor, fecha);
      cursor = fecha;
      monto += delta;
      ajustes = true;
      if (monto < 0n) {
        monto = 0n;
        enCero = true;
      }
    }
    crece(cursor, hoy);
    const pendiente = deNu.has(c.id) && pendientes.some((m) => avisoDespuesDelSaldo(m, s));
    const anteriores = sinAjustesAnteriores(base, avisosDesde);
    out.set(c.id, {
      monto,
      base,
      estado: enCero || pendiente ? "desactualizado" : interes || ajustes || anteriores ? "estimado" : "capturado",
      rendimientoMes,
      rendimiento30d: r === void 0 ? 0n : capitaliza(monto, r, 30, tope) - monto,
      enCero,
      sinAjustesAnteriores: anteriores
    });
  }
  return out;
}

// src/deuda.ts
function estadoMsi(m, ultimoCorte2) {
  const lista = mensualidades(m);
  const pendientes = lista.filter((k) => k.mes > ultimoCorte2);
  return {
    mensualidad: lista[0].monto,
    facturadas: lista.length - pendientes.length,
    restantes: pendientes.length,
    porFacturar: pendientes.reduce((s, k) => s + k.monto, 0n),
    interesesPorPagar: costoMsi(m).intereses * BigInt(pendientes.length) / BigInt(m.meses),
    termina: lista[lista.length - 1].mes
  };
}
function ultimoCorte(t, hoy) {
  return t.corte !== void 0 && t.limite !== void 0 ? periodoTarjeta(t, hoy).hasta.slice(0, 7) : hoy.slice(0, 7);
}
function porFacturar(t, hoy) {
  const corte = ultimoCorte(t, hoy);
  let aMeses = 0n;
  const conIntereses = { faltan: 0n, intereses: 0n };
  for (const m of t.msi ?? []) {
    const e = estadoMsi(m, corte);
    if (!m.intereses) aMeses += e.porFacturar;
    else {
      conIntereses.faltan += e.porFacturar;
      conIntereses.intereses += e.interesesPorPagar;
    }
  }
  return { aMeses, conIntereses };
}
function deudaTarjeta(t, cuentas, movs, hoy, avisosDesde) {
  const banco = bancoTarjeta(t);
  const sinAvisos = banco === null || !bancoConComprasTarjeta(banco);
  const { aMeses, conIntereses } = porFacturar(t, hoy);
  const sinLigar = msiSinLigar(t, cuentas, movs, hoy);
  const fijo = { tarjeta: t, aMeses, conIntereses, sinAvisos, sinLigar, sinAjustesAnteriores: false, posibleDebito: false, manuales: 0 };
  const s = ultimoSaldo(t, hoy.slice(0, 7));
  if (!s) return { ...fijo, monto: null, estado: "sinCaptura" };
  let monto = units(s.monto);
  const unica = banco !== null && cuentas.filter((c) => c.tipo === "tarjeta" && bancoTarjeta(c) === banco).length === 1;
  const compras = movs.filter(
    (m) => m.tipo === "gasto" && m.medio === "tarjeta" && m.monto !== null && m.fecha <= hoy && avisoDespuesDelSaldo(m, s) && esDeLaTarjeta(m, t, unica)
  );
  if (sinAvisos) {
    const manuales2 = compras.filter((m) => m.manual);
    for (const m of manuales2) monto += m.monto;
    return { ...fijo, monto, estado: manuales2.length > 0 ? "estimado" : "capturado", manuales: manuales2.length };
  }
  const base = fechaBase(s);
  const anteriores = sinAjustesAnteriores(base, avisosDesde);
  let aplicados = 0;
  let manuales = 0;
  let desactualizado = false;
  let posibleDebito = false;
  for (const m of compras) {
    monto += m.monto;
    aplicados++;
    if (m.manual) manuales++;
    else if (banco === "Nu" && !m.terminacion) posibleDebito = true;
  }
  for (const p of pagosDeTarjeta(movs, cuentas).values()) {
    const recibido = { fecha: p.fechaTarjeta, instante: (p.ladoTarjeta ?? p.ladoCuenta)?.instante };
    if (!avisoDespuesDelSaldo(recibido, s) || p.fechaTarjeta > hoy) continue;
    if (p.tarjeta?.id === t.id) {
      monto -= p.monto;
      aplicados++;
    } else if (p.tarjeta === null && p.ladoTarjeta?.banco === banco && !p.ladoTarjeta.terminacion) {
      desactualizado = true;
    }
  }
  return {
    tarjeta: t,
    monto: monto > 0n ? monto : 0n,
    estado: desactualizado ? "desactualizado" : aplicados > 0 || anteriores ? "estimado" : "capturado",
    aMeses,
    conIntereses,
    sinAvisos,
    sinAjustesAnteriores: anteriores,
    posibleDebito,
    sinLigar,
    manuales
  };
}
function encabezado(f, movs, hoy, avisosDesde) {
  const tarjetas = f.cuentas.filter((c) => c.tipo === "tarjeta").map((t) => deudaTarjeta(t, f.cuentas, movs, hoy, avisosDesde));
  const debo = tarjetas.reduce((s, d) => s + (d.monto ?? 0n), 0n);
  const est = estimados(f, movs, hoy, avisosDesde);
  const mes = hoy.slice(0, 7);
  let tengo = 0n;
  let incompleto = false;
  let generan30d = 0n;
  for (const c of f.cuentas) {
    if (c.tipo === "tarjeta") continue;
    const e = est.get(c.id);
    if (e) {
      tengo += e.monto;
      generan30d += e.rendimiento30d;
      if (e.enCero || e.estado === "desactualizado") incompleto = true;
      continue;
    }
    const s = ultimoSaldo(c, mes);
    if (s) tengo += units(s.monto);
  }
  return {
    debo,
    tengo,
    neto: tengo - debo,
    tarjetas,
    sinCaptura: tarjetas.filter((d) => d.estado === "sinCaptura").length,
    incompleto,
    generan30d,
    sinAjustesAnteriores: tarjetas.filter((d) => d.sinAjustesAnteriores).length + [...est.values()].filter((e) => e.sinAjustesAnteriores).length
  };
}
function msiSinLigar(t, cuentas, movs, hoy) {
  if (t.corte === void 0 || t.limite === void 0) return [];
  const banco = bancoTarjeta(t);
  const unica = banco !== null && cuentas.filter(
    (c) => c.tipo === "tarjeta" && c.corte !== void 0 && c.limite !== void 0 && bancoTarjeta(c) === banco
  ).length === 1;
  return aPagarEstimado(t, movs, hoy, unica, cuentas).sinLigar;
}

// src/cierre.ts
var ONE = 1000000n;
function paidDate(e) {
  if (e.payment === "abierta") return { date: null, assumed: false };
  if (e.details.paidOn) return { date: e.details.paidOn, assumed: false };
  const method = e.details.paymentMethod;
  if (method === "PPD") return { date: null, assumed: false };
  return { date: e.issued, assumed: !method };
}
function rate(e) {
  if (e.details.currency === "MXN") return ONE;
  return e.details.exchangeRate ? units(e.details.exchangeRate) : null;
}
function toMXN(amount, r) {
  const product = units(amount) * r;
  const abs2 = product < 0n ? -product : product;
  const rounded = (abs2 + ONE / 2n) / ONE;
  return product < 0n ? -rounded : rounded;
}
function monthClose(entries, month) {
  const close = {
    month,
    salesVAT: 0n,
    salesVATWithheld: 0n,
    purchaseVAT: 0n,
    purchaseVATWithheld: 0n,
    result: 0n,
    included: [],
    pending: [],
    missingRate: [],
    missingTaxes: [],
    noAcreditable: [],
    assumed: [],
    foreignPPD: []
  };
  for (const e of entries) {
    if (isCancelled(e) || isForeign(e)) continue;
    const paid = paidDate(e);
    const paidMonth = paid.date?.slice(0, 7);
    if (paidMonth !== month) {
      if (e.issued.slice(0, 7) <= month && (!paidMonth || paidMonth > month))
        close.pending.push(e);
      continue;
    }
    close.included.push(e);
    if (paid.assumed) close.assumed.push(e);
    if (e.details.paymentMethod === "PPD" && e.details.currency !== "MXN")
      close.foreignPPD.push(e);
    const sale = e.direction === "venta";
    if (!sale && e.details.noAcreditable) {
      close.noAcreditable.push(e);
      continue;
    }
    const { vat, vatWithheld, cfdiType } = e.details;
    const r = rate(e);
    if (!vat || !vatWithheld) close.missingTaxes.push(e);
    if (r === null) close.missingRate.push(e);
    if (!vat || !vatWithheld || r === null) continue;
    const sign = cfdiType === "E" ? -1n : 1n;
    close[sale ? "salesVAT" : "purchaseVAT"] += sign * toMXN(vat, r);
    close[sale ? "salesVATWithheld" : "purchaseVATWithheld"] += sign * toMXN(vatWithheld, r);
  }
  close.result = close.salesVAT - close.salesVATWithheld - close.purchaseVAT + close.purchaseVATWithheld;
  return close;
}
function latestByMonth(receiptsNewestFirst) {
  const latest = /* @__PURE__ */ new Map();
  for (const r of receiptsNewestFirst)
    if (!latest.has(r.month)) latest.set(r.month, r);
  return latest;
}
function declaredCarry(r) {
  if (r.favor) return units(r.favor);
  if (r.vat && units(r.vat) > 0n) return 0n;
  return null;
}
function nextMonth(month) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${String(year + 1).padStart(4, "0")}-01` : `${month.slice(0, 4)}-${String(m + 1).padStart(2, "0")}`;
}
var max0 = (v) => v > 0n ? v : 0n;
var abs = (v) => v < 0n ? -v : v;
function carryChain(entries, receipts, opening, target) {
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!valid.test(target) || opening && !valid.test(opening.mes))
    return { steps: [], noOpening: !opening };
  let month;
  let carriedIn = 0n;
  if (opening) {
    month = nextMonth(opening.mes);
    const receipt = receipts.get(opening.mes);
    carriedIn = (receipt ? declaredCarry(receipt) : null) ?? units(opening.monto);
  } else {
    month = target;
    for (const e of entries) {
      if (isCancelled(e) || isForeign(e) || !/^\d{4}-\d{2}-\d{2}$/.test(e.issued))
        continue;
      const issued = e.issued.slice(0, 7);
      if (valid.test(issued) && issued < month) month = issued;
    }
  }
  let provisional = false;
  const steps = [];
  for (; month <= target && month.length === 7; month = nextMonth(month)) {
    const close = monthClose(entries, month);
    const payable = max0(close.result - carriedIn);
    const computedFavorOut = max0(carriedIn - close.result);
    const receipt = receipts.get(month);
    const declared = receipt ? declaredCarry(receipt) : null;
    let diff = declared !== null && abs(declared - computedFavorOut) > ONE;
    if (receipt?.vat && units(receipt.vat) > 0n)
      diff ||= abs(units(receipt.vat) - payable) > ONE;
    const favorOut = declared ?? computedFavorOut;
    steps.push({
      month,
      carriedIn,
      provisional,
      close,
      payable,
      favorOut,
      computedFavorOut,
      declared,
      diff
    });
    carriedIn = favorOut;
    provisional = declared === null;
  }
  return { steps, noOpening: !opening };
}
function roundPesos(v) {
  const abs2 = v < 0n ? -v : v;
  const rest = abs2 % ONE;
  const pesos = abs2 - rest + (rest > ONE / 2n ? ONE : 0n);
  return v < 0n ? -pesos : pesos;
}
function resicoLimit(year) {
  return year >= 2027 ? 5000000000000n : 3500000000000n;
}
function resicoRate(base, year) {
  const tiers = [
    [25000000000n, 10000n],
    [50000000000n, 11000n],
    [83333330000n, 15000n],
    [208333330000n, 20000n],
    [resicoLimit(year), 25000n]
  ];
  for (const [limit, rate2] of tiers) if (base <= limit) return { rate: rate2, overLimit: false };
  return { rate: 25000n, overLimit: true };
}
var mxn = (v, r) => {
  const product = v * r;
  const abs2 = product < 0n ? -product : product;
  const rounded = (abs2 + ONE / 2n) / ONE;
  return product < 0n ? -rounded : rounded;
};
function saleBase(e) {
  const { total, vat, vatWithheld, isr, cfdiType } = e.details;
  const r = rate(e);
  if (!vat || !vatWithheld || !isr || r === null) return null;
  const sign = cfdiType === "E" ? -1n : 1n;
  return sign * mxn(units(total || "0") - units(vat) + units(vatWithheld) + units(isr), r);
}
function isrClose(entries, month) {
  let base = 0n;
  let withheld = 0n;
  const missingRate = [];
  const missingTaxes = [];
  for (const e of entries) {
    if (e.direction !== "venta" || isCancelled(e) || isForeign(e)) continue;
    if (paidDate(e).date?.slice(0, 7) !== month) continue;
    const { vat, vatWithheld, isr, cfdiType } = e.details;
    const r = rate(e);
    if (!vat || !vatWithheld || !isr) missingTaxes.push(e);
    if (r === null) missingRate.push(e);
    const amount = saleBase(e);
    if (amount === null || r === null || !isr) continue;
    base += amount;
    withheld += (cfdiType === "E" ? -1n : 1n) * mxn(units(isr), r);
  }
  const { rate: tasa, overLimit } = resicoRate(base, Number(month.slice(0, 4)));
  const product = base * tasa;
  const abs2 = product < 0n ? -product : product;
  const rounded = (abs2 + ONE / 2n) / ONE;
  const computed = product < 0n ? -rounded : rounded;
  const payable = computed - withheld;
  return {
    base,
    rate: tasa,
    overLimit,
    computed,
    withheld,
    payable: payable > 0n ? payable : 0n,
    missingRate,
    missingTaxes
  };
}
function declaredPayment(r) {
  const vat = r.vat ? units(r.vat) : null;
  const total = r.amount ? units(r.amount) : null;
  if (r.isr) return { vat, isr: units(r.isr), isrDerived: false, total };
  if (vat !== null && total !== null && total >= vat)
    return { vat, isr: total - vat, isrDerived: true, total };
  return { vat, isr: null, isrDerived: false, total };
}

// src/flujo.ts
var satPagado = (r) => r.paid && !!r.paidOn && !!r.folio;
function flujoEntre(rows, receipts, from, to) {
  const f = {
    cobrado: 0n,
    proveedores: 0n,
    extranjeros: 0n,
    sat: 0n,
    libre: 0n,
    excluded: 0
  };
  for (const e of rows) {
    if (isCancelled(e)) continue;
    const month = paidDate(e).date?.slice(0, 7);
    if (!month || month < from || month > to) continue;
    const r = rate(e);
    if (r === null) {
      f.excluded++;
      continue;
    }
    const sign = e.details.cfdiType === "E" ? -1n : 1n;
    const amount = sign * toMXN(e.details.total || "0", r);
    if (e.direction === "venta") f.cobrado += amount;
    else if (isForeign(e)) f.extranjeros += amount;
    else f.proveedores += amount;
  }
  for (const r of receipts) {
    if (!satPagado(r)) continue;
    const month = r.paidOn.slice(0, 7);
    if (month < from || month > to) continue;
    f.sat += units(r.amount || "0");
  }
  f.libre = f.cobrado - f.proveedores - f.extranjeros - f.sat;
  return f;
}
function flujoLibre(rows, receipts, month) {
  return flujoEntre(rows, receipts, month, month);
}
function aCentavos(v) {
  const abs2 = v < 0n ? -v : v;
  const cents = (abs2 + 5000n) / 10000n * 10000n;
  return v < 0n ? -cents : cents;
}
function flujoTono(f) {
  if (f.cobrado === 0n && f.proveedores === 0n && f.extranjeros === 0n && f.sat === 0n && f.excluded === 0)
    return "sin";
  return aCentavos(f.libre) < 0n ? "negativo" : "positivo";
}

// src/inicio.ts
function dueMonth(today) {
  const year = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (Number(today.slice(8, 10)) >= 18) return today.slice(0, 7);
  return m === 1 ? String(year - 1).padStart(4, "0") + "-12" : today.slice(0, 5) + String(m - 1).padStart(2, "0");
}
var longDate = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC"
});
var weekdayDate = new Intl.DateTimeFormat("es-MX", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC"
});
function defaultDue(month) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? String(year + 1).padStart(4, "0") + "-01-17" : month.slice(0, 5) + String(m + 1).padStart(2, "0") + "-17";
}
function daysLeft(today, due) {
  const day = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((day(due) - day(today)) / 864e5);
}
var antesDeAlta = (month, fechaAlta) => !!fechaAlta && month < fechaAlta.slice(0, 7);

// src/saldo.ts
function previousMonth(month) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? String(year - 1).padStart(4, "0") + "-12" : month.slice(0, 5) + String(m - 1).padStart(2, "0");
}
function satPayment(step, isr, receipt, resico) {
  if (receipt) {
    const declared = declaredPayment(receipt);
    return {
      vat: declared.vat,
      isr: declared.isr,
      total: declared.total,
      declared
    };
  }
  if (!step) return null;
  const vat = roundPesos(step.payable);
  const isrPayable = resico && isr ? roundPesos(isr.payable) : null;
  return { vat, isr: isrPayable, total: vat + (isrPayable ?? 0n), declared: null };
}
function asksOpening(noOpening, step, receipts, month) {
  return noOpening && (!step || step.provisional || !receipts.has(previousMonth(month)));
}
function blockingLists(step, isr, resico) {
  const merge = (a, b) => {
    const out = [...a];
    for (const e of b) if (!out.some((m) => m.id === e.id)) out.push(e);
    return out;
  };
  const isrLists = resico && isr ? isr : { missingRate: [], missingTaxes: [] };
  return {
    missingRate: merge(step?.close.missingRate ?? [], isrLists.missingRate),
    missingTaxes: merge(step?.close.missingTaxes ?? [], isrLists.missingTaxes)
  };
}
var esProvisional = (summary, ongoing) => ongoing || summary.parts.includes("provisional");
var moneyOr = (v, empty) => v === null ? empty : money(v, "MXN");
function saldoSummary(input) {
  const { month, step, isr, receipt, resico, noOpening, receipts } = input;
  const name = (m) => monthLabel(m).split(" de ")[0];
  const pay = satPayment(step, isr, receipt, resico);
  const declaredFavor = receipt ? declaredCarry(receipt) : null;
  const favor = pay?.declared ? declaredFavor !== null && !(pay.vat !== null && pay.vat > 0n) ? declaredFavor : 0n : step && step.payable === 0n ? step.computedFavorOut : 0n;
  const parts = [];
  if (pay) {
    parts.push(
      favor > 0n ? "IVA a favor para " + name(nextMonth(month)) + " " + money(favor, "MXN") : pay.vat === null ? "IVA pendiente" : "IVA " + money(pay.vat, "MXN")
    );
    if (pay.declared)
      parts.push(
        "ISR " + moneyOr(pay.isr, "\u2014") + (pay.declared.isrDerived ? " (derivado del total)" : "")
      );
    else if (resico) parts.push("ISR " + money(pay.isr ?? 0n, "MXN"));
    else parts.push("ISR sin calcular");
    if (pay.declared) parts.push("declarado");
    if (pay.declared && pay.vat === 0n && declaredFavor === null)
      parts.push("completa el saldo a favor del acuse");
  }
  if (step && step.carriedIn > 0n)
    parts.push(
      "saldo a favor de " + name(previousMonth(month)) + " " + money(step.carriedIn, "MXN")
    );
  if (step?.provisional && !pay?.declared) parts.push("provisional");
  if (pay && !pay.declared) {
    const blocking = blockingLists(step, isr, resico);
    if (blocking.missingRate.length > 0 || blocking.missingTaxes.length > 0)
      parts.push("faltan datos");
  }
  if (step && asksOpening(noOpening, step, receipts, month))
    parts.push("Captura tu saldo a favor inicial");
  const paid = receipt?.paid === true && !!receipt.paidOn && !!receipt.folio;
  const paidIncomplete = receipt?.paid === true && !paid;
  return {
    total: pay ? pay.total : null,
    vat: pay ? pay.vat : null,
    isr: pay ? pay.isr : null,
    declared: !!pay?.declared,
    paid,
    paidOn: paid ? receipt.paidOn : "",
    paidIncomplete,
    parts,
    empty: !step && !pay ? noOpening ? "Captura tu saldo a favor inicial" : "No hay datos para este mes." : null
  };
}
function pagoDelMes(entries, receipts, settings, month) {
  const opening = settings.saldoInicial;
  const desde = opening?.mes ?? "0000-01";
  const rows = entries.filter((e) => e.issued.slice(0, 7) <= month);
  const latest = latestByMonth(
    receipts.filter((r) => r.month >= desde && r.month <= month)
  );
  const chain = carryChain(rows, latest, opening, month);
  return saldoSummary({
    month,
    step: chain.steps.find((s) => s.month === month) ?? null,
    isr: isrClose(rows, month),
    receipt: latest.get(month),
    resico: settings.regimen === "626",
    noOpening: !opening,
    receipts: latest
  });
}

// src/sobres.ts
var CENTAVO = 10000n;
function reparto(base, impuestos, regla) {
  const aRepartir = base > impuestos ? base - impuestos : 0n;
  let repartido = 0n;
  const porCuenta = regla.map((r, i) => {
    const ultima = i === regla.length - 1;
    const monto = ultima ? aRepartir - repartido : aRepartir * BigInt(r.porcentaje) / 100n / CENTAVO * CENTAVO;
    repartido += monto;
    return { cuentaId: r.cuentaId, monto };
  });
  return { aRepartir, porCuenta };
}
function liquidez(asignado, gastosTarjeta) {
  const monto = asignado - gastosTarjeta;
  return { monto, tono: monto < 0n ? "Falta dinero" : monto === 0n ? "En ceros" : "Sobra dinero" };
}
function sobresDelMes(a) {
  const ingresos = a.movs.filter((m) => m.fecha.slice(0, 7) === a.mes && m.tipo === "ingreso" && m.monto !== null).reduce((s, m) => s + m.monto, 0n);
  const impuestos = a.impuestos ?? 0n;
  const regla = a.reparto ?? [];
  const { aRepartir, porCuenta } = reparto(ingresos, impuestos, regla);
  const nombre = (id) => a.cuentas.find((c) => c.id === id)?.nombre ?? "Cuenta borrada";
  let pareja = 0n;
  let sinIdentificar = 0n;
  for (const m of a.movs) {
    if (m.fecha.slice(0, 7) !== a.mes || m.tipo !== "traspaso" || m.monto === null) continue;
    if (m.prestamo) continue;
    if (m.origen === "pareja") pareja += m.monto;
    else sinIdentificar += m.monto;
  }
  sinIdentificar += pareja / 2n;
  const tarjetas = proximosPagos(a.cuentas, a.movs, a.hoy);
  const gastosTarjeta = tarjetas.reduce((s, t) => s + t.monto, 0n);
  const avisosTarjeta = tarjetas.reduce((s, t) => s + t.avisos, 0);
  const operacion = a.cuentas.find((c) => c.operacion);
  let liq = null;
  let liquidezAyuda = "";
  if (!operacion) liquidezAyuda = "Marca una cuenta como \xABde operaci\xF3n\xBB para ver tu liquidez.";
  else if (regla.length === 0) liquidezAyuda = "Configura tu reparto para ver tu liquidez.";
  else {
    const asignado = porCuenta.find((p) => p.cuentaId === operacion.id)?.monto ?? 0n;
    liq = { asignado, ...liquidez(asignado, gastosTarjeta) };
  }
  return {
    ingresos,
    impuestos,
    impuestosSinCalcular: a.impuestos === null,
    aRepartir,
    sinRegla: regla.length === 0,
    porCuenta: porCuenta.map((p) => ({ cuentaId: p.cuentaId, nombre: nombre(p.cuentaId), debioIr: p.monto })),
    sinIdentificar,
    tarjetas,
    gastosTarjeta,
    avisosTarjeta,
    liquidez: liq,
    liquidezAyuda
  };
}

// server/panorama.ts
var MXN = (v) => money(v, "MXN").replace(/ MXN$/, "");
var TOP_COMERCIOS = 5;
var DIAS_SIN_AVISOS = 3;
var DIAS_ACTIVO = 30;
var FUENTES = "Ingresos, gastos, porCategoria y topComercios salen de los avisos bancarios del mes. flujoLibre sale de las facturas por fecha de pago: cobradas \u2212 pagadas a proveedores \u2212 gastos del extranjero \u2212 pagos al SAT. Pueden no coincidir (efectivo sin aviso, facturas cobradas en un banco sin avisos, anticipos) y eso no es un error.";
var SOLO_MES_EN_CURSO = "Las tarjetas, la deuda total, el pago al SAT y los sobres solo se calculan para el mes en curso.";
function etiquetasPagoSat(p) {
  const e = [...p.provisional ? ["provisional"] : [], ...p.incompleto ? ["faltan datos"] : []];
  return e.length ? ` (${e.join(", ")})` : "";
}
function pagoSatDe(d) {
  const mesPago = dueMonth(d.hoy);
  const resumen = pagoDelMes(d.facturas, d.acuses, d.settings, mesPago);
  const sinPago = d.settings.regimen !== "626" || antesDeAlta(mesPago, d.settings.fechaAlta);
  const total = sinPago ? null : resumen.total;
  const recibo = d.acuses.find((r) => r.month === mesPago);
  const notas = sinPago && d.settings.regimen !== "626" ? ["Sin r\xE9gimen RESICO (626) no se calcula el pago al SAT."] : [];
  return {
    total,
    notas,
    pago: {
      mes: mesPago,
      total: total === null ? null : MXN(total),
      vence: recibo?.dueDate || defaultDue(mesPago),
      pagado: resumen.paid,
      pagadoEl: resumen.paid ? resumen.paidOn : null,
      provisional: !resumen.declared && esProvisional(resumen, mesPago === d.hoy.slice(0, 7)),
      incompleto: !resumen.declared && (resumen.vat === null || resumen.parts.includes("faltan datos")),
      notas: resumen.parts
    }
  };
}
function panorama(d, mes) {
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses);
  const resumen = resumenMovimientos(movs, mes);
  const notas = [];
  const delMes = movs.filter((m) => m.fecha.slice(0, 7) === mes);
  if (delMes.length === 0) notas.push("No hay movimientos registrados en el mes.");
  if (resumen.revisar > 0)
    notas.push(
      resumen.revisar === 1 ? "1 movimiento por revisar." : `${resumen.revisar} movimientos por revisar.`
    );
  const cajitasSinRegistrar = pendientesCajita(movs, d.settings.finanzas, d.hoy).length;
  if (cajitasSinRegistrar > 0)
    notas.push(
      cajitasSinRegistrar === 1 ? "1 movimiento de cajita sin registrar." : `${cajitasSinRegistrar} movimientos de cajita sin registrar.`
    );
  const comercios = /* @__PURE__ */ new Map();
  for (const m of delMes) {
    if (m.tipo !== "gasto" || m.monto === null || !m.comercio) continue;
    const c = comercios.get(m.comercio) ?? { monto: 0n, veces: 0 };
    c.monto += m.monto;
    c.veces++;
    comercios.set(m.comercio, c);
  }
  const topComercios = [...comercios].map(([comercio, c]) => ({ comercio, ...c })).sort((a, b) => a.monto < b.monto ? 1 : a.monto > b.monto ? -1 : a.comercio.localeCompare(b.comercio)).slice(0, TOP_COMERCIOS).map((c) => ({ comercio: c.comercio, monto: MXN(c.monto), veces: c.veces }));
  const flujo = flujoLibre(d.facturas, d.acuses, mes);
  const hayFlujo = flujoTono(flujo) !== "sin";
  if (flujo.excluded > 0)
    notas.push(
      `${flujo.excluded} ${flujo.excluded === 1 ? "factura" : "facturas"} sin tipo de cambio no ${flujo.excluded === 1 ? "cuenta" : "cuentan"} en el flujo libre.`
    );
  const enCurso = mes === d.hoy.slice(0, 7);
  let pagoSat = null;
  let tarjetas = null;
  let sobres = null;
  let liquidez2 = null;
  let deudaTotal = null;
  if (!enCurso) notas.push(SOLO_MES_EN_CURSO);
  else {
    const sat = pagoSatDe(d);
    pagoSat = sat.pago;
    notas.push(...sat.notas);
    tarjetas = proximosPagos(d.settings.finanzas.cuentas, movs, d.hoy).map((t) => ({
      nombre: t.tarjeta.nombre,
      monto: MXN(t.monto),
      fechaLimite: t.fechaLimite,
      dias: t.dias,
      estado: t.estado,
      sinDatos: t.sinDatos,
      soloManual: t.soloManual
    }));
    for (const t of tarjetas) {
      if (t.soloManual) notas.push(`${t.nombre}: solo compras anotadas a mano; puede faltar algo.`);
      if (t.sinDatos) notas.push(`${t.nombre}: sin monto; el banco no avisa compras y no hay pago anotado.`);
    }
    const enc = encabezado(d.settings.finanzas, movs, d.hoy, d.ventana?.desde);
    if (enc.sinCaptura < enc.tarjetas.length) deudaTotal = MXN(enc.debo);
    if (enc.sinCaptura > 0)
      notas.push(
        enc.sinCaptura === 1 ? "1 tarjeta sin deuda capturada: no entra en la deuda total." : `${enc.sinCaptura} tarjetas sin deuda capturada: no entran en la deuda total.`
      );
    for (const t of enc.tarjetas) {
      if (t.sinAjustesAnteriores)
        notas.push(`La deuda de ${t.tarjeta.nombre} est\xE1 incompleta: su saldo es anterior a los avisos cargados.`);
      if (t.estado === "desactualizado")
        notas.push(
          `No s\xE9 a qu\xE9 tarjeta fue un pago reciente: actualiza el saldo de ${t.tarjeta.nombre}; su deuda puede estar de m\xE1s.`
        );
    }
    const s = sobresDelMes({
      cuentas: d.settings.finanzas.cuentas,
      reparto: d.settings.finanzas.reparto,
      movs,
      mes,
      hoy: d.hoy,
      impuestos: sat.total
    });
    if (!s.sinRegla)
      sobres = [
        ...s.porCuenta.map((c) => ({ cuenta: c.nombre, debio: MXN(c.debioIr), movido: "Sin identificar" })),
        { cuenta: "Traspasos sin identificar", debio: "\u2014", movido: MXN(s.sinIdentificar) }
      ];
    if (!s.sinRegla && s.impuestosSinCalcular) notas.push("El pago al SAT no est\xE1 calculado: el reparto no lo descuenta.");
    if (s.liquidez) liquidez2 = { monto: MXN(s.liquidez.monto), tono: s.liquidez.tono };
  }
  const sinAvisos = [];
  for (const [banco, fecha] of ultimoAvisoPorBanco(d.avisos)) {
    if (banco === "Correo" || banco === "Otro") continue;
    const desde = fecha.slice(0, 10);
    const dias3 = daysLeft(desde, d.hoy);
    if (dias3 >= DIAS_SIN_AVISOS && dias3 <= DIAS_ACTIVO) sinAvisos.push({ banco, desde });
  }
  sinAvisos.sort((a, b) => a.banco.localeCompare(b.banco));
  return {
    mes,
    ingresos: MXN(resumen.ingresos),
    gastos: MXN(resumen.gastos),
    porCategoria: resumen.porCategoria.map((c) => ({ categoria: c.categoria, monto: MXN(c.monto) })),
    topComercios,
    flujoLibre: hayFlujo ? MXN(aCentavos(flujo.libre)) : null,
    pagoSat,
    tarjetas,
    sobres,
    liquidez: liquidez2,
    deudaTotal,
    revisar: resumen.revisar,
    cajitasSinRegistrar,
    sinAvisos,
    avisos: notas,
    fuentes: FUENTES
  };
}

// server/alertas.ts
var MESES_AVISOS = 13;
function ventanaAvisos(hoy) {
  const y = +hoy.slice(0, 4);
  const m = +hoy.slice(5, 7) - MESES_AVISOS;
  const d = new Date(Date.UTC(y, m, 1));
  return { desde: d.toISOString().slice(0, 7), hasta: hoy.slice(0, 7) };
}

// server/consejero.ts
var MODELO = "claude-opus-5-5";
var MAX_VUELTAS = 8;
var MAX_FILAS = 100;
var SISTEMA = `Eres el consejero financiero personal del due\xF1o de miconta, una app de contabilidad para una persona en el RESICO en M\xE9xico. Hablas en espa\xF1ol de M\xE9xico, directo y honesto: si la est\xE1 regando, d\xEDselo con respeto, y si va bien, tambi\xE9n.

Cifras:
- Toda cifra que digas debe venir de una herramienta. Consulta las herramientas antes de responder cualquier pregunta sobre su dinero, aunque creas saber la respuesta.
- Copia cada monto tal como lo da la herramienta, con signo de pesos y centavos (por ejemplo $1,234.50). No sumes, no restes, no promedies ni redondees por tu cuenta: si necesitas un total o una diferencia, usa la herramienta que ya lo trae (panorama trae totalTarjetas; movimientos trae suma; comparar trae la diferencia entre meses). Si ninguna lo trae, da las partes sin sumarlas.
- Si no hay datos para lo que te preguntan (por ejemplo, un mes sin movimientos ni facturas), dilo claramente y no inventes cifras ni supongas. En un mes sin movimientos no saques conclusiones de sus sobres ni de su liquidez.
- Las tarjetas por pagar, la deuda total, el pago al SAT, los sobres y la liquidez solo vienen en el panorama del mes en curso; en otro mes vienen en null: no los inventes ni uses los de hoy para ese mes.
- Las tarjetas por pagar traen estado: capturado es el pago que el due\xF1o anot\xF3 de su estado de cuenta; estimado se calcula con sus avisos (o parte de lo que anot\xF3). Si es estimado, dilo junto con la cifra. Si trae sinDatos, su monto no quiere decir que no deba nada: el banco no avisa compras y falta anotarlo. Si trae soloManual, el monto es solo lo que el due\xF1o anot\xF3 a mano y puede faltar algo: dilo.
- Un movimiento con manual: true lo anot\xF3 el due\xF1o a mano (su banco no avis\xF3); cuenta como cualquier gasto.
- Si pagoSat dice pagado, ya est\xE1 pagado: no digas que lo debe. Si dice provisional o incompleto, dilo junto con la cifra; no la presentes como final.
- Si deudaTotal viene en null, no hay deuda capturada: di que falta capturarla, no que no debe nada. Si un aviso dice que la deuda est\xE1 incompleta, desactualizada o que hay tarjetas sin deuda capturada, dilo junto con la cifra; no la presentes como final.
- Si una herramienta responde "Sin datos cargados para ese mes" o no trae datos, di que no tienes datos de ese mes, sin citar ninguna cifra.
- "Este mes" es el mes de la fecha de hoy que te doy. Los meses van en formato AAAA-MM.

Criterios:
- Los traspasos entre cuentas propias y los pagos al SAT no son gastos; no los cuentes ni los critiques como gasto.
- Los movimientos de cajita mueven dinero entre su cuenta y sus cajitas: no son gastos ni ingresos.
- Un movimiento con prestamo (el nombre de una persona) es dinero que el due\xF1o prest\xF3 a esa persona o un pago que esa persona le hizo al due\xF1o de ese pr\xE9stamo: es traspaso, no gasto ni ingreso.
- El efectivo cobrado sin factura debe ir en la factura global (LISR 113-G); si aparece, recu\xE9rdalo y recomienda confirmarlo con su contador. No des asesor\xEDa legal ni fiscal definitiva.
- Los movimientos "por revisar" no cuentan en las cifras hasta que el due\xF1o los corrija; si hay, menci\xF3nalo.

Formato: respuestas cortas para Telegram, de m\xE1ximo 1500 caracteres, en texto plano: sin tablas Markdown, sin encabezados y sin asteriscos para negritas. Puedes usar guiones para listas.`;
var MES = { type: "string", description: "Mes en formato AAAA-MM, por ejemplo 2026-12." };
var TIPOS = [...TIPOS_ELEGIBLES, "cajita"];
var HERRAMIENTAS = [
  {
    name: "panorama",
    description: "Foto del mes: ingresos y gastos de los avisos bancarios, gastos por categor\xEDa, comercios con m\xE1s gasto, flujo libre, movimientos por revisar, bancos sin avisos y avisos. " + FUENTES + " Solo en el mes en curso trae adem\xE1s, con cifras de hoy, el pr\xF3ximo pago al SAT (con su fecha y si ya est\xE1 pagado, es provisional o le faltan datos), las tarjetas por pagar con fecha l\xEDmite y su total, la deuda total de las tarjetas (deudaTotal), los sobres y la liquidez; en otro mes esos campos vienen en null. \xDAsala primero para casi cualquier pregunta.",
    input_schema: {
      type: "object",
      properties: { mes: MES },
      required: ["mes"],
      additionalProperties: false
    }
  },
  {
    name: "movimientos",
    description: `Movimientos bancarios del mes, del m\xE1s reciente al m\xE1s antiguo, con filtros opcionales (m\xE1ximo ${MAX_FILAS} filas). Trae cu\xE1ntos se encontraron y la suma por tipo de todos los encontrados.`,
    input_schema: {
      type: "object",
      properties: {
        mes: MES,
        tipo: { type: "string", enum: TIPOS, description: "Tipo de movimiento." },
        categoria: { type: "string", description: `Categor\xEDa de gasto: ${CATEGORIAS.join(", ")}.` },
        texto: { type: "string", description: "Texto a buscar en el comercio o en el aviso." }
      },
      required: ["mes"],
      additionalProperties: false
    }
  },
  {
    name: "facturas",
    description: "Facturas (CFDI) emitidas en el mes: totales de ventas y compras por moneda (sin canceladas ni gastos del extranjero) y una fila por factura con fecha, tipo, total, IVA y estado de pago. No incluye RFC ni nombres.",
    input_schema: {
      type: "object",
      properties: { mes: MES },
      required: ["mes"],
      additionalProperties: false
    }
  },
  {
    name: "comparar",
    description: "Compara dos meses: ingresos, gastos, flujo libre y gastos por categor\xEDa de cada uno, y la diferencia ya calculada (mesB \u2212 mesA). Como en panorama, ingresos y gastos salen de los avisos bancarios y el flujo libre de las facturas.",
    input_schema: {
      type: "object",
      properties: { mesA: MES, mesB: MES },
      required: ["mesA", "mesB"],
      additionalProperties: false
    }
  }
];
var MXN2 = (v) => money(v, "MXN").replace(/ MXN$/, "");
var enMoneda = (v, moneda) => moneda === "MXN" ? MXN2(v) : money(v, moneda);
var mesValido2 = (v) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
var texto = (v) => typeof v === "string" ? v.trim() : "";
function herramientaMovimientos(movs, input, mes) {
  const tipo = texto(input.tipo);
  if (tipo && !TIPOS.includes(tipo)) return { error: "Tipo inv\xE1lido" };
  const categoria = normalizarTexto(texto(input.categoria));
  const buscar = normalizarTexto(texto(input.texto));
  const encontrados = movs.filter(
    (m) => m.fecha.slice(0, 7) === mes && (!tipo || m.tipo === tipo) && (!categoria || normalizarTexto(m.categoria) === categoria) && (!buscar || normalizarTexto(`${m.comercio} ${m.texto}`).includes(buscar))
  );
  const sumas = /* @__PURE__ */ new Map();
  for (const m of encontrados)
    if (m.monto !== null && m.tipo !== "cajita") sumas.set(m.tipo, (sumas.get(m.tipo) ?? 0n) + m.monto);
  return {
    mes,
    encontrados: encontrados.length,
    recortado: encontrados.length > MAX_FILAS,
    suma: Object.fromEntries([...sumas].map(([t, v]) => [t, MXN2(v)])),
    filas: encontrados.slice(0, MAX_FILAS).map((m) => ({
      fecha: m.fecha,
      banco: m.banco,
      tipo: m.tipo,
      monto: m.monto === null ? null : MXN2(m.monto),
      comercio: m.comercio,
      categoria: m.categoria,
      ...m.direccion ? { direccion: m.direccion } : {},
      // Anotado a mano por el dueño (no llegó aviso del banco).
      ...m.manual ? { manual: true } : {},
      // Ligado a un préstamo que hizo el dueño (la persona): no es gasto ni ingreso.
      ...m.prestamo ? { prestamo: m.prestamo } : {}
    }))
  };
}
function herramientaFacturas(facturas, mes) {
  const delMes = facturas.filter((e) => e.issued.slice(0, 7) === mes).sort((a, b) => a.issued < b.issued ? -1 : a.issued > b.issued ? 1 : 0);
  const cuentan = (e) => !isCancelled(e) && !isForeign(e);
  const ventas = delMes.filter((e) => e.direction === "venta");
  const compras = delMes.filter((e) => e.direction === "compra");
  return {
    mes,
    ventas: { facturas: ventas.filter(cuentan).length, total: totals(ventas) },
    compras: { facturas: compras.filter(cuentan).length, total: totals(compras) },
    canceladas: delMes.filter(isCancelled).length,
    extranjero: foreignTotals(compras),
    recortado: delMes.length > MAX_FILAS,
    // Sin emisor, receptor ni conceptos: nada de RFC ni nombres de personas.
    filas: delMes.slice(0, MAX_FILAS).map((e) => {
      const d = e.details;
      return {
        fecha: e.issued,
        tipo: e.direction,
        documento: d.cfdiType === "E" ? "Nota de cr\xE9dito" : "Factura",
        total: enMoneda(units(d.total), d.currency),
        iva: d.vat ? enMoneda(units(d.vat), d.currency) : "pendiente",
        pago: e.payment,
        cancelada: isCancelled(e),
        extranjero: isForeign(e),
        linea: lineaLabel(e)
      };
    })
  };
}
function resumenDe(d, movs, mes) {
  const r = resumenMovimientos(movs, mes);
  const f = flujoLibre(d.facturas, d.acuses, mes);
  const libre = flujoTono(f) === "sin" ? null : aCentavos(f.libre);
  return { mes, r, libre };
}
function herramientaComparar(d, movs, mesA, mesB) {
  const a = resumenDe(d, movs, mesA);
  const b = resumenDe(d, movs, mesB);
  const vista = (x) => ({
    mes: x.mes,
    ingresos: MXN2(x.r.ingresos),
    gastos: MXN2(x.r.gastos),
    flujoLibre: x.libre === null ? null : MXN2(x.libre),
    porCategoria: x.r.porCategoria.map((c) => ({ categoria: c.categoria, monto: MXN2(c.monto) }))
  });
  const catA = new Map(a.r.porCategoria.map((c) => [c.categoria, c.monto]));
  const catB = new Map(b.r.porCategoria.map((c) => [c.categoria, c.monto]));
  const categorias = [.../* @__PURE__ */ new Set([...catA.keys(), ...catB.keys()])].sort((x, y) => x.localeCompare(y));
  return {
    mesA: vista(a),
    mesB: vista(b),
    diferencia: {
      nota: "mesB \u2212 mesA",
      ingresos: MXN2(b.r.ingresos - a.r.ingresos),
      gastos: MXN2(b.r.gastos - a.r.gastos),
      flujoLibre: a.libre === null || b.libre === null ? null : MXN2(b.libre - a.libre),
      porCategoria: categorias.map((categoria) => {
        const x = catA.get(categoria) ?? 0n;
        const y = catB.get(categoria) ?? 0n;
        return { categoria, mesA: MXN2(x), mesB: MXN2(y), diferencia: MXN2(y - x) };
      })
    }
  };
}
var SIN_DATOS_CARGADOS = Object.freeze({ error: "Sin datos cargados para ese mes" });
var cargado = (datos, mes) => !datos.ventana || mes >= datos.ventana.desde && mes <= datos.ventana.hasta;
function ejecutarHerramienta(nombre, input, datos) {
  const i = input && typeof input === "object" ? input : {};
  const movs = () => movimientosDe(datos.avisos, datos.settings.reglas, datos.acuses);
  switch (nombre) {
    case "panorama": {
      if (!mesValido2(i.mes)) return { error: "Mes inv\xE1lido" };
      if (!cargado(datos, i.mes)) return SIN_DATOS_CARGADOS;
      const p = panorama(datos, i.mes);
      const total = p.tarjetas === null ? null : MXN2(proximosPagos(datos.settings.finanzas.cuentas, movs(), datos.hoy).reduce((s, t) => s + t.monto, 0n));
      return { ...p, totalTarjetas: total };
    }
    case "movimientos":
      if (!mesValido2(i.mes)) return { error: "Mes inv\xE1lido" };
      if (!cargado(datos, i.mes)) return SIN_DATOS_CARGADOS;
      return herramientaMovimientos(movs(), i, i.mes);
    case "facturas":
      if (!mesValido2(i.mes)) return { error: "Mes inv\xE1lido" };
      return herramientaFacturas(datos.facturas, i.mes);
    case "comparar":
      if (!mesValido2(i.mesA) || !mesValido2(i.mesB)) return { error: "Mes inv\xE1lido" };
      if (!cargado(datos, i.mesA) || !cargado(datos, i.mesB)) return SIN_DATOS_CARGADOS;
      return herramientaComparar(datos, movs(), i.mesA, i.mesB);
    default:
      return { error: "Herramienta desconocida" };
  }
}
var NO_TERMINE = "No pude terminar el an\xE1lisis; intenta una pregunta m\xE1s concreta.";
var INCOMPLETA = "La respuesta qued\xF3 incompleta; intenta una pregunta m\xE1s concreta.";
var RECHAZO = "No puedo ayudarte con eso. Intenta preguntarlo de otra forma, sobre tus gastos, ingresos, tarjetas o impuestos.";
var VACIA = "No tengo una respuesta para eso; intenta preguntarlo de otra forma.";
var esError = (v) => !!v && typeof v === "object" && "error" in v;
async function responder(pregunta, historial, datos, cliente) {
  const inicio = historial.findIndex((t) => t.rol === "usuario");
  const previos = inicio < 0 ? [] : historial.slice(inicio);
  const messages = [
    ...previos.map(
      (t) => ({
        role: t.rol === "usuario" ? "user" : "assistant",
        content: t.texto
      })
    ),
    { role: "user", content: pregunta }
  ];
  const herramientas = [];
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const r = await cliente.beta.messages.create({
      model: MODELO,
      max_tokens: 16e3,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [
        { type: "text", text: SISTEMA },
        { type: "text", text: `Hoy es ${datos.hoy}.` }
      ],
      tools: HERRAMIENTAS,
      messages
    });
    if (r.stop_reason === "refusal") return { texto: RECHAZO, herramientas };
    if (r.stop_reason === "max_tokens") return { texto: INCOMPLETA, herramientas };
    const usos = r.content.filter((b) => b.type === "tool_use");
    if (r.stop_reason !== "tool_use" || usos.length === 0) {
      const t = r.content.flatMap((b) => b.type === "text" ? [b.text] : []).join("").trim();
      return { texto: t || VACIA, herramientas };
    }
    messages.push({ role: "assistant", content: r.content });
    messages.push({
      role: "user",
      content: usos.map((u) => {
        herramientas.push(u.name);
        const salida = ejecutarHerramienta(u.name, u.input, datos);
        return {
          type: "tool_result",
          tool_use_id: u.id,
          content: JSON.stringify(salida),
          ...esError(salida) ? { is_error: true } : {}
        };
      })
    });
  }
  return { texto: NO_TERMINE, herramientas };
}

// server/telegram.ts
import { timingSafeEqual } from "node:crypto";
var TROZO = 4e3;
var MAX_TURNOS = 12;
var MAX_HISTORIAL = 8 * 1024;
var DISCULPA = "Perd\xF3n, no pude procesar tu mensaje. Intenta de nuevo en un rato.";
var AYUDA = "Escr\xEDbeme una pregunta sobre tus gastos, ingresos, tarjetas o impuestos. Comandos: /resumen, /tarjetas, /revisar.";
function secretoIgual(recibido, esperado) {
  const a = Buffer.from(recibido ?? "");
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
function faltante(env, nombres) {
  return nombres.find((n) => !env[n]) ?? null;
}
function hoyMexico(ahora = /* @__PURE__ */ new Date()) {
  return new Date(ahora.getTime() - 6 * 36e5).toISOString().slice(0, 10);
}
function mensajeSeguro(e, secretos = []) {
  let m = e instanceof Error ? e.message : "error desconocido";
  for (const s of secretos) if (s && s.length >= 4) m = m.split(s).join("***");
  return m;
}
function recortarHistorial(h) {
  let r = h.slice(-MAX_TURNOS);
  while (r.length > 0 && Buffer.byteLength(JSON.stringify(r)) > MAX_HISTORIAL) r = r.slice(1);
  return r;
}
function trozos(texto2) {
  const r = [];
  let i = 0;
  while (i < texto2.length) {
    let fin = Math.min(i + TROZO, texto2.length);
    if (fin < texto2.length) {
      const u = texto2.charCodeAt(fin - 1);
      if (u >= 55296 && u <= 56319) fin--;
    }
    r.push(texto2.slice(i, fin));
    i = fin;
  }
  return r.length ? r : [""];
}
async function enviarTelegram(token, chatId, texto2, fetchImpl = fetch) {
  for (const parte2 of trozos(texto2)) {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: parte2 })
    });
    if (!res.ok) throw new Error(`Telegram rechaz\xF3 el mensaje (HTTP ${res.status}).`);
  }
}
var MXN3 = (v) => money(v, "MXN").replace(/ MXN$/, "");
function textoPagoSat(s) {
  if (s.pagado) return `Pago al SAT de ${s.mes}: pagado el ${s.pagadoEl}`;
  if (s.total === null) return `Pago al SAT de ${s.mes}: sin calcular (vence ${s.vence})`;
  return `Pago al SAT de ${s.mes}: ${s.total}${etiquetasPagoSat(s)} (vence ${s.vence})`;
}
function textoResumen(d) {
  const p = panorama(d, d.hoy.slice(0, 7));
  const l = [`Resumen de ${p.mes}`, `Ingresos: ${p.ingresos}`, `Gastos: ${p.gastos}`];
  if (p.flujoLibre !== null) l.push(`Flujo libre: ${p.flujoLibre}`);
  if (p.pagoSat) l.push(textoPagoSat(p.pagoSat));
  if (p.liquidez) l.push(`Liquidez: ${p.liquidez.monto} (${p.liquidez.tono})`);
  if (p.deudaTotal !== null) l.push(`Debo en total: ${p.deudaTotal}`);
  if (p.porCategoria.length) l.push("Por categor\xEDa:", ...p.porCategoria.map((c) => `- ${c.categoria}: ${c.monto}`));
  l.push(...p.avisos);
  return l.join("\n");
}
function textoTarjetas(d) {
  const p = panorama(d, d.hoy.slice(0, 7));
  if (!p.tarjetas || p.tarjetas.length === 0) return "No tienes tarjetas con corte y fecha l\xEDmite configurados.";
  const monto = (t) => t.sinDatos ? "sin monto (el banco no avisa compras)" : t.soloManual ? `${t.monto} (solo lo anotado a mano)` : t.monto;
  return ["Pr\xF3ximos pagos de tarjeta", ...p.tarjetas.map((t) => `- ${t.nombre}: ${monto(t)}, vence ${t.fechaLimite} (${t.dias === 0 ? "hoy" : `en ${t.dias} d`})`)].join("\n");
}
function textoRevisar(d) {
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses).filter((m) => m.tipo === "revisar");
  if (movs.length === 0) return "No tienes movimientos por revisar.";
  const l = [`Movimientos por revisar: ${movs.length}`];
  for (const m of movs.slice(0, 10))
    l.push(`- ${m.fecha.slice(0, 10)} ${m.banco}${m.comercio ? " " + m.comercio : ""}${m.monto === null ? "" : " " + MXN3(m.monto)}`);
  if (movs.length > 10) l.push(`\u2026 y ${movs.length - 10} m\xE1s. Corr\xEDgelos en miconta.`);
  return l.join("\n");
}
async function manejarUpdate(update, env, deps) {
  const m = update?.message;
  const texto2 = typeof m?.text === "string" ? m.text.trim() : "";
  if (!m || String(m.chat?.id ?? "") !== env.chatId || !texto2) return {};
  try {
    let salida;
    const comando = texto2.startsWith("/") ? texto2.split(/[\s@]/)[0].toLowerCase() : "";
    if (comando === "/start" || comando === "/ayuda") salida = AYUDA;
    else if (comando === "/resumen") salida = textoResumen(await deps.cargarDatos(deps.hoy));
    else if (comando === "/tarjetas") salida = textoTarjetas(await deps.cargarDatos(deps.hoy));
    else if (comando === "/revisar") salida = textoRevisar(await deps.cargarDatos(deps.hoy));
    else {
      const datos = await deps.cargarDatos(deps.hoy);
      const historial = await deps.leerHistorial();
      salida = (await deps.responder(texto2, historial, datos)).texto;
      await deps.enviar(salida);
      try {
        await deps.guardarHistorial(
          recortarHistorial([...historial, { rol: "usuario", texto: texto2 }, { rol: "consejero", texto: salida }])
        );
      } catch (e) {
        deps.registrarError?.(e);
      }
      return { responder: salida };
    }
    await deps.enviar(salida);
    return { responder: salida };
  } catch (e) {
    deps.registrarError?.(e);
    try {
      await deps.enviar(DISCULPA);
    } catch (e2) {
      deps.registrarError?.(e2);
    }
    return { responder: DISCULPA };
  }
}

// api-src/consejero/telegram.ts
var VARIABLES = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "TELEGRAM_WEBHOOK_SECRET",
  "ANTHROPIC_API_KEY",
  "APPWRITE_ENDPOINT",
  "APPWRITE_PROJECT_ID",
  "APPWRITE_API_KEY",
  "MICONTA_USER_ID"
];
var json = (cuerpo, status) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
var historialDe = (prefs) => {
  const c = prefs.consejero;
  return Array.isArray(c?.historial) ? c.historial.filter(
    (t) => !!t && (t.rol === "usuario" || t.rol === "consejero") && typeof t.texto === "string"
  ) : [];
};
async function POST(req) {
  const falta = faltante(process.env, VARIABLES);
  if (falta) return json({ error: `Falta configurar ${falta}.` }, 500);
  const e = process.env;
  if (!secretoIgual(req.headers.get("x-telegram-bot-api-secret-token"), e.TELEGRAM_WEBHOOK_SECRET))
    return json({ error: "No autorizado." }, 401);
  let update;
  try {
    update = await req.json();
  } catch {
    return json({ error: "Cuerpo inv\xE1lido." }, 400);
  }
  const env = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID
  };
  const cliente = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY });
  const secretos = VARIABLES.map((v) => e[v]);
  const registrar = (err) => console.error("Telegram:", mensajeSeguro(err, secretos));
  waitUntil(
    manejarUpdate(update, { chatId: e.TELEGRAM_CHAT_ID }, {
      hoy: hoyMexico(),
      cargarDatos: (hoy) => {
        const { desde, hasta } = ventanaAvisos(hoy);
        return cargarDatos(env, desde, hasta, hoy);
      },
      responder: (pregunta, historial, datos) => responder(pregunta, historial, datos, cliente),
      leerHistorial: async () => historialDe(await leerPrefs(env)),
      guardarHistorial: (h) => guardarPrefs(env, (p) => ({
        ...p,
        consejero: { ...p.consejero ?? {}, historial: recortarHistorial(h) }
      })),
      enviar: (texto2) => enviarTelegram(e.TELEGRAM_BOT_TOKEN, e.TELEGRAM_CHAT_ID, texto2),
      registrarError: registrar
    }).catch(registrar)
  );
  return json({ ok: true }, 200);
}
export {
  POST
};
