"use strict";

function datosRegistro(body = {}) {
  // No copiar plan, permisos, contadores, identidad ni otros campos internos.
  const limpio = {};
  for (const campo of ["nombre", "apellido", "celular", "entidad", "cedula"]) {
    limpio[campo] = typeof body[campo] === "string" ? body[campo].trim() : "";
  }
  return limpio;
}

// Información declarada para uso interno; nunca se copia al perfil público.
function informacionEntidad(body, tipo) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Error("Completa la información de tu entidad.");
  const opciones = {
    negocio: ["restaurante","cafeteria","panaderia","comidas-rapidas","bar","gastrobar","discoteca","comercio","servicios-profesionales","turismo","alojamiento","deporte-bienestar","otro"],
    organizacion: ["cultural","comunitaria","educativa","deportiva","ambiental","fundacion","colectivo","organizadora-eventos","otra"]
  };
  if (!opciones[tipo]) throw Error("Selecciona un tipo de entidad válido.");
  const out = {};
  function texto(campo, etiqueta, maximo, obligatorio=false) {
    if (body[campo] != null && typeof body[campo] !== "string") throw Error("Revisa " + etiqueta + ".");
    const valor = (body[campo] || "").trim();
    if ((obligatorio && !valor) || valor.length > maximo) throw Error("Revisa " + etiqueta + ".");
    out[campo] = valor; return valor;
  }
  function opcion(campo, etiqueta, valores, obligatorio=true) {
    const valor = texto(campo, etiqueta, 60, obligatorio);
    if ((valor || obligatorio) && !valores.includes(valor)) throw Error("Selecciona una opción válida para " + etiqueta + ".");
    return valor;
  }
  const actividad = opcion("actividad", "la actividad principal", opciones[tipo]);
  out.actividadOtra = ["otro","otra"].includes(actividad) ? texto("actividadOtra", "la otra actividad", 100, true) : "";
  opcion("puntoFisico", "el punto físico", ["si","no"]);
  opcion("modalidad", "la modalidad de atención", ["presencial","domicilio","virtual","mixta"]);
  texto("departamento", "el departamento", 80, true);
  texto("ciudad", "la ciudad o municipio", 100, true);
  out.barrio = out.puntoFisico === "si" ? texto("barrio", "el barrio o sector", 100) : "";
  out.direccion = out.puntoFisico === "si" ? texto("direccion", "la dirección", 180, true) : "";
  opcion("tieneNit", "el NIT", ["si","no"]);
  out.nit = out.tieneNit === "si" ? texto("nit", "el número de NIT", 20) : "";
  if (out.nit && !/^\d{5,15}(?:-\d)?$/.test(out.nit)) throw Error("Escribe el NIT con números y, si aplica, el dígito después del guion.");
  texto("cargo", "tu cargo", 80);
  opcion("antiguedad", "la antigüedad", ["menos-1","1-3","4-10","mas-10"], false);
  opcion("sedes", "la cantidad de sedes", ["sin-sede","una","2-5","6-10","mas-10"], false);
  return out;
}

