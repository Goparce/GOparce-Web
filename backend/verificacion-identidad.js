const crypto = require("node:crypto");
const express = require("express");
const paginacionAdmin = require("./paginacion-admin");

const tiposImagen = ["image/jpeg", "image/png"];
const vigenciaPendiente = 30 * 24 * 60 * 60 * 1000;

function instalarIdentidad(app, mongoose, Usuario, autenticarEntidad, exigirPermisoAdmin, bytesImagenValidos, secreto) {
  const esquema = new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    estado: { type: String, required: true, enum: ["pendiente", "aprobada", "rechazada"] },
    revision: String,
    avisoVersion: String,
    enviadaEn: Date,
    expiraEn: { type: Date, index: { expires: 0 } },
    mimeType: String,
    imagen: { type: Buffer, select: false },
    vector: { type: Buffer, select: false },
    etiqueta: { type: Buffer, select: false },
    resueltaEn: Date,
    revisorId: mongoose.Schema.Types.ObjectId,
    motivo: String
  }, { collection: "verificaciones_identidad", versionKey: false });
  esquema.index({ estado: 1, enviadaEn: 1 });
  const Verificacion = mongoose.model("VerificacionIdentidad", esquema);
  const clave = Buffer.from(crypto.hkdfSync("sha256", secreto, "", "GO PARCE verificacion-identidad v1", 32));
  const revisar = exigirPermisoAdmin("identidad:revisar");

  function sinCache(res) {
    return res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  }

  async function exigirIdentidad(req, res, next) {
    if (!req.entidadAuth.requiereVerificacionIdentidad) return next();
    if (await Verificacion.exists({ _id: req.entidadAuth._id, estado: "aprobada" })) return next();
    return res.status(403).json({
      codigo: "IDENTIDAD_PENDIENTE",
      error: "Completa la verificación de tu identidad antes de publicar."
    });
  }

  app.get("/identidad", autenticarEntidad, async (req, res) => {
    sinCache(res);
    if (!req.entidadAuth.requiereVerificacionIdentidad) return res.json({ estado: "no_requerida" });
    const registro = await Verificacion.findById(req.entidadAuth._id).select("estado motivo expiraEn").lean();
    if (!registro || (registro.estado === "pendiente" && registro.expiraEn <= new Date())) {
      return res.json({ estado: "sin_enviar" });
    }
    return res.json({ estado: registro.estado, motivo: registro.estado === "rechazada" ? registro.motivo : undefined });
  });

  const leerImagen = express.raw({ type: tiposImagen, limit: "5mb", inflate: false });
  app.post("/identidad/documento", autenticarEntidad, (req, res, next) => {
    sinCache(res);
    if (!req.entidadAuth.requiereVerificacionIdentidad) {
      return res.status(403).json({ error: "Tu cuenta no necesita enviar un documento." });
    }
    if (req.get("X-Autorizacion-Identidad") !== "v1") {
      return res.status(400).json({ error: "Autoriza el uso de la foto para verificar tu identidad." });
    }
    return leerImagen(req, res, error => {
      if (error?.status === 413) return res.status(413).json({ error: "La foto debe pesar 5 MB o menos." });
      if (error) return res.status(400).json({ error: "No se pudo leer el archivo." });
      next();
    });
  }, async (req, res) => {
    const mimeType = (req.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!tiposImagen.includes(mimeType) || !bytesImagenValidos(req.body, mimeType)) {
      return res.status(400).json({ error: "Adjunta una imagen JPG o PNG válida." });
    }
    const _id = req.entidadAuth._id;
    const ahora = new Date();
    const revision = crypto.randomUUID();
    const vector = crypto.randomBytes(12);
    const cifrado = crypto.createCipheriv("aes-256-gcm", clave, vector);
    cifrado.setAAD(Buffer.from(String(_id) + ":" + revision));
    const imagen = Buffer.concat([cifrado.update(req.body), cifrado.final()]);
    try {
      await Verificacion.updateOne({
        _id,
        $or: [{ estado: "rechazada" }, { estado: "pendiente", expiraEn: { $lte: ahora } }]
      }, {
        $set: { estado: "pendiente", revision, avisoVersion: "v1", mimeType, imagen, vector, etiqueta: cifrado.getAuthTag(),
          enviadaEn: ahora, expiraEn: new Date(ahora.getTime() + vigenciaPendiente) },
        $unset: { motivo: "", resueltaEn: "", revisorId: "" }
      }, { upsert: true });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ error: "Tu documento ya se envió o fue aprobado. Actualiza el estado." });
      }
      throw error;
    }
    return res.status(201).json({ estado: "pendiente" });
  });

  app.get("/admin/identidad", revisar, async (req, res) => {
    sinCache(res);
    if (req.query.paginado === "1") {
      try { return res.json(await paginacionAdmin.identidad({ Verificacion, Usuario, query: req.query })); }
      catch (error) { return res.status(error.estado || 503).json({ error: error.estado ? error.message : "No pudimos consultar las solicitudes. Intenta de nuevo." }); }
    }
    const registros = await Verificacion.find({ estado: "pendiente", expiraEn: { $gt: new Date() } })
      .select("revision enviadaEn").sort({ enviadaEn: 1 }).limit(100).lean();
    const cuentas = await Usuario.find({ _id: { $in: registros.map(item => item._id) }, requiereVerificacionIdentidad: true })
      .select("nombre apellido cedula entidad tipo").lean();
    const porId = new Map(cuentas.map(cuenta => [String(cuenta._id), cuenta]));
    return res.json(registros.filter(item => porId.has(String(item._id))).map(item => ({
      ...porId.get(String(item._id)), revision: item.revision, enviadaEn: item.enviadaEn
    })));
  });

  app.get("/admin/identidad/:id/:revision/foto", revisar, async (req, res) => {
    sinCache(res);
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).end();
    const registro = await Verificacion.findOne({
      _id: req.params.id, revision: req.params.revision, estado: "pendiente", expiraEn: { $gt: new Date() }
    }).select("mimeType revision +imagen +vector +etiqueta");
    if (!registro) return res.status(404).end();
    const descifrado = crypto.createDecipheriv("aes-256-gcm", clave, registro.vector);
    descifrado.setAAD(Buffer.from(String(registro._id) + ":" + registro.revision));
    descifrado.setAuthTag(registro.etiqueta);
    const imagen = Buffer.concat([descifrado.update(registro.imagen), descifrado.final()]);
    return res.type(registro.mimeType).send(imagen);
  });

  app.post("/admin/identidad/:id/:revision", revisar, async (req, res) => {
    sinCache(res);
    const { estado } = req.body || {};
    const motivo = typeof req.body?.motivo === "string" ? req.body.motivo.trim() : "";
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !["aprobada", "rechazada"].includes(estado)
        || (estado === "rechazada" && (!motivo || motivo.length > 300))) {
      return res.status(400).json({ error: "Selecciona una decisión y escribe un motivo breve si pides otra foto." });
    }
    const resultado = await Verificacion.updateOne({
      _id: req.params.id, revision: req.params.revision, estado: "pendiente", expiraEn: { $gt: new Date() }
    }, {
      $set: { estado, motivo: estado === "rechazada" ? motivo : "", resueltaEn: new Date(), revisorId: req.usuarioAuth.sub },
      $unset: { imagen: "", vector: "", etiqueta: "", mimeType: "", expiraEn: "" }
    });
    if (!resultado.modifiedCount) return res.status(409).json({ error: "La solicitud cambió o venció. Actualiza la lista." });
    return res.json({ estado });
  });

  return exigirIdentidad;
}

module.exports = instalarIdentidad;
