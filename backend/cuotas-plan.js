"use strict";
function periodoBogota(fecha = new Date()) {
  const local = new Date(fecha.getTime() - 5 * 3600000);
  const anio = local.getUTCFullYear(), mes = local.getUTCMonth();
  return { mes: `${anio}-${String(mes + 1).padStart(2, "0")}`, desde: new Date(Date.UTC(anio, mes, 1, 5)), hasta: new Date(Date.UTC(anio, mes + 1, 1, 5)) };
}
function claveCuota(usuarioId, tipo, clase, fecha) { return [usuarioId, clase, tipo, periodoBogota(fecha).mes].join(":"); }
async function reservar({ Cuota, clave, token, limite, contarHistoricos }) {
  await Cuota.init();
  let cuota = await Cuota.findById(clave).lean();
  if (!cuota) {
    const historicos = await contarHistoricos();
    try { cuota = await Cuota.create({ _id: clave, historicos, reservas: [], devueltas: [] }); }
    catch (error) { if (error.code !== 11000) throw error; }
  }
  const tokenTexto = String(token);
  const filtro = { _id: clave };
  if (limite != null) filtro.$or = [
    { reservas: tokenTexto },
    { $expr: { $lt: [{ $add: ["$historicos", { $size: "$reservas" }] }, limite] } }
  ];
  const actual = await Cuota.findOneAndUpdate(filtro, { $addToSet: { reservas: tokenTexto } }, { new: true });
  if (actual) return { permitido: true, usados: actual.historicos + actual.reservas.length, limite };
  const llena = await Cuota.findById(clave).lean();
  return { permitido: false, usados: llena ? llena.historicos + llena.reservas.length : 0, limite };
}
async function liberar({ Cuota, clave, token, historica = false }) {
  const tokenTexto = String(token);
  const retirada = await Cuota.updateOne({ _id: clave, reservas: tokenTexto }, { $pull: { reservas: tokenTexto }, $addToSet: { devueltas: tokenTexto } });
  if (retirada.modifiedCount || !historica) return;
  // El consumo anterior al despliegue se incluyó en la base; devolverlo una sola vez.
  await Cuota.updateOne({ _id: clave, historicos: { $gt: 0 }, devueltas: { $ne: tokenTexto } }, { $inc: { historicos: -1 }, $addToSet: { devueltas: tokenTexto } });
}
module.exports = { periodoBogota, claveCuota, reservar, liberar };
