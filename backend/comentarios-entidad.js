"use strict";
const motivos = ["Spam", "Contenido ofensivo", "Información engañosa", "Datos personales", "Otro"];
function textoRespuesta(valor) {
  if (typeof valor !== "string" || !valor.trim() || valor.trim().length > 1500) {
    const error = new Error("Escribe una respuesta de hasta 1500 caracteres."); error.estado = 400; throw error;
  }
  return valor.trim();
}
function instalar(app, { mongoose, Evento, ComentarioEvento, Usuario, autenticarEntidad, exigirIdentidad, exigirPermisoAdmin }) {
  const Reporte = mongoose.model("ReporteComentarioEvento", new mongoose.Schema({
    evento_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    comentario_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    entidad_id: { type: String, required: true },
    motivo: { type: String, enum: motivos, required: true },
    detalle: { type: String, maxlength: 500, default: "" },
    estado: { type: String, enum: ["pendiente", "revisado"], default: "pendiente", index: true },
    decision: { type: String, default: "" },
    revisadoPor: String, fechaRevision: Date,
    fecha: { type: Date, default: Date.now }
  }, { collection: "reportes_comentarios_eventos", versionKey: false }));
  Reporte.schema.index({ comentario_id: 1, entidad_id: 1 }, { unique: true });
  Reporte.schema.index({ estado: 1, _id: -1 });
  function fallo(mensaje, estado) { const error = new Error(mensaje); error.estado = estado; throw error; }
  function id(valor) { if (typeof valor !== "string" || !/^[a-f0-9]{24}$/i.test(valor) || !mongoose.Types.ObjectId.isValid(valor)) fallo("La publicación o el comentario no es válido.", 400); }
  async function propietario(req, conComentario = false) {
    id(req.params.eventoId);
    const evento = await Evento.findById(req.params.eventoId).select("usuario_id titulo moderacionRetirado").lean();
    if (!evento) fallo("No encontramos el evento.", 404);
    if (String(evento.usuario_id) !== String(req.usuarioAuth.sub)) fallo("Solo puedes gestionar comentarios de tus eventos.", 403);
    if (evento.moderacionRetirado) fallo("El evento está retirado por moderación.", 409);
    if (!conComentario) return { evento };
    id(req.params.comentarioId);
    const comentario = await ComentarioEvento.findOne({ _id: req.params.comentarioId, evento_id: evento._id, moderacionRetirado: { $ne: true } }).lean();
    if (!comentario) fallo("El comentario ya no está disponible.", 404);
    return { evento, comentario };
  }
  const ruta = accion => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { await accion(req, res); }
    catch (error) { if (!error.estado) console.error("Error gestionando comentarios de entidad:", error.code || error.name); res.status(error.estado || 503).json({ error: error.estado ? error.message : "No pudimos completar la operación. Conservamos tus datos; vuelve a intentarlo." }); }
  };
  app.get("/entidad/eventos/:eventoId/comentarios", autenticarEntidad, ruta(async (req, res) => {
    const { evento } = await propietario(req);
    const limite = 20;
    const filtro = { evento_id: evento._id, moderacionRetirado: { $ne: true } };
    if (req.query.cursor) {
      let cursor;
      try { cursor = JSON.parse(Buffer.from(String(req.query.cursor), "base64url").toString()); } catch (_) { fallo("Actualiza la lista de comentarios.", 400); }
      if (!Array.isArray(cursor) || cursor.length !== 2 || typeof cursor[0] !== "string" || !Number.isFinite(Date.parse(cursor[0]))) fallo("Actualiza la lista de comentarios.", 400);
      id(cursor[1]);const fecha = new Date(cursor[0]);
      filtro.$or = [{ fecha_creacion: { $lt: fecha } }, { fecha_creacion: fecha, _id: { $lt: cursor[1] } }];
    }
    const encontrados = await ComentarioEvento.find(filtro).sort({ fecha_creacion: -1, _id: -1 }).limit(limite + 1).lean();
    const hayMas = encontrados.length > limite, pagina = encontrados.slice(0, limite);
    const reportes = pagina.length ? await Reporte.find({ comentario_id: { $in: pagina.map(c => c._id) }, entidad_id: String(req.usuarioAuth.sub) }).select("comentario_id estado decision").lean() : [];
    const porId = new Map(reportes.map(r => [String(r.comentario_id), r]));
    const ultimo = pagina[pagina.length - 1];
    res.json({ comentarios: pagina.map(c => ({ _id: c._id, nombre_usuario: c.nombre_usuario, texto: c.texto, fotos: c.fotos || [], fecha_creacion: c.fecha_creacion, respuestaEntidad: c.respuestaEntidad || null, reporte: porId.has(String(c._id)) ? { estado: porId.get(String(c._id)).estado, decision: porId.get(String(c._id)).decision } : null })), hayMas,
      siguienteCursor: hayMas && ultimo ? Buffer.from(JSON.stringify([new Date(ultimo.fecha_creacion).toISOString(), String(ultimo._id)])).toString("base64url") : null });
  }));
  app.put("/entidad/eventos/:eventoId/comentarios/:comentarioId/respuesta", autenticarEntidad, exigirIdentidad, ruta(async (req, res) => {
    const texto = textoRespuesta(req.body?.texto);
    const { evento, comentario } = await propietario(req, true);
    const entidad = await Usuario.findById(req.usuarioAuth.sub).select("entidad").lean();
    if (!entidad) fallo("Tu cuenta ya no está disponible.", 401);
    const respuesta = { texto, entidad_id: String(req.usuarioAuth.sub), nombre: String(entidad.entidad || "Organizador").slice(0, 160), fecha: new Date() };
    const resultado = await ComentarioEvento.findOneAndUpdate({ _id: comentario._id, evento_id: evento._id, moderacionRetirado: { $ne: true } }, { $set: { respuestaEntidad: respuesta } }, { new: true, runValidators: true }).lean();
    if (!resultado) fallo("El comentario ya no está disponible.", 409);
    res.json({ respuestaEntidad: resultado.respuestaEntidad });
  }));
  app.post("/entidad/eventos/:eventoId/comentarios/:comentarioId/reporte", autenticarEntidad, ruta(async (req, res) => {
    const { evento, comentario } = await propietario(req, true);
    const motivo = req.body?.motivo, detalle = typeof req.body?.detalle === "string" ? req.body.detalle.trim() : "";
    if (!motivos.includes(motivo) || detalle.length > 500 || (motivo === "Otro" && !detalle)) fallo("Selecciona un motivo y explica el reporte si eliges Otro.", 400);
    const reporte = await Reporte.findOneAndUpdate({ comentario_id: comentario._id, entidad_id: String(req.usuarioAuth.sub) }, { $setOnInsert: { evento_id: evento._id, motivo, detalle, estado: "pendiente", fecha: new Date() } }, { upsert: true, new: true, runValidators: true }).lean();
    res.status(201).json({ estado: reporte.estado, decision: reporte.decision || "", mensaje: reporte.estado === "pendiente" ? "Reporte enviado a revisión." : "Este comentario ya fue revisado." });
  }));
  app.get("/admin/comentarios-reportados", exigirPermisoAdmin("contenido:moderar"), ruta(async (req, res) => {
    const estado = req.query.estado || "pendiente";
    if (!["pendiente", "revisado"].includes(estado)) fallo("Selecciona un estado válido.", 400);
    const filtro = { estado };
    if (req.query.cursor) { id(req.query.cursor); filtro._id = { $lt: req.query.cursor }; }
    const encontrados = await Reporte.find(filtro).sort({ _id: -1 }).limit(51).lean(), pagina = encontrados.slice(0, 50);
    const comentarios = pagina.length ? await ComentarioEvento.find({ _id: { $in: pagina.map(r => r.comentario_id) } }).select("texto nombre_usuario moderacionRetirado").lean() : [];
    const eventos = pagina.length ? await Evento.find({ _id: { $in: pagina.map(r => r.evento_id) } }).select("titulo codigo").lean() : [];
    const porComentario = new Map(comentarios.map(c => [String(c._id), c])), porEvento = new Map(eventos.map(e => [String(e._id), e]));
    res.json({ reportes: pagina.map(r => ({ ...r, comentario: porComentario.get(String(r.comentario_id)) || null, evento: porEvento.get(String(r.evento_id)) || null })), siguienteCursor: encontrados.length > 50 ? String(pagina[pagina.length - 1]._id) : null });
  }));
  app.put("/admin/comentarios-reportados/:id/conservar", exigirPermisoAdmin("contenido:moderar"), ruta(async (req, res) => {
    id(req.params.id);
    const reporte = await Reporte.findById(req.params.id).lean();
    if (!reporte) fallo("No encontramos el reporte.", 404);
    const comentario = await ComentarioEvento.findById(reporte.comentario_id).select("moderacionRetirado").lean();
    if (!comentario || comentario.moderacionRetirado) fallo("El comentario fue retirado. Actualiza la moderación.", 409);
    const actualizado = await Reporte.findOneAndUpdate({ _id: reporte._id, estado: "pendiente" }, { $set: { estado: "revisado", decision: "conservado", revisadoPor: String(req.usuarioAuth.sub), fechaRevision: new Date() } }, { new: true }).lean();
    if (!actualizado) fallo("El reporte ya fue revisado. Actualiza la lista.", 409);
    res.json({ mensaje: "Revisión registrada. El comentario se conserva." });
  }));
  return Reporte;
}
module.exports = { instalar, textoRespuesta, motivos };
