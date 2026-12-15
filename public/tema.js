// Aplica el tema guardado antes del primer render para que no parpadee.
// Replica readTema/temaAttr de src/theme.ts: si cambia una, cambiar la otra.
;(function () {
  try {
    var raw = localStorage.getItem('miconta-tema')
    var fijo = null
    if (raw === 'claro') {
      document.documentElement.setAttribute('data-theme', 'light')
      fijo = '#f4f5f9'
    } else if (raw === 'oscuro') {
      document.documentElement.setAttribute('data-theme', 'dark')
      fijo = '#0b0e17'
    }
    // Barra del navegador: el tema elegido manda sobre prefers-color-scheme.
    // El script corre antes de los <meta>, por eso también se aplica al cargar el DOM.
    if (fijo) {
      var barra = function () {
        var metas = document.querySelectorAll('meta[name="theme-color"]')
        for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', fijo)
      }
      barra()
      document.addEventListener('DOMContentLoaded', barra)
    }
  } catch (e) {
    /* localStorage bloqueado: se usa el tema del sistema */
  }
})()
