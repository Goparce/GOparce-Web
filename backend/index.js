const express = require("express");
require("dotenv").config();
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const path = require("path");
const instalarRecuperacion = require("./recuperacion-clave");
const instalarIdentidad = require("./verificacion-identidad");
const { initializeApp, applicationDefault, getApps } = require("firebase-admin/app");
const { getMessaging } = require("firebase-admin/messaging");

const { validarPublicacion, datosRegistro, informacionEntidad } = require("./validaciones-panel");
const { guardarFoto } = require("./fotos-reintentables");
const cuotasPlan = require("./cuotas-plan");
const { devolverStock } = require("./devoluciones-beneficios");
const cuentaPrivada = require("./cuenta-privada");
const identificacion = require("./codigos-identificacion");
const paginacionAdmin = require("./paginacion-admin");
const fechasEstados = require("./fechas-estados");
const informePublicaciones = require("./informe-publicaciones");
const canjesQR = require("./canjes-qr");
const app = express();
let institucional;
app.use(cors());
app.use(express.json({ limit: "2mb" }));
// Respuestas comprensibles incluso cuando el JSON falla antes de llegar a la ruta.
app.use((error, req, res, next) => {
  if (error.type === "entity.parse.failed") return res.status(400).json({ error: "El formulario no tiene un formato válido" });
  if (error.type === "entity.too.large") return res.status(413).json({ error: "El formulario supera el tamaño permitido" });
  return next(error);
});
app.use((req, res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    if (req.body === undefined) req.body = {};
    if (!Buffer.isBuffer(req.body) && (req.body === null || Array.isArray(req.body))) return res.status(400).json({ error: "Envía los campos del formulario como un objeto" });
  }
  return next();
});

let firebaseMessaging = null;
if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  try {
    const firebaseApp = getApps().length ? getApps()[0] : initializeApp({ credential: applicationDefault() });
    firebaseMessaging = getMessaging(firebaseApp);
    console.log("🔔 Firebase Cloud Messaging listo");
  } catch (error) { console.error("FCM no quedó configurado; la bandeja interna seguirá disponible.", error.code || error.name); }
}
const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
if (!process.env.MONGODB_URI) { console.error("Falta configurar MONGODB_URI."); process.exit(1); }
if (!JWT_SECRET) { console.error("Falta configurar JWT_SECRET."); process.exit(1); }

// ================= CONEXIÓN =================
mongoose.connect(process.env.MONGODB_URI)
.then(() => console.log("🔥 Conectado a MongoDB"))
.catch(err => console.log("❌ Error MongoDB:", err));

// ================= GENERADOR CODIGO =================
function generarCodigo(prefijo) {
const caracteres = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
let random = "";
for (let i = 0; i < 6; i++) {
random += caracteres.charAt(Math.floor(Math.random() * caracteres.length));
}
return `${prefijo}-${random}`;
}

// ================= MODELOS =================

// USUARIO
const Usuario = mongoose.model("Usuario", identificacion.esquema(new mongoose.Schema({
tipo: String,
recuperacionHuella: { type: String, select: false },
recuperacionSolicitada: { type: Date, select: false },
recuperacionVence: { type: Date, select: false },
claveRevision: { type: String, select: false },
rolAdmin: { type: String, default: "" },
permisosAdmin: { type: [String], default: [] },
planCodigo: { type: String, default: "gratis" },
limitesPlanPersonalizados: { type: mongoose.Schema.Types.Mixed, default: null },
funcionesPlanPersonalizadas: { type: mongoose.Schema.Types.Mixed, default: null },
planAsignadoPor: String,
planAsignadoEn: Date,
nombre: String,
apellido: String,
cedula: String,
requiereVerificacionIdentidad: { type: Boolean, default: false },
entidad: String,
informacionInternaEntidad: {
  type: new mongoose.Schema({
    actividad: String, actividadOtra: String, puntoFisico: String, modalidad: String,
    departamento: String, ciudad: String, barrio: String, direccion: String,
    tieneNit: String, nit: String, cargo: String, antiguedad: String, sedes: String,
    registradaEn: Date
  }, { _id: false }),
  select: false
},
celular: String,
correo: String,
password: String,
codigo: identificacion.campo("USR"),
codigoAnterior: String,
intereses: [String],
facebook: String,
instagram: String,
tiktok: String,
fotosGaleria: { type: [{ type: mongoose.Schema.Types.ObjectId }], default: [] },
descripcionPublica: { type: String, default: "" },
telefonoContacto: { type: String, default: "" },
correoContacto: { type: String, default: "" },
whatsappContacto: { type: String, default: "" },
sitioWeb: { type: String, default: "" },
estadoPerfil: { type: String, default: "" },
fechaEstadoPerfil: Date,
cambiosCelular: { type: Number, default: 0 },
cambiosCorreo: { type: Number, default: 0 },
fecha_creacion: { type: Date, default: Date.now }
}), "USR", mongoose.connection));
const FotoPublicacion = mongoose.model("FotoPublicacion", new mongoose.Schema({
  tipo: { type: String, required: true },
  publicacion_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  usuario_id: { type: String, required: true },
  mimeType: { type: String, required: true },
  data: { type: Buffer, required: true },
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "fotos_publicaciones", versionKey: false }));
FotoPublicacion.schema.index({ tipo: 1, publicacion_id: 1 });const FotoPerfil = mongoose.model("FotoPerfil", new mongoose.Schema({
  usuario_id: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  mimeType: { type: String, required: true },
  data: { type: Buffer, required: true },
  fecha_actualizacion: { type: Date, default: Date.now }
}));

const FotoGaleriaEntidad = mongoose.model("FotoGaleriaEntidad", new mongoose.Schema({
  usuario_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  mimeType: { type: String, required: true },
  data: { type: Buffer, required: true },
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "fotos_galeria_entidad", versionKey: false }));

const SeguimientoEntidad = mongoose.model("SeguimientoEntidad", new mongoose.Schema({
  seguidor_id: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", required: true },
  entidad_id: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", required: true },
  fecha_creacion: { type: Date, default: Date.now }
}, { versionKey: false }));
SeguimientoEntidad.schema.index({ seguidor_id: 1, entidad_id: 1 }, { unique: true });

// CATEGORIAS
const Categoria = mongoose.model("Categoria", new mongoose.Schema({
_id: String,
nombre: String,
icono: String,
estado: String,
subcategorias: [String],
alias: [String]
}));

// Preferencias seleccionadas durante el registro móvil, separadas del catálogo
// de categorías y de los eventos que un usuario marca como interesantes.
const PreferenciaUsuario = mongoose.model("PreferenciaUsuario", new mongoose.Schema({
  usuario_id: { type: mongoose.Schema.Types.ObjectId, ref: "Usuario", required: true, unique: true },
  categorias: { type: [String], default: [] },
  fecha_actualizacion: { type: Date, default: Date.now }
}, { collection: "preferencias_usuario", versionKey: false }));

// EVENTO
const Evento = mongoose.model("Evento", identificacion.esquema(new mongoose.Schema({
cuotaClave: String,
impulsoOperacion: String,
operacionClave: { type: String, unique: true, sparse: true },
titulo: String,
descripcion: String,
fecha: String,
fechaFin: String,
hora: String,
direccion: String,
lat: Number,
lng: Number,
tipoEvento: String,
tieneCosto: { type: String, default: "no" },
valor: String,
reserva: { type: String, default: "no" },
cupos: String,
usuario_id: String,
codigo: identificacion.campo("EVT"),
codigoAnterior: String,
etiquetas: [String],
interesados: { type: Number, default: 0 },
  fotos: { type: [String], default: [] },
notificaciones: { type: Number, default: 0 },
destacado: { type: Boolean, default: false },
impulsoInicio: Date,
impulsoFin: Date,
estado: { type: String, default: "activo" },
moderacionRetirado: { type: Boolean, default: false },
fecha_creacion: { type: Date, default: Date.now }
}), "EVT", mongoose.connection));
// Comentarios de asistentes en eventos.
const ComentarioEvento = mongoose.model("ComentarioEvento", new mongoose.Schema({
  evento_id: { type: mongoose.Schema.Types.ObjectId, ref: "Evento", required: true, index: true },
  usuario_id: { type: String, required: true, index: true },
  nombre_usuario: { type: String, default: "Turista" },
  texto: { type: String, required: true, maxlength: 3000 },
  fotos: { type: [String], default: [] },
  respuestaEntidad: { type: new mongoose.Schema({
    texto: { type: String, required: true, maxlength: 1500 },
    entidad_id: { type: String, required: true }, nombre: String, fecha: Date
  }, { _id: false }), default: undefined },
  moderacionRetirado: { type: Boolean, default: false },
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "comentarios_eventos", versionKey: false }));
ComentarioEvento.schema.index({ evento_id: 1, fecha_creacion: -1 });
const FotoComentarioEvento = mongoose.model("FotoComentarioEvento", new mongoose.Schema({
  evento_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  comentario_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  usuario_id: { type: String, required: true },
  mimeType: { type: String, required: true },
  data: { type: Buffer, required: true },
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "fotos_comentarios_eventos", versionKey: false }));
// MURO
const Muro = mongoose.model("Muro", new mongoose.Schema({
titulo: String,
descripcion: String,
direccion: String,
lat: Number,
lng: Number,
usuario_id: String,
codigo: String,
moderacionRetirado: { type: Boolean, default: false },
fecha_creacion: { type: Date, default: Date.now }
}));

// SERVICIO
const Servicio = mongoose.model("Servicio", identificacion.esquema(new mongoose.Schema({
cuotaClave: String,
impulsoOperacion: String,
operacionClave: { type: String, unique: true, sparse: true },
titulo: String,
descripcion: String,
etiquetas: [String],
dias: [String],
costo: String,
cupos: String,
link: String,
interesados: { type: Number, default: 0 },
  fotos: { type: [String], default: [] },
fecha_publicacion: Date,
duracionSemanas: { type: Number, min: 1, max: 4, validate: Number.isInteger },
fechaInicioServicio: Date,
fechaFinServicio: { type: Date, index: true },
destacado: { type: Boolean, default: false },
impulsoInicio: Date,
impulsoFin: Date,
usuario_id: String,
codigo: identificacion.campo("SER"),
codigoAnterior: String,
moderacionRetirado: { type: Boolean, default: false },
fecha_creacion: { type: Date, default: Date.now }
}), "SER", mongoose.connection));
// NOTICIA
const Noticia = mongoose.model("Noticia", identificacion.esquema(new mongoose.Schema({
cuotaClave: String,
impulsoOperacion: String,
operacionClave: { type: String, unique: true, sparse: true },
titulo: String,
descripcion: String,
tipo: String,
etiquetas: [String],
link: String,
interesados: { type: Number, default: 0 },
  fotos: { type: [String], default: [] },
fecha_publicacion: Date,
destacado: { type: Boolean, default: false },
impulsoInicio: Date,
impulsoFin: Date,
usuario_id: String,
codigo: identificacion.campo("NOT"),
codigoAnterior: String,
moderacionRetirado: { type: Boolean, default: false },
fecha_creacion: { type: Date, default: Date.now }
}), "NOT", mongoose.connection));
// CUPON
const Cupon = mongoose.model("Cupon", identificacion.esquema(new mongoose.Schema({
cuotaClave: String,
impulsoOperacion: String,
operacionClave: { type: String, unique: true, sparse: true },
nombre: String,
descripcion: String,
tipoPromo: String,
valorPromo: String,
codigo: identificacion.campo("CUP"),
codigoAnterior: String,
fechaInicio: String,
fechaFin: String,
aplica: String,
uso: String,
maxUso: Number,
cantidad: String,
adquiridos: { type: Number, default: 0 },
usuariosAdquiridos: { type: [String], default: [] },
  fotos: { type: [String], default: [] },
destacado: { type: Boolean, default: false },
impulsoInicio: Date,
impulsoFin: Date,
fecha_publicacion: Date,
usuario_id: String,
moderacionRetirado: { type: Boolean, default: false },
fecha_creacion: { type: Date, default: Date.now }
}), "CUP", mongoose.connection));
// Registro del cupón adquirido y sus canjes. El QR contiene un token opaco, no datos personales.
const AdquisicionCupon = mongoose.model("AdquisicionCupon", new mongoose.Schema({
  cupon_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  usuario_id: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  redenciones: { type: Number, default: 0 },
  tokenExpiraEn: Date,
  historialRedenciones: [{ entidad_id: String, canal: String, operacionClave: String, fecha: { type: Date, default: Date.now } }],
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "adquisiciones_cupon", versionKey: false }));
AdquisicionCupon.schema.index({ cupon_id: 1, usuario_id: 1 }, { unique: true });

// Beneficios del catálogo de puntos. El registro de canjes se implementará
// separado para conservar intacto el flujo de cupones de las entidades.
const Recompensa = mongoose.model("Recompensa", new mongoose.Schema({
  nombre: { type: String, required: true, maxlength: 100 },
  tipo: { type: String, required: true, enum: ["descuento", "experiencia", "evento_vip", "producto", "beneficio_goparce"] },
  fuenteTipo: { type: String, default: "goparce", enum: ["goparce", "entidad", "evento", "servicio"] },
  fuenteId: { type: String, default: "" },
  mecanicaPromocion: { type: String, default: "ninguno", enum: ["ninguno", "porcentaje", "valor", "2x1", "4x3"] },
  valorPromocion: { type: Number, default: null, min: 0 },
  descripcion: { type: String, required: true, maxlength: 1200 },
  condiciones: { type: String, default: "", maxlength: 2000 },
  costoPuntos: { type: Number, required: true, min: 1, max: 100000 },
  porcentajeReembolsoVencimiento: { type: Number, default: 60, min: 0, max: 100 },
  proveedorTipo: { type: String, required: true, enum: ["goparce", "entidad"] },
  entidad_id: { type: String, default: "" },
  proveedorNombre: { type: String, default: "GO PARCE", maxlength: 120 },
  campanaConjunta: { type: Boolean, default: false },
  entidadesParticipantes: [{ entidad_id: String, nombre: String }],
  ubicacion: { type: String, default: "", maxlength: 240 },
  cantidadLimitada: { type: Boolean, default: false },
  cantidadTotal: { type: Number, default: null, min: 1 },
  cantidadCanjeada: { type: Number, default: 0, min: 0 },
  devolucionesStock: { type: [mongoose.Schema.Types.ObjectId], default: [], select: false },
  maximoPorUsuario: { type: Number, default: 1, min: 1, max: 100 },
  fechaInicio: Date,
  fechaFin: Date,
  estado: { type: String, default: "borrador", enum: ["borrador", "activo", "pausado", "archivado"] },
  creadoPor: String,
  editadoPor: String,
  historial: [{ administradorId: String, fecha: Date, accion: String, datos: mongoose.Schema.Types.Mixed }],
  fecha_creacion: { type: Date, default: Date.now },
  fecha_edicion: { type: Date, default: Date.now }
}, { collection: "recompensas", versionKey: false }));
Recompensa.schema.index({ estado: 1, fechaInicio: 1, fechaFin: 1 });

// Avisos dentro de la app: un registro por usuario y cada ciclo de impulso.
const NotificacionUsuario = mongoose.model("NotificacionUsuario", new mongoose.Schema({
  usuario_id: { type: String, required: true },
  clave: { type: String, required: true },
  tipoContenido: { type: String, required: true },
  contenidoId: { type: String, required: true },
  entidadId: { type: String, default: "" },
  titulo: { type: String, required: true },
  mensaje: { type: String, required: true },
  entidad: { type: String, default: "Entidad" },
  descripcion: { type: String, default: "" },
  beneficio: { type: String, default: "" },
  codigo: { type: String, default: "" },
  distanciaKm: { type: Number, required: true },
  razon: { type: String, required: true },
  creadaEn: { type: Date, default: Date.now },
  expiraEn: { type: Date, required: true },
  leida: { type: Boolean, default: false }
}, { collection: "notificaciones_usuario", versionKey: false }));
NotificacionUsuario.schema.index({ usuario_id: 1, clave: 1 }, { unique: true });
NotificacionUsuario.schema.index({ expiraEn: 1 }, { expireAfterSeconds: 0 });

// Registro FCM por instalación. El FID nunca se devuelve por la API.
const DispositivoPush = mongoose.model("DispositivoPush", new mongoose.Schema({
  usuario_id: { type: String, required: true, index: true },
  instalacionId: { type: String, required: true, unique: true },
  fid: { type: String, required: true, unique: true },
  habilitado: { type: Boolean, default: true },
  fechaRegistro: { type: Date, default: Date.now },
  ultimaActividad: { type: Date, default: Date.now }
}, { collection: "dispositivos_push", versionKey: false }));
const UbicacionPush = mongoose.model("UbicacionPush", new mongoose.Schema({
  usuario_id: { type: String, required: true, index: true },
  instalacionId: { type: String, required: true, unique: true },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  actualizadaEn: { type: Date, default: Date.now },
  expiraEn: { type: Date, required: true }
}, { collection: "ubicaciones_push", versionKey: false }));
UbicacionPush.schema.index({ expiraEn: 1 }, { expireAfterSeconds: 0 });
// Configuración editable de límites y funciones por plan. Los precios quedan fuera de este bloque.
const ModeracionRegistro = mongoose.model("ModeracionRegistro", new mongoose.Schema({
  tipoContenido: { type: String, required: true },
  contenidoId: { type: String, required: true, index: true },
  propietarioId: { type: String, default: "" },
  accion: { type: String, required: true, enum: ["retirar", "restaurar", "quitar_impulso"] },
  motivo: { type: String, required: true },
  detalle: { type: String, default: "", maxlength: 300 },
  administradorId: { type: String, required: true },
  resultado: { type: String, default: "pendiente", enum: ["pendiente", "completada", "fallida"] },
  fecha: { type: Date, default: Date.now, required: true }
}, { collection: "moderacion_registros", versionKey: false }));
ModeracionRegistro.schema.index({ fecha: -1 });
ModeracionRegistro.schema.index({ tipoContenido: 1, contenidoId: 1, fecha: -1 });
const Plan = mongoose.model("Plan", new mongoose.Schema({
  codigo: { type: String, required: true, unique: true },
  nombre: { type: String, required: true },
  personalizado: { type: Boolean, default: false },
  reglasConfiguradas: { type: Boolean, default: false },
  limites: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  funciones: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  editadoPor: String,
  editadoEn: Date
}, { collection: "planes", versionKey: false }));
const planesBase = [
  { codigo: "gratis", nombre: "Gratis", personalizado: false },
  { codigo: "bronce", nombre: "Bronce", personalizado: false },
  { codigo: "plata", nombre: "Plata", personalizado: false },
  { codigo: "oro", nombre: "Oro", personalizado: false },
  { codigo: "full", nombre: "Full", personalizado: true }
];
const clavesLimitesPublicacion = ["eventos", "servicios", "noticias", "cupones"];
const clavesLimitesImpulso = ["eventos", "servicios", "noticias", "cupones"];
const clavesFuncionesPlan = [
  "crearEventos", "crearServicios", "crearNoticias", "crearCupones", "crearMuro",
  "comentarEventos", "subirFotos", "impulsarEventos", "impulsarServicios",
  "impulsarNoticias", "impulsarCupones"
];
const PlanImpulso = mongoose.model("PlanImpulso", new mongoose.Schema({
  cuotaClave: String,
  usuario_id: { type: String, required: true, index: true },
  tipo: { type: String, required: true },
  publicacion_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  fecha_creacion: { type: Date, default: Date.now, required: true }
}, { collection: "planes_impulsos", versionKey: false }));
PlanImpulso.schema.index({ usuario_id: 1, tipo: 1, fecha_creacion: 1 });
const CuotaPlan = mongoose.model("CuotaPlan", new mongoose.Schema({
  _id: String,
  historicos: { type: Number, required: true, min: 0 },
  reservas: { type: [String], default: [] },
  devueltas: { type: [String], default: [] }
}, { collection: "cuotas_planes", versionKey: false }));
const reglasPuntosPorDefecto = {
  seguirEntidad: { habilitado: true, puntos: 1, periodoLimite: "mes", cantidadLimite: 2 },
  interesEvento: { habilitado: true, puntos: 1, periodoLimite: "semana", cantidadLimite: 5 },
  comentarioEvento: { habilitado: true, puntos: 2, periodoLimite: "semana", cantidadLimite: 5, maximoPorEvento: 1, soloDespuesInicio: true }
};
const ConfiguracionPuntos = mongoose.model("ConfiguracionPuntos", new mongoose.Schema({
  clave: { type: String, required: true, unique: true },
  reglas: { type: mongoose.Schema.Types.Mixed, required: true },
  editadoPor: String,
  editadoEn: Date,
  historial: [{ administradorId: String, fecha: Date, reglas: mongoose.Schema.Types.Mixed }]
}, { collection: "configuracion_puntos", versionKey: false }));
const MovimientoPunto = mongoose.model("MovimientoPunto", new mongoose.Schema({
  usuario_id: { type: String, required: true, index: true },
  clave: { type: String, required: true, unique: true },
  accion: { type: String, required: true },
  referenciaId: { type: String, required: true },
  puntos: { type: Number, required: true, min: -100000, max: 100000 },
  administrador_id: { type: String, default: "" },
  descripcion: { type: String, required: true, maxlength: 180 },
  fecha: { type: Date, default: Date.now, required: true }
}, { collection: "movimientos_puntos", versionKey: false }));
MovimientoPunto.schema.index({ usuario_id: 1, fecha: -1 });
const CanjeRecompensa = mongoose.model("CanjeRecompensa", new mongoose.Schema({
  recompensa_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  usuario_id: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  tokenExpiraEn: { type: Date, required: true },
  costoPuntos: { type: Number, required: true, min: 1 },
  expiraBeneficioEn: Date,
  estado: { type: String, enum: ["activo", "usado", "vencido"], default: "activo", index: true },
  usadoEn: Date,
  confirmacionOperacion: String,
  confirmacionCanal: String,
  reembolsoProcesado: { type: Boolean, default: false },
  stockDevuelto: { type: Boolean, default: false },
  fecha_creacion: { type: Date, default: Date.now }
}, { collection: "canjes_recompensas", versionKey: false }));
CanjeRecompensa.schema.index({ usuario_id: 1, recompensa_id: 1, estado: 1 });
const BloqueoCanjePuntos = mongoose.model("BloqueoCanjePuntos", new mongoose.Schema({
  usuario_id: { type: String, required: true, unique: true },
  propietario: { type: String, required: true },
  expiraEn: { type: Date, required: true }
}, { collection: "bloqueos_canje_puntos", versionKey: false }));
const CuotaPunto = mongoose.model("CuotaPunto", new mongoose.Schema({
  clave: { type: String, required: true, unique: true },
  cantidad: { type: Number, required: true, min: 0 }
}, { collection: "cuotas_puntos", versionKey: false }));

