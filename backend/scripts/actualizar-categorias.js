"use strict";
const path = require("node:path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const cambios = [
  ["CAT-001", "Gastronomía", "🍽️", ["Comida rápida", "Vegano", "Postres", "Cervecería", "Restaurantes", "Cafés", "Mercados gastronómicos", "Degustaciones", "Ruta gastronómica"]],
  ["CAT-002", "Arte y cultura", "🎭", ["Teatro", "Exposición de arte", "Danza", "Cine", "Música cultural", "Literatura", "Museos"], ["Cultura"]],
  ["CAT-003", "Vida nocturna", "🌙", ["DJ", "Música en vivo", "Karaoke", "After Party", "Bares", "Terrazas", "Discotecas", "Noches de salsa"]],
  ["CAT-004", "Deporte y bienestar", "🏃", ["Correr", "Aptitud física", "Crossfit", "Torneo", "Clases grupales", "Ciclismo", "Yoga", "Bienestar"], ["Deporte", "Caminata urbana", "Recorrido por la ciudad"]],
  ["CAT-005", "Comunidad y ferias", "🤝", ["Reunión comunitaria", "Taller social", "Actividad ambiental", "Redes de contactos", "Apoyo social", "Ferias de emprendimiento", "Mercados de barrio", "Voluntariado"], ["Comunidad"]],
  ["CAT-006", "Turismo y rutas", "🧭", ["Tour guiado", "Ruta gastronómica", "Ruta histórica", "Experiencia local", "Caminata urbana", "Recorrido por la ciudad", "Rutas patrimoniales"], ["Turismo"]],
  ["CAT-007", "Música y conciertos", "🎵", ["Conciertos", "Festivales de música", "Toques locales", "Sesiones acústicas", "Música en vivo"]],
  ["CAT-008", "Naturaleza y aventura", "🌿", ["Senderismo", "Avistamiento de aves", "Ciclomontañismo", "Experiencias rurales"]],
  ["CAT-009", "Talleres y aprendizaje", "🎨", ["Cocina", "Fotografía", "Artesanías", "Baile", "Talleres prácticos"]]
];

async function actualizar() {
  if (!process.env.MONGODB_URI) throw new Error("Falta MONGODB_URI");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  const catalogo = mongoose.connection.collection("categorias");
  const existentes = await catalogo.find({ _id: { $in: cambios.map(([id]) => id) } }).toArray();
  const porId = new Map(existentes.map(categoria => [categoria._id, categoria]));
  if (!cambios.slice(0, 6).every(([id]) => porId.has(id))) throw new Error("El catálogo esperado no está en esta base");
  for (const [id, nombre] of cambios.slice(6)) {
    if (porId.has(id) && porId.get(id).nombre !== nombre) throw new Error("ID de categoría ya ocupado: " + id);
  }
  const cambiosMongo = cambios.map(([_id, nombre, icono, lista, alias = []]) => {
    const actual = porId.get(_id);
    const comparar = valor => valor.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const claves = new Set([...lista, ...alias].map(comparar));
    const extras = (actual?.subcategorias || []).filter(valor => typeof valor === "string" &&
      !claves.has(comparar(valor)) && !valor.includes("?"));
    return { updateOne: {
      filter: { _id },
      update: {
        $set: { nombre, icono, subcategorias: [...new Set([...lista, ...extras])], alias },
        $setOnInsert: { estado: "activo" }
      },
      upsert: true
    } };
  });
  const resultado = await catalogo.bulkWrite(cambiosMongo);
  const guardadas = await catalogo.find({ _id: { $in: cambios.map(([id]) => id) } }).sort({ _id: 1 }).toArray();
  if (!cambios.every(([id, nombre]) => guardadas.some(categoria => categoria._id === id && categoria.nombre === nombre))) {
    throw new Error("La lectura de verificación no coincide con el catálogo esperado");
  }
  console.log(JSON.stringify({ modificadas: resultado.modifiedCount, nuevas: resultado.upsertedCount,
    categorias: guardadas.map(({ _id, nombre, estado }) => ({ _id, nombre, estado })) }));
}
actualizar().catch(error => { console.error(error.name + ": " + error.message.split("\n")[0]); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
