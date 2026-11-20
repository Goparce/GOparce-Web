(function (raiz, fabrica) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GPFechasEstados = fabrica();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const zona = "America/Bogota";
  const formato = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" });
  function fechaDia(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
    const fecha = new Date(valor + "T00:00:00-05:00");
    if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) return null;
    return fecha;
  }
  function hoyBogota(ahora = new Date()) {
    const partes = Object.fromEntries(formato.formatToParts(ahora).map(p => [p.type, p.value]));
    return fechaDia(partes.year + "-" + partes.month + "-" + partes.day);
  }
  function rango(inicio, fin, ahora) {
    const desde = fechaDia(inicio), hasta = fechaDia(fin), hoy = hoyBogota(ahora);
    if (!desde || !hasta || hasta < desde) return "Fecha por confirmar";
    if (hasta < hoy) return "Vencido";
    if (desde > hoy) return "Programado";
    return "Activo";
  }
  function estadoEvento(evento, ahora = new Date()) {
    if (evento.estado && evento.estado !== "activo") return "Cancelado";
    const estado = rango(evento.fecha, evento.fechaFin || evento.fecha, ahora);
    return estado === "Vencido" ? "Finalizado" : estado === "Programado" ? "Próximo" : estado;
  }
  function etiquetaEvento(evento, ahora = new Date()) {
    const estado = evento.estadoActual || estadoEvento(evento, ahora);
    if (estado !== "Activo") return estado;
    return evento.fecha === (evento.fechaFin || evento.fecha) ? "Hoy" : "Vigente";
  }
  function vigenciaCupon(cupon, ahora = new Date()) {
    return rango(cupon.fechaInicio, cupon.fechaFin, ahora);
  }
  function estadoCupon(cupon, ahora = new Date()) {
    const vigencia = vigenciaCupon(cupon, ahora);
    if (vigencia === "Fecha por confirmar") return vigencia;
    const cantidad = String(cupon.cantidad || "").trim().toLowerCase();
    const ilimitado = ["ilimitado", "ilimitada", "sin limite", "sin límite"].includes(cantidad);
    // Se conserva la prioridad de disponibilidad; la vigencia se informa por separado.
    if (!ilimitado && Number(cupon.adquiridos || 0) >= Number(cupon.cantidad || 0)) return "Agotado";
    return vigencia;
  }
  function duracionServicio(valor) {
    if (!["string", "number"].includes(typeof valor) || !/^[1-4]$/.test(String(valor))) throw Error("Selecciona una duración de 1 a 4 semanas.");
    return Number(valor);
  }
  function vigenciaServicio(semanas, ahora = new Date()) {
    const duracionSemanas = duracionServicio(semanas), inicio = new Date(ahora);
    if (!Number.isFinite(inicio.getTime())) throw Error("Fecha de publicación no válida.");
    return { duracionSemanas, fechaInicioServicio: inicio, fechaFinServicio: new Date(inicio.getTime() + duracionSemanas * 7 * 86400000) };
  }
  function estadoServicio(servicio, ahora = new Date()) {
    if (servicio.fechaFinServicio == null) return "Activo";
    const fin = new Date(servicio.fechaFinServicio);
    if (!Number.isFinite(fin.getTime())) return "Fecha por confirmar";
    return fin <= ahora ? "Finalizado" : "Activo";
  }
  function filtroServiciosVigentes(ahora = new Date()) {
    // null también incluye los registros históricos sin fecha de finalización.
    return { $or: [{ fechaFinServicio: null }, { fechaFinServicio: { $gt: ahora } }] };
  }
  function formatearDia(valor, opciones = {}) {
    const fecha = fechaDia(valor);
    return fecha ? fecha.toLocaleDateString("es-CO", { ...opciones, timeZone: zona }) : "Fecha por confirmar";
  }
  return { fechaDia, hoyBogota, estadoEvento, etiquetaEvento, vigenciaCupon, estadoCupon, formatearDia, duracionServicio, vigenciaServicio, estadoServicio, filtroServiciosVigentes };
});