async function reservarCuotaPuntos(clave, maximo, cantidadInicial = 0) {
  let reserva = await CuotaPunto.findOneAndUpdate(
    { clave, cantidad: { $lt: maximo } },
    { $inc: { cantidad: 1 } },
    { new: true }
  );
  if (reserva) return reserva;
  if (cantidadInicial >= maximo) return null;
  try {
    await CuotaPunto.create({ clave, cantidad: cantidadInicial + 1 });
    return { cantidad: cantidadInicial + 1 };
  } catch (error) {
    if (error.code !== 11000) throw error;
    return CuotaPunto.findOneAndUpdate(
      { clave, cantidad: { $lt: maximo } },
      { $inc: { cantidad: 1 } },
      { new: true }
    );
  }
}
async function liberarCuotasPuntos(claves) {
  for (const clave of claves) {
    try { await CuotaPunto.updateOne({ clave, cantidad: { $gt: 0 } }, { $inc: { cantidad: -1 } }); }
    catch (error) { console.error("ERROR LIBERANDO CUOTA DE PUNTOS:", error); }
  }
}
function claveSemanaBogota(fecha) {
  const local = new Date(fecha.getTime() - 5 * 60 * 60 * 1000);
  const diasDesdeLunes = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - diasDesdeLunes);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}-${String(local.getUTCDate()).padStart(2, "0")}`;
}
function inicioSemanaBogota(fecha) {
  const local = new Date(fecha.getTime() - 5 * 60 * 60 * 1000);
  const diasDesdeLunes = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - diasDesdeLunes);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() + 5 * 60 * 60 * 1000);
}
function claveMesBogota(fecha) {
  const local = new Date(fecha.getTime() - 5 * 60 * 60 * 1000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}
function inicioMesBogota(fecha) {
  const local = new Date(fecha.getTime() - 5 * 60 * 60 * 1000);
  local.setUTCDate(1);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() + 5 * 60 * 60 * 1000);
}

// Asigna puntos solo después de confirmar la acción. Las cuotas se reservan
// atómicamente para evitar superar límites con dos solicitudes simultáneas.
async function otorgarPuntos({ usuarioId, accion, referenciaId, descripcion }) {
  const cuotasReservadas = [];
  try {
    const config = await ConfiguracionPuntos.findOne({ clave: "principal" }).lean();
    const reglas = normalizarReglasPuntos(config?.reglas);
    const regla = reglas[accion];
    if (!regla?.habilitado || !regla.puntos) return { puntosOtorgados: 0 };

    const ahora = new Date();
    const referencia = String(referenciaId);
    const claveBase = `${usuarioId}:${accion}:${referencia}`;
    if (accion !== "comentarioEvento" && await MovimientoPunto.exists({ clave: claveBase }))
      return { puntosOtorgados: 0 };

    let ordinal = 1;
    if (!Number.isInteger(regla.cantidadLimite) || regla.cantidadLimite <= 0) return { puntosOtorgados: 0 };
    const esMensual = regla.periodoLimite === "mes";
    const periodo = esMensual ? claveMesBogota(ahora) : claveSemanaBogota(ahora);
    const inicioPeriodo = esMensual ? inicioMesBogota(ahora) : inicioSemanaBogota(ahora);
    const clavePeriodo = accion === "seguirEntidad" && esMensual
      ? `${usuarioId}:${accion}:${periodo}`
      : `${usuarioId}:${accion}:${regla.periodoLimite}:${periodo}`;
    const premiosPreviosPeriodo = await MovimientoPunto.countDocuments({
      usuario_id: String(usuarioId), accion,
      fecha: { $gte: inicioPeriodo, $lte: ahora }
    });

    if (accion === "comentarioEvento") {
      const claveEvento = `${usuarioId}:${accion}:${referencia}`;
      const premiosPreviosEvento = await MovimientoPunto.countDocuments({
        usuario_id: String(usuarioId), accion, referenciaId: referencia
      });
      const reservaEvento = await reservarCuotaPuntos(claveEvento, regla.maximoPorEvento, premiosPreviosEvento);
      if (!reservaEvento) return { puntosOtorgados: 0 };
      cuotasReservadas.push(claveEvento);
      ordinal = reservaEvento.cantidad;
    }

    const reservaPeriodo = await reservarCuotaPuntos(clavePeriodo, regla.cantidadLimite, premiosPreviosPeriodo);
    if (!reservaPeriodo) {
      await liberarCuotasPuntos(cuotasReservadas);
      cuotasReservadas.length = 0;
      return { puntosOtorgados: 0 };
    }
    cuotasReservadas.push(clavePeriodo);
    const clave = accion === "comentarioEvento" ? `${claveBase}:${ordinal}` : claveBase;
    await MovimientoPunto.create({
      usuario_id: String(usuarioId), clave, accion, referenciaId: referencia,
      puntos: regla.puntos, descripcion, fecha: ahora
    });
    cuotasReservadas.length = 0;
    return { puntosOtorgados: regla.puntos };
  } catch (error) {
    await liberarCuotasPuntos(cuotasReservadas);
    if (error.code !== 11000) console.error("ERROR OTORGANDO PUNTOS:", error);
    return { puntosOtorgados: 0 };
  }
}

const SesionRevocada = mongoose.model("SesionRevocada", new mongoose.Schema({
  huella: { type: String, required: true, unique: true },
  expiraEn: { type: Date, required: true, index: { expires: 0 } }
}, { collection: "sesiones_revocadas", versionKey: false }));

function usuarioSeguro(usuario) {
  const salida = usuario.toObject ? usuario.toObject() : { ...usuario };
  delete salida.password;
  delete salida.informacionInternaEntidad;
  delete salida.claveRevision;
  delete salida.recuperacionHuella;
  delete salida.recuperacionSolicitada;
  delete salida.recuperacionVence;
  return salida;
}
function crearToken(usuario) {
  const claims = { sub: String(usuario._id) };
  if (usuario.claveRevision) claims.claveRevision = usuario.claveRevision;
  return jwt.sign(claims, JWT_SECRET, { expiresIn: "12h" });
}
function huellaToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
async function sesionVigente(claims, token) {
  const [revocada, usuario] = await Promise.all([
    SesionRevocada.exists({ huella: huellaToken(token) }),
    Usuario.findById(claims.sub).select("_id +claveRevision").lean()
  ]);
  return !revocada && usuario && usuario.claveRevision === claims.claveRevision;
}
async function autenticar(req, res, next) {
  const partes = String(req.headers.authorization || "").trim().split(/\s+/);
  if (partes.length !== 2 || partes[0] !== "Bearer" || !partes[1])
    return res.status(401).json({ error: "Inicia sesión para continuar" });

  const token = partes[1];
  let claims;
  try {
    claims = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "La sesión venció. Inicia sesión nuevamente" });
  }

  try {
    if (!await sesionVigente(claims, token)) return res.status(401).json({ error: "La sesión ya no está activa" });
    req.usuarioAuth = claims;
    req.tokenSesion = token;
    return next();
  } catch (error) {
    console.error("ERROR CONSULTANDO REVOCACIÓN DE SESIÓN:", error);
    return res.status(503).json({ error: "No se pudo verificar la sesión. Intenta nuevamente" });
  }
}
async function autenticarOpcional(req, res, next) {
  const partes = String(req.headers.authorization || "").trim().split(/\s+/);
  if (partes.length === 2 && partes[0] === "Bearer" && partes[1]) {
    try {
      const claims = jwt.verify(partes[1], JWT_SECRET);
      if (await sesionVigente(claims, partes[1])) req.usuarioAuth = claims;
    } catch { /* el catálogo sigue disponible sin una sesión válida */ }
  }
  return next();
}
function esEntidad(usuario) {
  return ["negocio", "organizacion"].includes(String(usuario?.tipo || "").toLowerCase());
}
function autenticarRol(rolesPermitidos, mensaje) {
  return (req, res, next) => autenticar(req, res, async () => {
    try {
      const usuario = await Usuario.findById(req.usuarioAuth.sub).select("tipo");
      if (!usuario) return res.status(401).json({ error: "La sesión no corresponde a una cuenta activa" });
      if (!rolesPermitidos.includes(String(usuario.tipo || "").toLowerCase()))
        return res.status(403).json({ error: mensaje });
      next();
    } catch (error) {
      console.error("ERROR VALIDANDO ROL:", error);
      return res.status(500).json({ error: "No se pudo validar la cuenta" });
    }
  });
}
const autenticarTurista = autenticarRol(["usuario"], "Esta acción es exclusiva para turistas");
function autenticarAdministrador(req, res, next) {
  return autenticar(req, res, async () => {
    try {
      const usuario = await Usuario.findById(req.usuarioAuth.sub).select("tipo rolAdmin");
      const rolesAdmin = ["superadmin", "gestor_planes", "moderador", "analista"];
      if (!usuario || String(usuario.tipo || "").toLowerCase() !== "administrador")
        return res.status(403).json({ error: "Esta acción requiere una cuenta administradora" });
      if (!rolesAdmin.includes(String(usuario.rolAdmin || "").toLowerCase()))
        return res.status(403).json({ error: "El perfil administrativo no está habilitado" });
      return next();
    } catch (error) {
      console.error("ERROR VALIDANDO ROL ADMIN:", error);
      return res.status(500).json({ error: "No se pudo validar la cuenta administradora" });
    }
  });
}
function exigirPermisoAdmin(permiso) {
  return (req, res, next) => autenticarAdministrador(req, res, async () => {
    try {
      const usuario = await Usuario.findById(req.usuarioAuth.sub).select("rolAdmin permisosAdmin");
      if (!usuario) return res.status(401).json({ error: "Cuenta administradora no encontrada" });
      if (usuario.rolAdmin === "superadmin" || (usuario.permisosAdmin || []).includes(permiso)) return next();
      return res.status(403).json({ error: "No tienes permiso para esta acción administrativa" });
    } catch (error) {
      console.error("ERROR VALIDANDO PERMISO ADMIN:", error);
      return res.status(500).json({ error: "No se pudo validar el permiso" });
    }
  });
}
async function autenticarEntidad(req, res, next) {
  autenticar(req, res, async () => {
    try {
      const usuario = await Usuario.findById(req.usuarioAuth.sub).select("tipo requiereVerificacionIdentidad").lean();
      if (!usuario) return res.status(401).json({ error: "Cuenta no encontrada" });
      if (!esEntidad(usuario)) return res.status(403).json({ error: "Esta acción es exclusiva para negocios y organizaciones" });
      req.entidadAuth = usuario;
      next();
    } catch (error) {
      console.error("ERROR VALIDANDO ENTIDAD:", error);
      res.status(500).json({ error: "No se pudo validar la cuenta" });
    }
  });
}
const exigirIdentidad = instalarIdentidad(app, mongoose, Usuario, autenticarEntidad,
  exigirPermisoAdmin, bytesImagenValidos, JWT_SECRET);

function validarLimitesPlan(limites) {
  if (!limites || typeof limites !== "object" || Array.isArray(limites)) return null;
  const validarGrupo = (grupo, claves) => {
    if (!grupo || typeof grupo !== "object" || Array.isArray(grupo)) return null;
    const salida = {};
    for (const clave of claves) {
      const valor = grupo[clave];
      if (valor === null || valor === "") salida[clave] = null;
      else if (Number.isInteger(Number(valor)) && Number(valor) >= 0 && Number(valor) <= 10000) salida[clave] = Number(valor);
      else return null;
    }
    return salida;
  };
  const publicacionesMensuales = validarGrupo(limites.publicacionesMensuales, clavesLimitesPublicacion);
  const impulsosMensuales = validarGrupo(limites.impulsosMensuales, clavesLimitesImpulso);
  const fotosPorPublicacion = Number(limites.fotosPorPublicacion);
  if (!publicacionesMensuales || !impulsosMensuales || !Number.isInteger(fotosPorPublicacion) || fotosPorPublicacion < 0 || fotosPorPublicacion > 4) return null;
  return { publicacionesMensuales, impulsosMensuales, fotosPorPublicacion };
}
function validarFuncionesPlan(funciones) {
  if (!funciones || typeof funciones !== "object" || Array.isArray(funciones)) return null;
  const salida = {};
  for (const clave of clavesFuncionesPlan) {
    if (typeof funciones[clave] !== "boolean") return null;
    salida[clave] = funciones[clave];
  }
  return salida;
}
async function obtenerReglasEntidad(usuarioId) {
  const usuario = await Usuario.findById(usuarioId).select("tipo planCodigo limitesPlanPersonalizados funcionesPlanPersonalizadas").lean();
  if (!usuario || !esEntidad(usuario)) return { configuradas: false };
  const codigo = planesBase.some(plan => plan.codigo === usuario.planCodigo) ? usuario.planCodigo : "gratis";
  if (codigo === "full") {
    const limites = validarLimitesPlan(usuario.limitesPlanPersonalizados);
    const funciones = validarFuncionesPlan(usuario.funcionesPlanPersonalizadas);
    return limites && funciones ? { configuradas: true, codigo, limites, funciones } : { configuradas: false, codigo };
  }
  const plan = await Plan.findOne({ codigo }).lean();
  if (!plan?.reglasConfiguradas) return { configuradas: false, codigo };
  return { configuradas: true, codigo, limites: plan.limites || {}, funciones: plan.funciones || {} };
}
async function comprobarReglaPlan(usuarioId, funcion, tipoPublicacion, clase) {
  const reglas = await obtenerReglasEntidad(usuarioId);
  if (!reglas.configuradas) return { permitido: true, codigo: reglas.codigo || "gratis" };
  if (reglas.funciones[funcion] === false) return { permitido: false, estado: 403, error: "Esta función no está habilitada en el plan asignado", codigo: reglas.codigo };
  // El consumo se reserva atómicamente justo antes de guardar; un recuento previo
  // no debe impedir recuperar una operación que ya reservó su cupo.
  return { permitido: true, codigo: reglas.codigo };
}

async function reservarConsumoPlan(documento, Modelo, usuarioId, funcion, tipo, clase) {
  const reglas = await obtenerReglasEntidad(usuarioId);
  if (reglas.configuradas && reglas.funciones[funcion] === false) {
    throw Object.assign(new Error("Esta función no está habilitada en el plan asignado"), { estado: 403 });
  }
  const fecha = documento.fecha_creacion || new Date();
  const clave = cuotasPlan.claveCuota(String(usuarioId), tipo, clase, fecha);
  const { desde, hasta } = cuotasPlan.periodoBogota(fecha);
  const grupo = clase === "impulso" ? reglas.limites?.impulsosMensuales : reglas.limites?.publicacionesMensuales;
  const limite = reglas.configuradas ? grupo?.[tipo] ?? null : null;
  const reserva = await cuotasPlan.reservar({ Cuota: CuotaPlan, clave, token: documento._id, limite,
    contarHistoricos: () => Modelo.countDocuments({ usuario_id: String(usuarioId),
      ...(clase === "impulso" ? { tipo } : {}), fecha_creacion: { $gte: desde, $lt: hasta }, cuotaClave: { $ne: clave } }) });
  if (!reserva.permitido) throw Object.assign(new Error(`Alcanzaste el límite mensual de ${clase === "impulso" ? "impulsos" : "publicaciones"} de tu plan (${reserva.usados}/${limite})`), { estado: 429 });
  documento.cuotaClave = clave;
}
async function liberarConsumoImpulso(uso) {
  const clave = uso.cuotaClave || cuotasPlan.claveCuota(String(uso.usuario_id), uso.tipo, "impulso", uso.fecha_creacion);
  await cuotasPlan.liberar({ Cuota: CuotaPlan, clave, token: uso._id, historica: !uso.cuotaClave });
}

function fechaDia(valor) { return fechasEstados.fechaDia(valor); }
function fechaHoraEvento(fecha, hora) {
  const fechaValida = String(fecha || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const horaValida = String(hora || "").match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!fechaValida || !horaValida) return null;
  const [anio, mes, dia] = fechaValida.slice(1).map(Number);
  const [horas, minutos, segundos = "0"] = horaValida.slice(1);
  const valores = [Number(horas), Number(minutos), Number(segundos)];
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || valores[0] > 23 || valores[1] > 59 || valores[2] > 59) return null;
  const fechaCalendario = new Date(Date.UTC(anio, mes - 1, dia));
  if (fechaCalendario.getUTCFullYear() !== anio || fechaCalendario.getUTCMonth() !== mes - 1 || fechaCalendario.getUTCDate() !== dia) return null;
  const inicio = new Date(`${fecha}T${String(hora).length === 5 ? `${hora}:00` : hora}-05:00`);
  if (!Number.isFinite(inicio.getTime())) return null;
  return inicio;
}
function fechaFinColombia(fecha) {
  const match = String(fecha || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [anio, mes, dia] = match.slice(1).map(Number);
  const fechaCalendario = new Date(Date.UTC(anio, mes - 1, dia));
  if (fechaCalendario.getUTCFullYear() !== anio || fechaCalendario.getUTCMonth() !== mes - 1 || fechaCalendario.getUTCDate() !== dia) return null;
  const fin = new Date(`${fecha}T23:59:59.999-05:00`);
  return Number.isFinite(fin.getTime()) ? fin : null;
}
function incluirEstadoImpulso(item, ahora = new Date(), disponible = true) {
  const inicio = item.impulsoInicio ? new Date(item.impulsoInicio) : null;
  const fin = item.impulsoFin ? new Date(item.impulsoFin) : null;
  const activo = disponible && item.destacado === true && fin && Number.isFinite(fin.getTime()) && fin > ahora;
  return {
    ...item,
    destacado: Boolean(activo),
    impulsoActivo: Boolean(activo),
    impulsoInicio: inicio && Number.isFinite(inicio.getTime()) ? inicio : null,
    impulsoFin: fin && Number.isFinite(fin.getTime()) ? fin : null
  };
}
function incluirEstadoServicio(item, ahora = new Date()) {
  const estadoActual = fechasEstados.estadoServicio(item, ahora);
  return { ...incluirEstadoImpulso(item, ahora, estadoActual === "Activo" && !item.moderacionRetirado), estadoActual };
}
function distanciaEnKm(lat1, lng1, lat2, lng2) {
  const rad = grados => grados * Math.PI / 180;
  const diferenciaLat = rad(lat2 - lat1);
  const diferenciaLng = rad(lng2 - lng1);
  const a = Math.sin(diferenciaLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(diferenciaLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function estadoActualEvento(evento) { return fechasEstados.estadoEvento(evento); }
function limiteCanjesCupon(cupon) {
  return String(cupon.uso || "").toLowerCase() === "multiple"
    ? Math.max(1, Math.min(5, Number(cupon.maxUso) || 1)) : 1;
}

function estadoActualCupon(cupon) { return fechasEstados.estadoCupon(cupon); }

// ================= CATEGORIAS =================
app.get("/categorias", async (req, res) => {
try {
const categorias = await Categoria.find({ estado: "activo" });
console.log("📦 CATEGORIAS ENVIADAS:", categorias);
res.json(categorias);
} catch (error) {
console.log("❌ ERROR /categorias:", error);
res.status(500).json({ error: "Error obteniendo categorías" });
}
});

// ================= USUARIOS =================
app.get("/usuarios", autenticarTurista, async (req, res) => {
  try {
    const usuario = await Usuario.findById(req.usuarioAuth.sub).select("-password");
    if (!usuario) return res.status(404).json({ error: "Usuario no encontrado" });
    const preferencias = await PreferenciaUsuario.findOne({ usuario_id: usuario._id }).lean();
    const idsCategorias = preferencias?.categorias || [];
    const categorias = idsCategorias.length
      ? await Categoria.find({ _id: { $in: idsCategorias } }).select("_id nombre").lean()
      : [];
    const categoriasPorId = new Map(categorias.map(categoria => [String(categoria._id), categoria.nombre]));

    const idsEventosInteres = [...new Set((usuario.intereses || [])
      .map(String)
      .filter(id => mongoose.Types.ObjectId.isValid(id)))];
    const [entidadesSeguidas, eventosInteresados, cuponesAdquiridos, resumenPuntos, historialPuntos] = await Promise.all([
      SeguimientoEntidad.countDocuments({ seguidor_id: usuario._id }),
      idsEventosInteres.length
        ? Evento.countDocuments({ _id: { $in: idsEventosInteres } })
        : Promise.resolve(0),
      Cupon.find({ usuariosAdquiridos: String(usuario._id) })
        .select("fechaInicio fechaFin cantidad adquiridos")
        .lean(),
      MovimientoPunto.aggregate([
        { $match: { usuario_id: String(usuario._id) } },
        { $group: { _id: null, saldo: { $sum: "$puntos" } } }
      ]),
      MovimientoPunto.find({ usuario_id: String(usuario._id) })
        .select("accion puntos descripcion fecha")
        .sort({ fecha: -1, _id: -1 })
        .limit(20)
        .lean()
    ]);

    const perfil = usuarioSeguro(usuario);
    perfil.interesesIds = idsCategorias.map(String);
    perfil.gustos = idsCategorias.map(id => categoriasPorId.get(String(id))).filter(Boolean);
    perfil.estadisticas = {
      entidadesSeguidas,
      eventosInteresados,
      cuponesAdquiridos: cuponesAdquiridos.length,
      cuponesActivos: cuponesAdquiridos.filter(cupon => estadoActualCupon(cupon) === "Activo").length
    };
    perfil.puntos = {
      saldo: Number(resumenPuntos[0]?.saldo || 0),
      historial: historialPuntos.map(movimiento => ({
        accion: movimiento.accion,
        puntos: movimiento.puntos,
        descripcion: movimiento.descripcion,
        fecha: movimiento.fecha
      }))
    };
    return res.json([perfil]);
  } catch (error) {
    console.error("ERROR PERFIL Y ESTADÍSTICAS:", error);
    return res.status(500).json({ error: "No se pudo cargar el perfil" });
  }
});

app.get("/puntos/mis-movimientos", autenticarTurista, async (req, res) => {
  try {
    const usuarioId = String(req.usuarioAuth.sub);
    const solicitada = Number.parseInt(String(req.query.limite || "50"), 10);
    const limite = Number.isInteger(solicitada) ? Math.max(10, Math.min(100, solicitada)) : 50;
    const filtro = { usuario_id: usuarioId };
    if (req.query.cursor) {
      let cursor;
      try { cursor = JSON.parse(Buffer.from(String(req.query.cursor), "base64url").toString("utf8")); }
      catch (_) { return res.status(400).json({ error: "Cursor de historial no válido" }); }
      const fecha = new Date(cursor.fecha);
      if (!Number.isFinite(fecha.getTime()) || !mongoose.Types.ObjectId.isValid(cursor.id))
        return res.status(400).json({ error: "Cursor de historial no válido" });
      const id = new mongoose.Types.ObjectId(cursor.id);
      filtro.$or = [{ fecha: { $lt: fecha } }, { fecha, _id: { $lt: id } }];
    }
    const [movimientos, saldoAgg] = await Promise.all([
      MovimientoPunto.find(filtro).select("accion puntos descripcion fecha")
        .sort({ fecha: -1, _id: -1 }).limit(limite + 1).lean(),
      MovimientoPunto.aggregate([
        { $match: { usuario_id: usuarioId } },
        { $group: { _id: null, saldo: { $sum: "$puntos" } } }
      ])
    ]);
    const hayMas = movimientos.length > limite;
    if (hayMas) movimientos.pop();
    const ultimo = movimientos[movimientos.length - 1];
    const siguienteCursor = hayMas && ultimo
      ? Buffer.from(JSON.stringify({ fecha: ultimo.fecha, id: String(ultimo._id) })).toString("base64url")
      : null;
    return res.json({
      saldo: Number(saldoAgg[0]?.saldo || 0),
      movimientos: movimientos.map(item => ({
        id: String(item._id), accion: item.accion, puntos: item.puntos,
        descripcion: item.descripcion, fecha: item.fecha
      })),
      siguienteCursor
    });
  } catch (error) {
    console.error("ERROR LEYENDO HISTORIAL DE PUNTOS:", error);
    return res.status(500).json({ error: "No se pudo cargar el historial de puntos" });
  }
});

// PERFIL PUBLICO DE ENTIDAD Y ESTADO ACTUAL
app.get("/entidades/:id/perfil", autenticar, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id))
      return res.status(400).json({ error: "Entidad no válida" });
    const entidad = await Usuario.findById(req.params.id)
      .select("tipo entidad estadoPerfil fechaEstadoPerfil descripcionPublica telefonoContacto correoContacto whatsappContacto sitioWeb facebook instagram tiktok");
    if (!entidad || !["negocio", "organizacion"].includes(String(entidad.tipo || "").toLowerCase()))
      return res.status(404).json({ error: "Entidad no encontrada" });
    const entidadId = entidad._id;
    const [seguidores, siguiendo, muro, fotosDocs] = await Promise.all([
      SeguimientoEntidad.countDocuments({ entidad_id: entidadId }),
      SeguimientoEntidad.exists({ entidad_id: entidadId, seguidor_id: req.usuarioAuth.sub }),
      Muro.findOne({ usuario_id: String(entidadId) }).select("direccion lat lng moderacionRetirado").lean(),
      FotoGaleriaEntidad.find({ usuario_id: entidadId }).select("_id").sort({ fecha_creacion: 1 }).lean()
    ]);
    if (muro?.moderacionRetirado) return res.status(404).json({ error: "Perfil no disponible" });
    return res.json({
      id: String(entidadId),
      nombre: entidad.entidad || "",
      estado: entidad.estadoPerfil || "",
      fechaEstado: entidad.fechaEstadoPerfil || null,
      direccion: muro?.direccion || "",
      lat: muro?.lat != null && Number.isFinite(Number(muro.lat)) ? Number(muro.lat) : null,
      lng: muro?.lng != null && Number.isFinite(Number(muro.lng)) ? Number(muro.lng) : null,
      descripcion: entidad.descripcionPublica || "",
      telefono: entidad.telefonoContacto || "",
      correo: entidad.correoContacto || "",
      whatsapp: entidad.whatsappContacto || "",
      sitioWeb: entidad.sitioWeb || "",
      redes: { facebook: entidad.facebook || "", instagram: entidad.instagram || "", tiktok: entidad.tiktok || "" },
      seguidores,
      siguiendo: Boolean(siguiendo),
      fotos: fotosDocs.map(foto => "/entidades/" + String(entidadId) + "/fotos/" + String(foto._id))
    });
  } catch (error) {
    console.error("ERROR PERFIL PUBLICO ENTIDAD:", error);
    return res.status(500).json({ error: "Error cargando el perfil de la entidad" });
  }
});

// ESTADO ACTUAL: solo la entidad autenticada puede reemplazarlo o borrarlo
app.put("/usuarios/:id/estado", autenticarEntidad, async (req, res) => {
  try {
    if (String(req.usuarioAuth.sub) !== String(req.params.id))
      return res.status(403).json({ error: "No puedes modificar el estado de otra entidad" });
    const estado = typeof req.body.estado === "string" ? req.body.estado.trim() : null;
    if (estado === null) return res.status(400).json({ error: "Escribe un estado válido" });
    if (estado.length > 180) return res.status(400).json({ error: "El estado no puede superar 180 caracteres" });
    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) return res.status(404).json({ error: "Entidad no encontrada" });
    usuario.estadoPerfil = estado;
    usuario.fechaEstadoPerfil = new Date();
    await usuario.save();
    return res.json({ estado: usuario.estadoPerfil, fechaEstado: usuario.fechaEstadoPerfil });
  } catch (error) {
    console.error("ERROR GUARDANDO ESTADO DE ENTIDAD:", error);
    return res.status(500).json({ error: "No se pudo guardar el estado" });
  }
});

app.post("/entidades/:id/seguir", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id))
      return res.status(400).json({ error: "Entidad no válida" });
    if (String(req.usuarioAuth.sub) === String(req.params.id))
      return res.status(400).json({ error: "No puedes seguir tu propia entidad" });
    const entidad = await Usuario.findById(req.params.id).select("tipo");
    if (!entidad || !["negocio", "organizacion"].includes(String(entidad.tipo || "").toLowerCase()))
      return res.status(404).json({ error: "Entidad no encontrada" });
    const seguimiento = await SeguimientoEntidad.updateOne(
      { seguidor_id: req.usuarioAuth.sub, entidad_id: entidad._id },
      { $setOnInsert: { seguidor_id: req.usuarioAuth.sub, entidad_id: entidad._id } },
      { upsert: true }
    );
    const seguidores = await SeguimientoEntidad.countDocuments({ entidad_id: entidad._id });
    const premio = seguimiento.upsertedCount
      ? await otorgarPuntos({ usuarioId: req.usuarioAuth.sub, accion: "seguirEntidad", referenciaId: entidad._id, descripcion: "Seguiste una entidad" })
      : { puntosOtorgados: 0 };
    return res.json({ siguiendo: true, seguidores, ...premio });
  } catch (error) {
    if (error.code === 11000) {
      const seguidores = await SeguimientoEntidad.countDocuments({ entidad_id: req.params.id });
      return res.json({ siguiendo: true, seguidores });
    }
    console.error("ERROR SIGUIENDO ENTIDAD:", error);
    return res.status(500).json({ error: "No se pudo seguir la entidad" });
  }
});

app.delete("/entidades/:id/seguir", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id))
      return res.status(400).json({ error: "Entidad no válida" });
    await SeguimientoEntidad.deleteOne({
      seguidor_id: req.usuarioAuth.sub,
      entidad_id: req.params.id
    });
    const seguidores = await SeguimientoEntidad.countDocuments({ entidad_id: req.params.id });
    return res.json({ siguiendo: false, seguidores });
  } catch (error) {
    console.error("ERROR DEJANDO DE SEGUIR ENTIDAD:", error);
    return res.status(500).json({ error: "No se pudo dejar de seguir la entidad" });
  }
});

// Lista de entidades seguidas, disponible únicamente para turistas autenticados.
app.get("/entidades/seguidas", autenticarTurista, async (req, res) => {
  try {
    const seguimientos = await SeguimientoEntidad.find({ seguidor_id: req.usuarioAuth.sub })
      .sort({ fecha_creacion: -1 }).select("entidad_id fecha_creacion").lean();
    if (!seguimientos.length) return res.json([]);
    const ids = seguimientos.map(item => item.entidad_id);
    const entidades = await Usuario.find({ _id: { $in: ids }, tipo: { $in: ["negocio", "organizacion"] } })
      .select("entidad tipo estadoPerfil fechaEstadoPerfil").lean();
    const porId = new Map(entidades.map(entidad => [String(entidad._id), entidad]));
    return res.json(seguimientos.map(item => {
      const entidad = porId.get(String(item.entidad_id));
      return entidad ? {
        id: String(entidad._id), nombre: entidad.entidad || "Entidad",
        tipo: entidad.tipo, estado: entidad.estadoPerfil || "",
        fechaEstado: entidad.fechaEstadoPerfil || null, fechaSeguimiento: item.fecha_creacion
      } : null;
    }).filter(Boolean));
  } catch (error) {
    console.error("ERROR LEYENDO ENTIDADES SEGUIDAS:", error);
    return res.status(500).json({ error: "No se pudo cargar la lista de entidades seguidas" });
  }
});
app.get("/entidades/:id/foto", autenticar, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).end();
    const entidad = await Usuario.findById(req.params.id).select("tipo").lean();
    if (!entidad || !["negocio", "organizacion"].includes(String(entidad.tipo || "").toLowerCase())) return res.status(404).end();
    const muro = await Muro.findOne({ usuario_id: req.params.id }).select("moderacionRetirado").lean();
    if (muro?.moderacionRetirado) return res.status(404).end();
    const foto = await FotoPerfil.findOne({ usuario_id: req.params.id }).select("mimeType data").lean();
    if (!foto) return res.status(404).end();
    const imagen = Buffer.isBuffer(foto.data) ? foto.data : Buffer.from(foto.data?.buffer || []);
    if (!imagen.length) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=3600");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Length", String(imagen.length));
    return res.type(foto.mimeType).send(imagen);
  } catch (error) {
    console.error("ERROR LEYENDO FOTO PÚBLICA DE ENTIDAD:", error);
    return res.status(500).end();
  }
});

// Galería pública de entidades: hasta cuatro fotos, editables solo por su propietaria.
app.post("/entidades/:id/fotos", autenticarEntidad,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "2mb" }),
  async (req, res) => {
    let foto;
    try {
      if (String(req.usuarioAuth.sub) !== String(req.params.id)) return res.status(403).json({ error: "No puedes cambiar las fotos de otra entidad" });
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Entidad no válida" });
      const mimeType = (req.headers["content-type"] || "").split(";")[0].toLowerCase();
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) || !bytesImagenValidos(req.body, mimeType))
        return res.status(400).json({ error: "Adjunta una imagen JPG, PNG o WebP válida" });
      foto = await FotoGaleriaEntidad.create({ usuario_id: req.params.id, mimeType, data: req.body });
      const actualizado = await Usuario.updateOne(
        { _id: req.params.id, $expr: { $lt: [{ $size: { $ifNull: ["$fotosGaleria", []] } }, 4] } },
        { $push: { fotosGaleria: foto._id } }
      );
      if (!actualizado.modifiedCount) {
        await FotoGaleriaEntidad.deleteOne({ _id: foto._id });
        return res.status(409).json({ error: "El perfil admite hasta 4 fotos adicionales" });
      }
      return res.status(201).json({ foto: "/entidades/" + req.params.id + "/fotos/" + String(foto._id) });
    } catch (error) {
      if (foto?._id) await FotoGaleriaEntidad.deleteOne({ _id: foto._id }).catch(() => {});
      console.error("ERROR SUBIENDO FOTO DE PERFIL:", error);
      return res.status(500).json({ error: "No se pudo guardar la foto del perfil" });
    }
  }
);
app.get("/entidades/:id/fotos/:fotoId", autenticar, async (req, res) => {
  try {
    if (![req.params.id, req.params.fotoId].every(id => mongoose.Types.ObjectId.isValid(id))) return res.status(404).end();
    const muro = await Muro.findOne({ usuario_id: req.params.id }).select("moderacionRetirado").lean();
    if (muro?.moderacionRetirado) return res.status(404).end();
    const foto = await FotoGaleriaEntidad.findOne({ _id: req.params.fotoId, usuario_id: req.params.id }).select("mimeType data").lean();
    if (!foto) return res.status(404).end();
    const imagen = Buffer.isBuffer(foto.data) ? foto.data : Buffer.from(foto.data?.buffer || []);
    if (!imagen.length) return res.status(404).end();
    res.set({ "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
    return res.type(foto.mimeType).send(imagen);
  } catch (error) {
    console.error("ERROR LEYENDO FOTO DE PERFIL:", error);
    return res.status(500).end();
  }
});
app.delete("/entidades/:id/fotos/:fotoId", autenticarEntidad, async (req, res) => {
  try {
    if (String(req.usuarioAuth.sub) !== String(req.params.id)) return res.status(403).json({ error: "No puedes quitar fotos de otra entidad" });
    if (![req.params.id, req.params.fotoId].every(id => mongoose.Types.ObjectId.isValid(id))) return res.status(404).json({ error: "Foto no encontrada" });
    const [usuario, foto] = await Promise.all([
      Usuario.findById(req.params.id),
      FotoGaleriaEntidad.findOne({ _id: req.params.fotoId, usuario_id: req.params.id })
    ]);
    if (!usuario || !foto) return res.status(404).json({ error: "Foto no encontrada" });
    usuario.fotosGaleria = (usuario.fotosGaleria || []).filter(id => String(id) !== String(foto._id));
    await usuario.save();
    await foto.deleteOne();
    return res.json({ mensaje: "Foto eliminada" });
  } catch (error) {
    console.error("ERROR ELIMINANDO FOTO DE PERFIL:", error);
    return res.status(500).json({ error: "No se pudo eliminar la foto" });
  }
});

// EDITAR PERFIL: sesión propia, lista permitida de campos y límites aplicados en servidor
app.put("/usuarios/preferencias", autenticarTurista, async (req, res) => {
  const valores = req.body?.categorias;
  if (!Array.isArray(valores) || valores.some(id => typeof id !== "string" || !id.trim())) {
    return res.status(400).json({ error: "Selecciona categorías válidas" });
  }
  const ids = [...new Set(valores.map(id => id.trim()))];
  try {
    const categorias = await Categoria.find({ _id: { $in: ids }, estado: "activo" })
      .select("_id nombre").lean();
    if (categorias.length !== ids.length) {
      return res.status(400).json({ error: "Una o más categorías ya no están disponibles" });
    }
    await PreferenciaUsuario.updateOne({ usuario_id: req.usuarioAuth.sub }, {
      $set: { categorias: ids, fecha_actualizacion: new Date() }
    }, { upsert: true });
    const nombres = new Map(categorias.map(categoria => [String(categoria._id), categoria.nombre]));
    return res.json({ interesesIds: ids, gustos: ids.map(id => nombres.get(id)) });
  } catch {
    return res.status(503).json({ error: "No se pudieron guardar tus intereses" });
  }
});

app.put("/usuarios/:id", autenticar, async (req, res) => {
  try {
    if (String(req.usuarioAuth.sub) !== String(req.params.id))
      return res.status(403).json({ error: "No puedes modificar otro perfil" });
    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) return res.status(404).json({ error: "Usuario no encontrado" });
    const cambios = {};
    const celular = typeof req.body.celular === "string" ? req.body.celular.trim() : usuario.celular;
    const correo = typeof req.body.correo === "string" ? req.body.correo.trim().toLowerCase() : usuario.correo;

    if (celular !== usuario.celular) {
      if (!/^[0-9]{10}$/.test(celular)) return res.status(400).json({ error: "El celular debe tener 10 dígitos" });
      if ((usuario.cambiosCelular || 0) >= 2) return res.status(400).json({ error: "Ya alcanzaste el máximo de cambios de celular" });
      if (await Usuario.findOne({ celular, _id: { $ne: usuario._id } }))
        return res.status(409).json({ error: "Ese celular ya está registrado" });
      cambios.celular = celular;
      cambios.cambiosCelular = (usuario.cambiosCelular || 0) + 1;
    }

    if (correo !== usuario.correo) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo))
        return res.status(400).json({ error: "El correo no es válido" });
      if ((usuario.cambiosCorreo || 0) >= 2) return res.status(400).json({ error: "Ya alcanzaste el máximo de cambios de correo" });
      if (await Usuario.findOne({ correo, _id: { $ne: usuario._id } }))
        return res.status(409).json({ error: "Ese correo ya está registrado" });
      cambios.correo = correo;
      cambios.cambiosCorreo = (usuario.cambiosCorreo || 0) + 1;
    }

    for (const campo of ["facebook", "instagram", "tiktok"]) {
      if (typeof req.body[campo] === "string") cambios[campo] = req.body[campo].trim().slice(0, 300);
    }
    const camposPublicos = ["descripcionPublica", "telefonoContacto", "correoContacto", "whatsappContacto", "sitioWeb"];
    if (camposPublicos.some(campo => Object.prototype.hasOwnProperty.call(req.body, campo))) {
      if (!esEntidad(usuario)) return res.status(403).json({ error: "Solo negocios y organizaciones pueden editar su información pública" });
      const descripcion = typeof req.body.descripcionPublica === "string" ? req.body.descripcionPublica.trim() : usuario.descripcionPublica || "";
      const telefono = typeof req.body.telefonoContacto === "string" ? req.body.telefonoContacto.trim() : usuario.telefonoContacto || "";
      const correoPublico = typeof req.body.correoContacto === "string" ? req.body.correoContacto.trim().toLowerCase() : usuario.correoContacto || "";
      const whatsapp = typeof req.body.whatsappContacto === "string" ? req.body.whatsappContacto.trim() : usuario.whatsappContacto || "";
      const sitio = typeof req.body.sitioWeb === "string" ? req.body.sitioWeb.trim() : usuario.sitioWeb || "";
      const patronTelefono = /^[0-9+() .-]{7,24}$/;
      if (descripcion.length > 500) return res.status(400).json({ error: "La descripción pública no puede superar 500 caracteres" });
      if (telefono && !patronTelefono.test(telefono)) return res.status(400).json({ error: "El teléfono público no tiene un formato válido" });
      if (whatsapp && !patronTelefono.test(whatsapp)) return res.status(400).json({ error: "El WhatsApp público no tiene un formato válido" });
      if (correoPublico && (correoPublico.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correoPublico))) return res.status(400).json({ error: "El correo público no tiene un formato válido" });
      if (sitio) {
        try { const url = new URL(sitio); if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new Error(); }
        catch { return res.status(400).json({ error: "El sitio web debe ser un enlace HTTPS válido" }); }
      }
      Object.assign(cambios, { descripcionPublica: descripcion, telefonoContacto: telefono, correoContacto: correoPublico, whatsappContacto: whatsapp, sitioWeb: sitio });
    }
    Object.assign(usuario, cambios);
    await usuario.save();
    return res.json(usuarioSeguro(usuario));
  } catch (error) {
    console.error("ERROR UPDATE PERFIL:", error);
    return res.status(500).json({ error: "Error actualizando el perfil" });
  }
});

app.put("/usuarios/:id/foto", autenticar,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "2mb" }),
  async (req, res) => {
    try {
      if (String(req.usuarioAuth.sub) !== String(req.params.id))
        return res.status(403).json({ error: "No puedes cambiar la foto de otro perfil" });
      const mimeType = (req.headers["content-type"] || "").split(";")[0].toLowerCase();
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
          !Buffer.isBuffer(req.body) || req.body.length === 0)
        return res.status(400).json({ error: "Adjunta una imagen JPG, PNG o WebP" });
      await FotoPerfil.findOneAndUpdate(
        { usuario_id: req.params.id },
        { $set: { mimeType, data: req.body, fecha_actualizacion: new Date() } },
        { upsert: true, new: true, runValidators: true }
      );
      return res.json({ mensaje: "Foto de perfil guardada" });
    } catch (error) {
      console.error("ERROR FOTO PERFIL:", error);
      return res.status(500).json({ error: "Error guardando la foto" });
    }
  }
);

app.get("/usuarios/:id/foto", autenticar, async (req, res) => {
  try {
    if (String(req.usuarioAuth.sub) !== String(req.params.id))
      return res.status(403).json({ error: "No puedes consultar la foto de otro perfil" });
    const foto = await FotoPerfil.findOne({ usuario_id: req.params.id });
    if (!foto) return res.status(404).json({ error: "Aún no hay foto de perfil" });
    res.set("Cache-Control", "no-store");
    return res.type(foto.mimeType).send(foto.data);
  } catch (error) {
    console.error("ERROR LEYENDO FOTO:", error);
    return res.status(500).json({ error: "Error cargando la foto" });
  }
});

const modelosPublicacionFoto = { evento: Evento, servicio: Servicio, noticia: Noticia, cupon: Cupon };
const tiposMimeImagen = ["image/jpeg", "image/png", "image/webp"];
function bytesImagenValidos(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  if (mimeType === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === "image/webp") return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  return false;
}
app.post("/publicaciones/:tipo/:id/fotos", autenticarEntidad, exigirIdentidad,
  express.raw({ type: tiposMimeImagen, limit: "2mb" }), async (req, res) => {
    try {
      const tipo = String(req.params.tipo || "").toLowerCase();
      const Modelo = modelosPublicacionFoto[tipo];
      if (!Modelo) return res.status(400).json({ error: "Tipo de publicación no válido" });
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Publicación no válida" });
      const mimeType = String(req.headers["content-type"] || "").split(";")[0].toLowerCase();
      if (!tiposMimeImagen.includes(mimeType) || !bytesImagenValidos(req.body, mimeType))
        return res.status(400).json({ error: "Elige una imagen JPG, PNG o WebP válida" });
      const publicacion = await Modelo.findById(req.params.id).select("usuario_id fotos");
      if (!publicacion) return res.status(404).json({ error: "Publicación no encontrada" });
      const usuarioId = String(req.usuarioAuth.sub);
      if (String(publicacion.usuario_id) !== usuarioId) return res.status(403).json({ error: "No puedes modificar las fotos de otra cuenta" });
      const reglas = await obtenerReglasEntidad(usuarioId);
      if (reglas.codigo === "full" && !reglas.configuradas)
        return res.status(403).json({ error: "Completa las reglas personalizadas de Full antes de subir fotos" });
      if (reglas.configuradas && reglas.funciones.subirFotos === false)
        return res.status(403).json({ error: "La carga de fotos no está habilitada en el plan asignado" });
      const maxFotos = reglas.configuradas ? Number(reglas.limites.fotosPorPublicacion) : 4;
      if (!Number.isInteger(maxFotos) || maxFotos < 0 || maxFotos > 4)
        return res.status(503).json({ error: "No se pudo verificar el límite de fotos del plan" });
      if (maxFotos === 0) return res.status(403).json({ error: "El plan no permite subir fotos" });

      const resultado = await guardarFoto({ FotoPublicacion, Modelo, publicacion, usuarioId, tipo,
        mimeType, data: req.body, clave: req.get("X-Idempotency-Key"), maxFotos });
      return res.status(resultado.reutilizada ? 200 : 201).json(resultado);
    } catch (error) {
      console.error("ERROR GUARDANDO FOTO DE PUBLICACIÓN:", error.code || error.name);
      return res.status(error.estado || 500).json({ error: error.estado ? error.message : "No se pudo confirmar la foto. Reintenta con el mismo archivo." });
    }
  }
);
app.get("/publicaciones/:tipo/:id/fotos/:fotoId", async (req, res) => {
  try {
    const tipo = String(req.params.tipo || "").toLowerCase();
    const Modelo = modelosPublicacionFoto[tipo];
    if (!Modelo || !mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(req.params.fotoId)) return res.status(404).end();
    const ruta = `/publicaciones/${tipo}/${req.params.id}/fotos/${req.params.fotoId}`;
    if (!await Modelo.exists({ _id: req.params.id, fotos: ruta, moderacionRetirado: { $ne: true } })) return res.status(404).end();
    const foto = await FotoPublicacion.findOne({ _id: req.params.fotoId, tipo, publicacion_id: req.params.id });
    if (!foto) return res.status(404).end();
    res.set("Cache-Control", "public, max-age=86400, immutable");
    res.set("X-Content-Type-Options", "nosniff");
    const imagen = Buffer.isBuffer(foto.data) ? foto.data : Buffer.from(foto.data?.buffer || []);
    if (!imagen.length) return res.status(500).end();
    res.set("Content-Length", String(imagen.length));
    return res.type(foto.mimeType).send(imagen);
  } catch (error) {
    console.error("ERROR LEYENDO FOTO DE PUBLICACIÓN:", error);
    return res.status(500).end();
  }
});
function contarPalabrasComentario(texto) {
  return texto.trim() ? texto.trim().split(/\s+/).length : 0;
}
async function validarParticipacionComentario(eventoId, usuarioId) {
  const usuario = await Usuario.findById(usuarioId).select("nombre intereses tipo").lean();
  if (!usuario) return { error: "Cuenta no encontrada", estado: 404 };
  if (String(usuario.tipo || "").toLowerCase() !== "usuario") return { error: "Solo los turistas pueden comentar eventos", estado: 403 };
  if (!(usuario.intereses || []).some(id => String(id) === String(eventoId)))
    return { error: "Agrega el evento a Mi Actividad antes de comentar", estado: 403 };
  const evento = await Evento.findOne({ _id: eventoId, moderacionRetirado: { $ne: true } }).select("fecha hora estado usuario_id").lean();
  if (!evento) return { error: "Evento no encontrado", estado: 404 };
  if (evento.estado && evento.estado !== "activo") return { error: "Este evento no está activo", estado: 409 };
  const inicio = fechaHoraEvento(evento.fecha, evento.hora);
  if (!inicio) return { error: "El evento no tiene una fecha y hora de inicio válidas", estado: 422 };
  if (new Date() < inicio) return { error: "Podrás comentar cuando inicie el evento", estado: 409 };
  const reglas = await obtenerReglasEntidad(String(evento.usuario_id));
  if (reglas.codigo === "full" && !reglas.configuradas) return { error: "El plan Full aún requiere configurar sus funciones", estado: 403 };
  if (reglas.configuradas && reglas.funciones.comentarEventos === false) return { error: "Los comentarios no están habilitados para este evento", estado: 403 };
  return { usuario, evento };
}
app.post("/eventos/:id/comentarios", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Evento no válido" });
    const texto = String(req.body?.texto || "").trim();
    const palabras = contarPalabrasComentario(texto);
    if (!palabras) return res.status(400).json({ error: "Escribe un comentario antes de publicarlo" });
    if (palabras > 150 || texto.length > 3000) return res.status(400).json({ error: "El comentario admite hasta 150 palabras" });
    const validacion = await validarParticipacionComentario(req.params.id, req.usuarioAuth.sub);
    if (validacion.error) return res.status(validacion.estado).json({ error: validacion.error });
    const idSolicitud = req.body?.idSolicitud;
    if (idSolicitud != null && (typeof idSolicitud !== "string" || !mongoose.Types.ObjectId.isValid(idSolicitud))) {
      return res.status(400).json({ error: "No se pudo identificar la publicación" });
    }
    const datos = {
      evento_id: validacion.evento._id,
      usuario_id: String(req.usuarioAuth.sub),
      nombre_usuario: String(validacion.usuario.nombre || "Turista").trim().slice(0, 80),
      texto
    };
    if (idSolicitud) datos._id = idSolicitud;
    let comentario;
    try {
      comentario = await ComentarioEvento.create(datos);
    } catch (error) {
      if (!idSolicitud || error.code !== 11000) throw error;
      const previo = await ComentarioEvento.findOne({ _id: idSolicitud, evento_id: datos.evento_id,
        usuario_id: datos.usuario_id, texto, moderacionRetirado: { $ne: true } }).lean();
      if (!previo) return res.status(409).json({ error: "No se pudo confirmar esta publicación" });
      return res.json({ _id: previo._id, nombre_usuario: previo.nombre_usuario,
        texto: previo.texto, fotos: previo.fotos, fecha_creacion: previo.fecha_creacion });
    }
    const premio = await otorgarPuntos({
      usuarioId: req.usuarioAuth.sub,
      accion: "comentarioEvento",
      referenciaId: validacion.evento._id,
      descripcion: "Comentaste en un evento"
    });
    return res.status(201).json({ _id: comentario._id, nombre_usuario: comentario.nombre_usuario,
      texto: comentario.texto, fotos: comentario.fotos, fecha_creacion: comentario.fecha_creacion, ...premio });
  } catch (error) {
    console.error("ERROR CREANDO COMENTARIO DE EVENTO:", error);
    return res.status(500).json({ error: "No se pudo publicar el comentario" });
  }
});
app.get("/eventos/:id/comentarios", autenticar, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Evento no válido" });
    const [evento, usuario] = await Promise.all([
      Evento.findOne({ _id: req.params.id, moderacionRetirado: { $ne: true } }).select("usuario_id").lean(),
      Usuario.findById(req.usuarioAuth.sub).select("tipo intereses").lean()
    ]);
    if (!evento) return res.status(404).json({ error: "Evento no encontrado" });
    if (!usuario) return res.status(401).json({ error: "Cuenta no encontrada" });
    const esPropietario = String(evento.usuario_id) === String(req.usuarioAuth.sub);
    const participa = String(usuario.tipo || "").toLowerCase() === "usuario"
      && (usuario.intereses || []).some(id => String(id) === String(evento._id));
    if (!esPropietario && !participa) return res.status(403).json({ error: "No tienes acceso a los comentarios de este evento" });
    const limite = Math.max(1, Math.min(100, Number.parseInt(req.query.limite, 10) || 50));
    const comentarios = await ComentarioEvento.find({ evento_id: evento._id, moderacionRetirado: { $ne: true } })
      .sort({ fecha_creacion: -1 }).limit(limite).lean();
    return res.json(comentarios.map(({ _id, nombre_usuario, texto, fotos, fecha_creacion, respuestaEntidad }) => ({
      _id, nombre_usuario, texto, fotos, fecha_creacion,
      ...(respuestaEntidad ? { respuestaEntidad: { texto: respuestaEntidad.texto, nombre: respuestaEntidad.nombre, fecha: respuestaEntidad.fecha } } : {})
    })));
  } catch (error) {
    console.error("ERROR LEYENDO COMENTARIOS DE EVENTO:", error);
    return res.status(500).json({ error: "No se pudieron cargar los comentarios" });
  }
});
app.post("/eventos/:eventoId/comentarios/:comentarioId/fotos", autenticarTurista,
  express.raw({ type: tiposMimeImagen, limit: "2mb" }), async (req, res) => {
    let foto;
    try {
      const { eventoId, comentarioId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(eventoId) || !mongoose.Types.ObjectId.isValid(comentarioId))
        return res.status(400).json({ error: "Evento o comentario no válido" });
      const mimeType = String(req.headers["content-type"] || "").split(";")[0].toLowerCase();
      if (!tiposMimeImagen.includes(mimeType) || !bytesImagenValidos(req.body, mimeType))
        return res.status(400).json({ error: "Elige una imagen JPG, PNG o WebP válida" });
      const comentario = await ComentarioEvento.findOne({ _id: comentarioId, evento_id: eventoId, usuario_id: String(req.usuarioAuth.sub), moderacionRetirado: { $ne: true } });
      if (!comentario) return res.status(404).json({ error: "No se encontró tu comentario" });
      if (!await Usuario.exists({ _id: req.usuarioAuth.sub, intereses: eventoId })) {
        return res.status(403).json({ error: "Este evento ya no está en Mi actividad" });
      }
      const idFoto = req.get("X-Id-Foto");
      if (idFoto && !mongoose.Types.ObjectId.isValid(idFoto)) {
        return res.status(400).json({ error: "No se pudo identificar la foto" });
      }
      const rutaEsperada = idFoto && `/eventos/${eventoId}/comentarios/${comentarioId}/fotos/${idFoto}`;
      if (rutaEsperada && (comentario.fotos || []).includes(rutaEsperada)) {
        return res.json({ foto: rutaEsperada });
      }
      if ((comentario.fotos || []).length >= 4) return res.status(409).json({ error: "Cada comentario admite hasta 4 fotos" });
      const datosFoto = { evento_id: comentario.evento_id, comentario_id: comentario._id,
        usuario_id: String(req.usuarioAuth.sub), mimeType, data: req.body };
      if (idFoto) datosFoto._id = idFoto;
      try {
        foto = await FotoComentarioEvento.create(datosFoto);
      } catch (error) {
        if (!idFoto || error.code !== 11000) throw error;
        const confirmada = await ComentarioEvento.exists({ _id: comentarioId, evento_id: eventoId,
          usuario_id: datosFoto.usuario_id, fotos: rutaEsperada });
        if (confirmada) return res.json({ foto: rutaEsperada });
        return res.status(409).json({ error: "La foto todavía se está guardando. Intenta de nuevo." });
      }
      const ruta = `/eventos/${eventoId}/comentarios/${comentarioId}/fotos/${foto._id}`;
      const actualizado = await ComentarioEvento.updateOne(
        { _id: comentarioId, evento_id: eventoId, usuario_id: String(req.usuarioAuth.sub),
          $expr: { $lt: [{ $size: { $ifNull: ["$fotos", []] } }, 4] } },
        { $push: { fotos: ruta } }
      );
      if (actualizado.modifiedCount !== 1) {
        await FotoComentarioEvento.deleteOne({ _id: foto._id });
        foto = null;
        return res.status(409).json({ error: "Cada comentario admite hasta 4 fotos" });
      }
      foto = null;
      return res.status(201).json({ foto: ruta });
    } catch (error) {
      if (foto?._id) await FotoComentarioEvento.deleteOne({ _id: foto._id }).catch(() => {});
      console.error("ERROR GUARDANDO FOTO DE COMENTARIO:", error);
      return res.status(500).json({ error: "No se pudo guardar la foto del comentario" });
    }
  }
);
app.get("/eventos/:eventoId/comentarios/:comentarioId/fotos/:fotoId", async (req, res) => {
  try {
    const { eventoId, comentarioId, fotoId } = req.params;
    if (![eventoId, comentarioId, fotoId].every(id => mongoose.Types.ObjectId.isValid(id))) return res.status(404).end();
    const ruta = `/eventos/${eventoId}/comentarios/${comentarioId}/fotos/${fotoId}`;
    if (!await ComentarioEvento.exists({ _id: comentarioId, evento_id: eventoId, fotos: ruta, moderacionRetirado: { $ne: true } })) return res.status(404).end();
    const foto = await FotoComentarioEvento.findOne({ _id: fotoId, comentario_id: comentarioId, evento_id: eventoId });
    if (!foto) return res.status(404).end();
    const imagen = Buffer.isBuffer(foto.data) ? foto.data : Buffer.from(foto.data?.buffer || []);
    if (!imagen.length) return res.status(500).end();
    res.set("Cache-Control", "public, max-age=86400, immutable");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Length", String(imagen.length));
    return res.type(foto.mimeType).send(imagen);
  } catch (error) {
    console.error("ERROR LEYENDO FOTO DE COMENTARIO:", error);
    return res.status(500).end();
  }
});
// REGISTRO: el rol permitido lo fija la ruta, nunca un dato de plataforma del cliente.
function registrar(tiposPermitidos) {
  return async (req, res) => {
    let reservaBeta = null;
    let usuarioBeta = null;
    try {
      const { password } = req.body;
      const { nombre, apellido, celular } = datosRegistro(req.body);
      const tipo = tiposPermitidos.length === 1
        ? tiposPermitidos[0]
        : String(req.body.tipo || "").trim().toLowerCase();
      const cedula = String(req.body.cedula || "").trim();
      const entidad = String(req.body.entidad || "").trim();
      const correo = String(req.body.correo || "").trim().toLowerCase();
      const gustos = Array.isArray(req.body.gustos)
        ? [...new Set(req.body.gustos.map(valor => String(valor).trim()).filter(Boolean))]
        : [];
      const esEntidadRegistro = ["negocio", "organizacion"].includes(tipo);

      let informacionInternaEntidad;
      if (esEntidadRegistro) {
        try { informacionInternaEntidad = { ...informacionEntidad(req.body.informacionEntidad, tipo), registradaEn: new Date() }; }
        catch (error) { return res.status(400).json({ error: error.message }); }
      }
      const tipoSolicitado = String(req.body.tipo || "").trim().toLowerCase();
      const tipoContradictorio = tiposPermitidos.length === 1 && tipoSolicitado && tipoSolicitado !== tipo;
      if (!nombre || !apellido || !correo || !celular || typeof password !== "string" || !password.trim() || tipoContradictorio ||
          !tiposPermitidos.includes(tipo) || (esEntidadRegistro && (!cedula || !entidad))) {
        return res.status(400).json({ error: "Completa todos los campos" });
      }
      const datosAlta = datosRegistro(req.body);
      if (!datosAlta.nombre || !datosAlta.apellido || !/^[0-9]{10}$/.test(datosAlta.celular) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 254)
        return res.status(400).json({ error: "Revisa el nombre, apellido, correo y celular de 10 dígitos" });
      if (tipo === "usuario" && (password.length < 6 || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || Buffer.byteLength(password, "utf8") > 72))
        return res.status(400).json({ error: "Usa al menos 6 caracteres, una mayúscula y un número, y evita que la contraseña sea demasiado larga." });

      if (esEntidadRegistro && (password.length < 12 || Buffer.byteLength(password, "utf8") > 72))
        return res.status(400).json({ error: "Usa al menos 12 caracteres y evita que la contraseña sea demasiado larga." });

      if (gustos.length) {
        const categoriasActivas = await Categoria.find({
          _id: { $in: gustos },
          estado: "activo"
        }).select("_id").lean();
        if (categoriasActivas.length !== gustos.length)
          return res.status(400).json({ error: "Una o más categorías ya no están disponibles" });
      }

      if (await Usuario.findOne({ $expr: { $eq: [{ $toLower: "$correo" }, correo] } }))
        return res.status(400).json({ error: "Correo ya registrado" });
      if (await Usuario.findOne({ celular }))
        return res.status(400).json({ error: "Celular ya registrado" });

      reservaBeta = await institucional.beta.reservar(req, correo);
      const passwordHash = await bcrypt.hash(password, 12);
      const nuevo = new Usuario({
        ...datosRegistro(req.body),
        tipo,
        password: passwordHash,
        recuperacionHuella: undefined,
        recuperacionSolicitada: undefined,
        recuperacionVence: undefined,
        claveRevision: undefined,
        requiereVerificacionIdentidad: esEntidadRegistro,
        ...(esEntidadRegistro ? { informacionInternaEntidad } : {}),
        cedula,
        correo,

        fecha_creacion: new Date()
      });

      await nuevo.save();
      usuarioBeta = nuevo._id;
      if (gustos.length) {
        try {
          await PreferenciaUsuario.create({
            usuario_id: nuevo._id,
            categorias: gustos,
            fecha_actualizacion: new Date()
          });
        } catch (error) {
          await Usuario.deleteOne({ _id: nuevo._id });
          throw error;
        }
      }
      await institucional.beta.finalizar(reservaBeta, nuevo._id);
      usuarioBeta = null;
      return res.json({
        ...usuarioSeguro(nuevo),
        usuarioId: String(nuevo._id),
        token: crearToken(nuevo),
        gustos
      });
    } catch (err) {
      if (usuarioBeta) { await PreferenciaUsuario.deleteOne({usuario_id:usuarioBeta}).catch(()=>{}); await Usuario.deleteOne({_id:usuarioBeta}).catch(()=>{}); }
      await institucional.beta.liberar(reservaBeta).catch(()=>{});
      if (err.status) return res.status(err.status).json({error:err.message});
      console.log("❌ ERROR REGISTRO:", err.name);
      return res.status(500).json({ error: "Error guardando usuario" });
    }
  };
}
app.post("/registro", registrar(["usuario"])); // compatibilidad: esta ruta solo crea turistas
app.post("/registro/turista", registrar(["usuario"]));
app.post("/registro/entidad", registrar(["negocio", "organizacion"]));

// LOGIN: cada entrada entrega sesión únicamente a los roles que le corresponden.
function iniciarSesion(tiposPermitidos) {
  return async (req, res) => {
    try {
      const correo = String(req.body.correo || "").trim().toLowerCase();
      const password = String(req.body.password || "");
      const usuario = await Usuario.findOne({ $expr: { $eq: [{ $toLower: "$correo" }, correo] } }).select("+claveRevision");
      if (!usuario) return res.status(401).json({ error: "Credenciales incorrectas" });

      let valido = false;
      if (/^\$2[aby]\$/.test(usuario.password || "")) {
        valido = await bcrypt.compare(password, usuario.password);
      }
      if (!valido) return res.status(401).json({ error: "Credenciales incorrectas" });
      if (!tiposPermitidos.includes(String(usuario.tipo || "").toLowerCase()))
        return res.status(403).json({ error: "Esta cuenta no corresponde a esta aplicación" });
      await institucional.beta.acceso(req, usuario.tipo);
      return res.json({ ...usuarioSeguro(usuario), token: crearToken(usuario) });
    } catch (error) {
      if (error.status) return res.status(error.status).json({error:error.message});
      console.error("ERROR LOGIN:", error.name);
      return res.status(500).json({ error: "Error en login" });
    }
  };
}
app.post("/login", iniciarSesion(["usuario"])); // compatibilidad: esta ruta solo autentica turistas
app.post("/login/turista", iniciarSesion(["usuario"]));
instalarRecuperacion(app, Usuario, bcrypt);
app.post("/login/entidad", iniciarSesion(["negocio", "organizacion"]));
const intentosLoginAdmin = new Map();
function limitarLoginAdmin(req, res, next) {
  const ahora = Date.now();
  if (intentosLoginAdmin.size > 1000) {
    for (const [ip, intento] of intentosLoginAdmin) {
      if (intento.ventanaHasta <= ahora) intentosLoginAdmin.delete(ip);
    }
  }
  const ip = String(req.ip || req.socket?.remoteAddress || "desconocida");
  const intento = intentosLoginAdmin.get(ip);
  if (intento && intento.bloqueadoHasta > ahora) {
    const segundos = Math.ceil((intento.bloqueadoHasta - ahora) / 1000);
    res.set("Retry-After", String(segundos));
    return res.status(429).json({ error: "Demasiados intentos de acceso. Espera unos minutos." });
  }
  res.once("finish", () => {
    if (res.statusCode === 200) {
      intentosLoginAdmin.delete(ip);
    } else if (res.statusCode === 401 || res.statusCode === 403) {
      const anterior = intentosLoginAdmin.get(ip);
      const ventanaHasta = anterior && anterior.ventanaHasta > ahora
        ? anterior.ventanaHasta : ahora + 15 * 60 * 1000;
      const fallos = anterior && anterior.ventanaHasta > ahora ? anterior.fallos + 1 : 1;
      intentosLoginAdmin.set(ip, {
        fallos,
        ventanaHasta,
        bloqueadoHasta: fallos >= 5 ? ventanaHasta : 0
      });
    }
  });
  return next();
}
app.post("/login/admin", limitarLoginAdmin, iniciarSesion(["administrador"])); // No existe registro público de administradores.

// Confirma que el token siga vigente y devuelve el perfil mínimo para restaurar sesión.
app.get("/sesion", autenticar, async (req, res) => {
  try {
    const usuario = await Usuario.findById(req.usuarioAuth.sub).select("_id tipo correo");
    if (!usuario) return res.status(401).json({ error: "La sesión no corresponde a una cuenta activa" });
    return res.json({
      _id: String(usuario._id),
      tipo: String(usuario.tipo || "").toLowerCase(),
      correo: usuario.correo || ""
    });
  } catch (error) {
    console.error("ERROR VALIDANDO SESION:", error);
    return res.status(500).json({ error: "No se pudo validar la sesión" });
  }
});

// Datos privados de la propia entidad; no amplía el perfil público ni /sesion.
app.get("/mi-cuenta", autenticarEntidad, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const cuenta = await Usuario.findById(req.usuarioAuth.sub).select(cuentaPrivada.campos.join(" ")).lean();
    if (!cuenta) return res.status(401).json({ error: "La cuenta ya no está disponible" });
    return res.json(cuentaPrivada.datosCuenta(cuenta));
  } catch (_) { return res.status(503).json({ error: "No pudimos consultar los datos de tu cuenta. Inténtalo de nuevo." }); }
});

// Endpoint para que la consola administrativa valide la sesión y consulte sus permisos.
app.get("/admin/sesion", autenticarAdministrador, async (req, res) => {
  try {
    const usuario = await Usuario.findById(req.usuarioAuth.sub)
      .select("_id tipo nombre correo rolAdmin permisosAdmin")
      .lean();
    if (!usuario) return res.status(401).json({ error: "Cuenta administradora no encontrada" });
    return res.json({
      _id: String(usuario._id),
      tipo: "administrador",
      nombre: usuario.nombre || "",
      correo: usuario.correo || "",
      rolAdmin: usuario.rolAdmin || "",
      permisosAdmin: usuario.permisosAdmin || []
    });
  } catch (error) {
    console.error("ERROR VALIDANDO SESION ADMIN:", error);
    return res.status(500).json({ error: "No se pudo validar la sesión administrativa" });
  }
});

// Moderación reversible: conserva publicaciones e historial sin borrado físico ni TTL.
const motivosModeracion=["Spam o contenido repetitivo","Fraude, engaño o suplantación","Acoso, odio o amenazas","Contenido sexual o violento","Datos personales o privacidad","Información falsa o peligrosa","Infracción de derechos de autor","Impulso retirado por moderación","Otro (explicar)","Restauración tras revisión"];
const modelosModeracion={evento:Evento,servicio:Servicio,noticia:Noticia,cupon:Cupon,mural:Muro,comentario:ComentarioEvento};
app.get("/admin/moderacion/informe",exigirPermisoAdmin("contenido:moderar"),async(req,res)=>{try{if(req.query.paginado==="1"){res.set("Cache-Control","no-store");return res.json({motivos:motivosModeracion,...await paginacionAdmin.moderacion({modelos:modelosModeracion,query:req.query,Registro:ModeracionRegistro})});}const tipo=String(req.query.tipo||"todos"),estado=String(req.query.estado||"todos");if(tipo!=="todos"&&!Object.hasOwn(modelosModeracion,tipo))return res.status(400).json({error:"Tipo no válido"});if(!["todos","retirado","visible"].includes(estado))return res.status(400).json({error:"Estado no válido"});const buscar=String(req.query.buscar||"").trim().slice(0,80).replace(/[.*+?^$()|[\]{}\\]/g,"\\$&");const tipos=tipo==="todos"?Object.keys(modelosModeracion):[tipo];const filas=(await Promise.all(tipos.map(async t=>{const filtro=estado==="retirado"?{moderacionRetirado:true}:estado==="visible"?{moderacionRetirado:{$ne:true}}:{};if(buscar)filtro.$or=[{titulo:{$regex:buscar,$options:"i"}},{nombre:{$regex:buscar,$options:"i"}},{texto:{$regex:buscar,$options:"i"}},{descripcion:{$regex:buscar,$options:"i"}}];const docs=await modelosModeracion[t].find(filtro).sort({fecha_creacion:-1}).limit(150).select("titulo nombre texto descripcion usuario_id evento_id fecha_creacion moderacionRetirado destacado impulsoInicio impulsoFin fechaFinServicio").lean();return docs.map(d=>({id:String(d._id),tipo:t,titulo:String(d.titulo||d.nombre||d.texto||d.descripcion||"(sin texto)").slice(0,240),propietarioId:String(d.usuario_id||""),eventoId:d.evento_id?String(d.evento_id):"",fecha:d.fecha_creacion||null,retirado:Boolean(d.moderacionRetirado),impulsoActivo:["evento","servicio","noticia","cupon"].includes(t)&&Boolean(d.destacado&&d.impulsoFin&&new Date(d.impulsoFin)>new Date()&&(t!=="servicio"||fechasEstados.estadoServicio(d)==="Activo")),impulsoFin:d.impulsoFin||null}));}))).flat().sort((a,b)=>new Date(b.fecha||0)-new Date(a.fecha||0)).slice(0,300);const historial=await ModeracionRegistro.find({}).sort({fecha:-1}).limit(200).lean();return res.json({motivos:motivosModeracion,resultados:filas,historial:historial.map(x=>({tipoContenido:x.tipoContenido,contenidoId:x.contenidoId,propietarioId:x.propietarioId,accion:x.accion,motivo:x.motivo,detalle:x.detalle,administradorId:x.administradorId,resultado:x.resultado,fecha:x.fecha}))});}catch(error){if(error.estado)return res.status(error.estado).json({error:error.message});console.error("ERROR CARGANDO MODERACIÓN:",error);return res.status(500).json({error:"No se pudo cargar moderación"});}});
app.post("/admin/moderacion/:tipo/:id", exigirPermisoAdmin("contenido:moderar"), async (req, res) => {
  let registro;
  try {
    const tipo = String(req.params.tipo || "");
    const Modelo = modelosModeracion[tipo];
    const accion = String(req.body?.accion || "");
    const motivo = String(req.body?.motivo || "");
    const detalle = String(req.body?.detalle || "").trim().slice(0, 300);
    if (!Modelo || !mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Contenido no válido" });
    if (!["retirar", "restaurar", "quitar_impulso"].includes(accion)) return res.status(400).json({ error: "Acción no válida" });
    if (!motivosModeracion.includes(motivo) || (accion === "quitar_impulso" && motivo === "Restauración tras revisión")) return res.status(400).json({ error: "Selecciona un motivo válido" });
    if (motivo === "Otro (explicar)" && !detalle) return res.status(400).json({ error: "Explica brevemente el motivo" });
    if (accion === "quitar_impulso" && !["evento", "servicio", "noticia", "cupon"].includes(tipo)) return res.status(400).json({ error: "Este tipo de contenido no tiene impulsos" });

    const doc = await Modelo.findById(req.params.id).select("usuario_id evento_id moderacionRetirado destacado impulsoInicio impulsoFin");
    if (!doc) return res.status(404).json({ error: "No se encontró el contenido" });
    const ahora = new Date();
    if (accion === "quitar_impulso" && !(doc.destacado && doc.impulsoFin && doc.impulsoFin > ahora)) {
      return res.status(409).json({ error: "Esta publicación no tiene un impulso activo" });
    }

    registro = await ModeracionRegistro.create({
      tipoContenido: tipo, contenidoId: String(doc._id), propietarioId: String(doc.usuario_id || ""),
      accion, motivo, detalle, administradorId: String(req.usuarioAuth.sub), resultado: "pendiente", fecha: ahora
    });

    if (accion === "quitar_impulso") {
      const actualizado = await Modelo.updateOne(
        { _id: doc._id, destacado: true, impulsoFin: { $gt: ahora } },
        { $set: { destacado: false, impulsoFin: ahora } }
      );
      if (actualizado.modifiedCount !== 1) {
        await ModeracionRegistro.updateOne({ _id: registro._id }, { $set: { resultado: "fallida" } });
        return res.status(409).json({ error: "El impulso cambió y no se pudo retirar. Actualiza la moderación." });
      }

      let cuotaRestituida = false;
      let errorDevolucion = false;
      try {
        const tipoCuota = { evento: "eventos", servicio: "servicios", noticia: "noticias", cupon: "cupones" }[tipo];
        const filtroUso = { usuario_id: String(doc.usuario_id || ""), tipo: tipoCuota, publicacion_id: doc._id };
        if (doc.impulsoInicio) {
          filtroUso.fecha_creacion = {
            $gte: new Date(doc.impulsoInicio.getTime() - 5000),
            $lte: new Date(doc.impulsoInicio.getTime() + 5000)
          };
        }
        const uso = await PlanImpulso.findOne(filtroUso).sort({ fecha_creacion: -1 }).select("_id cuotaClave usuario_id tipo fecha_creacion").lean();
        if (uso) {
          await liberarConsumoImpulso(uso);
          cuotaRestituida = (await PlanImpulso.deleteOne({ _id: uso._id })).deletedCount === 1;
        }
      } catch (error) {
        errorDevolucion = true;
        console.error("ERROR DEVOLVIENDO CUPO DEL IMPULSO:", error.code || error.name);
      }
      let avisosRetirados = 0;
      try {
        const avisos = await NotificacionUsuario.deleteMany({ tipoContenido: tipo, contenidoId: String(doc._id) });
        avisosRetirados = avisos.deletedCount || 0;
      } catch (error) {
        console.error("ERROR RETIRANDO AVISOS DEL IMPULSO:", error.code || error.name);
      }
      const notaResultado = cuotaRestituida ? "Cupo mensual restituido" : errorDevolucion ? "No se confirmó la devolución del cupo mensual" : "No había un uso de cupo asociado para devolver";
      const detalleAuditoria = [detalle, notaResultado, "Avisos internos retirados: " + avisosRetirados].filter(Boolean).join(" · ").slice(0, 300);
      await ModeracionRegistro.updateOne({ _id: registro._id }, { $set: { resultado: "completada", detalle: detalleAuditoria } });
      return res.json({
        mensaje: cuotaRestituida ? "Impulso retirado y cupo mensual devuelto" : errorDevolucion ? "Impulso retirado; no se confirmó la devolución del cupo mensual" : "Impulso retirado; no había un uso de cupo asociado para devolver",
        impulsoRetirado: true, cuotaRestituida, avisosRetirados,
        pushYaEntregadosNoRetirables: true
      });
    }

    const retirado = accion === "retirar";
    const resultado = await Modelo.updateOne({ _id: doc._id }, { $set: { moderacionRetirado: retirado } });
    if (resultado.modifiedCount !== 1 && Boolean(doc.moderacionRetirado) !== retirado) throw Error("No se actualizó el estado");
    await ModeracionRegistro.updateOne({ _id: registro._id }, { $set: { resultado: "completada" } });
    if (tipo === "comentario" && retirado) await reportesComentarios.updateMany(
      { comentario_id: doc._id, estado: "pendiente" },
      { $set: { estado: "revisado", decision: "retirado", revisadoPor: String(req.usuarioAuth.sub), fechaRevision: new Date() } }
    );
    return res.json({ mensaje: retirado ? "Contenido retirado" : "Contenido restaurado", retirado });
  } catch (error) {
    if (registro?._id) await ModeracionRegistro.updateOne({ _id: registro._id }, { $set: { resultado: "fallida" } }).catch(() => {});
    console.error("ERROR APLICANDO MODERACIÓN:", error);
    return res.status(500).json({ error: "No se pudo completar la acción de moderación" });
  }
});

// Resumen general y tendencias agregadas para la consola administrativa.
app.get("/admin/estadisticas", exigirPermisoAdmin("estadisticas:leer"), async (req, res) => {
  try {
    const zonaHoraria = "America/Bogota";
    const hoyLocal = new Intl.DateTimeFormat("en-CA", {
      timeZone: zonaHoraria, year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date());
    function fechaLocalUtc(valor) {
      if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
      const partes = valor.split("-").map(Number);
      const verificacion = new Date(Date.UTC(partes[0], partes[1] - 1, partes[2]));
      if (verificacion.getUTCFullYear() !== partes[0] || verificacion.getUTCMonth() !== partes[1] - 1 || verificacion.getUTCDate() !== partes[2]) return null;
      return new Date(Date.UTC(partes[0], partes[1] - 1, partes[2], 5));
    }
    function fechaClave(fecha) {
      const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: zonaHoraria, year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(fecha);
      const valores = Object.fromEntries(partes.map(parte => [parte.type, parte.value]));
      return valores.year + "-" + valores.month + "-" + valores.day;
    }
    const finClave = req.query.hasta || hoyLocal;
    const fechaHasta = fechaLocalUtc(finClave);
    const fechaDesde = fechaLocalUtc(req.query.desde || fechaClave(new Date(Date.now() - 29 * 86400000)));
    if (!fechaDesde || !fechaHasta || fechaDesde > fechaHasta) {
      return res.status(400).json({ error: "Indica un rango de fechas válido." });
    }
    const finExclusivo = new Date(fechaHasta.getTime() + 86400000);
    if (finExclusivo.getTime() - fechaDesde.getTime() > 731 * 86400000) {
      return res.status(400).json({ error: "El rango máximo del informe es de dos años." });
    }
    const unidad = req.query.periodo === "mes" ? "month" : "week";
    const formatoPeriodo = unidad === "month" ? "mes" : "semana";
    const recuentoPorFecha = (modelo, campoFecha) => modelo.aggregate([
      { $match: { [campoFecha]: { $gte: fechaDesde, $lt: finExclusivo } } },
      { $group: { _id: { $dateTrunc: {
        date: "$" + campoFecha, unit: unidad, timezone: zonaHoraria,
        ...(unidad === "week" ? { startOfWeek: "Monday" } : {})
      } }, cantidad: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    const [usuariosPorTipo, eventos, servicios, noticias, cupones, seguimientos,
      comentarios, notificacionesActivas, seriesUsuarios, seriesEventos, seriesServicios,
      seriesNoticias, seriesCupones, interesEvento, resumenPuntos] = await Promise.all([
      Usuario.aggregate([{ $group: { _id: "$tipo", cantidad: { $sum: 1 } } }]),
      Evento.countDocuments(), Servicio.countDocuments(), Noticia.countDocuments(), Cupon.countDocuments(),
      SeguimientoEntidad.countDocuments(), ComentarioEvento.countDocuments(),
      NotificacionUsuario.countDocuments({ expiraEn: { $gt: new Date() } }),
      Usuario.aggregate([
        { $match: { fecha_creacion: { $gte: fechaDesde, $lt: finExclusivo } } },
        { $group: { _id: {
          fecha: { $dateTrunc: {
            date: "$fecha_creacion", unit: unidad, timezone: zonaHoraria,
            ...(unidad === "week" ? { startOfWeek: "Monday" } : {})
          } },
          tipo: "$tipo"
        }, cantidad: { $sum: 1 } } },
        { $sort: { "_id.fecha": 1 } }
      ]),
      recuentoPorFecha(Evento, "fecha_creacion"),
      recuentoPorFecha(Servicio, "fecha_creacion"),
      recuentoPorFecha(Noticia, "fecha_creacion"),
      recuentoPorFecha(Cupon, "fecha_creacion"),
      Evento.aggregate([{ $group: { _id: null, total: { $sum: { $ifNull: ["$interesados", 0] } } } }]),
      MovimientoPunto.aggregate([{ $group: { _id: null,
        puntosOtorgados: { $sum: { $cond: [{ $gt: ["$puntos", 0] }, "$puntos", 0] } },
        puntosCanjeados: { $sum: { $cond: [{ $lt: ["$puntos", 0] }, { $abs: "$puntos" }, 0] } }
      } }]),
    ]);
    const porTipo = Object.fromEntries(usuariosPorTipo.map(item => [String(item._id || "sin_tipo"), item.cantidad]));
    const porPeriodo = new Map();
    for (const item of seriesUsuarios) {
      const clave = item._id.fecha.toISOString();
      if (!porPeriodo.has(clave)) porPeriodo.set(clave, { fecha: item._id.fecha, registros: {}, publicaciones: {}, puntos: {} });
      porPeriodo.get(clave).registros[item._id.tipo || "sin_tipo"] = item.cantidad;
    }
    const agregarSerie = (serie, campo, transformar) => {
      for (const item of serie) {
        const clave = item._id.toISOString();
        if (!porPeriodo.has(clave)) porPeriodo.set(clave, { fecha: item._id, registros: {}, publicaciones: {}, puntos: {} });
        const fila = porPeriodo.get(clave);
        const destino = campo === "usuario" ? fila.registros : campo === "puntos" ? fila.puntos : fila.publicaciones;
        destino[transformar || campo] = item.cantidad;
      }
    };
    agregarSerie(seriesEventos, "publicacion", "eventos");
    agregarSerie(seriesServicios, "publicacion", "servicios");
    agregarSerie(seriesNoticias, "publicacion", "noticias");
    agregarSerie(seriesCupones, "publicacion", "cupones");
    const fechaInicioBuckets = new Date(fechaDesde);
    if (unidad === "week") fechaInicioBuckets.setUTCDate(fechaInicioBuckets.getUTCDate() - ((fechaInicioBuckets.getUTCDay() + 6) % 7));
    else fechaInicioBuckets.setUTCDate(1);
    const periodos = [];
    for (let cursor = fechaInicioBuckets; cursor < finExclusivo;) {
      const clave = cursor.toISOString();
      periodos.push(porPeriodo.get(clave) || { fecha: new Date(cursor), registros: {}, publicaciones: {}, puntos: {} });
      if (unidad === "week") cursor = new Date(cursor.getTime() + 7 * 86400000);
      else cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1, 5));
    }
    const sumarSerie = serie => serie.reduce((total, item) => total + Number(item.cantidad || 0), 0);
    const publicacionesDelPeriodo = sumarSerie(seriesEventos) + sumarSerie(seriesServicios) + sumarSerie(seriesNoticias) + sumarSerie(seriesCupones);
    return res.json({
      actualizadoEn: new Date(),
      rango: { desde: fechaDesde, hasta: new Date(finExclusivo.getTime() - 1), unidad: formatoPeriodo },
      usuarios: { turistas: porTipo.usuario || 0, negocios: porTipo.negocio || 0, organizaciones: porTipo.organizacion || 0 },
      publicaciones: { eventos, servicios, noticias, cupones, totalPeriodo: publicacionesDelPeriodo },
      actividad: {
        registrosPeriodo: seriesUsuarios.reduce((total, item) => total + item.cantidad, 0),
        seguimientosActivos: seguimientos,
        interesesAcumuladosEnEventos: Number(interesEvento[0]?.total || 0),
        comentariosAcumuladosEventos: comentarios,
        notificacionesActivas: notificacionesActivas
      },
      puntos: {
        otorgados: Number(resumenPuntos[0]?.puntosOtorgados || 0),
        canjeados: Number(resumenPuntos[0]?.puntosCanjeados || 0)
      },
      tendencia: periodos
    });
  } catch (error) {
    console.error("ERROR LEYENDO ESTADÍSTICAS ADMIN:", error);
    return res.status(500).json({ error: "No se pudieron cargar las estadísticas" });
  }
});
// Informe administrativo paginado de publicaciones. Excluye correos y datos de contacto.
// Informe agregado de puntos, cupones y beneficios basado en movimientos fechados.
// Informe agregado de impulsos y notificaciones. No representa entregas al dispositivo.
app.get("/admin/impulsos-notificaciones-informe", exigirPermisoAdmin("estadisticas:leer"), async (req, res) => {
  try {
    const zona = "America/Bogota";
    const parseFecha = (valor, fin) => {
      if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
      const [anio, mes, dia] = valor.split("-").map(Number);
      const fecha = new Date(Date.UTC(anio, mes - 1, dia, 5));
      if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
      return fin ? new Date(fecha.getTime() + 86400000) : fecha;
    };
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const desde = req.query.desde ? parseFecha(String(req.query.desde), false) : parseFecha(hoy, false);
    const hasta = req.query.hasta ? parseFecha(String(req.query.hasta), true) : parseFecha(hoy, true);
    if (!desde || !hasta || desde >= hasta) return res.status(400).json({ error: "Selecciona un rango de fechas válido." });
    if (hasta.getTime() - desde.getTime() > 1096 * 86400000) return res.status(400).json({ error: "El rango máximo del informe es de tres años." });
    const unidad = req.query.periodo === "mes" ? "month" : "week";
    const bucket = campo => ({ $dateTrunc: { date: "$" + campo, unit: unidad, timezone: zona, ...(unidad === "week" ? { startOfWeek: "Monday" } : {}) } });
    const [impulsos, avisos, eventosActivos, serviciosActivos, noticiasActivas, cuponesActivos] = await Promise.all([
      PlanImpulso.aggregate([
        { $match: { fecha_creacion: { $gte: desde, $lt: hasta } } },
        { $group: { _id: bucket("fecha_creacion"),
          eventos: { $sum: { $cond: [{ $eq: ["$tipo", "evento"] }, 1, 0] } },
          servicios: { $sum: { $cond: [{ $eq: ["$tipo", "servicio"] }, 1, 0] } },
          noticias: { $sum: { $cond: [{ $eq: ["$tipo", "noticia"] }, 1, 0] } },
          cupones: { $sum: { $cond: [{ $eq: ["$tipo", "cupon"] }, 1, 0] } },
          total: { $sum: 1 }
        } }, { $sort: { _id: 1 } }
      ]),
      NotificacionUsuario.aggregate([
        { $match: { creadaEn: { $gte: desde, $lt: hasta } } },
        { $group: { _id: bucket("creadaEn"),
          generadas: { $sum: 1 },
          leidasAlConsultar: { $sum: { $cond: [{ $eq: ["$leida", true] }, 1, 0] } }
        } }, { $sort: { _id: 1 } }
      ]),
      Evento.countDocuments({ estado: "activo", destacado: true, impulsoFin: { $gt: new Date() } }),
      Servicio.countDocuments({ destacado: true, impulsoFin: { $gt: new Date() }, ...fechasEstados.filtroServiciosVigentes() }),
      Noticia.countDocuments({ destacado: true, impulsoFin: { $gt: new Date() } }),
      Cupon.countDocuments({ destacado: true, impulsoFin: { $gt: new Date() } })
    ]);
    const porFecha = new Map();
    const asegurar = fecha => {
      const clave = fecha.toISOString();
      if (!porFecha.has(clave)) porFecha.set(clave, { fecha, impulsos: {}, notificaciones: {} });
      return porFecha.get(clave);
    };
    for (const x of impulsos) Object.assign(asegurar(x._id).impulsos, {
      eventos: x.eventos, servicios: x.servicios, noticias: x.noticias, cupones: x.cupones, total: x.total
    });
    for (const x of avisos) Object.assign(asegurar(x._id).notificaciones, {
      generadas: x.generadas, leidasAlConsultar: x.leidasAlConsultar
    });
    const inicio = new Date(desde);
    if (unidad === "week") inicio.setUTCDate(inicio.getUTCDate() - ((inicio.getUTCDay() + 6) % 7));
    else inicio.setUTCDate(1);
    const serie = [];
    for (let cursor = inicio; cursor < hasta;) {
      serie.push(porFecha.get(cursor.toISOString()) || { fecha: new Date(cursor), impulsos: {}, notificaciones: {} });
      cursor = unidad === "week" ? new Date(cursor.getTime() + 7 * 86400000) : new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1, 5));
    }
    const suma = (arr, campo) => arr.reduce((total, x) => total + Number(x[campo] || 0), 0);
    return res.json({
      desde, hasta: new Date(hasta.getTime() - 1), periodo: unidad === "month" ? "mes" : "semana", serie,
      resumen: {
        impulsos: suma(impulsos, "total"),
        impulsosPorTipo: {
          eventos: suma(impulsos, "eventos"), servicios: suma(impulsos, "servicios"),
          noticias: suma(impulsos, "noticias"), cupones: suma(impulsos, "cupones")
        },
        notificacionesGeneradas: suma(avisos, "generadas"),
        notificacionesLeidasAlConsultar: suma(avisos, "leidasAlConsultar"),
        impulsosActivos: { eventos: eventosActivos, servicios: serviciosActivos, noticias: noticiasActivas, cupones: cuponesActivos }
      }
    });
  } catch (error) {
    console.error("ERROR LEYENDO INFORME DE IMPULSOS Y NOTIFICACIONES:", error);
    return res.status(500).json({ error: "No se pudo cargar el informe de impulsos y notificaciones" });
  }
});
app.get("/admin/puntos-beneficios-informe", exigirPermisoAdmin("estadisticas:leer"), async (req, res) => {
  try {
    const zona = "America/Bogota";
    const parseFecha = (valor, fin) => {
      if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
      const [anio, mes, dia] = valor.split("-").map(Number);
      const fecha = new Date(Date.UTC(anio, mes - 1, dia, 5));
      if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
      return fin ? new Date(fecha.getTime() + 86400000) : fecha;
    };
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const desde = req.query.desde ? parseFecha(String(req.query.desde), false) : parseFecha(hoy, false);
    const hasta = req.query.hasta ? parseFecha(String(req.query.hasta), true) : parseFecha(hoy, true);
    if (!desde || !hasta || desde >= hasta) return res.status(400).json({ error: "Selecciona un rango de fechas válido." });
    if (hasta.getTime() - desde.getTime() > 1096 * 86400000) return res.status(400).json({ error: "El rango máximo del informe es de tres años." });
    const unidad = req.query.periodo === "mes" ? "month" : "week";
    const bucket = campo => ({ $dateTrunc: { date: "$" + campo, unit: unidad, timezone: zona, ...(unidad === "week" ? { startOfWeek: "Monday" } : {}) } });
    const rango = campo => ({ [campo]: { $gte: desde, $lt: hasta } });
    const [puntos, cupones, redenciones, beneficios, usos, vencimientos] = await Promise.all([
      MovimientoPunto.aggregate([
        { $match: rango("fecha") },
        { $group: { _id: bucket("fecha"),
          otorgados: { $sum: { $cond: [{ $and: [{ $gt: ["$puntos", 0] }, { $ne: ["$accion", "reembolsoRecompensa"] }] }, "$puntos", 0] } },
          descontados: { $sum: { $cond: [{ $lt: ["$puntos", 0] }, { $abs: "$puntos" }, 0] } },
          devueltos: { $sum: { $cond: [{ $eq: ["$accion", "reembolsoRecompensa"] }, "$puntos", 0] } }
        } }, { $sort: { _id: 1 } }
      ]),
      AdquisicionCupon.aggregate([{ $match: rango("fecha_creacion") }, { $group: { _id: bucket("fecha_creacion"), cantidad: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      AdquisicionCupon.aggregate([
        { $unwind: "$historialRedenciones" },
        { $match: { "historialRedenciones.fecha": { $gte: desde, $lt: hasta } } },
        { $group: { _id: bucket("historialRedenciones.fecha"), cantidad: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      CanjeRecompensa.aggregate([{ $match: rango("fecha_creacion") }, { $group: { _id: bucket("fecha_creacion"), cantidad: { $sum: 1 }, puntos: { $sum: "$costoPuntos" } } }, { $sort: { _id: 1 } }]),
      CanjeRecompensa.aggregate([{ $match: { estado: "usado", usadoEn: { $gte: desde, $lt: hasta } } }, { $group: { _id: bucket("usadoEn"), cantidad: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      CanjeRecompensa.aggregate([{ $match: { estado: "vencido", expiraBeneficioEn: { $gte: desde, $lt: hasta } } }, { $group: { _id: bucket("expiraBeneficioEn"), cantidad: { $sum: 1 } } }, { $sort: { _id: 1 } }])
    ]);
    const mapa = new Map();
    const asegurar = fecha => {
      const clave = fecha.toISOString();
      if (!mapa.has(clave)) mapa.set(clave, { fecha, puntos: {}, cupones: {}, beneficios: {} });
      return mapa.get(clave);
    };
    for (const x of puntos) Object.assign(asegurar(x._id).puntos, { otorgados: x.otorgados, descontados: x.descontados, devueltos: x.devueltos });
    for (const x of cupones) asegurar(x._id).cupones.adquiridos = x.cantidad;
    for (const x of redenciones) asegurar(x._id).cupones.redimidos = x.cantidad;
    for (const x of beneficios) Object.assign(asegurar(x._id).beneficios, { adquiridos: x.cantidad, puntos: x.puntos });
    for (const x of usos) asegurar(x._id).beneficios.usados = x.cantidad;
    for (const x of vencimientos) asegurar(x._id).beneficios.vencidos = x.cantidad;
    const inicio = new Date(desde);
    if (unidad === "week") inicio.setUTCDate(inicio.getUTCDate() - ((inicio.getUTCDay() + 6) % 7));
    else inicio.setUTCDate(1);
    const serie = [];
    for (let cursor = inicio; cursor < hasta;) {
      serie.push(mapa.get(cursor.toISOString()) || { fecha: new Date(cursor), puntos: {}, cupones: {}, beneficios: {} });
      cursor = unidad === "week" ? new Date(cursor.getTime() + 7 * 86400000) : new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1, 5));
    }
    const suma = (arr, key) => arr.reduce((n, x) => n + Number(x[key] || 0), 0);
    return res.json({
      desde, hasta: new Date(hasta.getTime() - 1), periodo: unidad === "month" ? "mes" : "semana", serie,
      resumen: {
        puntosOtorgados: suma(puntos, "otorgados"), puntosDescontados: suma(puntos, "descontados"), puntosDevueltos: suma(puntos, "devueltos"),
        cuponesAdquiridos: suma(cupones, "cantidad"), redencionesCupones: suma(redenciones, "cantidad"),
        beneficiosAdquiridos: suma(beneficios, "cantidad"), beneficiosUsados: suma(usos, "cantidad"),
        beneficiosVencidos: suma(vencimientos, "cantidad"), puntosGastadosEnBeneficios: suma(beneficios, "puntos")
      }
    });
  } catch (error) {
    console.error("ERROR LEYENDO INFORME DE PUNTOS Y BENEFICIOS:", error);
    return res.status(500).json({ error: "No se pudo cargar el informe de puntos, cupones y beneficios" });
  }
});
app.get("/admin/publicaciones-informe", exigirPermisoAdmin("estadisticas:leer"), async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const zona = "America/Bogota";
    const parseFecha = (valor, fin) => {
      if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
      const [anio, mes, dia] = valor.split("-").map(Number);
      const fecha = new Date(Date.UTC(anio, mes - 1, dia, 5));
      if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
      return fin ? new Date(fecha.getTime() + 86400000) : fecha;
    };
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const desde = req.query.desde ? parseFecha(String(req.query.desde), false) : parseFecha(hoy, false);
    const hasta = req.query.hasta ? parseFecha(String(req.query.hasta), true) : parseFecha(hoy, true);
    if (!desde || !hasta || desde >= hasta) return res.status(400).json({ error: "Selecciona un rango de fechas válido." });
    if (hasta.getTime() - desde.getTime() > 731 * 86400000) return res.status(400).json({ error: "El rango máximo es de dos años." });
    const tipos = {
      evento: Evento, servicio: Servicio, noticia: Noticia, cupon: Cupon, mural: Muro
    };
    const tipo = String(req.query.tipo || "todos");
    if (tipo !== "todos" && !Object.hasOwn(tipos, tipo)) return res.status(400).json({ error: "El tipo de publicación no es válido." });
    const texto = String(req.query.buscar || "").trim().slice(0, 80);
    const escapado = texto.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
    const limiteEntrada = Number.parseInt(String(req.query.limite || "50"), 10);
    const limite = Number.isInteger(limiteEntrada) ? Math.max(10, Math.min(100, limiteEntrada)) : 50;
    const offsetEntrada = Number.parseInt(String(req.query.offset || "0"), 10);
    const offset = Number.isInteger(offsetEntrada) ? Math.max(0, Math.min(10000, offsetEntrada)) : 0;
    const etapasTipo = nombre => [
      { $match: { fecha_creacion: { $gte: desde, $lt: hasta } } },
      { $project: {
        _id: 1, codigo: 1, moderacionRetirado: 1, fecha: 1, fechaFin: 1, fechaInicio: 1, fechaInicioServicio: 1, fechaFinServicio: 1, duracionSemanas: 1, cantidad: 1, adquiridos: 1, tipo: { $literal: nombre }, usuario_id: 1, fecha_creacion: 1,
        titulo: { $ifNull: ["$titulo", { $ifNull: ["$nombre", "Sin título"] }] },
        estado: { $ifNull: ["$estado", null] },
        interacciones: { $ifNull: ["$interesados", { $ifNull: ["$adquiridos", 0] }] },
        destacado: { $ifNull: ["$destacado", false] }, impulsoInicio: 1, impulsoFin: 1
      } }
    ];
    const entradas = Object.entries(tipos);
    const pipeline = etapasTipo("evento");
    for (const [nombre, modelo] of entradas.slice(1)) {
      pipeline.push({ $unionWith: { coll: modelo.collection.name, pipeline: etapasTipo(nombre) } });
    }
    const filtros = {};
    if (tipo !== "todos") filtros.tipo = tipo;
    if (escapado) filtros.$or = ["titulo", "codigo"].map(campo => ({ [campo]: { $regex: escapado, $options: "i" } }));
    if (Object.keys(filtros).length) pipeline.push({ $match: filtros });
    pipeline.push({ $facet: {
      filas: [{ $sort: { fecha_creacion: -1, _id: -1 } }, { $skip: offset }, { $limit: limite }],
      resumen: [{ $group: { _id: "$tipo", cantidad: { $sum: 1 } } }],
      total: [{ $count: "cantidad" }]
    } });
    const resultado = (await Evento.aggregate(pipeline))[0] || {};
    const filas = resultado.filas || [];
    const propietariosIds = [...new Set(filas.map(fila => String(fila.usuario_id || "")).filter(mongoose.Types.ObjectId.isValid))];
    const propietarios = propietariosIds.length
      ? await Usuario.find({ _id: { $in: propietariosIds } }).select("entidad nombre apellido tipo").lean()
      : [];
    const porId = new Map(propietarios.map(usuario => [String(usuario._id), usuario]));
    const ahora = new Date();
    const tiposResumen = Object.fromEntries((resultado.resumen || []).map(item => [item._id, item.cantidad]));
    return res.json({
      desde, hasta: new Date(hasta.getTime() - 1), total: resultado.total?.[0]?.cantidad || 0,
      siguienteOffset: offset + filas.length < (resultado.total?.[0]?.cantidad || 0) ? offset + filas.length : null,
      resumen: tiposResumen,
      publicaciones: filas.map(fila => {
        const propietario = porId.get(String(fila.usuario_id)) || {};
        return informePublicaciones.presentar(fila, propietario, ahora);
      })
    });
  } catch (error) {
    console.error("ERROR LEYENDO INFORME ADMIN DE PUBLICACIONES:", error);
    return res.status(500).json({ error: "No se pudo cargar el informe de publicaciones" });
  }
});
const tiposRecompensaValidos = ["descuento", "experiencia", "evento_vip", "producto", "beneficio_goparce"];
const estadosRecompensaValidos = ["borrador", "activo", "pausado", "archivado"];
async function validarDatosRecompensa(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return null;
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  const tipo = String(datos.tipo || "").trim().toLowerCase();
  const descripcion = typeof datos.descripcion === "string" ? datos.descripcion.trim() : "";
  const condiciones = typeof datos.condiciones === "string" ? datos.condiciones.trim() : "";
  const fuenteTipo = String(datos.fuenteTipo || (datos.proveedorTipo === "entidad" ? "entidad" : "goparce")).trim().toLowerCase();
  const fuenteId = String(datos.fuenteId || datos.entidad_id || "").trim();
  const costoPuntos = datos.costoPuntos;
  const porcentajeReembolsoVencimiento = 60;
  const maximoPorUsuario = datos.maximoPorUsuario;
  const cantidadLimitada = datos.cantidadLimitada;
  const estado = String(datos.estado || "borrador").trim().toLowerCase();
  const campanaConjunta = datos.campanaConjunta === true;
  const participantesIds = Array.isArray(datos.entidadesParticipantes)
    ? [...new Set(datos.entidadesParticipantes.map(String).map(id => id.trim()).filter(Boolean))] : [];
  if (nombre.length < 2 || nombre.length > 100 || !tiposRecompensaValidos.includes(tipo)) return null;
  if (!descripcion || descripcion.length > 1200 || condiciones.length > 2000) return null;
  if (!Number.isInteger(costoPuntos) || costoPuntos < 1 || costoPuntos > 100000) return null;
  if (!Number.isInteger(maximoPorUsuario) || maximoPorUsuario < 1 || maximoPorUsuario > 100) return null;
  if (typeof cantidadLimitada !== "boolean" || !estadosRecompensaValidos.includes(estado)) return null;
  if (!["goparce", "entidad", "evento", "servicio"].includes(fuenteTipo)) return null;
  if (participantesIds.length > 10 || (!campanaConjunta && participantesIds.length)) return null;

  const mecanicaPromocion = tipo === "descuento" ? String(datos.mecanicaPromocion || "").trim().toLowerCase() : "ninguno";
  const valorPromocion = datos.valorPromocion;
  if (tipo === "descuento" && !["porcentaje", "valor", "2x1", "4x3"].includes(mecanicaPromocion)) return null;
  if (mecanicaPromocion === "porcentaje" && (!Number.isFinite(valorPromocion) || valorPromocion < 1 || valorPromocion > 100)) return null;
  if (mecanicaPromocion === "valor" && (!Number.isFinite(valorPromocion) || valorPromocion <= 0 || valorPromocion > 100000000)) return null;
  if (["2x1", "4x3", "ninguno"].includes(mecanicaPromocion) && valorPromocion != null && valorPromocion !== "") return null;
  if (tipo === "evento_vip" && fuenteTipo !== "evento") return null;
  const cantidadTotal = cantidadLimitada ? datos.cantidadTotal : null;
  if (cantidadLimitada && (!Number.isInteger(cantidadTotal) || cantidadTotal < 1 || cantidadTotal > 1000000)) return null;

  const parseFecha = valor => {
    if (valor === null || valor === undefined || valor === "") return null;
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? undefined : fecha;
  };
  const fechaInicio = parseFecha(datos.fechaInicio);
  const fechaFin = parseFecha(datos.fechaFin);
  if (fechaInicio === undefined || fechaFin === undefined || (fechaInicio && fechaFin && fechaFin < fechaInicio)) return null;

  let entidad_id = "";
  let proveedorTipo = "goparce";
  let proveedorNombre = "GO PARCE";
  let ubicacion = typeof datos.ubicacion === "string" ? datos.ubicacion.trim() : "";
  if (ubicacion.length > 240) return null;
  if (fuenteTipo !== "goparce") {
    if (!mongoose.Types.ObjectId.isValid(fuenteId)) return null;
    let propietarioId = fuenteId;
    if (fuenteTipo === "evento") {
      const evento = await Evento.findById(fuenteId).select("usuario_id").lean();
      if (!evento) return null;
      propietarioId = String(evento.usuario_id || "");
    } else if (fuenteTipo === "servicio") {
      const servicio = await Servicio.findById(fuenteId).select("usuario_id").lean();
      if (!servicio) return null;
      propietarioId = String(servicio.usuario_id || "");
    }
    const entidad = await Usuario.findById(propietarioId).select("tipo entidad nombre apellido").lean();
    if (!entidad || !["negocio", "organizacion"].includes(String(entidad.tipo || "").toLowerCase())) return null;
    entidad_id = String(entidad._id);
    proveedorTipo = "entidad";
    proveedorNombre = String(entidad.entidad || `${entidad.nombre || ""} ${entidad.apellido || ""}`.trim() || "Entidad").slice(0, 120);
  }
  let entidadesParticipantes = [];
  if (campanaConjunta) {
    if (!participantesIds.length || participantesIds.some(id => !mongoose.Types.ObjectId.isValid(id))) return null;
    if (entidad_id && participantesIds.includes(entidad_id)) return null;
    const participantes = await Usuario.find({ _id: { $in: participantesIds }, tipo: { $in: ["negocio", "organizacion"] } })
      .select("_id entidad nombre apellido").lean();
    if (participantes.length !== participantesIds.length) return null;
    entidadesParticipantes = participantes.map(item => ({
      entidad_id: String(item._id),
      nombre: String(item.entidad || `${item.nombre || ""} ${item.apellido || ""}`.trim() || "Entidad").slice(0, 120)
    }));
  }

  return {
    nombre, tipo, descripcion, condiciones, costoPuntos, porcentajeReembolsoVencimiento,
    fuenteTipo, fuenteId: fuenteTipo === "goparce" ? "" : fuenteId,
    mecanicaPromocion, valorPromocion: ["porcentaje", "valor"].includes(mecanicaPromocion) ? Number(valorPromocion) : null,
    proveedorTipo, entidad_id, proveedorNombre, campanaConjunta, entidadesParticipantes, ubicacion,
    cantidadLimitada, cantidadTotal, maximoPorUsuario,
    fechaInicio, fechaFin, estado
  };
}
app.get("/recompensas", autenticarTurista, async (req, res) => {
  try {
    const ahora = new Date();
    const canjesActivos = await CanjeRecompensa.find({ usuario_id: String(req.usuarioAuth.sub), estado: "activo" }).select("_id recompensa_id").lean();
    const idsCanjesActivos = canjesActivos.map(canje => canje.recompensa_id);
    const filtros = [
      { estado: "activo" },
      { $or: [{ fechaInicio: { $exists: false } }, { fechaInicio: null }, { fechaInicio: { $lte: ahora } }] },
      { $or: [{ fechaFin: { $exists: false } }, { fechaFin: null }, { fechaFin: { $gt: ahora } }] },
      { $or: [{ _id: { $in: idsCanjesActivos } }, { cantidadLimitada: { $ne: true } }, { $expr: { $lt: ["$cantidadCanjeada", "$cantidadTotal"] } }] }
    ];
    const [recompensas, saldoAgg] = await Promise.all([
      Recompensa.find({ $and: filtros })
        .select("nombre tipo fuenteTipo fuenteId mecanicaPromocion valorPromocion descripcion condiciones costoPuntos porcentajeReembolsoVencimiento proveedorTipo entidad_id proveedorNombre campanaConjunta entidadesParticipantes ubicacion cantidadLimitada cantidadTotal cantidadCanjeada maximoPorUsuario fechaInicio fechaFin")
        .sort({ fechaInicio: 1, costoPuntos: 1, fecha_creacion: -1 }).limit(200).lean(),
      MovimientoPunto.aggregate([
        { $match: { usuario_id: String(req.usuarioAuth.sub) } },
        { $group: { _id: null, saldo: { $sum: "$puntos" } } }
      ])
    ]);
    const canjesPorRecompensa = new Map(canjesActivos.map(canje => [String(canje.recompensa_id), canje]));
    const idsEventos = recompensas.filter(item => item.fuenteTipo === "evento").map(item => item.fuenteId);
    const idsServicios = recompensas.filter(item => item.fuenteTipo === "servicio").map(item => item.fuenteId);
    const [eventos, servicios] = await Promise.all([
      idsEventos.length ? Evento.find({ _id: { $in: idsEventos } }).select("_id titulo").lean() : [],
      idsServicios.length ? Servicio.find({ _id: { $in: idsServicios } }).select("_id titulo").lean() : []
    ]);
    const nombresVinculados = new Map([...eventos, ...servicios].map(item => [String(item._id), String(item.titulo || "Publicación")]));
    const catalogo = recompensas.map(({ fuenteId, fuenteTipo, proveedorNombre, ...item }) => ({
      ...item,
      fuenteNombre: fuenteTipo === "goparce" ? "GO PARCE" : fuenteTipo === "entidad" ? (proveedorNombre || "Entidad") : (nombresVinculados.get(String(fuenteId)) || "Publicación vinculada"),
      canjeActivo: canjesPorRecompensa.has(String(item._id)),
      canjeId: canjesPorRecompensa.get(String(item._id)) ? String(canjesPorRecompensa.get(String(item._id))._id) : ""
    }));
    return res.json({ saldoPuntos: Number(saldoAgg[0]?.saldo || 0), recompensas: catalogo });
  } catch (error) {
    console.error("ERROR LISTANDO RECOMPENSAS TURISTA:", error);
    return res.status(500).json({ error: "No se pudo cargar el catálogo de beneficios" });
  }
});
async function adquirirBloqueoCanje(usuarioId) {
  const propietario = crypto.randomBytes(16).toString("hex");
  for (let intento = 0; intento < 40; intento++) {
    const ahora = new Date();
    try {
      const bloqueo = await BloqueoCanjePuntos.findOneAndUpdate(
        { usuario_id: String(usuarioId), $or: [{ expiraEn: { $lte: ahora } }, { propietario }] },
        { $set: { propietario, expiraEn: new Date(Date.now() + 120000) } },
        { upsert: true, new: true }
      );
      if (bloqueo && bloqueo.propietario === propietario) return propietario;
    } catch (error) { if (error.code !== 11000) throw error; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("CANJE_OCUPADO");
}
async function liberarBloqueoCanje(usuarioId, propietario) {
  await BloqueoCanjePuntos.updateOne({ usuario_id: String(usuarioId), propietario }, { $set: { expiraEn: new Date(0) } });
}
function urlBaseQr() {
  const base = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
  if (!base) return null;
  try {
    const parsed = new URL(base);
    return ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password ? base : null;
  } catch (_) { return null; }
}
async function crearUrlQrBeneficio(canje) {
  const base = urlBaseQr();
  if (!base) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  const vence = new Date(Date.now() + 10 * 60 * 1000);
  canje.tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  canje.tokenExpiraEn = vence;
  await canje.save();
  return { url: base + "/canjear-beneficio?codigo=" + encodeURIComponent(token), expiraEn: vence };
}
app.post("/recompensas/:id/canjear", autenticarTurista, async (req, res) => {
  const usuarioId = String(req.usuarioAuth.sub);
  let propietario;
  let movimientoId;
  let canjeRecordId;
  let recompensaReservada = false;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Beneficio no válido" });
    if (!urlBaseQr()) return res.status(503).json({ error: "Falta configurar PUBLIC_BASE_URL para generar el QR en la red de prueba" });
    propietario = await adquirirBloqueoCanje(usuarioId);
    const recompensaId = new mongoose.Types.ObjectId(req.params.id);
    let canje = await CanjeRecompensa.findOne({ usuario_id: usuarioId, recompensa_id: recompensaId, estado: "activo" });
    if (canje) {
      const qr = await crearUrlQrBeneficio(canje);
      return res.json({ mensaje: "Ya tienes este beneficio adquirido", adquirido: true, canjeId: String(canje._id), ...qr });
    }
    const ahora = new Date();
    const recompensa = await Recompensa.findOne({
      _id: recompensaId, estado: "activo",
      $and: [
        { $or: [{ fechaInicio: { $exists: false } }, { fechaInicio: null }, { fechaInicio: { $lte: ahora } }] },
        { $or: [{ fechaFin: { $exists: false } }, { fechaFin: null }, { fechaFin: { $gt: ahora } }] }
      ]
    }).lean();
    if (!recompensa) return res.status(404).json({ error: "Este beneficio no está activo o ya venció" });
    const adquiridos = await CanjeRecompensa.countDocuments({ usuario_id: usuarioId, recompensa_id: recompensaId });
    if (adquiridos >= Number(recompensa.maximoPorUsuario || 1)) return res.status(409).json({ error: "Ya alcanzaste el máximo de adquisiciones de este beneficio" });
    const saldo = await MovimientoPunto.aggregate([
      { $match: { usuario_id: usuarioId } },
      { $group: { _id: null, saldo: { $sum: "$puntos" } } }
    ]);
    const saldoActual = Number(saldo[0]?.saldo || 0);
    const costo = Number(recompensa.costoPuntos || 0);
    if (saldoActual < costo) return res.status(409).json({ error: "No tienes puntos suficientes", saldoPuntos: saldoActual, costoPuntos: costo });
    const filtroStock = { _id: recompensaId, estado: "activo" };
    if (recompensa.cantidadLimitada) filtroStock.$expr = { $lt: ["$cantidadCanjeada", "$cantidadTotal"] };
    const reservada = await Recompensa.findOneAndUpdate(filtroStock, { $inc: { cantidadCanjeada: 1 } }, { new: true });
    if (!reservada) return res.status(409).json({ error: "Este beneficio se agotó. Actualiza el catálogo." });
    recompensaReservada = true;
    const _idCanje = new mongoose.Types.ObjectId();
    const claveMovimiento = "canje-recompensa:" + String(_idCanje);
    const movimiento = await MovimientoPunto.create({
      usuario_id: usuarioId, clave: claveMovimiento, accion: "canjeRecompensa",
      referenciaId: String(_idCanje), puntos: -costo,
      descripcion: ("Adquiriste el beneficio: " + recompensa.nombre).slice(0, 180), fecha: ahora
    });
    movimientoId = movimiento._id;
    canjeRecordId = _idCanje;
    canje = await CanjeRecompensa.create({
      _id: _idCanje, recompensa_id: recompensaId, usuario_id: usuarioId,
      tokenHash: crypto.randomBytes(32).toString("hex"), tokenExpiraEn: new Date(0),
      costoPuntos: costo, expiraBeneficioEn: recompensa.fechaFin || null, estado: "activo"
    });
    const qr = await crearUrlQrBeneficio(canje);
    return res.status(201).json({ mensaje: "Beneficio adquirido. Los puntos se descontaron.", adquirido: true, canjeId: String(canje._id), costoPuntos: costo, saldoPuntos: saldoActual - costo, ...qr });
  } catch (error) {
    if (canjeRecordId) await CanjeRecompensa.deleteOne({ _id: canjeRecordId, estado: "activo" }).catch(() => {});
    if (movimientoId) await MovimientoPunto.deleteOne({ _id: movimientoId }).catch(() => {});
    if (recompensaReservada) await Recompensa.updateOne({ _id: req.params.id, cantidadCanjeada: { $gt: 0 } }, { $inc: { cantidadCanjeada: -1 } }).catch(() => {});
    if (error.message === "CANJE_OCUPADO") return res.status(409).json({ error: "Tu solicitud de canje sigue en proceso. Inténtalo de nuevo en unos segundos." });
    console.error("ERROR ADQUIRIENDO BENEFICIO:", error);
    return res.status(500).json({ error: "No se pudo adquirir el beneficio" });
  } finally {
    if (propietario) await liberarBloqueoCanje(usuarioId, propietario).catch(() => {});
  }
});
app.get("/recompensas/canjes/:id/qr", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Canje no válido" });
    if (!urlBaseQr()) return res.status(503).json({ error: "Falta configurar PUBLIC_BASE_URL" });
    const canje = await CanjeRecompensa.findOne({ _id: req.params.id, usuario_id: String(req.usuarioAuth.sub), estado: "activo" });
    if (!canje) return res.status(404).json({ error: "No encontramos un beneficio activo para ese canje" });
    if (canje.expiraBeneficioEn && canje.expiraBeneficioEn <= new Date()) return res.status(410).json({ error: "Este beneficio venció" });
    const qr = await crearUrlQrBeneficio(canje);
    return res.json(qr);
  } catch (error) {
    console.error("ERROR GENERANDO QR DE BENEFICIO:", error);
    return res.status(500).json({ error: "No se pudo generar el QR" });
  }
});
app.get("/api/canjear-beneficio/:codigo", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const codigo = String(req.params.codigo || "");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(codigo)) return res.status(400).json({ error: "QR no válido" });
    const tokenHash = crypto.createHash("sha256").update(codigo).digest("hex");
    const canje = await CanjeRecompensa.findOne({ tokenHash }).lean();
    if (!canje) return res.status(404).json({ error: "Este QR no es válido" });
    if (canje.estado !== "activo") return res.status(409).json({ error: canje.estado === "usado" ? "Este beneficio ya fue redimido" : "Este beneficio venció sin usarse" });
    if (!canje.tokenExpiraEn || canje.tokenExpiraEn <= new Date()) return res.status(410).json({ error: "Este QR venció. El turista puede generar otro desde la app." });
    if (canje.expiraBeneficioEn && canje.expiraBeneficioEn <= new Date()) return res.status(410).json({ error: "Este beneficio venció" });
    const recompensa = await Recompensa.findById(canje.recompensa_id).select("nombre tipo proveedorNombre descripcion condiciones mecanicaPromocion valorPromocion ubicacion").lean();
    if (!recompensa) return res.status(404).json({ error: "Beneficio no encontrado" });
    return res.json({ recompensa, costoPuntos: canje.costoPuntos, venceQr: canje.tokenExpiraEn });
  } catch (error) {
    console.error("ERROR VALIDANDO QR DE BENEFICIO:", error);
    return res.status(500).json({ error: "No se pudo validar el beneficio" });
  }
});
app.post("/api/canjear-beneficio/:codigo", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const clave = canjesQR.claveOperacion(req);
    const codigo = String(req.params.codigo || "");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(codigo)) return res.status(400).json({ error: "QR no válido" });
    const tokenHash = crypto.createHash("sha256").update(codigo).digest("hex");
    const ahora = new Date();
    const canje = await canjesQR.confirmarBeneficio({ Modelo: CanjeRecompensa, tokenHash, clave, ahora });
    if (!canje) return res.status(409).json({ error: "QR vencido, inválido o ya redimido" });
    const recompensa = await Recompensa.findById(canje.recompensa_id).select("nombre proveedorNombre").lean();
    return res.json({ mensaje: "Beneficio redimido correctamente", nombre: recompensa?.nombre || "Beneficio", proveedor: recompensa?.proveedorNombre || "GO PARCE" });
  } catch (error) {
    if (error.estado) return res.status(error.estado).json({ error: error.message });
    console.error("ERROR REDIMIENDO BENEFICIO:", error);
    return res.status(500).json({ error: "No se pudo registrar el uso del beneficio" });
  }
});
async function procesarReembolsosBeneficiosVencidos() {
  if (mongoose.connection.readyState !== 1) return;
  const ahora = new Date();
  const pendientes = await CanjeRecompensa.find({ estado: "activo", expiraBeneficioEn: { $lte: ahora } }).select("_id").limit(200).lean();
  for (const item of pendientes) await CanjeRecompensa.updateOne({ _id: item._id, estado: "activo" }, { $set: { estado: "vencido" } });
  const vencidos = await CanjeRecompensa.find({ estado: "vencido", $or: [{ reembolsoProcesado: false }, { stockDevuelto: false }] }).limit(200).lean();
  for (const canje of vencidos) {
    const reembolso = Math.floor(Number(canje.costoPuntos || 0) * 0.6);
    try {
      if (reembolso > 0) await MovimientoPunto.updateOne(
        { clave: "reembolso-canje:" + String(canje._id) },
        { $setOnInsert: { usuario_id: canje.usuario_id, clave: "reembolso-canje:" + String(canje._id), accion: "reembolsoRecompensa", referenciaId: String(canje._id), puntos: reembolso, descripcion: "Reembolso del 60% por beneficio vencido sin usar", fecha: ahora } },
        { upsert: true }
      );
      await CanjeRecompensa.updateOne({ _id: canje._id, estado: "vencido" }, { $set: { reembolsoProcesado: true } });
      if (!canje.stockDevuelto) {
        await devolverStock({ Recompensa, CanjeRecompensa, canje });
      }
    } catch (error) { console.error("ERROR PROCESANDO REEMBOLSO DE BENEFICIO:", error); }
  }
}
setInterval(() => procesarReembolsosBeneficiosVencidos().catch(error => console.error("ERROR EN REEMBOLSOS DE BENEFICIOS:", error)), 60000);
app.get("/mis/recompensas", autenticarTurista, async (req, res) => {
  try {
    await procesarReembolsosBeneficiosVencidos();
    const canjes = await CanjeRecompensa.find({ usuario_id: String(req.usuarioAuth.sub) }).sort({ fecha_creacion: -1 }).limit(200).lean();
    const ids = [...new Set(canjes.map(canje => String(canje.recompensa_id)))];
    const recompensas = ids.length ? await Recompensa.find({ _id: { $in: ids } })
      .select("nombre proveedorNombre descripcion condiciones ubicacion mecanicaPromocion valorPromocion")
      .lean() : [];
    const porId = new Map(recompensas.map(item => [String(item._id), item]));
    return res.json(canjes.map(canje => ({
      canjeId: String(canje._id), estado: canje.estado, costoPuntos: canje.costoPuntos,
      puntosDevueltos: canje.estado === "vencido" && canje.reembolsoProcesado ? Math.floor(Number(canje.costoPuntos || 0) * 0.6) : 0,
      fechaAdquisicion: canje.fecha_creacion, expiraBeneficioEn: canje.expiraBeneficioEn || null,
      recompensa: porId.get(String(canje.recompensa_id)) || { nombre: "Beneficio" }
    })));
  } catch (error) {
    console.error("ERROR LISTANDO MIS BENEFICIOS:", error);
    return res.status(500).json({ error: "No se pudo cargar tu historial de beneficios" });
  }
});
app.get("/admin/recompensas", exigirPermisoAdmin("recompensas:leer"), async (req, res) => {
  try {
    const [recompensas, entidades, eventos, servicios] = await Promise.all([
      Recompensa.find().sort({ fecha_edicion: -1 }).limit(500).lean(),
      Usuario.find({ tipo: { $in: ["negocio", "organizacion"] } }).select("entidad nombre apellido tipo").sort({ entidad: 1, nombre: 1 }).lean(),
      Evento.find({ estado: { $ne: "inactivo" } }).select("titulo usuario_id").sort({ fecha_creacion: -1 }).limit(500).lean(),
      Servicio.find().select("titulo usuario_id").sort({ fecha_creacion: -1 }).limit(500).lean()
    ]);
    const nombresEntidad = new Map(entidades.map(item => [String(item._id), String(item.entidad || `${item.nombre || ""} ${item.apellido || ""}`.trim() || "Entidad")]));
    return res.json({
      recompensas,
      entidades: entidades.map(item => ({
        id: String(item._id), tipo: item.tipo,
        nombre: String(item.entidad || `${item.nombre || ""} ${item.apellido || ""}`.trim() || "Entidad")
      })),
      eventos: eventos.map(item => ({ id: String(item._id), titulo: item.titulo || "Evento", entidadId: String(item.usuario_id || ""), entidad: nombresEntidad.get(String(item.usuario_id)) || "Entidad" })),
      servicios: servicios.map(item => ({ id: String(item._id), titulo: item.titulo || "Servicio", entidadId: String(item.usuario_id || ""), entidad: nombresEntidad.get(String(item.usuario_id)) || "Entidad" }))
    });
  } catch (error) {
    console.error("ERROR LISTANDO RECOMPENSAS ADMIN:", error);
    return res.status(500).json({ error: "No se pudo cargar el catálogo de recompensas" });
  }
});
app.post("/admin/recompensas", exigirPermisoAdmin("recompensas:editar"), async (req, res) => {
  try {
    const datos = await validarDatosRecompensa(req.body);
    if (!datos) return res.status(400).json({ error: "Revisa los datos, costo, límites, proveedor y vigencia del premio" });
    const adminId = String(req.usuarioAuth.sub);
    const recompensa = await Recompensa.create({
      ...datos, creadoPor: adminId, editadoPor: adminId, fecha_edicion: new Date(),
      historial: [{ administradorId: adminId, fecha: new Date(), accion: "creada", datos }]
    });
    return res.status(201).json({ mensaje: "Recompensa creada", recompensa });
  } catch (error) {
    console.error("ERROR CREANDO RECOMPENSA:", error);
    return res.status(500).json({ error: "No se pudo crear la recompensa" });
  }
});
app.put("/admin/recompensas/:id", exigirPermisoAdmin("recompensas:editar"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Recompensa no válida" });
    const recompensa = await Recompensa.findById(req.params.id);
    if (!recompensa) return res.status(404).json({ error: "Recompensa no encontrada" });
    const datos = await validarDatosRecompensa(req.body);
    if (!datos) return res.status(400).json({ error: "Revisa los datos, costo, límites, proveedor y vigencia del premio" });
    if (datos.cantidadLimitada && datos.cantidadTotal < (recompensa.cantidadCanjeada || 0))
      return res.status(409).json({ error: "La cantidad disponible no puede ser menor que los canjes ya emitidos" });
    Object.assign(recompensa, datos, { editadoPor: String(req.usuarioAuth.sub), fecha_edicion: new Date() });
    recompensa.historial = [...(recompensa.historial || []), {
      administradorId: String(req.usuarioAuth.sub), fecha: new Date(), accion: "actualizada", datos
    }].slice(-100);
    await recompensa.save();
    return res.json({ mensaje: "Recompensa actualizada", recompensa });
  } catch (error) {
    console.error("ERROR ACTUALIZANDO RECOMPENSA:", error);
    return res.status(500).json({ error: "No se pudo actualizar la recompensa" });
  }
});

// Configuración editable del programa de puntos. Solo el panel administrativo puede cambiar reglas.
function validarReglasPuntos(reglas) {
  if (!reglas || typeof reglas !== "object" || Array.isArray(reglas)) return null;
  const validarGrupo = (grupo, camposNumericos, camposBooleanos, requierePeriodo = false) => {
    if (!grupo || typeof grupo !== "object" || Array.isArray(grupo)) return null;
    const salida = {};
    for (const campo of camposNumericos) {
      const n = grupo[campo];
      if (!Number.isInteger(n) || n < 0 || n > 10000) return null;
      salida[campo] = n;
    }
    for (const campo of camposBooleanos) {
      if (typeof grupo[campo] !== "boolean") return null;
      salida[campo] = grupo[campo];
    }
    if (requierePeriodo) {
      if (!["semana", "mes"].includes(grupo.periodoLimite)) return null;
      salida.periodoLimite = grupo.periodoLimite;
    }
    return salida;
  };
  const seguirEntidad = validarGrupo(reglas.seguirEntidad, ["puntos", "cantidadLimite"], ["habilitado"], true);
  const interesEvento = validarGrupo(reglas.interesEvento, ["puntos", "cantidadLimite"], ["habilitado"], true);
  const comentarioEvento = validarGrupo(reglas.comentarioEvento, ["puntos", "cantidadLimite"], ["habilitado", "soloDespuesInicio"], true);
  if (!seguirEntidad || !interesEvento || !comentarioEvento) return null;
  if (seguirEntidad.puntos > 1000 || interesEvento.puntos > 1000 || comentarioEvento.puntos > 1000) return null;
  for (const regla of [seguirEntidad, interesEvento, comentarioEvento]) {
    if (regla.cantidadLimite > 10000 || !["semana", "mes"].includes(regla.periodoLimite)) return null;
  }
  return {
    seguirEntidad,
    interesEvento,
    comentarioEvento: { ...comentarioEvento, maximoPorEvento: 1 }
  };
}
function normalizarReglasPuntos(reglas) {
  if (!reglas || typeof reglas !== "object" || Array.isArray(reglas)) return reglasPuntosPorDefecto;
  const adaptar = (clave, periodoAntiguo, cantidadAntigua) => {
    const actual = reglas[clave] || {};
    return {
      habilitado: typeof actual.habilitado === "boolean" ? actual.habilitado : reglasPuntosPorDefecto[clave].habilitado,
      puntos: Number.isInteger(actual.puntos) ? actual.puntos : reglasPuntosPorDefecto[clave].puntos,
      periodoLimite: ["semana", "mes"].includes(actual.periodoLimite) ? actual.periodoLimite : periodoAntiguo,
      cantidadLimite: Number.isInteger(actual.cantidadLimite) ? actual.cantidadLimite
        : Number.isInteger(actual[cantidadAntigua]) ? actual[cantidadAntigua]
        : reglasPuntosPorDefecto[clave].cantidadLimite
    };
  };
  const comentarios = adaptar("comentarioEvento", "semana", "maximoSemanal");
  const comentarioAntiguo = reglas.comentarioEvento || {};
  const combinadas = {
    seguirEntidad: adaptar("seguirEntidad", "mes", "maximoMensual"),
    interesEvento: adaptar("interesEvento", "semana", "maximoSemanal"),
    comentarioEvento: {
      ...comentarios,
      periodoLimite: comentarios.periodoLimite,
      soloDespuesInicio: typeof comentarioAntiguo.soloDespuesInicio === "boolean"
        ? comentarioAntiguo.soloDespuesInicio : reglasPuntosPorDefecto.comentarioEvento.soloDespuesInicio
    }
  };
  return validarReglasPuntos(combinadas) || reglasPuntosPorDefecto;
}
app.get("/admin/canjes-recompensas", exigirPermisoAdmin("recompensas:leer"), exigirPermisoAdmin("usuarios:leer"), async (req, res) => {
  try {
    await procesarReembolsosBeneficiosVencidos();
    const estado = String(req.query.estado || "todos");
    if (!["todos", "activo", "usado", "vencido"].includes(estado)) return res.status(400).json({ error: "Filtro de estado no válido" });
    const filtro = estado === "todos" ? {} : { estado };
    const canjes = await CanjeRecompensa.find(filtro)
      .select("_id recompensa_id usuario_id estado costoPuntos expiraBeneficioEn usadoEn confirmacionCanal reembolsoProcesado fecha_creacion")
      .sort({ fecha_creacion: -1 }).limit(200).lean();
    const idsUsuarios = [...new Set(canjes.map(item => item.usuario_id).filter(id => mongoose.Types.ObjectId.isValid(id)))];
    const idsRecompensas = [...new Set(canjes.map(item => String(item.recompensa_id)))];
    const [usuarios, recompensas] = await Promise.all([
      idsUsuarios.length ? Usuario.find({ _id: { $in: idsUsuarios } }).select("nombre apellido correo").lean() : [],
      idsRecompensas.length ? Recompensa.find({ _id: { $in: idsRecompensas } }).select("nombre proveedorNombre").lean() : []
    ]);
    const usuariosPorId = new Map(usuarios.map(item => [String(item._id), item]));
    const recompensasPorId = new Map(recompensas.map(item => [String(item._id), item]));
    return res.json(canjes.map(canje => {
      const usuario = usuariosPorId.get(String(canje.usuario_id)) || {};
      const recompensa = recompensasPorId.get(String(canje.recompensa_id)) || {};
      return {
        canjeId: String(canje._id), estado: canje.estado, puntosGastados: canje.costoPuntos,
        puntosDevueltos: canje.estado === "vencido" && canje.reembolsoProcesado ? Math.floor(Number(canje.costoPuntos || 0) * 0.6) : 0,
        reembolsoProcesado: Boolean(canje.reembolsoProcesado),
        fecha: canje.fecha_creacion, venceBeneficio: canje.expiraBeneficioEn || null, usadoEn: canje.usadoEn || null, canalConfirmacion: canje.confirmacionCanal || "",
        turista: `${usuario.nombre || ""} ${usuario.apellido || ""}`.trim() || "Turista",
        correoTurista: usuario.correo || "", beneficio: recompensa.nombre || "Beneficio",
        proveedor: recompensa.proveedorNombre || "GO PARCE"
      };
    }));
  } catch (error) {
    console.error("ERROR LISTANDO CANJES ADMIN:", error);
    return res.status(500).json({ error: "No se pudo cargar el historial de canjes" });
  }
});
app.get("/admin/puntos/asignaciones", exigirPermisoAdmin("puntos:leer"), exigirPermisoAdmin("usuarios:leer"), async (req, res) => {
  try {
    const movimientos = await MovimientoPunto.find({ accion: "asignacionAdmin" })
      .select("usuario_id administrador_id puntos descripcion fecha")
      .sort({ fecha: -1 }).limit(100).lean();
    const ids = [...new Set(movimientos.flatMap(item => [item.usuario_id, item.administrador_id]).filter(Boolean))]
      .filter(id => mongoose.Types.ObjectId.isValid(id));
    const usuarios = ids.length ? await Usuario.find({ _id: { $in: ids } }).select("nombre apellido correo").lean() : [];
    const porId = new Map(usuarios.map(item => [String(item._id), item]));
    return res.json(movimientos.map(item => {
      const turista = porId.get(String(item.usuario_id)) || {};
      const admin = porId.get(String(item.administrador_id)) || {};
      return {
        fecha: item.fecha, puntos: item.puntos,
        motivo: String(item.descripcion || "").replace("Puntos asignados por GO PARCE: ", ""),
        turista: `${turista.nombre || ""} ${turista.apellido || ""}`.trim() || "Turista",
        correoTurista: turista.correo || "",
        administrador: `${admin.nombre || ""} ${admin.apellido || ""}`.trim() || admin.correo || "Cuenta administrativa"
      };
    }));
  } catch (error) {
    console.error("ERROR LEYENDO HISTORIAL ADMIN DE PUNTOS:", error);
    return res.status(500).json({ error: "No se pudo cargar el historial de asignaciones" });
  }
});
app.get("/admin/turistas", exigirPermisoAdmin("usuarios:leer"), async (req, res) => {
  try {
    const buscar = String(req.query.buscar || "").trim().slice(0, 80);
    if (buscar.length < 3) return res.status(400).json({ error: "Escribe al menos 3 caracteres para buscar" });
    const escapado = buscar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const coincidencias = await Usuario.find({ tipo: "usuario", $or: [
      { nombre: { $regex: escapado, $options: "i" } },
      { apellido: { $regex: escapado, $options: "i" } },
      { correo: { $regex: escapado, $options: "i" } },
      { codigo: { $regex: escapado, $options: "i" } }
    ] }).select("_id codigo nombre apellido correo").sort({ nombre: 1 }).limit(20).lean();
    return res.json(coincidencias.map(usuario => ({
      id: String(usuario._id), nombre: `${usuario.nombre || ""} ${usuario.apellido || ""}`.trim() || "Turista",
      codigo: usuario.codigo || "", correo: usuario.correo || ""
    })));
  } catch (error) {
    console.error("ERROR BUSCANDO TURISTAS PARA PUNTOS:", error);
    return res.status(500).json({ error: "No se pudo buscar turistas" });
  }
});
app.get("/admin/usuarios", exigirPermisoAdmin("usuarios:leer"), async (req, res) => {
  try {
    const limiteEntrada = Number.parseInt(String(req.query.limite || "50"), 10);
    const limite = Number.isInteger(limiteEntrada) ? Math.max(10, Math.min(100, limiteEntrada)) : 50;
    const buscar = String(req.query.buscar || "").trim().slice(0, 80);
    const filtro = { tipo: "usuario" };
    function fechaFiltro(valor, fin) {
      if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
      const [anio, mes, dia] = valor.split("-").map(Number);
      const fecha = new Date(Date.UTC(anio, mes - 1, dia, 5));
      if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
      return fin ? new Date(fecha.getTime() + 86400000) : fecha;
    }
    const desde = req.query.desde ? fechaFiltro(String(req.query.desde), false) : null;
    const hasta = req.query.hasta ? fechaFiltro(String(req.query.hasta), true) : null;
    if ((req.query.desde && !desde) || (req.query.hasta && !hasta) || (desde && hasta && desde >= hasta)) {
      return res.status(400).json({ error: "El rango de registro no es válido." });
    }
    if (desde || hasta) filtro.fecha_creacion = { ...(desde ? { $gte: desde } : {}), ...(hasta ? { $lt: hasta } : {}) };
    if (buscar) {
      const escapado = buscar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filtro.$or = [
        { nombre: { $regex: escapado, $options: "i" } },
        { apellido: { $regex: escapado, $options: "i" } },
        { correo: { $regex: escapado, $options: "i" } },
        { codigo: { $regex: escapado, $options: "i" } }
      ];
    }
    if (req.query.cursor) {
      if (!mongoose.Types.ObjectId.isValid(String(req.query.cursor)))
        return res.status(400).json({ error: "Cursor de usuarios no válido" });
      filtro._id = { $lt: new mongoose.Types.ObjectId(String(req.query.cursor)) };
    }
    const consulta = { ...filtro };
    delete consulta._id;
    const [total, usuariosMasUno] = await Promise.all([
      Usuario.countDocuments(consulta),
      Usuario.find(filtro).select("_id codigo tipo nombre apellido correo fecha_creacion intereses")
        .sort({ _id: -1 }).limit(limite + 1).lean()
    ]);
    const hayMas = usuariosMasUno.length > limite;
    if (hayMas) usuariosMasUno.pop();
    const ids = usuariosMasUno.map(usuario => usuario._id);
    const idsTexto = ids.map(String);
    const [preferencias, seguimientos, comentarios, adquisicionesCupon, movimientos, canjes] = await Promise.all([
      ids.length ? PreferenciaUsuario.find({ usuario_id: { $in: ids } }).select("usuario_id categorias").lean() : [],
      ids.length ? SeguimientoEntidad.aggregate([{ $match: { seguidor_id: { $in: ids } } }, { $group: { _id: "$seguidor_id", total: { $sum: 1 } } }]) : [],
      idsTexto.length ? ComentarioEvento.aggregate([{ $match: { usuario_id: { $in: idsTexto } } }, { $group: { _id: "$usuario_id", total: { $sum: 1 } } }]) : [],
      idsTexto.length ? AdquisicionCupon.aggregate([{ $match: { usuario_id: { $in: idsTexto } } }, { $group: { _id: "$usuario_id", total: { $sum: 1 }, redenciones: { $sum: { $ifNull: ["$redenciones", 0] } } } }]) : [],
      idsTexto.length ? MovimientoPunto.aggregate([{ $match: { usuario_id: { $in: idsTexto } } }, { $group: {
        _id: "$usuario_id", saldo: { $sum: "$puntos" },
        ganados: { $sum: { $cond: [{ $gt: ["$puntos", 0] }, "$puntos", 0] } },
        gastados: { $sum: { $cond: [{ $lt: ["$puntos", 0] }, { $abs: "$puntos" }, 0] } }
      } }]) : [],
      idsTexto.length ? CanjeRecompensa.aggregate([{ $match: { usuario_id: { $in: idsTexto } } }, { $group: {
        _id: "$usuario_id", total: { $sum: 1 },
        activos: { $sum: { $cond: [{ $eq: ["$estado", "activo"] }, 1, 0] } },
        usados: { $sum: { $cond: [{ $eq: ["$estado", "usado"] }, 1, 0] } },
        vencidos: { $sum: { $cond: [{ $eq: ["$estado", "vencido"] }, 1, 0] } }
      } }]) : []
    ]);
    const idsCategoria = [...new Set(preferencias.flatMap(item => item.categorias || []).map(String))];
    const categorias = idsCategoria.length ? await Categoria.find({ _id: { $in: idsCategoria } }).select("_id nombre").lean() : [];
    const nombreCategoria = new Map(categorias.map(item => [String(item._id), item.nombre]));
    const porId = items => new Map(items.map(item => [String(item._id), item]));
    const preferenciasPorUsuario = new Map(preferencias.map(item => [String(item.usuario_id), item.categorias || []]));
    const porSeguimientos = porId(seguimientos), porComentarios = porId(comentarios);
    const porCupones = porId(adquisicionesCupon), porPuntos = porId(movimientos), porCanjes = porId(canjes);
    const siguienteCursor = hayMas && usuariosMasUno.length ? String(usuariosMasUno[usuariosMasUno.length - 1]._id) : null;
    return res.json({
      total,
      siguienteCursor,
      usuarios: usuariosMasUno.map(usuario => {
        const id = String(usuario._id), punto = porPuntos.get(id) || {}, cupon = porCupones.get(id) || {}, beneficio = porCanjes.get(id) || {};
        return {
          id, nombre: `${usuario.nombre || ""} ${usuario.apellido || ""}`.trim() || "Turista",
          codigo: usuario.codigo || "", correo: usuario.correo || "", creadoEn: usuario.fecha_creacion || null,
          preferencias: (preferenciasPorUsuario.get(id) || []).map(categoriaId => nombreCategoria.get(String(categoriaId))).filter(Boolean),
          eventosInteresados: Array.isArray(usuario.intereses) ? new Set(usuario.intereses.map(String)).size : 0,
          entidadesSeguidas: porSeguimientos.get(id)?.total || 0,
          comentarios: porComentarios.get(id)?.total || 0,
          cupones: { adquiridos: cupon.total || 0, redenciones: cupon.redenciones || 0 },
          puntos: { saldo: punto.saldo || 0, ganados: punto.ganados || 0, gastados: punto.gastados || 0 },
          beneficios: { total: beneficio.total || 0, activos: beneficio.activos || 0, usados: beneficio.usados || 0, vencidos: beneficio.vencidos || 0 }
        };
      })
    });
  } catch (error) {
    console.error("ERROR LEYENDO TABLA ADMIN DE USUARIOS:", error);
    return res.status(500).json({ error: "No se pudo cargar la información de usuarios" });
  }
});
app.post("/admin/puntos/entregar", exigirPermisoAdmin("puntos:editar"), async (req, res) => {
  try {
    const usuarioId = String(req.body?.usuarioId || "").trim();
    const puntos = Number(req.body?.puntos);
    const motivo = String(req.body?.motivo || "").trim();
    const operacionId = String(req.body?.operacionId || "").trim();
    if (!mongoose.Types.ObjectId.isValid(usuarioId)) return res.status(400).json({ error: "Selecciona una cuenta turista válida" });
    if (!Number.isInteger(puntos) || puntos < 1 || puntos > 99) return res.status(400).json({ error: "La cantidad debe estar entre 1 y 99 puntos" });
    if (motivo.length < 4 || motivo.length > 140) return res.status(400).json({ error: "El motivo debe tener entre 4 y 140 caracteres" });
    if (!/^[0-9a-f-]{36}$/i.test(operacionId)) return res.status(400).json({ error: "Identificador de operación no válido" });
    const turista = await Usuario.findById(usuarioId).select("_id tipo").lean();
    if (!turista || String(turista.tipo || "").toLowerCase() !== "usuario") return res.status(404).json({ error: "No encontramos esa cuenta turista" });
    const administradorId = String(req.usuarioAuth.sub);
    const clave = `asignacion-admin:${administradorId}:${operacionId}`;
    const existente = await MovimientoPunto.findOne({ clave }).select("_id puntos").lean();
    if (existente) {
      const saldoExistente = await MovimientoPunto.aggregate([
        { $match: { usuario_id: usuarioId } },
        { $group: { _id: null, saldo: { $sum: "$puntos" } } }
      ]);
      return res.json({ mensaje: "Esta asignación ya había sido procesada", puntos: existente.puntos, saldoPuntos: Number(saldoExistente[0]?.saldo || 0) });
    }
    await MovimientoPunto.create({
      usuario_id: usuarioId, clave, accion: "asignacionAdmin", referenciaId: usuarioId,
      puntos, administrador_id: administradorId,
      descripcion: ("Puntos asignados por GO PARCE: " + motivo).slice(0, 180), fecha: new Date()
    });
    const saldo = await MovimientoPunto.aggregate([
      { $match: { usuario_id: usuarioId } },
      { $group: { _id: null, saldo: { $sum: "$puntos" } } }
    ]);
    return res.status(201).json({ mensaje: `Se asignaron ${puntos} puntos a la cuenta turista`, puntos, saldoPuntos: Number(saldo[0]?.saldo || 0) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "Esta operación ya fue procesada; no se duplicaron los puntos" });
    console.error("ERROR ASIGNANDO PUNTOS ADMIN:", error);
    return res.status(500).json({ error: "No se pudieron asignar los puntos" });
  }
});
app.get("/admin/puntos/reglas", exigirPermisoAdmin("puntos:leer"), async (req, res) => {
  try {
    const config = await ConfiguracionPuntos.findOne({ clave: "principal" }).lean();
    return res.json({
      reglas: normalizarReglasPuntos(config?.reglas),
      editadoPor: config?.editadoPor || "",
      editadoEn: config?.editadoEn || null,
      historial: (config?.historial || []).slice(-10).reverse()
    });
  } catch (error) {
    console.error("ERROR LEYENDO REGLAS DE PUNTOS:", error);
    return res.status(500).json({ error: "No se pudieron cargar las reglas de puntos" });
  }
});
app.put("/admin/puntos/reglas", exigirPermisoAdmin("puntos:editar"), async (req, res) => {
  try {
    const reglas = validarReglasPuntos(req.body?.reglas);
    if (!reglas) return res.status(400).json({ error: "Revisa los puntos, límites y casillas de cada acción" });
    const ahora = new Date();
    const cambio = { administradorId: String(req.usuarioAuth.sub), fecha: ahora, reglas };
    await ConfiguracionPuntos.updateOne(
      { clave: "principal" },
      { $set: { reglas, editadoPor: String(req.usuarioAuth.sub), editadoEn: ahora }, $push: { historial: { $each: [cambio], $slice: -100 } }, $setOnInsert: { clave: "principal" } },
      { upsert: true, runValidators: true }
    );
    return res.json({ mensaje: "Reglas de puntos guardadas. Solo aplican a premios futuros.", reglas, editadoEn: ahora });
  } catch (error) {
    console.error("ERROR GUARDANDO REGLAS DE PUNTOS:", error);
    return res.status(500).json({ error: "No se pudieron guardar las reglas de puntos" });
  }
});

// Lee o guarda reglas de planes; solo administradores con permisos pueden editar.
app.get("/admin/planes", exigirPermisoAdmin("planes:leer"), async (req, res) => {
  try {
    for (const plan of planesBase) {
      await Plan.updateOne(
        { codigo: plan.codigo },
        {
          $setOnInsert: {
            ...plan,
            reglasConfiguradas: false,
            limites: {
              publicacionesMensuales: {},
              impulsosMensuales: {},
              fotosPorPublicacion: 4
            },
            funciones: {}
          }
        },
        { upsert: true }
      );
    }
    const planes = await Plan.find().lean();
    const porCodigo = new Map(planes.map(plan => [plan.codigo, plan]));
    return res.json(planesBase.map(base => porCodigo.get(base.codigo)).filter(Boolean));
  } catch (error) {
    console.error("ERROR LEYENDO PLANES:", error);
    return res.status(500).json({ error: "No se pudieron cargar los planes" });
  }
});

app.put("/admin/planes/:codigo", exigirPermisoAdmin("planes:editar"), async (req, res) => {
  try {
    const codigo = String(req.params.codigo || "").toLowerCase();
    const definicion = planesBase.find(plan => plan.codigo === codigo);
    if (!definicion) return res.status(404).json({ error: "Plan no encontrado" });

    const limitesValidados = validarLimitesPlan(req.body.limites);
    const funcionesValidadas = validarFuncionesPlan(req.body.funciones);
    if (!limitesValidados || !funcionesValidadas) {
      return res.status(400).json({ error: "Completa todos los límites y funciones; los límites deben ser enteros de 0 a 10000 y las fotos no pueden superar 4" });
    }
    const plan = {
      ...definicion,
      reglasConfiguradas: true,
      limites: limitesValidados,
      funciones: funcionesValidadas,
      editadoPor: String(req.usuarioAuth.sub),
      editadoEn: new Date()
    };
    await Plan.updateOne(
      { codigo },
      { $set: plan },
      { upsert: true, runValidators: true }
    );
    const actualizado = await Plan.findOne({ codigo }).lean();
    return res.json(actualizado);
  } catch (error) {
    console.error("ERROR GUARDANDO PLAN:", error);
    return res.status(500).json({ error: "No se pudo guardar el plan" });
  }
});
// Lista y asigna planes solo a negocios y organizaciones.
app.get("/admin/entidades", exigirPermisoAdmin("planes:leer"), async (req, res) => {
  try {
    const [entidades, planes, eventos, servicios, noticias, cupones, muros, seguidores, impulsos, adquisiciones] = await Promise.all([
      Usuario.find({ tipo: { $in: ["negocio", "organizacion"] } })
        .select("codigo tipo nombre apellido entidad correo planCodigo limitesPlanPersonalizados funcionesPlanPersonalizadas planAsignadoEn fecha_creacion descripcionPublica telefonoContacto correoContacto whatsappContacto sitioWeb facebook instagram tiktok")
        .sort({ fecha_creacion: -1 }).lean(),
      Plan.find().select("codigo nombre reglasConfiguradas limites funciones").lean(),
      Evento.aggregate([{ $group: { _id: "$usuario_id", total: { $sum: 1 }, interesados: { $sum: { $ifNull: ["$interesados", 0] } } } }]),
      Servicio.aggregate([{ $group: { _id: "$usuario_id", total: { $sum: 1 } } }]),
      Noticia.aggregate([{ $group: { _id: "$usuario_id", total: { $sum: 1 } } }]),
      Cupon.aggregate([{ $group: { _id: "$usuario_id", total: { $sum: 1 }, adquiridos: { $sum: { $ifNull: ["$adquiridos", 0] } } } }]),
      Muro.aggregate([{ $group: { _id: "$usuario_id", total: { $sum: 1 } } }]),
      SeguimientoEntidad.aggregate([{ $group: { _id: "$entidad_id", total: { $sum: 1 } } }]),
      PlanImpulso.aggregate([{ $group: {
        _id: "$usuario_id", total: { $sum: 1 },
        eventos: { $sum: { $cond: [{ $eq: ["$tipo", "evento"] }, 1, 0] } },
        servicios: { $sum: { $cond: [{ $eq: ["$tipo", "servicio"] }, 1, 0] } },
        noticias: { $sum: { $cond: [{ $eq: ["$tipo", "noticia"] }, 1, 0] } },
        cupones: { $sum: { $cond: [{ $eq: ["$tipo", "cupon"] }, 1, 0] } }
      } }]),
      AdquisicionCupon.aggregate([
        { $lookup: { from: Cupon.collection.name, localField: "cupon_id", foreignField: "_id", as: "cupon" } },
        { $unwind: "$cupon" },
        { $group: { _id: "$cupon.usuario_id", total: { $sum: 1 }, redenciones: { $sum: { $ifNull: ["$redenciones", 0] } } } }
      ])
    ]);
    const mapa = new Map(planes.map(plan => [plan.codigo, plan]));
    const mapaConteo = (items, esObjectId = false) => new Map(items.map(item => [String(item._id || ""), item]));
    const porEventos = mapaConteo(eventos), porServicios = mapaConteo(servicios), porNoticias = mapaConteo(noticias);
    const porCupones = mapaConteo(cupones), porMuros = mapaConteo(muros), porSeguidores = mapaConteo(seguidores);
    const porImpulsos = mapaConteo(impulsos), porAdquisiciones = mapaConteo(adquisiciones);
    return res.json(entidades.map(usuario => {
      const id = String(usuario._id);
      const codigo = planesBase.some(plan => plan.codigo === usuario.planCodigo) ? usuario.planCodigo : "gratis";
      const plan = mapa.get(codigo);
      const fullValido = validarLimitesPlan(usuario.limitesPlanPersonalizados) && validarFuncionesPlan(usuario.funcionesPlanPersonalizadas);
      const e = porEventos.get(id) || {}, s = porServicios.get(id) || {}, n = porNoticias.get(id) || {};
      const c = porCupones.get(id) || {}, imp = porImpulsos.get(id) || {}, adq = porAdquisiciones.get(id) || {};
      return {
        id, codigo: usuario.codigo || "", tipo: usuario.tipo, nombre: usuario.nombre || "", apellido: usuario.apellido || "",
        entidad: usuario.entidad || "", correo: usuario.correo || "", planCodigo: codigo,
        creadoEn: usuario.fecha_creacion || null,
        planNombre: plan?.nombre || planesBase.find(p => p.codigo === codigo)?.nombre,
        reglasConfiguradas: codigo === "full" ? Boolean(fullValido) : Boolean(plan?.reglasConfiguradas),
        limites: codigo === "full" ? usuario.limitesPlanPersonalizados : plan?.limites,
        funciones: codigo === "full" ? usuario.funcionesPlanPersonalizadas : plan?.funciones,
        planAsignadoEn: usuario.planAsignadoEn || null,
        creadoEn: usuario.fecha_creacion || null,
        perfilPublico: {
          descripcion: usuario.descripcionPublica || "", telefono: usuario.telefonoContacto || "",
          correo: usuario.correoContacto || "", whatsapp: usuario.whatsappContacto || "",
          sitioWeb: usuario.sitioWeb || "", redes: {
            facebook: usuario.facebook || "", instagram: usuario.instagram || "", tiktok: usuario.tiktok || ""
          }
        },
        actividad: {
          eventos: e.total || 0, interesadosEnEventos: e.interesados || 0,
          servicios: s.total || 0, noticias: n.total || 0, cupones: c.total || 0,
          cuponesAdquiridos: c.adquiridos || 0, canjesCupones: adq.total || 0,
          redencionesCupones: adq.redenciones || 0, perfilesMuro: porMuros.get(id)?.total || 0,
          seguidores: porSeguidores.get(id)?.total || 0,
          impulsos: { total: imp.total || 0, eventos: imp.eventos || 0, servicios: imp.servicios || 0, noticias: imp.noticias || 0, cupones: imp.cupones || 0 }
        }
      };
    }));
  } catch (error) {
    console.error("ERROR LISTANDO ENTIDADES ADMIN:", error);
    return res.status(500).json({ error: "No se pudieron cargar las entidades" });
  }
});
app.put("/admin/entidades/:id/plan", exigirPermisoAdmin("planes:editar"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Entidad no válida" });
    const codigo = String(req.body.planCodigo || "").toLowerCase();
    if (!planesBase.some(plan => plan.codigo === codigo)) return res.status(400).json({ error: "Selecciona un plan válido" });
    const entidad = await Usuario.findById(req.params.id).select("tipo");
    if (!entidad || !esEntidad(entidad)) return res.status(404).json({ error: "Solo se pueden asignar planes a negocios u organizaciones" });
    const cambios = { planCodigo: codigo, planAsignadoPor: String(req.usuarioAuth.sub), planAsignadoEn: new Date() };
    if (codigo === "full") {
      const limites = validarLimitesPlan(req.body.limites);
      const funciones = validarFuncionesPlan(req.body.funciones);
      if (!limites || !funciones) return res.status(400).json({ error: "Full requiere límites y funciones completos para esta entidad" });
      cambios.limitesPlanPersonalizados = limites;
      cambios.funcionesPlanPersonalizadas = funciones;
    } else {
      cambios.limitesPlanPersonalizados = null;
      cambios.funcionesPlanPersonalizadas = null;
    }
    await Usuario.updateOne({ _id: entidad._id }, { $set: cambios });
    return res.json({ mensaje: "Plan asignado", id: String(entidad._id), planCodigo: codigo });
  } catch (error) {
    console.error("ERROR ASIGNANDO PLAN:", error);
    return res.status(500).json({ error: "No se pudo asignar el plan" });
  }
});
app.post("/logout", autenticar, async (req, res) => {
  try {
    const expiraEn = new Date(Number(req.usuarioAuth.exp) * 1000);
    const instalacionId = String(req.body?.instalacionId || "");
    if (/^[a-f0-9-]{36}$/i.test(instalacionId)) {
      await Promise.all([
        DispositivoPush.deleteOne({ instalacionId, usuario_id: String(req.usuarioAuth.sub) }),
        UbicacionPush.deleteOne({ instalacionId, usuario_id: String(req.usuarioAuth.sub) })
      ]);
    }
    if (!Number.isFinite(expiraEn.getTime()))
      return res.status(401).json({ error: "La sesión no tiene un vencimiento válido" });

    await SesionRevocada.updateOne(
      { huella: huellaToken(req.tokenSesion) },
      { $setOnInsert: { huella: huellaToken(req.tokenSesion), expiraEn } },
      { upsert: true }
    );
    return res.json({ mensaje: "Sesión cerrada" });
  } catch (error) {
    console.error("ERROR REVOCANDO SESIÓN:", error);
    return res.status(503).json({ error: "No se pudo invalidar la sesión en el servidor" });
  }
});

// Registro de dispositivo FCM y ubicación aproximada: se almacena solo con consentimiento y vence en 7 días.
app.post("/dispositivos/push/registrar", autenticarTurista, async (req,res)=>{try{const instalacionId=String(req.body?.instalacionId||"").trim(),fid=String(req.body?.fid||"").trim();if(!/^[a-f0-9-]{36}$/i.test(instalacionId)||fid.length<20||fid.length>512)return res.status(400).json({error:"Registro de dispositivo no válido"});const usuarioId=String(req.usuarioAuth.sub);await DispositivoPush.deleteMany({fid,instalacionId:{$ne:instalacionId}});await DispositivoPush.updateOne({instalacionId},{$set:{usuario_id:usuarioId,fid,habilitado:true,ultimaActividad:new Date()},$setOnInsert:{fechaRegistro:new Date()}},{upsert:true});return res.json({mensaje:"Dispositivo registrado",ubicacionCaducaEnDias:7,fcmEnvioConfigurado:Boolean(firebaseMessaging)});}catch(error){console.error("ERROR REGISTRANDO PUSH:",error.code||error.name);return res.status(500).json({error:"No se pudo registrar este dispositivo"});}});
app.post("/dispositivos/push/ubicacion", autenticarTurista, async(req,res)=>{try{const instalacionId=String(req.body?.instalacionId||"").trim();if(!/^[a-f0-9-]{36}$/i.test(instalacionId))return res.status(400).json({error:"Instalación no válida"});const dispositivo=await DispositivoPush.findOne({instalacionId,usuario_id:String(req.usuarioAuth.sub),habilitado:true}).select("_id").lean();if(!dispositivo)return res.status(404).json({error:"Primero activa las notificaciones push"});const lat=Number(req.body?.lat),lng=Number(req.body?.lng);if(!Number.isFinite(lat)||lat < -90||lat>90||!Number.isFinite(lng)||lng < -180||lng>180)return res.status(400).json({error:"Ubicación no válida"});const ahora=new Date();await UbicacionPush.updateOne({instalacionId},{$set:{usuario_id:String(req.usuarioAuth.sub),lat:Math.round(lat*1000)/1000,lng:Math.round(lng*1000)/1000,actualizadaEn:ahora,expiraEn:new Date(ahora.getTime()+7*86400000)}},{upsert:true});return res.json({mensaje:"Ubicación aproximada guardada",expiraEn:new Date(ahora.getTime()+7*86400000)});}catch(error){console.error("ERROR GUARDANDO UBICACIÓN PUSH:",error.code||error.name);return res.status(500).json({error:"No se pudo guardar la ubicación aproximada"});}});
async function eliminarRegistroPush(req,res){try{const instalacionId=String(req.body?.instalacionId||"").trim();if(!/^[a-f0-9-]{36}$/i.test(instalacionId))return res.status(400).json({error:"Instalación no válida"});const usuarioId=String(req.usuarioAuth.sub);const [dispositivo,ubicacion]=await Promise.all([DispositivoPush.deleteOne({instalacionId,usuario_id:usuarioId}),UbicacionPush.deleteOne({instalacionId,usuario_id:usuarioId})]);return res.json({mensaje:"Notificaciones push y ubicación desactivadas",dispositivoEliminado:Boolean(dispositivo.deletedCount),ubicacionEliminada:Boolean(ubicacion.deletedCount)});}catch(error){console.error("ERROR DESACTIVANDO PUSH:",error.code||error.name);return res.status(500).json({error:"No se pudo desactivar este dispositivo"});}}
app.delete("/dispositivos/push", autenticarTurista, eliminarRegistroPush);
app.post("/dispositivos/push/desactivar", autenticarTurista, eliminarRegistroPush);
app.get("/mi-plan", autenticarEntidad, async (req, res) => {
  try {
    const reglas = await obtenerReglasEntidad(req.usuarioAuth.sub);
    const fullPendiente = reglas.codigo === "full" && !reglas.configuradas;
    return res.json({
      codigo: reglas.codigo || "gratis",
      reglasConfiguradas: reglas.configuradas,
      fotosPorPublicacion: reglas.configuradas ? Number(reglas.limites.fotosPorPublicacion) : (fullPendiente ? 0 : 4),
      subirFotos: reglas.configuradas ? reglas.funciones.subirFotos !== false : !fullPendiente
    });
  } catch (error) {
    console.error("ERROR LEYENDO PLAN DE ENTIDAD:", error);
    return res.status(500).json({ error: "No se pudo cargar el límite de fotos del plan" });
  }
});

// Reutiliza el resultado de una creación cuyo envío fue repetido.
function operacionPublicacion(Modelo) {
  return async (req, res, next) => {
    const key = req.get("X-Idempotency-Key");
    if (!key) return next(); // Compatibilidad con clientes existentes.
    if (!/^[a-f0-9-]{36}$/i.test(key)) return res.status(400).json({ error: "Identificador de operación no válido" });
    req.operacionClave = String(req.usuarioAuth.sub) + ":" + key;
    try {
      await Modelo.init();
      const existente = await Modelo.findOne({ operacionClave: req.operacionClave });
      if (existente) return res.json(existente);
      next();
    } catch (_) { return res.status(503).json({ error: "No se pudo comprobar la operación. Inténtalo de nuevo." }); }
  };
}
async function recuperarPublicacionRepetida(req, res, Modelo, error) {
  if (error.code !== 11000 || !req.operacionClave) return false;
  const existente = await Modelo.findOne({ operacionClave: req.operacionClave });
  if (!existente) return false;
  res.json(existente);
  return true;
}

// ================= EVENTOS =================
app.post("/eventos", autenticarEntidad, exigirIdentidad, validarPublicacion("evento"), operacionPublicacion(Evento), async (req, res) => {
try {
const regla = await comprobarReglaPlan(req.usuarioAuth.sub, "crearEventos", "eventos", "publicacion");
if (!regla.permitido) return res.status(regla.estado).json({ error: regla.error, plan: regla.codigo, usados: regla.usados, limite: regla.limite });


const nuevo = new Evento({
  ...(req.operacionClave ? { _id: crypto.createHash("sha256").update("evento:" + req.operacionClave).digest("hex").slice(0, 24) } : {}),
  ...(req.operacionClave ? { operacionClave: req.operacionClave } : {}),
  titulo: req.body.titulo,
  descripcion: req.body.descripcion,
  fecha: req.body.fecha,
  fechaFin: req.body.fechaFin,
  hora: req.body.hora,
  direccion: req.body.direccion,
  lat: req.body.lat,
  lng: req.body.lng,
  tipoEvento: req.body.tipoEvento,
  tieneCosto: req.body.tieneCosto,
  valor: req.body.valor,
  reserva: req.body.reserva,
  cupos: req.body.cupos,
  etiquetas: req.body.etiquetas,
  usuario_id: String(req.usuarioAuth.sub),

  fecha_creacion: new Date()
});

await nuevo.validate();
await reservarConsumoPlan(nuevo, Evento, req.usuarioAuth.sub, "crearEventos", "eventos", "publicacion");
await nuevo.save();
res.json(nuevo);


} catch (err) {
if (await recuperarPublicacionRepetida(req, res, Evento, err)) return;
if (err.estado) return res.status(err.estado).json({ error: err.message });
console.log("❌ ERROR EVENTO:", err);
res.status(500).json({ error: "Error creando evento" });
}
});

app.get("/eventos", async (req, res) => {
  const eventos = await Evento.find({ estado: "activo", moderacionRetirado: { $ne: true } }).lean();
  res.json(eventos.map(evento => ({ ...incluirEstadoImpulso(evento), estadoActual: estadoActualEvento(evento) })));
});

// Recomendaciones destacadas para turistas. La ubicación solo se usa en esta consulta.
app.get("/recomendados", autenticarTurista, async (req, res) => {
  try {
    const latTexto = req.query.lat;
    const lngTexto = req.query.lng;
    const lat = typeof latTexto === "string" && latTexto.trim() ? Number(latTexto) : NaN;
    const lng = typeof lngTexto === "string" && lngTexto.trim() ? Number(lngTexto) : NaN;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ error: "Ubicación no válida" });
    }

    const ahora = new Date();
    const turistaId = req.usuarioAuth.sub;
    const [preferencias, seguimientos, eventos, servicios, noticias] = await Promise.all([
      PreferenciaUsuario.findOne({ usuario_id: turistaId }).select("categorias").lean(),
      SeguimientoEntidad.find({ seguidor_id: turistaId }).select("entidad_id").lean(),
      Evento.find({ estado: "activo", moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora } }).sort({ impulsoInicio: -1 }).limit(100).lean(),
      Servicio.find({ moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora }, ...fechasEstados.filtroServiciosVigentes(ahora) }).sort({ impulsoInicio: -1 }).limit(100).lean(),
      Noticia.find({ moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora } }).sort({ impulsoInicio: -1 }).limit(100).lean()
    ]);

    const idsPreferidos = preferencias?.categorias || [];
    const categoriasPreferidas = idsPreferidos.length
      ? await Categoria.find({ _id: { $in: idsPreferidos } }).select("nombre subcategorias alias").lean()
      : [];
    const etiquetasPreferidas = new Set(categoriasPreferidas
      .flatMap(categoria => [categoria.nombre, ...(categoria.subcategorias || []), ...(categoria.alias || [])])
      .filter(Boolean)
      .map(etiqueta => String(etiqueta).trim().toLocaleLowerCase("es-CO")));
    const entidadesSeguidas = new Set(seguimientos.map(item => String(item.entidad_id)));

    const propietarios = [...new Set([...eventos, ...servicios, ...noticias]
      .map(item => String(item.usuario_id || "")).filter(id => mongoose.Types.ObjectId.isValid(id)))];
    const muros = propietarios.length
      ? await Muro.find({ usuario_id: { $in: propietarios } }).select("usuario_id titulo lat lng").lean()
      : [];
    const murosPorEntidad = new Map(muros.map(muro => [String(muro.usuario_id), muro]));
    const entidades = propietarios.length
      ? await Usuario.find({ _id: { $in: propietarios } }).select("entidad nombre").lean()
      : [];
    const nombresPorEntidad = new Map(entidades.map(entidad => [String(entidad._id), entidad.entidad || entidad.nombre || "Entidad"]));
    const recomendaciones = [];

    const agregarSiAplica = (item, tipo, latPublicacion, lngPublicacion, radioKm, etiquetas = []) => {
      if (latPublicacion == null || lngPublicacion == null || latPublicacion === "" || lngPublicacion === "") return;
      const latItem = Number(latPublicacion);
      const lngItem = Number(lngPublicacion);
      if (!Number.isFinite(latItem) || latItem < -90 || latItem > 90 || !Number.isFinite(lngItem) || lngItem < -180 || lngItem > 180) return;
      const distancia = distanciaEnKm(lat, lng, latItem, lngItem);
      if (distancia > radioKm) return;
      const sigueEntidad = entidadesSeguidas.has(String(item.usuario_id));
      const coincideCategoria = (etiquetas || []).some(etiqueta => etiquetasPreferidas.has(String(etiqueta).trim().toLocaleLowerCase("es-CO")));
      if (!sigueEntidad && !coincideCategoria) return;
      recomendaciones.push({
        ...incluirEstadoImpulso(item, ahora),
        tipoContenido: tipo,
        entidad: nombresPorEntidad.get(String(item.usuario_id)) || "Entidad",
        lat: latItem,
        lng: lngItem,
        distanciaKm: Math.round(distancia * 10) / 10,
        razon: sigueEntidad ? "Sigues esta entidad" : "Coincide con tus intereses"
      });
    };

    eventos.forEach(evento => {
      if (estadoActualEvento(evento) !== "Finalizado") {
        agregarSiAplica(evento, "evento", evento.lat, evento.lng, 4, evento.etiquetas || []);
      }
    });
    servicios.forEach(servicio => {
      const muro = murosPorEntidad.get(String(servicio.usuario_id));
      if (muro) agregarSiAplica(servicio, "servicio", muro.lat, muro.lng, 5, servicio.etiquetas || []);
    });
    noticias.forEach(noticia => {
      const muro = murosPorEntidad.get(String(noticia.usuario_id));
      if (muro) agregarSiAplica(noticia, "noticia", muro.lat, muro.lng, 5, noticia.etiquetas || []);
    });

    recomendaciones.sort((a, b) => Number(b.razon === "Sigues esta entidad") - Number(a.razon === "Sigues esta entidad")
      || a.distanciaKm - b.distanciaKm
      || new Date(b.impulsoInicio || 0) - new Date(a.impulsoInicio || 0));
    return res.json(recomendaciones);
  } catch (error) {
    console.error("ERROR CARGANDO RECOMENDADOS:", error);
    return res.status(500).json({ error: "No se pudieron cargar las recomendaciones" });
  }
});

// Bandeja de avisos in-app. La ubicación solo se usa para filtrar esta consulta.
app.get("/notificaciones", autenticarTurista, async (req, res) => {
  try {
    const lat = typeof req.query.lat === "string" && req.query.lat.trim() ? Number(req.query.lat) : NaN;
    const lng = typeof req.query.lng === "string" && req.query.lng.trim() ? Number(req.query.lng) : NaN;
    const sinUbicacion = req.query.lat === undefined && req.query.lng === undefined;
    if (!sinUbicacion && (!Number.isFinite(lat) || lat < -90 || lat > 90
        || !Number.isFinite(lng) || lng < -180 || lng > 180)) {
      return res.status(400).json({ error: "Ubicación no válida" });
    }

    const ahora = new Date();
    const turistaId = String(req.usuarioAuth.sub);
    if (sinUbicacion) return res.json(await listarBandejaNotificaciones(turistaId, ahora));

    const [preferencias, seguimientos, eventos, servicios, noticias, cupones] = await Promise.all([
      PreferenciaUsuario.findOne({ usuario_id: turistaId }).select("categorias").lean(),
      SeguimientoEntidad.find({ seguidor_id: turistaId }).select("entidad_id").lean(),
      Evento.find({ estado: "activo", moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora } }).sort({ impulsoInicio: -1 }).limit(200).lean(),
      Servicio.find({ moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora }, ...fechasEstados.filtroServiciosVigentes(ahora) }).sort({ impulsoInicio: -1 }).limit(200).lean(),
      Noticia.find({ moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora } }).sort({ impulsoInicio: -1 }).limit(200).lean(),
      Cupon.find({ moderacionRetirado: { $ne: true }, destacado: true, impulsoFin: { $gt: ahora } }).select("-usuariosAdquiridos").sort({ impulsoInicio: -1 }).limit(200).lean()
    ]);

    const categorias = preferencias?.categorias?.length
      ? await Categoria.find({ _id: { $in: preferencias.categorias } }).select("nombre subcategorias alias").lean()
      : [];
    const etiquetasPreferidas = new Set(categorias
      .flatMap(categoria => [categoria.nombre, ...(categoria.subcategorias || []), ...(categoria.alias || [])])
      .filter(Boolean)
      .map(etiqueta => String(etiqueta).trim().toLocaleLowerCase("es-CO")));
    const entidadesSeguidas = new Set(seguimientos.map(item => String(item.entidad_id)));
    const propietarios = [...new Set([...eventos, ...servicios, ...noticias, ...cupones]
      .map(item => String(item.usuario_id || "")).filter(id => mongoose.Types.ObjectId.isValid(id)))];
    const [muros, entidades] = propietarios.length
      ? await Promise.all([
          Muro.find({ usuario_id: { $in: propietarios } }).select("usuario_id titulo lat lng").lean(),
          Usuario.find({ _id: { $in: propietarios } }).select("entidad nombre").lean()
        ])
      : [[], []];
    const murosPorEntidad = new Map(muros.map(muro => [String(muro.usuario_id), muro]));
    const nombresPorEntidad = new Map(entidades.map(entidad => [
      String(entidad._id), entidad.entidad || entidad.nombre || "Entidad"
    ]));
    const candidatos = [];
    const agregarCandidato = (item, tipo, latItem, lngItem, radio, etiquetas, permitirTodos = false) => {
      if (latItem == null || lngItem == null || latItem === "" || lngItem === "") return;
      const puntoLat = Number(latItem), puntoLng = Number(lngItem);
      if (!Number.isFinite(puntoLat) || puntoLat < -90 || puntoLat > 90
          || !Number.isFinite(puntoLng) || puntoLng < -180 || puntoLng > 180) return;
      const distancia = distanciaEnKm(lat, lng, puntoLat, puntoLng);
      if (distancia > radio) return;
      const sigue = entidadesSeguidas.has(String(item.usuario_id));
      const coincide = (etiquetas || []).some(etiqueta =>
        etiquetasPreferidas.has(String(etiqueta).trim().toLocaleLowerCase("es-CO")));
      if (!permitirTodos && !sigue && !coincide) return;

      const fin = item.impulsoFin ? new Date(item.impulsoFin) : null;
      const inicio = item.impulsoInicio ? new Date(item.impulsoInicio) : ahora;
      if (!fin || !Number.isFinite(fin.getTime()) || fin <= ahora) return;
      const razon = tipo === "cupon" ? "Cerca de ti" : (sigue ? "Sigues esta entidad" : "Coincide con tus intereses");
      let mensaje;
      if (tipo === "evento") mensaje = sigue ? "Hay un evento próximo de una entidad que sigues." : "Hay un evento cerca que podría interesarte.";
      else if (tipo === "servicio") mensaje = sigue ? "Una entidad que sigues impulsó un servicio." : "Hay un servicio cerca relacionado con tus intereses.";
      else if (tipo === "noticia") mensaje = sigue ? "Una entidad que sigues publicó una noticia." : "Hay una noticia cerca relacionada con tus intereses.";
      else mensaje = "Hay un cupón impulsado cerca de ti.";

      candidatos.push({
        usuario_id: turistaId,
        clave: [tipo, String(item._id), inicio.getTime()].join(":"),
        tipoContenido: tipo,
        contenidoId: String(item._id),
        entidadId: String(item.usuario_id || ""),
        titulo: tipo === "cupon" ? (item.nombre || "Cupón") : (item.titulo || "Recomendación"),
        mensaje,
        entidad: nombresPorEntidad.get(String(item.usuario_id)) || murosPorEntidad.get(String(item.usuario_id))?.titulo || "Entidad",
        descripcion: item.descripcion || "",
        beneficio: item.valorPromo || "",
        distanciaKm: Math.round(distancia * 10) / 10,
        razon,
        creadaEn: ahora,
        expiraEn: fin,
        leida: false
      });
    };

    eventos.forEach(item => {
      if (estadoActualEvento(item) !== "Finalizado") {
        agregarCandidato(item, "evento", item.lat, item.lng, 4, item.etiquetas || []);
      }
    });
    servicios.forEach(item => {
      const muro = murosPorEntidad.get(String(item.usuario_id));
      if (muro) agregarCandidato(item, "servicio", muro.lat, muro.lng, 5, item.etiquetas || []);
    });
    noticias.forEach(item => {
      const muro = murosPorEntidad.get(String(item.usuario_id));
      if (muro) agregarCandidato(item, "noticia", muro.lat, muro.lng, 5, item.etiquetas || []);
    });
    cupones.forEach(item => {
      if (estadoActualCupon(item) !== "Activo") return;
      const muro = murosPorEntidad.get(String(item.usuario_id));
      if (muro) agregarCandidato(item, "cupon", muro.lat, muro.lng, 2, [], true);
    });

    if (candidatos.length) {
      const operaciones = candidatos.map(candidato => ({
        updateOne: {
          filter: { usuario_id: turistaId, clave: candidato.clave },
          update: { $setOnInsert: candidato },
          upsert: true
        }
      }));
      try {
        await NotificacionUsuario.bulkWrite(operaciones, { ordered: false });
      } catch (error) {
        const errores = error.writeErrors || [];
        if (!errores.length || errores.some(item => item.code !== 11000)) throw error;
      }
    }

    return res.json(await listarBandejaNotificaciones(turistaId, ahora));
  } catch (error) {
    console.error("ERROR CARGANDO NOTIFICACIONES:", error);
    return res.status(500).json({ error: "No se pudieron cargar las notificaciones" });
  }
});

async function listarBandejaNotificaciones(turistaId, ahora) {
  const avisos = await NotificacionUsuario.find({ usuario_id: turistaId, expiraEn: { $gt: ahora } })
    .select("-codigo")
    .sort({ leida: 1, creadaEn: -1 })
    .limit(200)
    .lean();
  const noticiasSinEntidad = avisos.filter(aviso => aviso.tipoContenido === "noticia" && !aviso.entidadId
    && mongoose.Types.ObjectId.isValid(aviso.contenidoId));
  if (noticiasSinEntidad.length) {
    const ids = [...new Set(noticiasSinEntidad.map(aviso => aviso.contenidoId))];
    const noticias = await Noticia.find({ _id: { $in: ids }, moderacionRetirado: { $ne: true } })
      .select("usuario_id").lean();
    const entidades = new Map(noticias.map(noticia => [String(noticia._id), String(noticia.usuario_id || "")]));
    for (const aviso of noticiasSinEntidad) aviso.entidadId = entidades.get(aviso.contenidoId) || "";
  }
  return avisos;
}

app.patch("/notificaciones/:id/leida", autenticarTurista, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Notificación no válida" });
  try {
    const resultado = await NotificacionUsuario.updateOne(
      { _id: req.params.id, usuario_id: String(req.usuarioAuth.sub) },
      { $set: { leida: true } }
    );
    if (!resultado.matchedCount) return res.status(404).json({ error: "No se encontró la notificación" });
    return res.json({ leida: true });
  } catch (error) {
    console.error("ERROR ACTUALIZANDO NOTIFICACIÓN:", error);
    return res.status(500).json({ error: "No se pudo actualizar la notificación" });
  }
});
// Lista los eventos que la persona autenticada marcó como interesantes.
app.get("/mis-eventos", autenticarTurista, async (req, res) => {
  try {
    const usuario = await Usuario.findById(req.usuarioAuth.sub).select("intereses").lean();
    if (!usuario) return res.status(404).json({ error: "Usuario no existe" });
    const ids = (usuario.intereses || []).filter(id => mongoose.Types.ObjectId.isValid(id));
    if (!ids.length) return res.json([]);
    const eventos = await Evento.find({ _id: { $in: ids }, moderacionRetirado: { $ne: true } }).sort({ fecha_creacion: -1 }).lean();
    return res.json(eventos.map(evento => ({ ...incluirEstadoImpulso(evento), estadoActual: estadoActualEvento(evento) })));
  } catch (error) {
    console.error("ERROR MIS EVENTOS:", error);
    return res.status(500).json({ error: "Error cargando Mi Actividad" });
  }
});

app.delete("/mis-eventos/:id", autenticarTurista, async (req, res) => {
  const id = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ error: "Evento no válido" });
  try {
    const evento = await Evento.findOne({ _id: id, moderacionRetirado: { $ne: true } })
      .select("fecha fechaFin estado").lean();
    if (!evento) return res.status(404).json({ error: "Evento no encontrado" });
    if (estadoActualEvento(evento) !== "Finalizado") {
      return res.status(409).json({ error: "Solo puedes quitar eventos finalizados" });
    }
    await Usuario.updateOne({ _id: req.usuarioAuth.sub }, { $pull: { intereses: id } });
    return res.json({ quitado: true });
  } catch {
    return res.status(503).json({ error: "No se pudo quitar el evento" });
  }
});

// IMPULSAR: el servidor calcula y controla la vigencia; el cliente no puede ampliarla.
async function enviarPushImpulso(tipo,item,inicio,fin){
  if(!firebaseMessaging){console.warn("FCM impulso omitido: Firebase no está configurado.");return;}
  try{
    const ahora=new Date();
    let latItem=Number(item.lat),lngItem=Number(item.lng),radio=4,muro=null;
    if(tipo!=="evento"){
      muro=await Muro.findOne({usuario_id:String(item.usuario_id),moderacionRetirado:{$ne:true}}).select("lat lng titulo").lean();
      if(!muro){console.warn(`FCM ${tipo}: no se encontró un mural público para usar como ubicación.`);return;}
      latItem=Number(muro.lat);lngItem=Number(muro.lng);radio=tipo==="cupon"?2:5;
    }
    if(!Number.isFinite(latItem)||!Number.isFinite(lngItem)){console.warn(`FCM ${tipo}: la ubicación fuente no tiene coordenadas válidas.`);return;}
    const ubicaciones=await UbicacionPush.find({expiraEn:{$gt:ahora}}).select("usuario_id instalacionId lat lng").lean();
    if(!ubicaciones.length){console.info(`FCM ${tipo}: no hay ubicaciones consentidas vigentes.`);return;}
    const distancias=new Map();
    for(const u of ubicaciones){const d=distanciaEnKm(latItem,lngItem,Number(u.lat),Number(u.lng));if(d<=radio){const prev=distancias.get(String(u.usuario_id));if(prev==null||d<prev)distancias.set(String(u.usuario_id),d);}}
    if(!distancias.size){console.info(`FCM ${tipo}: 0 usuarios dentro del radio de ${radio} km; ubicaciones vigentes=${ubicaciones.length}.`);return;}
    const candidatos=[...distancias.keys()];
    const [dispositivos,seguimientos,preferencias]=await Promise.all([
      DispositivoPush.find({usuario_id:{$in:candidatos},habilitado:true}).select("usuario_id instalacionId fid").lean(),
      tipo==="cupon"?Promise.resolve([]):SeguimientoEntidad.find({entidad_id:new mongoose.Types.ObjectId(String(item.usuario_id)),seguidor_id:{$in:candidatos}}).select("seguidor_id").lean(),
      tipo==="cupon"?Promise.resolve([]):PreferenciaUsuario.find({usuario_id:{$in:candidatos}}).select("usuario_id categorias").lean()
    ]);
    const seguidos=new Set(seguimientos.map(x=>String(x.seguidor_id)));
    const idsCategorias=[...new Set(preferencias.flatMap(x=>x.categorias||[]).map(String))];
    const categorias=idsCategorias.length?await Categoria.find({_id:{$in:idsCategorias}}).select("nombre subcategorias alias").lean():[];
    const etiquetas=new Set(categorias.flatMap(x=>[x.nombre,...(x.subcategorias||[]),...(x.alias||[])]).filter(Boolean).map(x=>String(x).trim().toLocaleLowerCase("es-CO")));
    const preferenciasPorUsuario=new Map(preferencias.map(x=>[String(x.usuario_id),x]));
    const etiquetasItem=tipo==="evento"?(item.etiquetas||[]):(item.etiquetas||[]);
    const coincide=new Set();
    for(const p of preferencias){if((p.categorias||[]).some(id=>categorias.find(c=>String(c._id)===String(id)&&[c.nombre,...(c.subcategorias||[]),...(c.alias||[])].some(t=>etiquetasItem.some(et=>String(et).trim().toLocaleLowerCase("es-CO")===String(t).trim().toLocaleLowerCase("es-CO"))))))coincide.add(String(p.usuario_id));}
    const devicesPorUsuario=new Map();for(const d of dispositivos){if(!devicesPorUsuario.has(String(d.usuario_id)))devicesPorUsuario.set(String(d.usuario_id),[]);devicesPorUsuario.get(String(d.usuario_id)).push(d)}
    const clave=[tipo,String(item._id),inicio.getTime()].join(":");
    const titulo=tipo==="cupon"?(item.nombre||"Cupón destacado"):(item.titulo||"Recomendación destacada");
    let usuariosElegibles=0,enviosCorrectos=0,enviosFallidos=0;
    for(const [usuarioId,distancia] of distancias){
      if(tipo!=="cupon"&&!seguidos.has(usuarioId)&&!coincide.has(usuarioId))continue;
      const mensaje=tipo==="cupon"?"Hay un cupón impulsado cerca de ti.":seguidos.has(usuarioId)?"Una entidad que sigues tiene una publicación destacada cerca.":"Hay una publicación que podría interesarte cerca de ti.";
      const dispositivosUsuario=devicesPorUsuario.get(usuarioId)||[];if(!dispositivosUsuario.length)continue;
      usuariosElegibles++;
      const aviso={usuario_id:usuarioId,clave,tipoContenido:tipo,contenidoId:String(item._id),entidadId:String(item.usuario_id || ""),titulo,mensaje,entidad:String(muro?.titulo||"Entidad"),descripcion:String(item.descripcion||"").slice(0,1200),beneficio:String(item.valorPromo||""),distanciaKm:Math.round(distancia*10)/10,razon:tipo==="cupon"?"Cerca de ti":seguidos.has(usuarioId)?"Sigues esta entidad":"Coincide con tus intereses",creadaEn:new Date(),expiraEn:fin,leida:false};
      try{const guardado=await NotificacionUsuario.updateOne({usuario_id:usuarioId,clave},{$setOnInsert:aviso},{upsert:true});if(!guardado.upsertedCount)continue;}catch(error){if(error.code===11000)continue;throw error;}
      for(const d of dispositivosUsuario){try{await firebaseMessaging.send({fid:d.fid,data:{tipoContenido:tipo,contenidoId:String(item._id),titulo,mensaje,clave,distanciaKm:String(Math.round(distancia*10)/10),entidadId:String(item.usuario_id||""),entidad:String(muro?.titulo||"Entidad")},android:{priority:"normal",ttl:Math.max(0,fin.getTime()-Date.now())}});enviosCorrectos++;}catch(error){const codigo=String(error.code||"");if(codigo.includes("registration-token-not-registered")||codigo.includes("invalid-registration-token")){await DispositivoPush.deleteOne({fid:d.fid}).catch(()=>{});await UbicacionPush.deleteOne({instalacionId:d.instalacionId}).catch(()=>{});}enviosFallidos++;console.warn("Fallo al enviar push FCM:",codigo||error.name);}}
    }
    console.info(`FCM ${tipo}: usuarios elegibles=${usuariosElegibles}, envíos aceptados por FCM=${enviosCorrectos}, errores=${enviosFallidos}.`);
  }catch(error){console.error("ERROR PREPARANDO PUSH DE IMPULSO:",error.code||error.name);}
}

async function impulsarPublicacion(req, res) {
  try {
    const tipo = req.params.tipo || "evento";
    const configuracion = {
      evento: { modelo: Evento, nombre: "evento" },
      servicio: { modelo: Servicio, nombre: "servicio" },
      noticia: { modelo: Noticia, nombre: "noticia" },
      cupon: { modelo: Cupon, nombre: "cupón" }
    }[tipo];
    if (!configuracion) return res.status(400).json({ error: "Tipo de publicación no válido" });
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Publicación no válida" });

    const publicacion = await configuracion.modelo.findById(req.params.id);
    if (!publicacion) return res.status(404).json({ error: `No se encontró el ${configuracion.nombre}` });
    if (publicacion.moderacionRetirado) return res.status(409).json({ error: "Esta publicación fue retirada por moderación" });
    if (String(publicacion.usuario_id) !== String(req.usuarioAuth.sub)) {
      return res.status(403).json({ error: `No puedes impulsar este ${configuracion.nombre}` });
    }

    const claveOperacion = req.get("X-Idempotency-Key");
    if (claveOperacion && !/^[a-f0-9-]{36}$/i.test(claveOperacion)) return res.status(400).json({ error: "Identificador de operación no válido" });
    const idUso = claveOperacion ? crypto.createHash("sha256").update(String(req.usuarioAuth.sub) + ":impulso:" + tipo + ":" + publicacion._id + ":" + claveOperacion).digest("hex").slice(0, 24) : null;
    const ahora = new Date();
    if (publicacion.destacado && publicacion.impulsoFin && publicacion.impulsoFin > ahora) {
      if (idUso && publicacion.impulsoOperacion === idUso) return res.json({ mensaje: "Impulso activado", tipo, destacado: true, impulsoInicio: publicacion.impulsoInicio, impulsoFin: publicacion.impulsoFin });
      return res.status(409).json({ error: "Esta publicación ya tiene un impulso activo" });
    }
    const claveTipo = { evento: "eventos", servicio: "servicios", noticia: "noticias", cupon: "cupones" }[tipo];
    const funcionImpulso = { evento: "impulsarEventos", servicio: "impulsarServicios", noticia: "impulsarNoticias", cupon: "impulsarCupones" }[tipo];
    const regla = await comprobarReglaPlan(req.usuarioAuth.sub, funcionImpulso, claveTipo, "impulso");
    if (!regla.permitido) return res.status(regla.estado).json({ error: regla.error, plan: regla.codigo, usados: regla.usados, limite: regla.limite });

    let fin;
    if (tipo === "evento") {
      if (publicacion.estado !== "activo") return res.status(409).json({ error: "No se puede impulsar un evento cancelado" });
      const inicioEvento = fechaHoraEvento(publicacion.fecha, publicacion.hora);
      if (!inicioEvento) return res.status(422).json({ error: "El evento no tiene una fecha y hora de inicio válidas" });
      fin = new Date(inicioEvento.getTime() + 2 * 60 * 60 * 1000);
      if (fin <= ahora) return res.status(409).json({ error: "El plazo para impulsar este evento ya terminó" });
    } else if (tipo === "servicio" || tipo === "noticia") {
      fin = new Date(ahora.getTime() + 7 * 24 * 60 * 60 * 1000);
      if (tipo === "servicio") {
        if (fechasEstados.estadoServicio(publicacion, ahora) !== "Activo") return res.status(409).json({ error: "No puedes impulsar un servicio finalizado." });
        if (publicacion.fechaFinServicio) fin = new Date(Math.min(fin.getTime(), new Date(publicacion.fechaFinServicio).getTime()));
      }
    } else {
      const estado = estadoActualCupon(publicacion);
      if (estado !== "Activo") return res.status(409).json({ error: `No se puede impulsar un cupón ${estado.toLowerCase()}` });
      fin = fechaFinColombia(publicacion.fechaFin);
      if (!fin || fin <= ahora) return res.status(422).json({ error: "El cupón no tiene una fecha de vencimiento válida" });
    }

    let registroUso = idUso ? await PlanImpulso.findById(idUso) : null;
    if (!registroUso) registroUso = new PlanImpulso({ ...(idUso ? { _id: idUso } : {}), usuario_id: String(req.usuarioAuth.sub), tipo: claveTipo, publicacion_id: publicacion._id, fecha_creacion: ahora });
    await registroUso.validate();
    await reservarConsumoPlan(registroUso, PlanImpulso, req.usuarioAuth.sub, funcionImpulso, claveTipo, "impulso");
    try { await registroUso.save(); }
    catch (error) {
      if (error.code !== 11000 || !idUso || !await PlanImpulso.exists({ _id: idUso })) throw error;
    }
    let resultado;
    try {
      resultado = await configuracion.modelo.updateOne(
      {
        _id: publicacion._id,
        usuario_id: String(req.usuarioAuth.sub),
        $or: [
          { destacado: { $ne: true } },
          { impulsoFin: { $exists: false } },
          { impulsoFin: { $lte: ahora } }
        ]
      },
      { $set: { destacado: true, impulsoInicio: ahora, impulsoFin: fin, impulsoOperacion: String(registroUso._id) } }
    );
    } catch (error) {
      // No liberar un cupo si el servidor pudo haber confirmado la activación.
      throw error;
    }
    if (resultado.modifiedCount !== 1) {
      const mismaOperacion = await configuracion.modelo.exists({ _id: publicacion._id, destacado: true, impulsoOperacion: String(registroUso._id) });
      if (!mismaOperacion) {
        await liberarConsumoImpulso(registroUso);
        await PlanImpulso.deleteOne({ _id: registroUso._id });
        return res.status(409).json({ error: "Esta publicación ya tiene un impulso activo" });
      }
      const actual = await configuracion.modelo.findById(publicacion._id).select("impulsoInicio impulsoFin").lean();
      return res.json({ mensaje: "Impulso activado", tipo, destacado: true, impulsoInicio: actual.impulsoInicio, impulsoFin: actual.impulsoFin });
    }
    enviarPushImpulso(tipo, { ...publicacion.toObject(), lat: publicacion.lat, lng: publicacion.lng }, ahora, fin);
    return res.json({
      mensaje: "Impulso activado",
      tipo,
      destacado: true,
      impulsoInicio: ahora,
      impulsoFin: fin
    });
  } catch (error) {
    if (error.estado) return res.status(error.estado).json({ error: error.message });
    console.error("ERROR IMPULSANDO PUBLICACIÓN:", error);
    return res.status(500).json({ error: "No se pudo activar el impulso" });
  }
}
app.post("/impulsar/:tipo/:id", autenticarEntidad, exigirIdentidad, impulsarPublicacion);
// Mantiene compatibilidad con el botón de eventos existente en el panel.
app.post("/impulsar/:id", autenticarEntidad, exigirIdentidad, impulsarPublicacion);

// ================= MURO =================
app.post("/muro", autenticarEntidad, exigirIdentidad, validarPublicacion("muro"), async (req, res) => {
let muro = await Muro.findOne({ usuario_id: String(req.usuarioAuth.sub) });

if (muro) {
muro.titulo = req.body.titulo;
muro.descripcion = req.body.descripcion;
muro.direccion = req.body.direccion;
muro.lat = req.body.lat;
muro.lng = req.body.lng;
await muro.save();
return res.json(muro);
}

const reglaMuro = await comprobarReglaPlan(req.usuarioAuth.sub, "crearMuro", "eventos", "funcion");
if (!reglaMuro.permitido) return res.status(reglaMuro.estado).json({ error: reglaMuro.error, plan: reglaMuro.codigo });
const nuevo = new Muro({
...req.body,
usuario_id: String(req.usuarioAuth.sub),
codigo: generarCodigo("MR"),
fecha_creacion: new Date()
});

await nuevo.save();
res.json(nuevo);
});

async function listarMurosConResumen(req, res) {
  try {
    const muros = await Muro.find({ moderacionRetirado: { $ne: true } }).lean();
    const ids = muros.map(m => m.usuario_id).filter(id => mongoose.Types.ObjectId.isValid(id));
    if (!ids.length) return res.json(muros.map(m => ({ ...m, estadoPerfil: "", seguidores: 0, siguiendo: false, cantidadNoticias: 0, cantidadServicios: 0 })));
    const objectIds = ids.map(id => new mongoose.Types.ObjectId(id));
    const [usuarios, seguidores, noticias, servicios, seguidos] = await Promise.all([
      Usuario.find({ _id: { $in: objectIds } }).select("entidad estadoPerfil tipo").lean(),
      SeguimientoEntidad.aggregate([
        { $match: { entidad_id: { $in: objectIds } } },
        { $group: { _id: "$entidad_id", total: { $sum: 1 } } }
      ]),
      Noticia.aggregate([
        { $match: { usuario_id: { $in: ids } } },
        { $group: { _id: "$usuario_id", total: { $sum: 1 } } }
      ]),
      Servicio.aggregate([
        { $match: { usuario_id: { $in: ids }, moderacionRetirado: { $ne: true }, ...fechasEstados.filtroServiciosVigentes() } },
        { $group: { _id: "$usuario_id", total: { $sum: 1 } } }
      ]),
      req.usuarioAuth?.sub
        ? SeguimientoEntidad.find({ seguidor_id: req.usuarioAuth.sub, entidad_id: { $in: objectIds } }).select("entidad_id").lean()
        : Promise.resolve([])
    ]);
    const usuariosPorId = new Map(usuarios.map(u => [String(u._id), u]));
    const mapaConteos = rows => new Map(rows.map(row => [String(row._id), row.total]));
    const seguidoresPorId = mapaConteos(seguidores);
    const noticiasPorId = mapaConteos(noticias);
    const serviciosPorId = mapaConteos(servicios);
    const idsSeguidos = new Set(seguidos.map(row => String(row.entidad_id)));
    return res.json(muros.map(m => {
      const ownerId = String(m.usuario_id || "");
      const owner = usuariosPorId.get(ownerId);
      return {
        ...m,
        entidad: owner?.entidad || m.titulo || "",
        estadoPerfil: owner?.estadoPerfil || "",
        seguidores: seguidoresPorId.get(ownerId) || 0,
        siguiendo: idsSeguidos.has(ownerId),
        cantidadNoticias: noticiasPorId.get(ownerId) || 0,
        cantidadServicios: serviciosPorId.get(ownerId) || 0
      };
    }));
  } catch (error) {
    console.error("ERROR LISTANDO MUROS:", error);
    return res.status(500).json({ error: "Error cargando las entidades" });
  }
}
app.get("/muro", autenticarOpcional, listarMurosConResumen);
app.get("/muros", autenticarOpcional, listarMurosConResumen); // compatibilidad con la app Android existente

app.get("/noticias-muro", async (req, res) => {
  const usuarioId = String(req.query.usuarioId || "");
  if (!mongoose.Types.ObjectId.isValid(usuarioId)) return res.status(400).json({ error: "Entidad no válida" });
  try { return res.json((await Noticia.find({ usuario_id: usuarioId, moderacionRetirado: { $ne: true } }).sort({ fecha_creacion: -1 }).lean()).map(item => incluirEstadoImpulso(item))); }
  catch (error) { return res.status(500).json({ error: "Error cargando noticias" }); }
});

app.get("/servicios-muro", async (req, res) => {
  const usuarioId = String(req.query.usuarioId || "");
  if (!mongoose.Types.ObjectId.isValid(usuarioId)) return res.status(400).json({ error: "Entidad no válida" });
  try { return res.json((await Servicio.find({ usuario_id: usuarioId, moderacionRetirado: { $ne: true }, ...fechasEstados.filtroServiciosVigentes() }).sort({ fecha_creacion: -1 }).lean()).map(item => incluirEstadoServicio(item))); }
  catch (error) { return res.status(500).json({ error: "Error cargando servicios" }); }
});

// ================= SERVICIOS =================
app.post("/servicios", autenticarEntidad, exigirIdentidad, validarPublicacion("servicio"), operacionPublicacion(Servicio), async (req, res) => {
try {
const regla = await comprobarReglaPlan(req.usuarioAuth.sub, "crearServicios", "servicios", "publicacion");
if (!regla.permitido) return res.status(regla.estado).json({ error: regla.error, plan: regla.codigo, usados: regla.usados, limite: regla.limite });


const vigencia = fechasEstados.vigenciaServicio(req.body.duracionSemanas);
const nuevo = new Servicio({
  ...vigencia,
  ...(req.operacionClave ? { _id: crypto.createHash("sha256").update("servicio:" + req.operacionClave).digest("hex").slice(0, 24) } : {}),
  ...(req.operacionClave ? { operacionClave: req.operacionClave } : {}),
  titulo: req.body.titulo,
  descripcion: req.body.descripcion,
  etiquetas: req.body.etiquetas,
  dias: req.body.dias,
  costo: req.body.costo,
  cupos: req.body.cupos,
  link: req.body.link,
  interesados: 0,
  fecha_publicacion: vigencia.fechaInicioServicio,
  usuario_id: String(req.usuarioAuth.sub),

  fecha_creacion: vigencia.fechaInicioServicio
});

await nuevo.validate();
await reservarConsumoPlan(nuevo, Servicio, req.usuarioAuth.sub, "crearServicios", "servicios", "publicacion");
await nuevo.save();
res.json(incluirEstadoServicio(nuevo.toObject()));


} catch (err) {
if (await recuperarPublicacionRepetida(req, res, Servicio, err)) return;
if (err.estado) return res.status(err.estado).json({ error: err.message });
console.log("❌ ERROR SERVICIO:", err);
res.status(500).json({ error: "Error creando servicio" });
}
});

app.get("/servicios", async (req, res) => {
res.json((await Servicio.find({ moderacionRetirado: { $ne: true }, ...fechasEstados.filtroServiciosVigentes() }).lean()).map(item => incluirEstadoServicio(item)));
});

// ================= NOTICIAS =================
app.post("/noticias", autenticarEntidad, exigirIdentidad, validarPublicacion("noticia"), operacionPublicacion(Noticia), async (req, res) => {
try {
const regla = await comprobarReglaPlan(req.usuarioAuth.sub, "crearNoticias", "noticias", "publicacion");
if (!regla.permitido) return res.status(regla.estado).json({ error: regla.error, plan: regla.codigo, usados: regla.usados, limite: regla.limite });
const etiquetas = Array.isArray(req.body.etiquetas)
  ? [...new Set(req.body.etiquetas.filter(etiqueta => typeof etiqueta === "string").map(etiqueta => etiqueta.trim()).filter(Boolean))].slice(0, 5)
  : [];
if (!etiquetas.length) return res.status(400).json({ error: "Selecciona al menos una categoría para la noticia" });


const nueva = new Noticia({
  ...(req.operacionClave ? { _id: crypto.createHash("sha256").update("noticia:" + req.operacionClave).digest("hex").slice(0, 24) } : {}),
  ...(req.operacionClave ? { operacionClave: req.operacionClave } : {}),
  titulo: req.body.titulo,
  descripcion: req.body.descripcion,
  tipo: req.body.tipo,
  etiquetas,
  link: req.body.link,
  interesados: 0,
  fecha_publicacion: new Date(),
  usuario_id: String(req.usuarioAuth.sub),

  fecha_creacion: new Date()
});

await nueva.validate();
await reservarConsumoPlan(nueva, Noticia, req.usuarioAuth.sub, "crearNoticias", "noticias", "publicacion");
await nueva.save();
res.json(nueva);


} catch (err) {
if (await recuperarPublicacionRepetida(req, res, Noticia, err)) return;
if (err.estado) return res.status(err.estado).json({ error: err.message });
console.log("❌ ERROR NOTICIA:", err);
res.status(500).json({ error: "Error creando noticia" });
}
});

app.get("/noticias", async (req, res) => {
res.json((await Noticia.find({ moderacionRetirado: { $ne: true } }).lean()).map(item => incluirEstadoImpulso(item)));
});

// ================= CUPONES =================
app.post("/cupones", autenticarEntidad, exigirIdentidad, validarPublicacion("cupon"), operacionPublicacion(Cupon), async (req, res) => {
try {
const regla = await comprobarReglaPlan(req.usuarioAuth.sub, "crearCupones", "cupones", "publicacion");
if (!regla.permitido) return res.status(regla.estado).json({ error: regla.error, plan: regla.codigo, usados: regla.usados, limite: regla.limite });
  const ahora = new Date();
  const nuevo = new Cupon({
  ...(req.operacionClave ? { _id: crypto.createHash("sha256").update("cupon:" + req.operacionClave).digest("hex").slice(0, 24) } : {}),
  ...(req.operacionClave ? { operacionClave: req.operacionClave } : {}),
    nombre: req.body.nombre,
    descripcion: req.body.descripcion,
    tipoPromo: req.body.tipoPromo,
    valorPromo: req.body.valorPromo,
    fechaInicio: req.body.fechaInicio,
    fechaFin: req.body.fechaFin,
    aplica: req.body.aplica,
    uso: req.body.uso,
    maxUso: req.body.maxUso,
    cantidad: req.body.cantidad,

    adquiridos: 0,
    usuariosAdquiridos: [],
    fecha_publicacion: ahora,
    usuario_id: String(req.usuarioAuth.sub),
    fecha_creacion: ahora
  });

  await nuevo.validate();
await reservarConsumoPlan(nuevo, Cupon, req.usuarioAuth.sub, "crearCupones", "cupones", "publicacion");
await nuevo.save();
  res.json(nuevo);
} catch (err) {
if (await recuperarPublicacionRepetida(req, res, Cupon, err)) return;
if (err.estado) return res.status(err.estado).json({ error: err.message });
  console.log("❌ ERROR CUPON:", err);
  res.status(500).json({ error: "Error creando cupón" });
}
});
app.get("/cupones", autenticarOpcional, async (req, res) => {
  try {
    const usuarioId = req.usuarioAuth?.sub;
    const latTexto = typeof req.query.lat === "string" ? req.query.lat.trim() : "";
    const lngTexto = typeof req.query.lng === "string" ? req.query.lng.trim() : "";
    const lat = latTexto ? Number(latTexto) : NaN;
    const lng = lngTexto ? Number(lngTexto) : NaN;
    const ubicacionValida = Number.isFinite(lat) && lat >= -90 && lat <= 90
      && Number.isFinite(lng) && lng >= -180 && lng <= 180;

    const cupones = await Cupon.find({ moderacionRetirado: { $ne: true } }).select("-usuariosAdquiridos").lean();
    const propietarios = [...new Set(cupones.map(item => String(item.usuario_id || "")).filter(Boolean))];
    const [muros, entidades] = propietarios.length
      ? await Promise.all([
          Muro.find({ usuario_id: { $in: propietarios } }).select("usuario_id titulo lat lng").lean(),
          Usuario.find({ _id: { $in: propietarios } }).select("entidad nombre").lean()
        ])
      : [[], []];
    const murosPorEntidad = new Map(muros.map(muro => [String(muro.usuario_id), muro]));
    const nombresPorEntidad = new Map(entidades.map(entidad => [
      String(entidad._id),
      entidad.entidad || entidad.nombre || "Entidad"
    ]));
    const lista = cupones.map(item => {
      const muro = murosPorEntidad.get(String(item.usuario_id));
      const latNegocio = muro?.lat == null ? NaN : Number(muro.lat);
      const lngNegocio = muro?.lng == null ? NaN : Number(muro.lng);
      const distanciaKm = ubicacionValida && Number.isFinite(latNegocio) && latNegocio >= -90 && latNegocio <= 90
        && Number.isFinite(lngNegocio) && lngNegocio >= -180 && lngNegocio <= 180
        ? Math.round(distanciaEnKm(lat, lng, latNegocio, lngNegocio) * 10) / 10
        : null;
      return {
        ...incluirEstadoImpulso(item, new Date(), estadoActualCupon(item) === "Activo"),
        estadoActual: estadoActualCupon(item),
        estadoVigencia: fechasEstados.vigenciaCupon(item),
        entidad: nombresPorEntidad.get(String(item.usuario_id)) || muro?.titulo || "Entidad",
        distanciaKm
      };
    });
    if (!usuarioId) return res.json(lista);
    const [reclamados, adquisiciones] = await Promise.all([
      Cupon.find({ usuariosAdquiridos: usuarioId }).select("_id").lean(),
      AdquisicionCupon.find({ usuario_id: usuarioId }).select("cupon_id redenciones").lean()
    ]);
    const idsReclamados = new Set(reclamados.map(c => String(c._id)));
    const porCupon = new Map(adquisiciones.map(item => [String(item.cupon_id), item]));
    const hoy = fechasEstados.hoyBogota();
    return res.json(lista.map(cupon => {
      const id = String(cupon._id);
      const yaAdquirido = idsReclamados.has(id);
      const adquisicion = porCupon.get(id);
      const redenciones = Number(adquisicion?.redenciones || 0);
      const limiteRedenciones = limiteCanjesCupon(cupon);
      const fin = fechaDia(cupon.fechaFin);
      const estadoAdquisicion = !yaAdquirido ? ""
        : redenciones >= limiteRedenciones ? "usado"
        : !fin ? "fecha por confirmar" : fin < hoy ? "vencido" : "vigente";
      return {
        ...cupon, yaAdquirido, estadoAdquisicion, redenciones, limiteRedenciones,
        usuario_id: String(cupon.usuario_id || "")
      };
    }));
  } catch (error) {
    console.error("ERROR LISTANDO CUPONES:", error);
    return res.status(500).json({ error: "Error cargando cupones" });
  }
});

// Lecturas privadas para que el panel de entidad solo consulte sus propios datos.
app.get("/mis/eventos", autenticarEntidad, async (req, res) => {
  const items = await Evento.find({ usuario_id: String(req.usuarioAuth.sub) }).sort({ fecha_creacion: -1 }).lean();
  res.json(items.map(item => ({ ...incluirEstadoImpulso(item), estadoActual: estadoActualEvento(item) })));
});
app.get("/mis/muro", autenticarEntidad, async (req, res) => {
  const item = await Muro.findOne({ usuario_id: String(req.usuarioAuth.sub) }).lean();
  res.json(item || null);
});
app.get("/mis/servicios", autenticarEntidad, async (req, res) => {
  res.json((await Servicio.find({ usuario_id: String(req.usuarioAuth.sub) }).sort({ fecha_creacion: -1 }).lean()).map(item => incluirEstadoServicio(item)));
});
app.get("/mis/noticias", autenticarEntidad, async (req, res) => {
  res.json((await Noticia.find({ usuario_id: String(req.usuarioAuth.sub) }).sort({ fecha_creacion: -1 }).lean()).map(item => incluirEstadoImpulso(item)));
});
app.get("/mis/cupones", autenticarEntidad, async (req, res) => {
  const items = await Cupon.find({ usuario_id: String(req.usuarioAuth.sub) }).select("-usuariosAdquiridos").sort({ fecha_creacion: -1 }).lean();
  const ahora = new Date();
  let canjesPorCupon;
  if (req.query.incluirCanjes === "1") {
    const totales = items.length ? await AdquisicionCupon.aggregate([
      { $match: { cupon_id: { $in: items.map(item => item._id) } } },
      { $group: { _id: "$cupon_id", total: { $sum: "$redenciones" } } }
    ]) : [];
    canjesPorCupon = new Map(totales.map(item => [String(item._id), item.total]));
  }
  return res.json(items.map(item => {
    const estadoActual = estadoActualCupon(item);
    return {
      ...incluirEstadoImpulso(item, ahora, estadoActual === "Activo"),
      estadoActual,
      estadoVigencia: fechasEstados.vigenciaCupon(item),
      ...(canjesPorCupon ? { canjesRegistrados: canjesPorCupon.get(String(item._id)) || 0 } : {})
    };
  }));
});

// QR individual para un cupón adquirido; el código aleatorio no contiene datos personales y vence en 10 minutos.
app.get("/cupones/:id/qr", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Cupón no válido" });
    const usuarioId = String(req.usuarioAuth.sub);
    res.set("Cache-Control", "no-store");
    const cupon = await Cupon.findOne({ _id: req.params.id, moderacionRetirado: { $ne: true } })
      .select("usuariosAdquiridos fechaInicio fechaFin uso maxUso").lean();
    if (!cupon) return res.status(404).json({ error: "Cupón no encontrado" });
    if (!(cupon.usuariosAdquiridos || []).includes(usuarioId)) return res.status(403).json({ error: "Primero debes obtener este cupón" });
    const hoy = fechasEstados.hoyBogota();
    const inicio = fechaDia(cupon.fechaInicio);
    const fin = fechaDia(cupon.fechaFin);
    if (!inicio || !fin || fin < inicio) return res.status(409).json({ error: "Este cupón tiene fechas por confirmar" });
    if (inicio && inicio > hoy) return res.status(409).json({ error: "Este cupón todavía no está vigente" });
    if (fin && fin < hoy) return res.status(409).json({ error: "Este cupón ya venció" });
    const limite = limiteCanjesCupon(cupon);
    const filtro = { cupon_id: cupon._id, usuario_id: usuarioId };
    const registro = await AdquisicionCupon.findOne(filtro).select("redenciones").lean();
    if (Number(registro?.redenciones || 0) >= limite) {
      return res.status(409).json({ error: "Este cupón ya alcanzó su límite de canjes" });
    }
    const base = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
    if (!base) return res.status(503).json({ error: "Falta configurar PUBLIC_BASE_URL con la dirección privada del servidor" });
    let parsedBase;
    try { parsedBase = new URL(base); } catch (_) { return res.status(503).json({ error: "PUBLIC_BASE_URL no es una dirección válida" }); }
    if (!["http:", "https:"].includes(parsedBase.protocol) || parsedBase.username || parsedBase.password)
      return res.status(503).json({ error: "PUBLIC_BASE_URL debe usar HTTP o HTTPS y no incluir credenciales" });
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const tokenExpiraEn = new Date(Date.now() + 10 * 60 * 1000);
    const nuevoQr = { tokenHash, tokenExpiraEn };
    const actualizarQr = () => AdquisicionCupon.updateOne({
      ...filtro,
      $or: [{ redenciones: { $lt: limite } }, { redenciones: null }]
    }, { $set: nuevoQr });
    let actualizado = registro ? await actualizarQr() : null;
    if (!registro) {
      try {
        await AdquisicionCupon.create({ ...filtro, ...nuevoQr });
      } catch (error) {
        if (error.code !== 11000) throw error;
        actualizado = await actualizarQr();
      }
    }
    if (actualizado && !actualizado.matchedCount) {
      return res.status(409).json({ error: "Este cupón ya alcanzó su límite de canjes" });
    }
    return res.json({ url: base + "/canjear-cupon?codigo=" + encodeURIComponent(token), expiraEn: tokenExpiraEn });
  } catch (error) {
    console.error("ERROR GENERANDO QR DE CUPÓN:", error);
    return res.status(500).json({ error: "No se pudo generar el QR del cupón" });
  }
});

// El QR funciona como autorización temporal: la vista previa no registra el canje.
app.get("/api/canjear-cupon/:codigo", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const codigo = String(req.params.codigo || "");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(codigo)) return res.status(400).json({ error: "QR no válido" });
    const tokenHash = crypto.createHash("sha256").update(codigo).digest("hex");
    const adquisicion = await AdquisicionCupon.findOne({ tokenHash }).lean();
    if (!adquisicion) return res.status(404).json({ error: "Este QR no es válido o el cupón ya no está disponible" });
    if (!adquisicion.tokenExpiraEn || adquisicion.tokenExpiraEn <= new Date()) return res.status(410).json({ error: "Este QR venció. Pide al cliente que genere uno nuevo." });
    const cupon = await Cupon.findOne({ _id: adquisicion.cupon_id, moderacionRetirado: { $ne: true } }).lean();
    if (!cupon) return res.status(404).json({ error: "Cupón no encontrado o retirado" });
    const hoy = fechasEstados.hoyBogota();
    const inicio = fechaDia(cupon.fechaInicio), fin = fechaDia(cupon.fechaFin);
    if (!inicio || !fin || fin < inicio) return res.status(409).json({ error: "Este cupón tiene fechas por confirmar" });
    if (inicio && inicio > hoy) return res.status(409).json({ error: "Este cupón todavía no está vigente" });
    if (fin && fin < hoy) return res.status(409).json({ error: "Este cupón ya venció" });
    const limite = limiteCanjesCupon(cupon);
    return res.json({
      cupon: { nombre: cupon.nombre || "Cupón", descripcion: cupon.descripcion || "", tipoPromo: cupon.tipoPromo || "", valorPromo: cupon.valorPromo || "", codigo: cupon.codigo || "", fechaFin: cupon.fechaFin || "", aplica: cupon.aplica || "", uso: cupon.uso || "unico" },
      redenciones: Number(adquisicion.redenciones || 0), limite,
      qrExpiraEn: adquisicion.tokenExpiraEn,
      disponible: Number(adquisicion.redenciones || 0) < limite
    });
  } catch (error) {
    console.error("ERROR PREVISUALIZANDO CANJE:", error);
    return res.status(500).json({ error: "No se pudo validar el cupón" });
  }
});

// Quien presenta el QR puede confirmar; el incremento atómico evita exceder los usos autorizados.
app.post("/api/canjear-cupon/:codigo", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const clave = canjesQR.claveOperacion(req);
    const codigo = String(req.params.codigo || "");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(codigo)) return res.status(400).json({ error: "QR no válido" });
    const tokenHash = crypto.createHash("sha256").update(codigo).digest("hex");
    const adquisicion = await AdquisicionCupon.findOne({ tokenHash });
    if (!adquisicion) return res.status(404).json({ error: "Este QR no es válido o el cupón ya no está disponible" });
    if (!adquisicion.tokenExpiraEn || adquisicion.tokenExpiraEn <= new Date()) return res.status(410).json({ error: "Este QR venció. Pide al cliente que genere uno nuevo." });
    const cupon = await Cupon.findOne({ _id: adquisicion.cupon_id, moderacionRetirado: { $ne: true } }).lean();
    if (!cupon) return res.status(404).json({ error: "Cupón no encontrado o retirado" });
    const hoy = fechasEstados.hoyBogota();
    const inicio = fechaDia(cupon.fechaInicio), fin = fechaDia(cupon.fechaFin);
    if (!inicio || !fin || fin < inicio) return res.status(409).json({ error: "Este cupón tiene fechas por confirmar" });
    if (inicio && inicio > hoy) return res.status(409).json({ error: "Este cupón todavía no está vigente" });
    if (fin && fin < hoy) return res.status(409).json({ error: "Este cupón ya venció" });
    const limite = limiteCanjesCupon(cupon);
    const actualizado = await canjesQR.confirmarCupon({ Modelo: AdquisicionCupon, adquisicion, tokenHash, limite, clave });
    if (!actualizado) return res.status(409).json({ error: "Este cupón ya alcanzó su límite de canjes" });
    return res.json({ mensaje: "Cupón redimido", redenciones: actualizado.redenciones, limite, disponible: actualizado.redenciones < limite });
  } catch (error) {
    if (error.estado) return res.status(error.estado).json({ error: error.message });
    console.error("ERROR REDIMIENDO CUPÓN:", error);
    return res.status(500).json({ error: "No se pudo redimir el cupón" });
  }
});

// Registra la obtención del cupón en MongoDB y evita repetirla por usuario.
app.post("/cupones/:id/adquirir", autenticarTurista, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "Cupón no válido" });
    const cupon = await Cupon.findOne({ _id: req.params.id, moderacionRetirado: { $ne: true } });
    if (!cupon) return res.status(404).json({ error: "Cupón no encontrado" });
    const usuarioId = String(req.usuarioAuth.sub);
    if ((cupon.usuariosAdquiridos || []).includes(usuarioId)) {
      return res.status(409).json({ error: "Ya obtuviste este cupón" });
    }
    const cantidadTexto = String(cupon.cantidad || "").trim().toLowerCase();
    const ilimitado = ["ilimitado", "ilimitada", "sin limite", "sin límite"].includes(cantidadTexto);
    const cantidad = Number(cantidadTexto);
    const estado = estadoActualCupon(cupon);
    if (estado === "Fecha por confirmar") return res.status(409).json({ error: "Este cupón tiene fechas por confirmar" });
    if (estado === "Programado") return res.status(409).json({ error: "Este cupón todavía no está vigente" });
    if (estado === "Vencido") return res.status(409).json({ error: "Este cupón ya venció" });
    if (estado === "Agotado") return res.status(409).json({ error: "Este cupón está agotado" });
    if (!ilimitado && (!Number.isFinite(cantidad) || cantidad <= 0 || cupon.adquiridos >= cantidad)) {
      return res.status(409).json({ error: "Este cupón está agotado" });
    }
    const filtro = {
      _id: cupon._id,
      moderacionRetirado: { $ne: true },
      usuariosAdquiridos: { $ne: usuarioId },
      cantidad: cupon.cantidad,
      fechaInicio: cupon.fechaInicio ?? null,
      fechaFin: cupon.fechaFin ?? null
    };
    if (!ilimitado) filtro.$expr = { $lt: [{ $ifNull: ["$adquiridos", 0] }, cantidad] };
    const actualizado = await Cupon.findOneAndUpdate(filtro, [{
      $set: {
        usuariosAdquiridos: { $concatArrays: [{ $ifNull: ["$usuariosAdquiridos", []] }, [usuarioId]] },
        adquiridos: { $add: [{ $ifNull: ["$adquiridos", 0] }, 1] }
      }
    }], { new: true, updatePipeline: true });
    if (!actualizado) {
      const actual = await Cupon.findOne({ _id: cupon._id, moderacionRetirado: { $ne: true } }).lean();
      if (!actual) return res.status(404).json({ error: "Cupón no encontrado" });
      if ((actual.usuariosAdquiridos || []).includes(usuarioId)) {
        return res.status(409).json({ error: "Ya obtuviste este cupón" });
      }
      if (estadoActualCupon(actual) === "Agotado") {
        return res.status(409).json({ error: "Este cupón está agotado" });
      }
      return res.status(409).json({ error: "El cupón cambió. Revisa su disponibilidad e inténtalo de nuevo." });
    }
    return res.json({
      mensaje: "Cupón obtenido",
      adquiridos: actualizado.adquiridos,
      cantidad: actualizado.cantidad,
      estadoActual: estadoActualCupon(actualizado)
    });
  } catch (error) {
    console.error("ERROR ADQUIRIENDO CUPÓN:", error);
    return res.status(500).json({ error: "Error obteniendo el cupón" });
  }
});

// ================= INTERES =================
app.post("/interesados", autenticarTurista, async (req, res) => {
  try {
    const { evento_id } = req.body;
    if (!mongoose.Types.ObjectId.isValid(evento_id)) return res.status(400).json({ error: "Evento no válido" });
    const usuario = await Usuario.findById(req.usuarioAuth.sub);
    if (!usuario) return res.status(404).json({ error: "Usuario no existe" });
    const evento = await Evento.findOne({ _id: evento_id, moderacionRetirado: { $ne: true } });
    if (!evento) return res.status(404).json({ error: "Evento no existe o fue retirado" });
    if ((usuario.intereses || []).includes(evento_id)) return res.json({ mensaje: "Ya está en Mi Actividad", yaRegistrado: true });
    if (estadoActualEvento(evento) === "Finalizado") {
      return res.status(409).json({ error: "Este evento ya finalizó" });
    }
    usuario.intereses = [...(usuario.intereses || []), evento_id];
    await usuario.save();
    evento.interesados = (evento.interesados || 0) + 1;
    await evento.save();
    const premio = await otorgarPuntos({
      usuarioId: req.usuarioAuth.sub,
      accion: "interesEvento",
      referenciaId: evento._id,
      descripcion: "Marcaste interés en un evento"
    });
    return res.json({ mensaje: "Interés guardado", ...premio });
  } catch (error) {
    console.error("ERROR GUARDANDO INTERÉS:", error);
    return res.status(500).json({ error: "Error guardando el evento" });
  }
});

app.get("/canjear-beneficio", (req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
  res.sendFile("canjear-beneficio.html", { root: path.join(__dirname, "../panel"), dotfiles: "deny" });
});
// Página independiente para que el QR abra desde cualquier navegador de la red de prueba.
app.get("/canjear-cupon", (req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
  res.sendFile("canjear-cupon.html", { root: path.join(__dirname, "../panel"), dotfiles: "deny" });
});

// ================= WEB INSTITUCIONAL =================
institucional = require('./web-institucional')(app, {mongoose, Categoria, exigirPermisoAdmin});
// Rutas lógicas explícitas: no se acepta un campo de canal proporcionado por el cliente.
app.post('/web-cuentas/login/entidad', iniciarSesion(['negocio','organizacion']));
app.post('/web-cuentas/registro/entidad', registrar(['negocio','organizacion']));
app.post('/web-cuentas/login/turista', iniciarSesion(['usuario']));
app.post('/web-cuentas/registro/turista', registrar(['usuario']));
require('./web-rutas')(app, institucional);

// ================= SERVER =================
const recursosPanel = new Set([
  "/web.html", "/admin-web.html", "/admin-crm.html", "/admin-beta.html",
  "/admin-entidades.html", "/admin-identidad.html", "/admin-impulsos-notificaciones.html", "/admin-login.html", "/admin-moderacion.html", "/admin-planes.html", "/admin-publicaciones.html", "/admin-puntos-beneficios.html", "/admin-puntos.html", "/admin-recompensas.html", "/admin-usuarios.html", "/admin.html",
  "/", "/index.html", "/login.html", "/registro.html", "/recuperar.html", "/identidad.html",
  "/panel.html", "/crear-evento.html", "/mural.html", "/cupones.html", "/perfil.html",
  "/tema.css", "/acceso.css", "/panel-inicio.css", "/api-panel.js", "/eventos-publicados.js", "/panel-inicio.js", "/perfil-panel.js",
  "/publicaciones-fotos.js", "/GO-PARCE-pin-y-nombre.png",
  "/conexion-panel.js", "/operaciones-panel.js", "/dialogos-panel.js", "/estados-panel.js",
  "/borradores-evento.js", "/fechas-estados.js", "/canjes-qr.js", "/permisos-admin.js"
]);
const servirPanel = express.static(path.join(__dirname, "../panel"), { dotfiles: "deny" });
app.use("/panel", (req, res, next) => {
  if (req.path.startsWith("/landing/")) return servirPanel(req,res,next);
  res.set("X-Robots-Tag", "noindex, nofollow");
  if (!recursosPanel.has(req.path)) return res.status(404).end();
  servirPanel(req, res, next);
});

const reportesComentarios = require("./comentarios-entidad").instalar(app, {
  mongoose, Evento, ComentarioEvento, Usuario, autenticarEntidad, exigirIdentidad, exigirPermisoAdmin
});

if (require.main === module) app.listen(PORT, () => {
console.log("🚀 Servidor corriendo en http://localhost:" + PORT);
});

module.exports = { app, institucional };