function normalizar(tipo, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Error("Formulario no válido");
  const out = {};
  function texto(campo, obligatorio = false) {
    if (body[campo] != null && typeof body[campo] !== "string") throw Error("Revisa el campo " + campo);
    const value = (body[campo] || "").trim();
    if (obligatorio && !value) throw Error("Completa el campo " + campo);
    out[campo] = value;
    return value;
  }
  function opcion(campo, values, respaldo) {
    const value = body[campo] == null ? respaldo : body[campo];
    if (!values.includes(value)) throw Error("Selecciona una opción válida para " + campo);
    out[campo] = value;
    return value;
  }
  function numero(campo, min, entero = false) {
    const raw = body[campo];
    if (!["string", "number"].includes(typeof raw) || String(raw).trim() === "") throw Error("Completa el campo " + campo);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || (entero && !Number.isSafeInteger(value))) throw Error("Revisa el valor de " + campo);
    out[campo] = String(value);
    return value;
  }
  function fecha(campo, obligatorio = true) {
    const value = texto(campo, obligatorio);
    if (!value && !obligatorio) return value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("Revisa la fecha " + campo);
    const date = new Date(value + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw Error("La fecha " + campo + " no existe");
    return value;
  }
  function etiquetas(obligatorias) {
    const values = body.etiquetas == null ? [] : body.etiquetas;
    if (!Array.isArray(values) || values.some(x => typeof x !== "string" || !x.trim())) throw Error("Revisa las categorías");
    out.etiquetas = [...new Set(values.map(x => x.trim()))];
    if (out.etiquetas.length > 5 || (obligatorias && !out.etiquetas.length)) throw Error("Selecciona " + (obligatorias ? "entre 1 y 5" : "hasta 5") + " categorías");
  }
  function ubicacion() {
    for (const [campo, max] of [["lat", 90], ["lng", 180]]) {
      const value = numero(campo, -max);
      if (value > max) throw Error("La ubicación está fuera de rango");
      out[campo] = value;
    }
    texto("direccion");
  }
  function enlace() {
    const value = texto("link");
    if (!value) return;
    let url;
    try { url = new URL(value); } catch (_) { throw Error("Escribe un enlace HTTP o HTTPS válido"); }
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password) throw Error("Escribe un enlace HTTP o HTTPS válido");
    out.link = url.href;
  }
  if (tipo === "cupon") {
    texto("nombre", true); texto("descripcion", true);
    const promo = opcion("tipoPromo", ["porcentaje", "valor", "2x1"]);
    out.valorPromo = "";
    if (promo !== "2x1") {
      const valor = numero("valorPromo", promo === "porcentaje" ? 1 : Number.MIN_VALUE);
      if (promo === "porcentaje" && valor > 100) throw Error("El descuento debe estar entre 1 y 100 %");
    }
    const inicio = fecha("fechaInicio"), fin = fecha("fechaFin");
    if (fin < inicio) throw Error("La fecha final debe ser igual o posterior a la inicial");
    opcion("aplica", ["general", "evento", "servicio"]);
    const uso = opcion("uso", ["unico", "multiple"]);
    out.maxUso = 1;
    if (uso === "multiple") {
      const max = numero("maxUso", 1, true);
      if (max > 5) throw Error("Los usos máximos deben estar entre 1 y 5");
      out.maxUso = max;
    }
    if (["ilimitado", "ilimitada", "sin limite", "sin límite"].includes(String(body.cantidad).trim().toLowerCase())) out.cantidad = "ilimitado";
    else numero("cantidad", 1, true);
    return out;
  }
  texto("titulo", true); texto("descripcion", tipo !== "evento" && tipo !== "muro");
  if (tipo === "muro") { ubicacion(); return out; }
  if (tipo === "evento") {
    const inicio = fecha("fecha"), fin = fecha("fechaFin", false);
    if (fin && fin < inicio) throw Error("La fecha final debe ser igual o posterior a la inicial");
    const hora = texto("hora", true);
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(hora)) throw Error("Revisa la hora del evento");
    ubicacion(); etiquetas(true);
    opcion("tipoEvento", ["publico", "privado"]);
    const costo = opcion("tieneCosto", ["si", "no"], "no");
    out.valor = "";
    if (costo === "si") numero("valor", Number.MIN_VALUE);
    const reserva = opcion("reserva", ["si", "no"], "no");
    out.cupos = "";
    if (reserva === "si") numero("cupos", 1, true);
    return out;
  }
  if (tipo === "servicio") {
    out.duracionSemanas = require("./fechas-estados").duracionServicio(body.duracionSemanas);
    etiquetas(false); enlace();
    const dias = body.dias == null ? [] : body.dias;
    if (!Array.isArray(dias) || dias.some(x => !["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"].includes(x))) throw Error("Revisa los días del servicio");
    out.dias = [...new Set(dias)];
    if (body.costo === "gratis") out.costo = "gratis";
    else numero("costo", Number.MIN_VALUE);
    if (body.cupos === "abierto") out.cupos = "abierto";
    else numero("cupos", 1, true);
    return out;
  }
  if (tipo === "noticia") {
    etiquetas(true); enlace();
    opcion("tipo", ["Cultural", "Social", "Educativa", "Informativa", "Convocatoria", "Recreativa"]);
    return out;
  }
  throw Error("Tipo de publicación no válido");
}
function validarPublicacion(tipo) {
  return (req, res, next) => {
    try { req.body = normalizar(tipo, req.body); next(); }
    catch (error) { return res.status(400).json({ error: error.message }); }
  };
}
module.exports = { datosRegistro, informacionEntidad, normalizar, validarPublicacion };
