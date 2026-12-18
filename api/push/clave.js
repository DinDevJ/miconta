// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.

// src/model.ts
var CASH_LIMIT = 2000n * 1000000n * 1000000n;

// src/movimientos.ts
var MEXICO = -6 * 36e5;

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
function faltante(env, nombres) {
  return nombres.find((n) => !env[n]) ?? null;
}

// api-src/push/clave.ts
var VARIABLES = ["VAPID_PUBLIC_KEY"];
async function GET() {
  const falta = faltante(process.env, VARIABLES);
  const [cuerpo, status] = falta ? [{ error: `Falta configurar ${falta}.` }, 500] : [{ clave: process.env.VAPID_PUBLIC_KEY }, 200];
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
export {
  GET
};
