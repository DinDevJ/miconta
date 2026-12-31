// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.

// api-src/push/rendimiento.ts
import { waitUntil } from "@vercel/functions";
import { sendNotification, setVapidDetails } from "web-push";

// src/model.ts
function units(amount) {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}
function money(value, currency) {
  const abs = value < 0n ? -value : value;
  const fraction = String(abs % 1000000n).padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return (value < 0n ? "\u2212" : "") + "$" + (abs / 1000000n).toLocaleString("es-MX") + "." + fraction + " " + currency;
}
var taxAmount = /^\d{1,18}(\.\d{1,6})?$/;
var CASH_LIMIT = 2000n * 1000000n * 1000000n;

// src/flujo.ts
function aCentavos(v) {
  const abs = v < 0n ? -v : v;
  const cents = (abs + 5000n) / 10000n * 10000n;
  return v < 0n ? -cents : cents;
}

// src/push.ts
var TTL_RENDIMIENTO = 43200;
var MAX_SUSCRIPCIONES = 5;
var OTRO = "Otro dispositivo";
var texto = (v) => typeof v === "string" && v.length > 0;
var instante = (creada) => Date.parse(creada);
function leerSuscripcion(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  const keys = o.keys && typeof o.keys === "object" ? o.keys : {};
  if (typeof o.endpoint !== "string" || !o.endpoint.startsWith("https://")) return null;
  if (!texto(keys.p256dh) || !texto(keys.auth)) return null;
  if (typeof o.creada !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(o.creada) || Number.isNaN(instante(o.creada))) return null;
  const nombre = typeof o.nombre === "string" ? o.nombre.trim().slice(0, 60).trim() : "";
  return { endpoint: o.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, creada: o.creada, nombre: nombre || OTRO };
}
function recortar(lista) {
  if (lista.length <= MAX_SUSCRIPCIONES) return lista;
  const fuera = new Set(
    [...lista].sort((a, b) => instante(a.creada) - instante(b.creada)).slice(0, lista.length - MAX_SUSCRIPCIONES)
  );
  return lista.filter((s) => !fuera.has(s));
}
function readSuscripciones(v) {
  if (!Array.isArray(v)) return [];
  const lista = [];
  for (const item of v) {
    const s = leerSuscripcion(item);
    if (!s) continue;
    const i = lista.findIndex((x) => x.endpoint === s.endpoint);
    if (i < 0) lista.push(s);
    else if (instante(s.creada) >= instante(lista[i].creada)) lista[i] = s;
  }
  return recortar(lista);
}
function sinSuscripciones(lista, endpoints) {
  const fuera = new Set(endpoints);
  return lista.filter((s) => !fuera.has(s.endpoint));
}
var pushDe = (prefs) => {
  const stored = prefs && typeof prefs === "object" ? prefs : {};
  return stored.push && typeof stored.push === "object" && !Array.isArray(stored.push) ? stored.push : {};
};
function leerPush(prefs) {
  const push = pushDe(prefs);
  return { suscripciones: readSuscripciones(push.suscripciones), rendimiento: push.rendimiento !== false };
}
function prefsConPush(prefs, cambio, rendimiento) {
  const stored = prefs && typeof prefs === "object" ? prefs : {};
  const push = pushDe(prefs);
  return {
    ...stored,
    push: {
      ...push,
      suscripciones: cambio(readSuscripciones(push.suscripciones)),
      ...rendimiento === void 0 ? {} : { rendimiento }
    }
  };
}
var pesos = (v) => money(aCentavos(v), "MXN").replace(/ MXN$/, "");
var MAX_CUERPO = 180;
function contenidoRendimiento(r) {
  if (r.total < 10000n) return null;
  let cuerpo = `Tus apartados generaron aprox. ${pesos(r.total)} ayer.`;
  const mayores = [...r.cuentas].sort((a, b) => a.monto === b.monto ? 0 : a.monto > b.monto ? -1 : 1).slice(0, 3);
  if (r.cuentas.length > 1)
    cuerpo += " " + mayores.map((c) => `${c.nombre} ${pesos(c.monto)}`).join(", ");
  if (cuerpo.length > MAX_CUERPO) cuerpo = cuerpo.slice(0, MAX_CUERPO - 1) + "\u2026";
  return { titulo: "Rendimiento de ayer", cuerpo, url: "/", etiqueta: "rendimiento" };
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
  const instante2 = Date.parse(recibido.trim());
  if (!Number.isFinite(instante2)) return null;
  const local = new Date(instante2 + MEXICO).toISOString();
  return { instante: instante2, fecha: local.slice(0, 10), hora: local.slice(11, 16) };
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

// src/tarjetas.ts
var MS_DIA = 864e5;
var utc = (f) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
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
  const reparto = readReparto(v.reparto, cuentas);
  return reparto ? { cuentas, reparto } : { cuentas };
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
var diaAnterior = (dia) => new Date(utc2(dia) - MS_DIA2).toISOString().slice(0, 10);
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
var CENTAVO = 10000n;
function rendimientoDelDia(f, movs, dia) {
  const mes = dia.slice(0, 7);
  const hasta = {
    ...f,
    cuentas: f.cuentas.map((c) => ({ ...c, saldos: c.saldos.filter((s) => s.mes <= mes && fechaBase(s) <= dia) }))
  };
  const alCierre = estimados(hasta, movs, diaAnterior(dia));
  const cuentas = [];
  for (const c of hasta.cuentas) {
    const r = c.rendimiento;
    if (c.tipo === "tarjeta" || r === void 0 || !(r > 0)) continue;
    const s = ultimoSaldo(c, mes);
    if (!s) continue;
    const base = fechaBase(s) === dia ? units(s.monto) : alCierre.get(c.id)?.monto;
    if (base === void 0) continue;
    const monto = capitaliza(base, r, 1, c.tope === void 0 ? void 0 : units(c.tope)) - base;
    if (monto >= CENTAVO) cuentas.push({ id: c.id, nombre: c.nombre, monto });
  }
  cuentas.sort((a, b) => a.monto === b.monto ? 0 : a.monto > b.monto ? -1 : 1);
  return { total: cuentas.reduce((t, c) => t + c.monto, 0n), cuentas };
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
async function leerPrefs(env, fetchImpl = fetch) {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, { headers: headers(env) });
  const prefs = await leerJson(res, "las preferencias del usuario");
  return prefs && typeof prefs === "object" && !Array.isArray(prefs) ? prefs : {};
}
async function avisosConJwt(env, jwt, desde, hasta, fetchImpl) {
  const rows = await filas(env, jwt, "movimientos", [consulta("between", "month", [desde, hasta])], consulta("orderAsc", "$id"), fetchImpl);
  return rows.filter((r) => filaDelDueno(r, env.userId)).map(avisoDeFila).filter((a) => a !== null);
}
async function leerAvisos(env, desde, hasta, fetchImpl = fetch) {
  return avisosConJwt(env, await crearJwt(env, fetchImpl), desde, hasta, fetchImpl);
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

// server/telegram.ts
import { timingSafeEqual } from "node:crypto";

// src/inicio.ts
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

// server/telegram.ts
var MAX_HISTORIAL = 8 * 1024;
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

// server/push.ts
var caducada = (e) => {
  const status = e && typeof e === "object" ? e.statusCode : void 0;
  return status === 404 || status === 410;
};
async function enviarATodas(suscripciones, contenido, opciones, deps) {
  const { env, enviar, fetchImpl = fetch, registrar } = deps;
  const cuerpo = JSON.stringify(contenido);
  const resultados = await Promise.allSettled(suscripciones.map((s) => enviar(s, cuerpo, opciones)));
  const caducados = [];
  let enviados = 0;
  resultados.forEach((r, i) => {
    if (r.status === "fulfilled") enviados++;
    else if (caducada(r.reason)) caducados.push(suscripciones[i].endpoint);
    else registrar?.(mensajeSeguro(r.reason));
  });
  if (caducados.length > 0)
    await guardarPrefs(env, (p) => prefsConPush(p, (l) => sinSuscripciones(l, caducados)), fetchImpl);
  return { enviados, borradas: caducados.length };
}
async function avisarRendimiento(deps) {
  const { env, hoy, fetchImpl = fetch } = deps;
  const prefs = await leerPrefs(env, fetchImpl);
  const push = leerPush(prefs);
  if (!push.rendimiento) return { enviados: 0, borradas: 0, motivo: "desactivado" };
  if (push.suscripciones.length === 0) return { enviados: 0, borradas: 0, motivo: "sin suscripciones" };
  const ayer = diaAnterior(hoy);
  const settings = readSettings(prefs);
  const mes = ayer.slice(0, 7);
  const avisos = await leerAvisos(env, diaAnterior(`${mes}-01`).slice(0, 7), mes, fetchImpl);
  const movs = movimientosDe(avisos, settings.reglas, []);
  const contenido = contenidoRendimiento(rendimientoDelDia(settings.finanzas, movs, ayer));
  if (!contenido) return { enviados: 0, borradas: 0, motivo: "sin rendimiento" };
  return enviarATodas(push.suscripciones, contenido, { TTL: TTL_RENDIMIENTO, urgency: "normal" }, deps);
}

// api-src/push/rendimiento.ts
var VARIABLES = [
  "CRON_SECRET",
  "APPWRITE_ENDPOINT",
  "APPWRITE_PROJECT_ID",
  "APPWRITE_API_KEY",
  "MICONTA_USER_ID",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT"
];
var json = (cuerpo, status) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
async function GET(req) {
  const falta = faltante(process.env, VARIABLES);
  if (falta) return json({ error: `Falta configurar ${falta}.` }, 500);
  const e = process.env;
  const auth = req.headers.get("authorization") ?? "";
  if (!secretoIgual(auth, `Bearer ${e.CRON_SECRET}`)) return json({ error: "No autorizado." }, 401);
  const env = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID
  };
  const secretos = VARIABLES.map((v) => e[v]);
  const registrar = (err) => console.error("Rendimiento:", mensajeSeguro(err, secretos));
  try {
    setVapidDetails(e.VAPID_SUBJECT, e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY);
  } catch (err) {
    registrar(err);
    return json({ error: "Revisa VAPID_SUBJECT, VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY: alguna est\xE1 mal escrita." }, 500);
  }
  waitUntil(
    avisarRendimiento({
      env,
      enviar: (s, c, o) => sendNotification(s, c, o),
      hoy: hoyMexico(),
      registrar: (m) => registrar(new Error(m))
    }).catch(registrar)
  );
  return json({ ok: true }, 200);
}
export {
  GET
};
