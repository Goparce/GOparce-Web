"use strict";
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const { prefijos, actualizarColeccion } = require("../codigos-identificacion");
async function main() {
  if (process.argv.slice(2).some(arg => arg !== "--aplicar")) throw new Error("Usa únicamente --aplicar para guardar los cambios.");
  if (!process.env.MONGODB_URI) throw new Error("Falta configurar MONGODB_URI");
  const aplicar = process.argv.includes("--aplicar");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(aplicar ? "Guardando códigos de identificación" : "Vista previa: no se guardan cambios");
  for (const [nombre, prefijo] of Object.entries(prefijos)) {
    const resultado = await actualizarColeccion(mongoose.connection.collection(nombre), prefijo, aplicar, mongoose.connection);
    console.log(nombre, JSON.stringify(resultado));
  }
}
main().catch(error => {
  console.error("No se completó la actualización:", error.name);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
