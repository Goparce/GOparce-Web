const crypto = require("node:crypto");

const cooldown = 60_000;
const validity = 15 * 60_000;

function limitePorIp(maximo) {
  const ventanas = new Map();
  return (req, res, next) => {
    const ahora = Date.now();
    const ip = req.ip || req.socket.remoteAddress;
    if (ventanas.size >= 2048) {
      for (const [clave, ventana] of ventanas) {
        if (ventana.hasta <= ahora) ventanas.delete(clave);
      }
    }
    let ventana = ventanas.get(ip);
    if (!ventana || ventana.hasta <= ahora) {
      if (!ventana && ventanas.size >= 2048) {
        return res.status(429).json({ error: "Demasiados intentos" });
      }
      ventana = { hasta: ahora + validity, intentos: 0 };
      ventanas.set(ip, ventana);
    }
    if (++ventana.intentos > maximo) {
      return res.status(429).json({ error: "Demasiados intentos" });
    }
    next();
  };
}

function cuentaPorCorreo(valor, tipos) {
  if (typeof valor !== "string") return null;
  const correo = valor.trim().toLowerCase();
  if (correo.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return null;
  return { tipo: { $in: tipos }, $expr: { $eq: [{ $toLower: "$correo" }, correo] } };
}

function huella(codigo) {
  return crypto.createHash("sha256").update(codigo).digest("hex");
}

function instalarRecuperacion(app, Usuario, bcrypt) {
  registrarRutas("/clave/turista", ["usuario"]);
  registrarRutas("/clave/entidad", ["negocio", "organizacion"]);

  function registrarRutas(ruta, tipos) {
    app.post(ruta + "/solicitar", limitePorIp(12), (req, res) => {
      const cuenta = cuentaPorCorreo(req.body?.correo, tipos);
      if (!cuenta) return res.status(400).json({ error: "Correo no válido" });
      const apiKey = process.env.RESEND_API_KEY;
      const remitente = process.env.RESET_EMAIL_FROM;
      if (!apiKey || !remitente) {
        return res.status(503).json({ error: "Recuperación no disponible" });
      }

      res.status(202).json({ ok: true });
      enviarCodigo(cuenta, apiKey, remitente).catch(() => {
        console.error("No se pudo completar el envío de recuperación.");
      });
    });

    app.post(ruta + "/confirmar", limitePorIp(30), async (req, res) => {
      const cuenta = cuentaPorCorreo(req.body?.correo, tipos);
      const { codigo, password } = req.body || {};
      const invalido = { error: "Código o contraseña no válidos" };
      if (!cuenta || typeof codigo !== "string" || !/^[a-f0-9]{24}$/i.test(codigo) ||
          typeof password !== "string" || password.length < 12 || !password.trim() ||
          Buffer.byteLength(password, "utf8") > 72) return res.status(400).json(invalido);
      try {
        const filtro = {
          ...cuenta,
          recuperacionHuella: huella(codigo.toLowerCase()),
          recuperacionVence: { $gt: new Date() }
        };
        if (!await Usuario.exists(filtro)) return res.status(400).json(invalido);
        const hash = await bcrypt.hash(password, 12);
        filtro.recuperacionVence.$gt = new Date();
        const resultado = await Usuario.updateOne(filtro, {
          $set: { password: hash, claveRevision: crypto.randomBytes(16).toString("hex") },
          $unset: { recuperacionHuella: "", recuperacionVence: "" }
        });
        if (resultado.modifiedCount !== 1) return res.status(400).json(invalido);
        return res.json({ ok: true });
      } catch {
        return res.status(503).json({ error: "No se pudo restablecer la contraseña" });
      }
    });
  }

  async function enviarCodigo(cuenta, apiKey, remitente) {
    const ahora = Date.now();
    const codigo = crypto.randomBytes(12).toString("hex");
    const digest = huella(codigo);
    const usuario = await Usuario.findOneAndUpdate({
      ...cuenta,
      $or: [
        { recuperacionSolicitada: { $exists: false } },
        { recuperacionSolicitada: { $lte: new Date(ahora - cooldown) } }
      ]
    }, { $set: {
      recuperacionHuella: digest,
      recuperacionSolicitada: new Date(ahora),
      recuperacionVence: new Date(ahora + validity)
    } }).select("correo").lean();
    if (!usuario) return;

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from: remitente,
          to: [usuario.correo],
          subject: "Código para recuperar tu cuenta GO PARCE",
          text: "Copia este código en GO PARCE: " + codigo
            + "\n\nCaduca en 15 minutos y solo sirve una vez. Si no solicitaste el cambio, ignora este mensaje."
        })
      });
      if (!response.ok) throw new Error("El proveedor rechazó el correo");
    } catch (error) {
      await Usuario.updateOne({ _id: usuario._id, recuperacionHuella: digest }, {
        $unset: { recuperacionHuella: "", recuperacionVence: "" }
      });
      throw error;
    }
  }
}

module.exports = instalarRecuperacion;
