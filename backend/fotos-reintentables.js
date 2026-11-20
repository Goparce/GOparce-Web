"use strict";
const crypto = require("node:crypto");
function fallo(mensaje, estado) { return Object.assign(new Error(mensaje), { estado }); }
async function guardarFoto({ FotoPublicacion, Modelo, publicacion, usuarioId, tipo, mimeType, data, clave, maxFotos }) {
  if (clave && !/^[a-f0-9-]{36}$/i.test(clave)) throw fallo("Identificador de foto no válido", 400);
  // La misma operación produce el mismo ObjectId, sin índices ni migraciones adicionales.
  const id = clave ? crypto.createHash("sha256").update(usuarioId + ":" + tipo + ":" + publicacion._id + ":" + clave).digest("hex").slice(0, 24) : null;
  let foto = id ? await FotoPublicacion.findById(id) : null;
  let reutilizada = Boolean(foto);
  if (!foto) {
    if ((publicacion.fotos || []).length >= maxFotos) throw fallo(`Esta publicación alcanzó el máximo de ${maxFotos} fotos`, 409);
    try {
      foto = await FotoPublicacion.create({ ...(id ? { _id: id } : {}), tipo, publicacion_id: publicacion._id, usuario_id: usuarioId, mimeType, data });
    } catch (error) {
      if (!id || error.code !== 11000) throw error;
      foto = await FotoPublicacion.findById(id); reutilizada = true;
      if (!foto) throw error;
    }
  }
  if (String(foto.usuario_id) !== usuarioId || String(foto.publicacion_id) !== String(publicacion._id) || foto.tipo !== tipo || foto.mimeType !== mimeType || !Buffer.from(foto.data).equals(data)) {
    throw fallo("La operación corresponde a otro archivo. Vuelve a seleccionar la foto.", 409);
  }
  const url = `/publicaciones/${tipo}/${publicacion._id}/fotos/${foto._id}`;
  const actualizado = await Modelo.updateOne({
    _id: publicacion._id, usuario_id: usuarioId, fotos: { $ne: url },
    $expr: { $lt: [{ $size: { $ifNull: ["$fotos", []] } }, maxFotos] }
  }, { $addToSet: { fotos: url } });
  const actual = await Modelo.findById(publicacion._id).select("fotos").lean();
  if (!actual) throw fallo("Publicación no encontrada", 404);
  if (!(actual.fotos || []).includes(url)) {
    // Con el cupo completo no puede enlazarse esta foto; limpiar solo ese rechazo confirmado.
    if (actual.fotos.length >= maxFotos) await FotoPublicacion.deleteOne({ _id: foto._id });
    throw fallo(`Esta publicación alcanzó el máximo de ${maxFotos} fotos`, 409);
  }
  return { foto: url, total: actual.fotos.length, maxFotos, reutilizada: reutilizada || actualizado.modifiedCount !== 1 };
}
module.exports = { guardarFoto };
