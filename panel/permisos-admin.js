(function () {
  "use strict";
  let sesion = null;
  const accesos = {
    "admin-web.html": ["web:leer"],
    "admin-crm.html": ["crm:leer"],
    "admin-beta.html": ["beta:leer"],
    "admin-planes.html": ["planes:leer"],
    "admin-entidades.html": ["planes:leer"],
    "admin-impulsos-notificaciones.html": ["estadisticas:leer"],
    "admin-publicaciones.html": ["estadisticas:leer"],
    "admin-puntos-beneficios.html": ["estadisticas:leer"],
    "admin-puntos.html": ["puntos:leer"],
    "admin-recompensas.html": ["recompensas:leer"],
    "admin-usuarios.html": ["usuarios:leer"],
    "admin-identidad.html": ["identidad:revisar"],
    "admin-moderacion.html": ["contenido:moderar", "identidad:revisar"]
  };
  function configurar(datos) { sesion = datos; }
  function puede(permiso) { return Boolean(sesion && (sesion.rolAdmin === "superadmin" || (sesion.permisosAdmin || []).includes(permiso))); }
  function acceso(destino) { return Object.hasOwn(accesos, destino) && accesos[destino].some(puede); }
  function menu(host) {
    for (const enlace of host.querySelectorAll("a.admin-module-link")) enlace.hidden = !acceso(enlace.getAttribute("href"));
    const estadisticas = host.querySelector(".admin-stats");
    if (estadisticas) estadisticas.hidden = !puede("estadisticas:leer");
  }
  function soloLectura(host) {
    for (const control of host.querySelectorAll("input, select, textarea, button")) control.disabled = true;
  }
  window.GPAdmin = { configurar, puede, acceso, menu, soloLectura };
})();
