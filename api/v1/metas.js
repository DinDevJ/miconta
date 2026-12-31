// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.

// api-src/v1/metas.ts
import { randomBytes } from "node:crypto";

// src/model.ts
function units(amount) {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}
var taxAmount = /^\d{1,18}(\.\d{1,6})?$/;
var CASH_LIMIT = 2000n * 1000000n * 1000000n;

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
function normalizarTexto(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
function normalizarMonto(texto2) {
  const s = texto2.replace(/[\s$]/g, "");
  return /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, "") : s;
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
function saldoError(monto2) {
  return saldoMonto.test(monto2) ? null : "El saldo debe ser un n\xFAmero sin signo con hasta 2 decimales.";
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

// src/metas.ts
var MAX_METAS = 200;
var MAX_NOMBRE = 80;
var MAX_NOTA_META = 500;
var MAX_ENLACE = 300;
var MAX_UNIDAD = 12;
var MAX_VECES = 1e3;
var MAX_HECHAS = 1e4;
var MAX_REGISTROS = 100;
var MAX_MEDIDA = 1e6;
var TIPOS = ["compra", "ganancia", "habito", "medida"];
var AMBITOS = ["personal", "negocio"];
var PARA = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
var MONTO = /^\d{1,15}(\.\d{1,2})?$/;
var FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
var paraValido = (p) => typeof p === "string" && PARA.test(p);
var montoValido = (m) => typeof m === "string" && MONTO.test(m) && /[1-9]/.test(m);
function fechaValida(f) {
  if (typeof f !== "string") return false;
  const m = FECHA.exec(f);
  if (!m) return false;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === f;
}
var numeroMedida = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_MEDIDA && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
var entero = (v, min, max) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
function enlaceValido(e) {
  if (typeof e !== "string" || e.length > MAX_ENLACE) return false;
  try {
    const u = new URL(e);
    return (u.protocol === "http:" || u.protocol === "https:") && /^https?:\/\//i.test(e);
  } catch {
    return false;
  }
}
var registroValido = (r) => !!r && typeof r === "object" && fechaValida(r.fecha) && numeroMedida(r.valor);
function propios(tipo, conVeces) {
  if (tipo === "compra") return ["monto", "apartadoId", "logrado"];
  if (tipo === "ganancia") return ["monto", "medida"];
  if (tipo === "habito") return conVeces ? ["veces", "hechas"] : ["veces", "logrado"];
  return ["inicial", "objetivo", "unidad", "registros"];
}
var COMUNES = ["nombre", "tipo", "ambito", "para", "nota", "enlace", "origen"];
function delTipo(m) {
  const claves = [...COMUNES, ...propios(m.tipo, m.veces !== void 0)];
  const out = {};
  for (const k of claves) if (m[k] !== void 0) out[k] = m[k];
  if (m.tipo === "habito" && out.logrado && typeof out.logrado === "object")
    out.logrado = { fecha: out.logrado.fecha };
  return out;
}
function readMeta(row) {
  let raw = row.payload;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw;
  const nombre = typeof p.nombre === "string" ? p.nombre.trim().slice(0, MAX_NOMBRE).trim() : "";
  if (!nombre || typeof p.tipo !== "string" || !TIPOS.includes(p.tipo)) return null;
  if (typeof p.ambito !== "string" || !AMBITOS.includes(p.ambito)) return null;
  const tipo = p.tipo;
  const m = {
    id: row.$id,
    nombre,
    tipo,
    ambito: tipo === "ganancia" ? "negocio" : p.ambito
  };
  if (paraValido(p.para)) m.para = p.para;
  if (typeof p.nota === "string" && p.nota.trim()) m.nota = p.nota.slice(0, MAX_NOTA_META);
  if (enlaceValido(p.enlace)) m.enlace = p.enlace;
  if (p.origen === "muse") m.origen = "muse";
  if ((tipo === "compra" || tipo === "ganancia") && montoValido(p.monto)) m.monto = p.monto;
  if (tipo === "ganancia" && (p.medida === "cobrado" || p.medida === "flujoLibre")) m.medida = p.medida;
  if (tipo === "compra" && typeof p.apartadoId === "string" && p.apartadoId) m.apartadoId = p.apartadoId;
  if (tipo === "habito" && entero(p.veces, 1, MAX_VECES)) {
    m.veces = p.veces;
    if (entero(p.hechas, 0, MAX_HECHAS)) m.hechas = p.hechas;
  }
  const l = p.logrado;
  if ((tipo === "compra" || tipo === "habito" && m.veces === void 0) && l && fechaValida(l.fecha)) {
    m.logrado = { fecha: l.fecha };
    if (tipo === "compra" && montoValido(l.monto)) m.logrado.monto = l.monto;
  }
  if (tipo === "medida") {
    if (numeroMedida(p.inicial)) m.inicial = p.inicial;
    if (numeroMedida(p.objetivo)) m.objetivo = p.objetivo;
    if (typeof p.unidad === "string" && p.unidad.trim() && p.unidad.trim().length <= MAX_UNIDAD)
      m.unidad = p.unidad.trim();
    if (Array.isArray(p.registros)) {
      let rs = p.registros.filter(registroValido).map((r) => ({ fecha: r.fecha, valor: r.valor }));
      while (rs.length > MAX_REGISTROS) rs = sinElMasViejo(rs);
      if (rs.length) m.registros = rs;
    }
  }
  m.creada = typeof row.creada === "string" ? row.creada : "";
  const out = delTipo(m);
  return { id: m.id, ...out, creada: m.creada };
}
function payloadMeta(m) {
  return JSON.stringify(delTipo(m));
}
function claveMeta(nombre, para) {
  return normalizarTexto(nombre) + "|" + (para ?? "algun-dia");
}
function duplicada(d, otras, idPropio) {
  const clave = claveMeta(d.nombre, d.para);
  return otras.find((o) => o.id !== idPropio && claveMeta(o.nombre, o.para) === clave) ?? null;
}
var MONTO_ERROR = "El monto debe ser una cifra mayor que 0, con hasta 2 decimales.";
var MEDIDA_ERROR = "Los n\xFAmeros de una medida van de 0 a 1,000,000, con hasta 2 decimales.";
var LIMITE_METAS = "Ya tienes 200 metas; borra alguna antes de agregar otra.";
function metaError(d, otras, cuentas, idPropio) {
  const nombre = typeof d.nombre === "string" ? d.nombre.trim() : "";
  if (!nombre) return "Escribe el nombre de la meta.";
  if (nombre.length > MAX_NOMBRE) return "El nombre puede tener hasta 80 caracteres.";
  if (!TIPOS.includes(d.tipo)) return "Elige el tipo de meta: compra, ganancia, h\xE1bito o medida.";
  if (!AMBITOS.includes(d.ambito)) return "Elige si la meta es personal o del negocio.";
  if (d.para !== void 0 && !paraValido(d.para)) return "El periodo debe ser AAAA-MM (un mes) o AAAA (un a\xF1o).";
  if (d.nota !== void 0) {
    if (typeof d.nota !== "string") return "La nota debe ser texto.";
    if (d.nota.length > MAX_NOTA_META) return "La nota puede tener hasta 500 caracteres.";
  }
  if (d.enlace !== void 0) {
    if (typeof d.enlace === "string" && d.enlace.length > MAX_ENLACE) return "El enlace puede tener hasta 300 caracteres.";
    if (!enlaceValido(d.enlace)) return "El enlace debe empezar con http:// o https://.";
  }
  if (d.tipo === "compra") {
    if (d.monto !== void 0 && !montoValido(d.monto)) return MONTO_ERROR;
    if (d.apartadoId !== void 0) {
      const previa = idPropio === void 0 ? void 0 : otras.find((o) => o.id === idPropio);
      const cambio = previa?.apartadoId !== d.apartadoId;
      const c = cuentas.find((x) => x.id === d.apartadoId);
      if (cambio && c?.tipo === "tarjeta") return "Liga la meta a una cuenta o un apartado, no a una tarjeta.";
      if (cambio && !c) return "Ese apartado ya no existe en Finanzas.";
    }
    if (d.logrado !== void 0) {
      if (!fechaValida(d.logrado?.fecha)) return "La fecha en que lo lograste debe ser AAAA-MM-DD.";
      if (d.logrado.monto !== void 0 && !montoValido(d.logrado.monto))
        return "Lo que cost\xF3 debe ser una cifra mayor que 0, con hasta 2 decimales.";
    }
  }
  if (d.tipo === "ganancia") {
    if (d.ambito !== "negocio") return "Una meta de ganancia siempre es del negocio.";
    if (d.para === void 0) return "Una meta de ganancia necesita el mes o el a\xF1o.";
    if (d.monto === void 0 || d.monto === "") return "Escribe cu\xE1nto quieres ganar.";
    if (!montoValido(d.monto)) return MONTO_ERROR;
    if (d.medida !== void 0 && d.medida !== "flujoLibre" && d.medida !== "cobrado")
      return "La ganancia se mide con el flujo libre o con lo cobrado.";
  }
  if (d.tipo === "habito") {
    if (d.veces !== void 0) {
      if (!entero(d.veces, 1, MAX_VECES)) return "Las veces deben ser un n\xFAmero entero de 1 a 1000.";
      if (d.para === void 0) return "Un h\xE1bito con veces necesita el mes o el a\xF1o.";
      if (d.hechas !== void 0 && !entero(d.hechas, 0, MAX_HECHAS))
        return "Las veces hechas deben ser un n\xFAmero entero de 0 a 10000.";
    } else if (d.logrado !== void 0 && !fechaValida(d.logrado?.fecha))
      return "La fecha en que lo lograste debe ser AAAA-MM-DD.";
  }
  if (d.tipo === "medida") {
    if (d.inicial === void 0) return "Escribe de d\xF3nde partes.";
    if (d.objetivo === void 0) return "Escribe a d\xF3nde quieres llegar.";
    if (!numeroMedida(d.inicial) || !numeroMedida(d.objetivo)) return MEDIDA_ERROR;
    if (Math.round(d.inicial * 100) === Math.round(d.objetivo * 100)) return "El objetivo debe ser distinto de donde partes.";
    const unidad = typeof d.unidad === "string" ? d.unidad.trim() : "";
    if (!unidad) return "Escribe la unidad (por ejemplo, kg o km).";
    if (unidad.length > MAX_UNIDAD) return "La unidad puede tener hasta 12 caracteres.";
    if (d.registros !== void 0) {
      if (!Array.isArray(d.registros) || d.registros.length > MAX_REGISTROS) return "Una medida guarda hasta 100 registros.";
      for (const r of d.registros) {
        if (!r || !fechaValida(r.fecha)) return "La fecha de cada medida debe ser AAAA-MM-DD.";
        if (!numeroMedida(r.valor)) return MEDIDA_ERROR;
      }
    }
  }
  const dup = duplicada({ nombre, para: d.para }, otras, idPropio);
  if (dup) return `Ya tienes la meta \xAB${dup.nombre.trim()}\xBB para el mismo periodo.`;
  const guardadas = otras.filter((o) => o.id !== idPropio).length;
  const esNueva = idPropio === void 0 || !otras.some((o) => o.id === idPropio);
  if (esNueva && guardadas >= MAX_METAS) return LIMITE_METAS;
  return null;
}
function sumarVeces(m, n) {
  if (m.tipo !== "habito" || m.veces === void 0) throw new Error("Solo un h\xE1bito con veces se puede sumar.");
  const hechas = Math.min(MAX_HECHAS, Math.max(0, (m.hechas ?? 0) + n));
  return { ...m, hechas };
}
function sinElMasViejo(rs) {
  let i = 0;
  for (let j = 1; j < rs.length; j++) if (rs[j].fecha < rs[i].fecha) i = j;
  return rs.filter((_, k) => k !== i);
}
function conRegistro(m, r) {
  if (m.tipo !== "medida") throw new Error("Solo una medida lleva registros.");
  let registros = [...m.registros ?? [], { fecha: r.fecha, valor: r.valor }];
  while (registros.length > MAX_REGISTROS) registros = sinElMasViejo(registros);
  return { ...m, registros };
}
function resolverApartado(nombre, cuentas) {
  const elegibles = cuentas.filter((c) => c.tipo !== "tarjeta");
  if (!elegibles.length) return { error: "No tienes cuentas ni apartados en Finanzas." };
  const buscado = normalizarTexto(nombre);
  const iguales = elegibles.filter((c) => normalizarTexto(c.nombre) === buscado);
  if (iguales.length === 1) return { id: iguales[0].id };
  const lista = [...new Set(elegibles.map((c) => c.nombre))].join(", ");
  const visto = nombre.trim();
  if (iguales.length > 1)
    return {
      error: `Hay m\xE1s de una cuenta llamada \xAB${visto}\xBB. Cambia el nombre de una en Finanzas. Los disponibles: ${lista}.`
    };
  return { error: `No encontr\xE9 el apartado \xAB${visto}\xBB. Los disponibles: ${lista}.` };
}

// src/metasGuardado.ts
var SIN_TABLA_METAS = "Falta crear la tabla metas en Appwrite (ver la gu\xEDa de metas).";
function filasDeMetas(rows, userId) {
  const metas = [];
  for (const row of rows) {
    if (!filaDelDueno(row, userId)) continue;
    const m = readMeta(row);
    if (m) metas.push(m);
  }
  return metas.sort(
    (a, b) => a.creada !== b.creada ? a.creada < b.creada ? -1 : 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  );
}
function errorAlEditar(m, previa, otras, cuentas) {
  const clave = claveMeta(previa.nombre, previa.para);
  const igual = claveMeta(m.nombre, m.para) === clave;
  const lista = [previa, ...otras.filter((o) => o.id !== previa.id && !(igual && claveMeta(o.nombre, o.para) === clave))];
  return metaError(m, lista, cuentas, previa.id);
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
var permisosDueno = (userId) => [
  `read("user:${userId}")`,
  `update("user:${userId}")`,
  `delete("user:${userId}")`
];
function filasMetas(env, fetchImpl = fetch) {
  let jwt = null;
  const acceso = () => jwt ??= crearJwt(env, fetchImpl);
  const base = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/metas/rows`;
  const urlFila = (id) => `${base}/${encodeURIComponent(id)}`;
  const comoMeta = (row) => {
    const m = row && typeof row === "object" ? filasDeMetas([row], env.userId)[0] : void 0;
    if (!m) throw new Error("Appwrite devolvi\xF3 una meta ilegible.");
    return m;
  };
  const guardada = async (res) => {
    if (!res.ok) throw new Error(`No se pudo guardar la meta en Appwrite (HTTP ${res.status}).`);
    return comoMeta(await leerJson(res, "la meta"));
  };
  const filaPropia = async (id) => {
    const res = await fetchImpl(urlFila(id), { headers: headersJwt(env, await acceso()) });
    if (res.status === 404) return null;
    const row = await leerJson(res, "la meta");
    if (!row || typeof row !== "object" || typeof row.$id !== "string") return null;
    return filaDelDueno(row, env.userId) ? row : null;
  };
  return {
    listar: async () => {
      try {
        const rows = await filas(env, await acceso(), "metas", [], consulta("orderAsc", "$id"), fetchImpl);
        return filasDeMetas(rows, env.userId);
      } catch (err) {
        if (err instanceof SinTabla) throw new Error(SIN_TABLA_METAS);
        throw err;
      }
    },
    leer: async (id) => {
      const row = await filaPropia(id);
      return row ? filasDeMetas([row], env.userId)[0] ?? null : null;
    },
    crear: async (m) => {
      const res = await fetchImpl(base, {
        method: "POST",
        headers: headersJwt(env, await acceso(), true),
        body: JSON.stringify({
          rowId: m.id,
          data: { creada: m.creada, payload: payloadMeta(m) },
          permissions: permisosDueno(env.userId)
        })
      });
      return guardada(res);
    },
    escribir: async (m) => {
      const res = await fetchImpl(urlFila(m.id), {
        method: "PATCH",
        headers: headersJwt(env, await acceso(), true),
        body: JSON.stringify({ data: { payload: payloadMeta(m) } })
      });
      return guardada(res);
    },
    borrar: async (id) => {
      if (!await filaPropia(id)) return false;
      const res = await fetchImpl(urlFila(id), { method: "DELETE", headers: headersJwt(env, await acceso()) });
      if (res.status === 404) return false;
      if (!res.ok) throw new Error(`No se pudo borrar la meta en Appwrite (HTTP ${res.status}).`);
      return true;
    }
  };
}

// server/metas.ts
import { createHash } from "node:crypto";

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

// server/metas.ts
var MAX_CUERPO = 32 * 1024;
var PERMITIDOS = "GET, POST, PATCH, DELETE";
var json = (cuerpo, status, headers2 = {}) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json", ...headers2 } });
var noAutorizado = () => json({ error: "Token inv\xE1lido." }, 401, { "WWW-Authenticate": "Bearer" });
var invalido = (error) => json({ error }, 422);
var noEncontrada = () => json({ status: "not_found" }, 404);
function secretoDe(req, userId) {
  const auth = (req.headers.get("authorization") ?? "").trim();
  const token = /^bearer /i.test(auth) ? auth.slice(7).trim() : (req.headers.get("x-api-key") ?? "").trim();
  const prefijo = `mc_${userId}_`;
  return token.startsWith(prefijo) && token.length > prefijo.length ? token.slice(prefijo.length) : null;
}
var CAMPOS = [
  "nombre",
  "tipo",
  "ambito",
  "para",
  "monto",
  "medida",
  "apartado",
  "apartadoId",
  "nota",
  "enlace",
  "logrado",
  "veces",
  "hechas",
  "inicial",
  "objetivo",
  "unidad",
  "registros"
];
var SOLO_LECTURA = ["id", "creada", "origen"];
var ACCIONES = ["sumar", "registro"];
var numero = (v) => typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v;
var monto = (v) => typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" ? normalizarMonto(v.trim()) : v;
var texto = (v) => typeof v === "string" ? v.trim() : v;
var periodo = (v) => typeof v === "number" ? String(v) : texto(v);
var LOGRADO_ERROR = 'logrado debe ser {"fecha":"AAAA-MM-DD","monto":"\u2026"} o null.';
function conCampos(base, cuerpo, cuentas, hoy, acciones) {
  const m = { ...base };
  for (const k of Object.keys(cuerpo)) {
    if (CAMPOS.includes(k) || SOLO_LECTURA.includes(k)) continue;
    if (acciones && ACCIONES.includes(k)) continue;
    return { error: `No conozco el campo \xAB${k}\xBB. Los campos son: ${CAMPOS.join(", ")}${acciones ? ", sumar, registro" : ""}.` };
  }
  if ("apartado" in cuerpo && "apartadoId" in cuerpo) return { error: "Manda apartado o apartadoId, no los dos." };
  for (const k of CAMPOS) {
    if (!(k in cuerpo)) continue;
    const v = cuerpo[k];
    const campo = k === "apartado" ? "apartadoId" : k;
    if (v === null || v === "") {
      delete m[campo];
      continue;
    }
    switch (k) {
      case "nombre":
      case "unidad":
      case "enlace":
      case "apartadoId":
        m[k] = texto(v);
        break;
      case "para":
        m.para = periodo(v);
        break;
      case "monto":
        m.monto = monto(v);
        break;
      case "veces":
      case "hechas":
      case "inicial":
      case "objetivo":
        m[k] = numero(v);
        break;
      case "registros":
        m.registros = Array.isArray(v) ? v.map((r) => r && typeof r === "object" ? { fecha: r.fecha, valor: numero(r.valor) } : r) : v;
        break;
      case "apartado": {
        if (m.tipo !== "compra") break;
        if (typeof v !== "string") return { error: "El apartado es el nombre de una cuenta o un apartado de Finanzas." };
        const r = resolverApartado(v, cuentas);
        if ("error" in r) return r;
        m.apartadoId = r.id;
        break;
      }
      case "logrado": {
        if (v === true) {
          m.logrado = { fecha: hoy };
          break;
        }
        if (typeof v !== "object" || Array.isArray(v)) return { error: LOGRADO_ERROR };
        const l = v;
        const logrado = { fecha: l.fecha === void 0 || l.fecha === "" ? hoy : l.fecha };
        if (l.monto !== void 0 && l.monto !== null && l.monto !== "") logrado.monto = monto(l.monto);
        m.logrado = logrado;
        break;
      }
      default:
        m[k] = v;
    }
  }
  return { ok: m };
}
function logradoError(m) {
  if (m.logrado === void 0) return null;
  if (m.tipo === "ganancia") return "Una meta de ganancia no se marca como lograda: su estado se calcula con tu flujo.";
  if (m.tipo === "habito" && m.veces !== void 0)
    return "Un h\xE1bito con veces no se marca como logrado: su estado se calcula con las veces hechas.";
  if (m.tipo === "medida") return "Una medida no se marca como lograda: se calcula al anotar una medida que llega al objetivo.";
  return null;
}
function guardable(m) {
  return readMeta({ $id: m.id, payload: payloadMeta(m), creada: m.creada }) ?? m;
}
async function cuerpoDe(req) {
  const tipo = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (tipo !== "application/json") return json({ error: "Manda el cuerpo como JSON (Content-Type: application/json)." }, 415);
  const largo = Number(req.headers.get("content-length") ?? "0");
  if (largo > MAX_CUERPO) return json({ error: "El cuerpo puede tener hasta 32 KB." }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > MAX_CUERPO) return json({ error: "El cuerpo puede tener hasta 32 KB." }, 413);
  let v;
  try {
    v = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ error: "El cuerpo no es JSON v\xE1lido." }, 400);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return json({ error: "Manda la meta como un objeto JSON." }, 400);
  return v;
}
var ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
function idDe(req) {
  const id = new URL(req.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return { error: "Falta ?id= con el id de la meta." };
  return ID.test(id) ? { ok: id } : "no-existe";
}
async function crear(cuerpo, cuentas, deps) {
  for (const k of ACCIONES)
    if (k in cuerpo) return invalido(`\xAB${k}\xBB solo va en PATCH, sobre una meta guardada.`);
  const otras = await deps.listar();
  const nombre = texto(cuerpo.nombre);
  const para = periodo(cuerpo.para);
  if (typeof nombre === "string" && nombre && (para === void 0 || para === null || para === "" || paraValido(para))) {
    const dup = duplicada({ nombre, para: para || void 0 }, otras);
    if (dup) return json({ status: "exists", meta: dup }, 200);
  }
  const r = conCampos({}, cuerpo, cuentas, deps.hoy, false);
  if ("error" in r) return invalido(r.error);
  const d = r.ok;
  if (d.tipo === "ganancia" && d.ambito === void 0) d.ambito = "negocio";
  const error = logradoError(d) ?? metaError(d, otras, cuentas);
  if (error) return invalido(error);
  const m = guardable({ ...d, id: deps.nuevoId(), creada: deps.ahora(), origen: "muse" });
  return json({ status: "created", meta: await deps.crear(m) }, 201);
}
async function editar(id, cuerpo, cuentas, deps) {
  const otras = await deps.listar();
  const previa = await deps.leer(id);
  if (!previa) return noEncontrada();
  if ("tipo" in cuerpo && cuerpo.tipo !== previa.tipo)
    return invalido("No se puede cambiar el tipo de una meta; b\xF3rrala y crea otra.");
  const r = conCampos(previa, cuerpo, cuentas, deps.hoy, true);
  if ("error" in r) return invalido(r.error);
  let m = { ...r.ok, id, creada: previa.creada, origen: previa.origen };
  if (m.origen === void 0) delete m.origen;
  if ("logrado" in cuerpo) {
    const error2 = logradoError(m);
    if (error2) return invalido(error2);
  }
  if ("sumar" in cuerpo) {
    if (cuerpo.sumar !== 1 && cuerpo.sumar !== -1) return invalido("sumar debe ser 1 o -1.");
    if (m.tipo !== "habito" || m.veces === void 0) return invalido("Solo un h\xE1bito con veces se puede sumar.");
    if (typeof m.veces !== "number" || m.hechas !== void 0 && typeof m.hechas !== "number")
      return invalido("Las veces deben ser un n\xFAmero entero de 1 a 1000.");
    m = sumarVeces(m, cuerpo.sumar);
  }
  if ("registro" in cuerpo) {
    if (m.tipo !== "medida") return invalido("Solo una medida lleva registros.");
    const reg = cuerpo.registro;
    if (!reg || typeof reg !== "object" || Array.isArray(reg))
      return invalido('registro debe ser {"fecha":"AAAA-MM-DD","valor":78.5}; la fecha es opcional.');
    const fecha = reg.fecha ?? deps.hoy;
    const valor = numero(reg.valor);
    if (!fechaValida(fecha)) return invalido("La fecha de cada medida debe ser AAAA-MM-DD.");
    if (!numeroMedida(valor)) return invalido("Los n\xFAmeros de una medida van de 0 a 1,000,000, con hasta 2 decimales.");
    m = conRegistro(m, { fecha, valor });
  }
  const error = errorAlEditar(m, previa, otras, cuentas);
  if (error) return invalido(error);
  m = guardable(m);
  const guardada = payloadMeta(m) === payloadMeta(previa) ? previa : await deps.escribir(m);
  return json({ status: "updated", meta: guardada }, 200);
}
async function borrar(id, deps) {
  return await deps.borrar(id) ? json({ status: "deleted" }, 200) : noEncontrada();
}
async function atender(req, cuentas, deps) {
  const metodo = req.method.toUpperCase();
  if (metodo === "GET") return json({ metas: await deps.listar() }, 200);
  if (metodo === "POST" || metodo === "PATCH") {
    const c = await cuerpoDe(req);
    if (c instanceof Response) return c;
    if (metodo === "POST") return crear(c, cuentas, deps);
    const id = idDe(req);
    if (id === "no-existe") return noEncontrada();
    if ("error" in id) return json({ error: id.error }, 400);
    return editar(id.ok, c, cuentas, deps);
  }
  if (metodo === "DELETE") {
    const id = idDe(req);
    if (id === "no-existe") return noEncontrada();
    if ("error" in id) return json({ error: id.error }, 400);
    await deps.listar();
    return borrar(id.ok, deps);
  }
  return json({ error: "M\xE9todo no permitido; usa GET, POST, PATCH o DELETE." }, 405, { Allow: PERMITIDOS });
}
async function manejarMetas(req, deps) {
  const metodo = req.method.toUpperCase();
  const registrar = (status) => console.error(`Metas: ${metodo} ${status}`);
  const secreto = secretoDe(req, deps.userId);
  if (secreto === null) return noAutorizado();
  let cuentas;
  let guardado;
  try {
    const settings = readSettings(await deps.leerPrefs());
    guardado = settings.apiToken?.hash;
    cuentas = settings.finanzas.cuentas;
  } catch {
    registrar(502);
    return json({ error: "No se pudo verificar el token." }, 502);
  }
  const hash = createHash("sha256").update(secreto).digest("hex");
  if (!guardado || !secretoIgual(hash, guardado)) return noAutorizado();
  try {
    return await atender(req, cuentas, deps);
  } catch (err) {
    if (err instanceof Error && err.message === SIN_TABLA_METAS) {
      registrar(500);
      return json({ error: SIN_TABLA_METAS }, 500);
    }
    registrar(502);
    return json({ error: "No pude leer o guardar tus metas en miconta; intenta de nuevo." }, 502);
  }
}

// api-src/v1/metas.ts
var VARIABLES = ["APPWRITE_ENDPOINT", "APPWRITE_PROJECT_ID", "APPWRITE_API_KEY", "MICONTA_USER_ID"];
async function manejar(req) {
  const falta = faltante(process.env, VARIABLES);
  if (falta)
    return new Response(JSON.stringify({ error: `Falta configurar ${falta}.` }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  const e = process.env;
  const env = {
    endpoint: e.APPWRITE_ENDPOINT,
    project: e.APPWRITE_PROJECT_ID,
    key: e.APPWRITE_API_KEY,
    userId: e.MICONTA_USER_ID
  };
  const filas2 = filasMetas(env);
  return manejarMetas(req, {
    userId: env.userId,
    hoy: hoyMexico(),
    leerPrefs: () => leerPrefs(env),
    ...filas2,
    // Mismo formato que acepta Appwrite como id de fila (≤ 36, sin símbolos al inicio).
    nuevoId: () => randomBytes(10).toString("hex"),
    ahora: () => (/* @__PURE__ */ new Date()).toISOString()
  });
}
export {
  manejar as DELETE,
  manejar as GET,
  manejar as PATCH,
  manejar as POST,
  manejar as PUT
};
