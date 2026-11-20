"use strict";
const fechasEstados = require("./fechas-estados");
function invalido(mensaje) { return Object.assign(new Error(mensaje), { estado: 400 }); }
function parametros(query) {
  function entero(valor, respaldo, maximo) {
    if (valor === undefined) return respaldo;
    if (typeof valor !== "string" || !/^[1-9]\d*$/.test(valor) || Number(valor) > maximo) throw invalido("Indica una página y un tamaño de página válidos.");
    return Number(valor);
  }
  const pagina = entero(query.pagina, 1, 1000000), tamano = entero(query.tamano, 50, 100);
  return { pagina, tamano, salto: (pagina - 1) * tamano };
}
function meta(total, pagina, tamano) { return { total, pagina, tamano, totalPaginas: Math.max(1, Math.ceil(total / tamano)) }; }
function filtroModeracion(query, modelos) {
  const tipo = query.tipo || "todos", estado = query.estado || "todos";
  if (typeof tipo !== "string" || (tipo !== "todos" && !Object.hasOwn(modelos, tipo))) throw invalido("Tipo no válido");
  if (!["todos", "retirado", "visible"].includes(estado)) throw invalido("Estado no válido");
  if (query.buscar != null && typeof query.buscar !== "string") throw invalido("Búsqueda no válida");
  const buscar = String(query.buscar || "").trim().slice(0, 80).replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
  const filtro = estado === "retirado" ? { moderacionRetirado: true } : estado === "visible" ? { moderacionRetirado: { $ne: true } } : {};
  if (buscar) filtro.$or = ["titulo", "nombre", "texto", "descripcion", "codigo"].map(campo => ({ [campo]: { $regex: buscar, $options: "i" } }));
  return { tipos: tipo === "todos" ? Object.keys(modelos) : [tipo], filtro };
}
async function moderacion({ modelos, query, Registro }) {
  const { pagina, tamano, salto } = parametros(query), { tipos, filtro } = filtroModeracion(query, modelos);
  const campos = { codigo: 1, usuario_id: 1, evento_id: 1, fecha_creacion: 1, moderacionRetirado: 1, destacado: 1, impulsoInicio: 1, impulsoFin: 1, fechaFinServicio: 1 };
  for (const campo of ["titulo", "nombre", "texto", "descripcion"]) campos[campo] = { $substrCP: [{ $ifNull: ["$" + campo, ""] }, 0, 240] };
  const porTipo = tipo => [{ $match: filtro }, { $project: { ...campos, tipoConsulta: { $literal: tipo } } }];
  const pipeline = porTipo(tipos[0]);
  for (const tipo of tipos.slice(1)) pipeline.push({ $unionWith: { coll: modelos[tipo].collection.name, pipeline: porTipo(tipo) } });
  pipeline.push({ $facet: {
    conteo: [{ $count: "total" }],
    filas: [{ $sort: { fecha_creacion: -1, _id: -1, tipoConsulta: 1 } }, { $skip: salto }, { $limit: tamano }]
  } });
  const [resultado = {}] = await modelos[tipos[0]].aggregate(pipeline);
  const ahora = new Date();
  const resultados = (resultado.filas || []).map(d => ({
    id: String(d._id), codigo: d.codigo || "", tipo: d.tipoConsulta, titulo: String(d.titulo || d.nombre || d.texto || d.descripcion || "(sin texto)").slice(0, 240),
    propietarioId: String(d.usuario_id || ""), eventoId: d.evento_id ? String(d.evento_id) : "", fecha: d.fecha_creacion || null,
    retirado: Boolean(d.moderacionRetirado), impulsoActivo: ["evento", "servicio", "noticia", "cupon"].includes(d.tipoConsulta) && Boolean(d.destacado && d.impulsoFin && new Date(d.impulsoFin) > ahora && (d.tipoConsulta !== "servicio" || fechasEstados.estadoServicio(d, ahora) === "Activo")), impulsoFin: d.impulsoFin || null
  }));
  const historial = await Registro.find({}).sort({ fecha: -1 }).limit(200).lean();
  return { ...meta(resultado.conteo?.[0]?.total || 0, pagina, tamano), resultados,
    historial: historial.map(x => ({ tipoContenido: x.tipoContenido, contenidoId: x.contenidoId, propietarioId: x.propietarioId, accion: x.accion, motivo: x.motivo, detalle: x.detalle, administradorId: x.administradorId, resultado: x.resultado, fecha: x.fecha })) };
}
async function identidad({ Verificacion, Usuario, query }) {
  const { pagina, tamano, salto } = parametros(query);
  const pipeline = [
    { $match: { estado: "pendiente", expiraEn: { $gt: new Date() } } },
    // Reducir a metadatos antes de unir cuentas: nunca devolver buffers de documentos.
    { $project: { revision: 1, enviadaEn: 1 } },
    { $lookup: { from: Usuario.collection.name, localField: "_id", foreignField: "_id", pipeline: [
      { $match: { requiereVerificacionIdentidad: true } },
      { $project: { nombre: 1, apellido: 1, cedula: 1, entidad: 1, tipo: 1 } }
    ], as: "cuenta" } },
    { $unwind: "$cuenta" },
    { $facet: {
      conteo: [{ $count: "total" }],
      solicitudes: [{ $sort: { enviadaEn: 1, _id: 1 } }, { $skip: salto }, { $limit: tamano },
        { $project: { revision: 1, enviadaEn: 1, nombre: "$cuenta.nombre", apellido: "$cuenta.apellido", cedula: "$cuenta.cedula", entidad: "$cuenta.entidad", tipo: "$cuenta.tipo" } }]
    } }
  ];
  const [resultado = {}] = await Verificacion.aggregate(pipeline);
  return { ...meta(resultado.conteo?.[0]?.total || 0, pagina, tamano), solicitudes: resultado.solicitudes || [] };
}
module.exports = { parametros, meta, filtroModeracion, moderacion, identidad };
