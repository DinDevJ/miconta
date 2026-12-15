// Aplica el tema guardado antes del primer render para que no parpadee.
// Replica readTema/temaAttr de src/theme.ts: si cambia una, cambiar la otra.
;(function () {
  try {
    var raw = localStorage.getItem('miconta-tema')
    if (raw === 'claro') document.documentElement.setAttribute('data-theme', 'light')
    else if (raw === 'oscuro') document.documentElement.setAttribute('data-theme', 'dark')
  } catch (e) {
    /* localStorage bloqueado: se usa el tema del sistema */
  }
})()
