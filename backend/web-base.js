"use strict";
const crypto = require('node:crypto');
const error = (status, message) => Object.assign(new Error(message), { status });
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function texto(value, max = 2000) { if (typeof value !== 'string' || value.length > max) throw error(400, 'Texto no válido o demasiado largo'); return value.trim(); }
function url(value, hosts) {
  if (!value) return '';
  let u; try { u = new URL(texto(value, 2048)); } catch { throw error(400, 'URL no válida'); }
  if (u.protocol !== 'https:' || u.username || u.password || (hosts && !hosts.includes(u.hostname))) throw error(400, 'Usa una URL HTTPS del servicio autorizado');
  return u.href;
}
const idValido = v => /^[a-f0-9]{24}$/.test(String(v));
const id = v => { if (!idValido(v)) throw error(400, 'Identificador no válido'); return String(v); };
function pagina(q) { return { skip: (Math.max(1, Math.min(10000, Number(q.pagina) || 1)) - 1) * 25, limit: 25 }; }
const envolver = fn => async (req, res, next) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); if (e.code === 11000) return res.status(409).json({ error: 'El registro ya existe; actualiza la vista' }); if (e.name === 'ValidationError' || e.name === 'CastError') return res.status(400).json({ error: 'Datos no válidos' }); console.error('Módulo institucional:', e.name || 'Error'); res.status(503).json({ error: 'No se pudo completar la operación. Intenta nuevamente.' }); } };
function limite(max = 60, ventana = 60000) {
  const usos = new Map();
  const limpieza = setInterval(() => { const now = Date.now(); for (const [k,v] of usos) if (v.vence < now) usos.delete(k); }, ventana); limpieza.unref();
  return (req,res,next) => { const k = req.ip; let v = usos.get(k); if (!v || v.vence < Date.now()) { if (usos.size > 10000) return res.status(429).json({error:'Intenta más tarde'}); v = {n:0,vence:Date.now()+ventana}; usos.set(k,v); } if (++v.n > max) return res.status(429).set('Retry-After',String(Math.ceil((v.vence-Date.now())/1000))).json({error:'Demasiadas solicitudes. Intenta más tarde.'}); next(); };
}
function modelos(m) {
  const schema = def => new m.Schema(def, { versionKey:false });
  const model = (name, def, collection) => m.models[name] || m.model(name, schema(def), collection);
  const Mixed = m.Schema.Types.Mixed;
  const Config = model('WebConfig', { _id:String, version:{type:Number,default:0}, borrador:Mixed, publicada:Mixed, programada:Mixed, actualizada:Date, actor:String }, 'web_config');
  const Revision = model('WebRevision', { contenido:Mixed, version:Number, estado:String, fecha:Date, actor:String }, 'web_revisiones');
  const Activo = model('WebActivo', { hash:{type:String,unique:true}, data:Buffer, variantes:Mixed, mime:String, bytes:Number, ancho:Number, alto:Number, alt:String, derechos:String, fecha:Date, actor:String }, 'web_activos');
  const Documento = model('WebDocumento', { titulo:String, tipo:String, version:String, descripcion:String, vigencia:Date, estado:{type:String,default:'borrador'}, data:Buffer, hash:String, bytes:Number, revisado:Boolean, actor:String, fecha:Date, retirado:Date }, 'web_documentos');
  const Contacto = model('Preinscripcion', { huella:{type:String,unique:true}, perfil:String, datos:Mixed, originales:Mixed, estado:{type:String,default:'Nuevo'}, notas:{type:String,default:''}, siguiente:Date, version:{type:Number,default:0}, fecha:Date, importacion:String, suprimida:Date }, 'preinscripciones');
  const Importacion = model('ImportacionForms', { huella:{type:String,unique:true}, perfil:String, actor:String, fecha:Date, confirmada:Date, vence:{type:Date,expires:0}, filas:Mixed, errores:Mixed, resultado:Mixed, mapeo:Mixed }, 'importaciones_forms');
  const Historial = model('PreinscripcionHistorial', { contacto:String, accion:String, actor:String, fecha:Date, detalle:Mixed }, 'preinscripciones_historial');
  const Beta = model('BetaConfig', { _id:String, version:Number, canales:Mixed, actor:String, fecha:Date }, 'beta_config');
  const Invitacion = model('BetaInvitacion', { hash:{type:String,unique:true}, contacto:String, canal:String, contactoHash:String, vence:Date, usada:Date, revocada:Date, reservada:Date, reserva:String, usuario:String, entrega:String, fecha:Date, actor:String }, 'beta_invitaciones');
  const Metrica = model('WebMetrica', { dia:String, evento:String, referencia:String, dispositivo:String, origen:String, total:{type:Number,default:0} }, 'web_estadisticas_diarias');
  Metrica.schema.index({dia:1,evento:1,referencia:1,dispositivo:1,origen:1},{unique:true});
  Metrica.schema.index({dia:1}); Contacto.schema.index({perfil:1,estado:1,fecha:-1}); Historial.schema.index({contacto:1,fecha:-1});
  const Auditoria = model('WebAuditoria', {actor:String,accion:String,referencia:String,fecha:Date}, 'web_auditoria');
  return {Config,Revision,Activo,Documento,Contacto,Importacion,Historial,Beta,Invitacion,Metrica,Auditoria};
}
module.exports={error,hash,texto,url,id,idValido,pagina,envolver,limite,modelos};
