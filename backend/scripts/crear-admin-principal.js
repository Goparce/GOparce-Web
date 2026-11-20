"use strict";

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { reservarCodigo } = require("../codigos-identificacion");
const readline = require("readline");

const uri = process.env.MONGODB_URI || "";
const uriPermitida = "mongodb://127.0.0.1:27017/goparce_pruebas";
const permisos = [
  "planes:leer",
  "planes:editar",
  "usuarios:leer",
  "usuarios:editar",
  "contenido:moderar",
  "estadisticas:leer"
];

function preguntar(texto) {
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => terminal.question(texto, respuesta => {
    terminal.close();
    resolve(respuesta.trim());
  }));
}

function preguntarClaveOculta(texto) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Ejecuta este script desde una consola interactiva de PowerShell."));
  }
  return new Promise((resolve, reject) => {
    let clave = "";
    const stdin = process.stdin;
    process.stdout.write(texto);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const alRecibir = tecla => {
      for (const caracter of tecla) {
        if (caracter === "\u0003") {
          stdin.setRawMode(false);
          stdin.removeListener("data", alRecibir);
          process.stdout.write("\n");
          reject(new Error("Proceso cancelado."));
          return;
        }
        if (caracter === "\r" || caracter === "\n") {
          stdin.setRawMode(false);
          stdin.removeListener("data", alRecibir);
          process.stdout.write("\n");
          resolve(clave);
          return;
        }
        if (caracter === "\u007f" || caracter === "\b") clave = clave.slice(0, -1);
        else if (caracter >= " ") clave += caracter;
      }
    };
    stdin.on("data", alRecibir);
  });
}

async function main() {
  if (uri !== uriPermitida) {
    throw new Error("Por seguridad, MONGODB_URI debe ser exactamente la base local goparce_pruebas.");
  }
  await mongoose.connect(uri);
  const usuarios = mongoose.connection.collection("usuarios");
  if (await usuarios.findOne({ tipo: "administrador" })) {
    throw new Error("Ya existe una cuenta administradora; no se creó otra.");
  }

  const nombre = await preguntar("Nombre del administrador: ");
  const correo = (await preguntar("Correo del administrador: ")).toLowerCase();
  const clave = await preguntarClaveOculta("Contraseña (mínimo 12 caracteres; no se mostrará): ");
  const confirmacion = await preguntarClaveOculta("Repite la contraseña: ");
  if (clave !== confirmacion) throw new Error("Las contraseñas no coinciden.");
  if (nombre.length < 2 || nombre.length > 80) throw new Error("El nombre debe tener entre 2 y 80 caracteres.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) throw new Error("El correo no es válido.");
  if (clave.length < 12) throw new Error("La contraseña debe tener al menos 12 caracteres.");
  if (await usuarios.findOne({ $expr: { $eq: [{ $toLower: "$correo" }, correo] } })) {
    throw new Error("Ese correo ya pertenece a otra cuenta de prueba. Usa otro correo para mantener la cuenta separada.");
  }

  const password = await bcrypt.hash(clave, 12);
  const _id = new mongoose.Types.ObjectId();
  const resultado = await usuarios.insertOne({
    _id,
    codigo: await reservarCodigo(mongoose.connection, "USR", _id),
    tipo: "administrador",
    rolAdmin: "superadmin",
    permisosAdmin: permisos,
    nombre,
    apellido: "",
    correo,
    password,
    fecha_creacion: new Date()
  });
  console.log("Cuenta administrativa de pruebas creada.");
  console.log("ID:", String(resultado.insertedId));
  console.log("Usa el login privado admin-login.html. No compartas la contraseña.");
}

main()
  .catch(error => {
    console.error("No se pudo crear la cuenta:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });