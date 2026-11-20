"use strict";
const fechas = require("./fechas-estados");
function presentar(fila, propietario = {}, ahora = new Date()) {
  const temporal = fila.tipo === "evento" ? fechas.estadoEvento(fila, ahora) : fila.tipo === "cupon" ? fechas.estadoCupon(fila, ahora) : null;
  let estadoActual = "No aplica";
  if (fila.tipo === "servicio") estadoActual = fechas.estadoServicio(fila, ahora);
  if (fila.tipo === "evento") estadoActual = fechas.etiquetaEvento(fila, ahora);
  if (fila.tipo === "cupon") {
    const vigencia = fechas.vigenciaCupon(fila, ahora);
    estadoActual = temporal === vigencia ? temporal : temporal + " · " + vigencia;
  }
  const disponible = !fila.moderacionRetirado && (fila.tipo === "evento" ? ["Activo", "Próximo"].includes(temporal) : fila.tipo === "cupon" ? temporal === "Activo" : fila.tipo === "servicio" ? estadoActual === "Activo" : true);
  return {
    id: String(fila._id), codigo: fila.codigo || "", tipo: fila.tipo,
    titulo: String(fila.titulo || "Sin título").slice(0, 160),
    fecha: fila.fecha_creacion || null, estado: fila.estado || "No registrado", estadoActual,
    visibilidad: fila.moderacionRetirado ? "Retirado por moderación" : "Publicado",
    propietario: propietario.entidad || [propietario.nombre, propietario.apellido].filter(Boolean).join(" ") || "Entidad",
    tipoPropietario: propietario.tipo || "Sin tipo", interacciones: Number(fila.interacciones || 0),
    impulsoActivo: Boolean(disponible && fila.destacado && fila.impulsoFin && new Date(fila.impulsoFin) > ahora),
    impulsoFin: fila.impulsoFin || null
  };
}
module.exports = { presentar };
