"use strict";
const prefijos = Object.freeze({ usuarios: "USR", eventos: "EVT", noticias: "NOT", servicios: "SER", cupons: "CUP" });
const crypto = require("crypto");
const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const indices = new WeakMap();
function claveRegistro(prefijo, id) {
  if (!Object.values(prefijos).includes(prefijo) || !/^[a-f0-9]{24}$/i.test(String(id || ""))) throw new Error("Identificación inválida");
  return prefijo + ":" + String(id).toLowerCase();
}
function generarCodigo(prefijo) {
  if (!Object.values(prefijos).includes(prefijo)) throw new Error("Prefijo inválido");
  let sufijo = "";
  for (let i = 0; i < 5; i++) sufijo += alfabeto[crypto.randomInt(alfabeto.length)];
  return prefijo + "-" + sufijo;
}
async function reservarCodigo(conexion, prefijo, id, generar = generarCodigo) {
  const clave = claveRegistro(prefijo, id);
  const registros = conexion.collection("identificadores_registros");
  const existente = await registros.findOne({ _id: clave });
  if (existente) return existente.codigo;
  if (!indices.has(conexion)) {
    const promesa = registros.createIndex({ codigo: 1 }, { unique: true }).catch(error => { indices.delete(conexion); throw error; });
    indices.set(conexion, promesa);
  }
  await indices.get(conexion);
  for (let intento = 0; intento < 30; intento++) {
    const codigo = generar(prefijo);
    if (!new RegExp("^" + prefijo + "-[" + alfabeto + "]{5}$").test(codigo)) throw new Error("Código inválido");
    try {
      const registro = await registros.findOneAndUpdate({ _id: clave }, { $setOnInsert: { codigo } }, { upsert: true, returnDocument: "after", includeResultMetadata: false });
      return registro.codigo;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const registro = await registros.findOne({ _id: clave });
      if (registro) return registro.codigo;
    }
  }
  throw new Error("No se pudo reservar un código único; vuelve a intentar.");
}
function campo() { return { type: String, required: true, immutable: true }; }
function esquema(schema, prefijo, conexion) {
  schema.index({ codigo: 1 });
  schema.pre("validate", async function () {
    if (this.isNew) this.codigo = await reservarCodigo(conexion, prefijo, this._id);
  });
  return schema;
}
async function actualizarColeccion(coleccion, prefijo, aplicar = false, conexion) {
  let revisados = 0, pendientes = 0, actualizados = 0;
  for await (const item of coleccion.find({}, { projection: { _id: 1, codigo: 1, codigoAnterior: 1 } }).sort({ _id: 1 })) {
    revisados++;
    const reservado = await conexion.collection("identificadores_registros").findOne({ _id: claveRegistro(prefijo, item._id) });
    if (reservado && item.codigo === reservado.codigo) continue;
    pendientes++;
    if (!aplicar) continue;
    const codigo = await reservarCodigo(conexion, prefijo, item._id);
    const cambios = { codigo };
    if (item.codigo && !item.codigoAnterior) cambios.codigoAnterior = item.codigo;
    // No sobrescribir un cambio concurrente: la siguiente ejecución lo revisará.
    const filtro = { _id: item._id, codigo: Object.hasOwn(item, "codigo") ? item.codigo : { $exists: false } };
    const resultado = await coleccion.updateOne(filtro, { $set: cambios });
    actualizados += resultado.modifiedCount;
  }
  return { revisados, pendientes, actualizados };
}
module.exports = { prefijos, generarCodigo, reservarCodigo, campo, esquema, actualizarColeccion };
