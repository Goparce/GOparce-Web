"use strict";
function claveOperacion(req) {
  const valor = req.headers?.["x-idempotency-key"];
  if (valor === undefined) return null; // Compatibilidad con clientes anteriores.
  if (typeof valor !== "string" || !/^[A-Za-z0-9-]{16,80}$/.test(valor)) {
    throw Object.assign(new Error("Identificador de confirmación inválido"), { estado: 400 });
  }
  return valor;
}
async function confirmarCupon({ Modelo, adquisicion, tokenHash, limite, clave, ahora = new Date() }) {
  const identidad = { _id: adquisicion._id, tokenHash, tokenExpiraEn: { $gt: ahora } };
  const repeticion = clave ? { ...identidad, "historialRedenciones.operacionClave": clave } : null;
  if (repeticion) {
    const anterior = await Modelo.findOne(repeticion);
    if (anterior) return anterior;
  }
  const filtro = { ...identidad, redenciones: { $lt: limite } };
  if (clave) filtro["historialRedenciones.operacionClave"] = { $ne: clave };
  const registro = { entidad_id: "sin_sesion_qr", canal: "qr_publico", fecha: ahora };
  if (clave) registro.operacionClave = clave;
  const actualizado = await Modelo.findOneAndUpdate(filtro, {
    $inc: { redenciones: 1 }, $push: { historialRedenciones: registro }
  }, { new: true });
  return actualizado || (repeticion ? await Modelo.findOne(repeticion) : null);
}
async function confirmarBeneficio({ Modelo, tokenHash, clave, ahora = new Date() }) {
  const repeticion = clave ? { tokenHash, estado: "usado", confirmacionOperacion: clave, tokenExpiraEn: { $gt: ahora } } : null;
  if (repeticion) {
    const anterior = await Modelo.findOne(repeticion);
    if (anterior) return anterior;
  }
  const cambios = { estado: "usado", usadoEn: ahora, confirmacionCanal: "qr_publico" };
  if (clave) cambios.confirmacionOperacion = clave;
  const actualizado = await Modelo.findOneAndUpdate({
    tokenHash, estado: "activo", tokenExpiraEn: { $gt: ahora },
    $or: [{ expiraBeneficioEn: { $exists: false } }, { expiraBeneficioEn: null }, { expiraBeneficioEn: { $gt: ahora } }]
  }, { $set: cambios }, { new: true });
  return actualizado || (repeticion ? await Modelo.findOne(repeticion) : null);
}
module.exports = { claveOperacion, confirmarCupon, confirmarBeneficio };
