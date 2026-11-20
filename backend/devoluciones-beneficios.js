"use strict";
async function devolverStock({ Recompensa, CanjeRecompensa, canje }) {
  // Descuento y marca de operación se escriben en el mismo documento de inventario.
  const filtro = { _id: canje.recompensa_id, devolucionesStock: { $ne: canje._id } };
  const resultado = await Recompensa.updateOne(filtro, [{ $set: {
    cantidadCanjeada: { $max: [0, { $subtract: [{ $ifNull: ["$cantidadCanjeada", 0] }, 1] }] },
    devolucionesStock: { $concatArrays: [{ $ifNull: ["$devolucionesStock", []] }, [canje._id]] }
  } }], { updatePipeline: true });
  if (!resultado.matchedCount && !await Recompensa.exists({ _id: canje.recompensa_id, devolucionesStock: canje._id })) {
    throw Error("No se encontró el beneficio para confirmar la devolución de stock");
  }
  await CanjeRecompensa.updateOne({ _id: canje._id, estado: "vencido" }, { $set: { stockDevuelto: true } });
}
module.exports = { devolverStock };
