"use strict";
let eventoEnDetalle = null, cargaComentariosGestion = null, versionComentariosGestion = 0, escriturasComentarios = 0;
function protegerComentarios(ocupado){escriturasComentarios=Math.max(0,escriturasComentarios+(ocupado?1:-1));const d=document.getElementById("comentariosEventoGestion");if(escriturasComentarios)d.dataset.guardando="true";else delete d.dataset.guardando;}
function nodoGestion(tag, texto, clase) { const n=document.createElement(tag);if(texto!=null)n.textContent=texto;if(clase)n.className=clase;return n; }
function botonGestion(texto,accion,clase="btn-secondary") {const n=nodoGestion("button",texto,clase);n.type="button";n.addEventListener("click",()=>accion(n));return n;}
function fechaGestion(fecha) {if(!fecha)return "Por confirmar";const f=new Date(fecha);return Number.isFinite(f.getTime())?f.toLocaleString("es-CO",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Bogota"}):"Por confirmar";}
function actualizarResumenEventos() {
 if(!Array.isArray(eventosPropios))return;
 const visibles=eventosPropios.filter(e=>!e.moderacionRetirado);
 for(const [id,valor] of [["cantidadEventos",eventosPropios.length],["eventosEnCurso",visibles.filter(e=>estadoEvento(e)==="Activo").length],["eventosProximos",visibles.filter(e=>estadoEvento(e)==="Próximo").length],["eventosFinalizados",eventosPropios.filter(e=>estadoEvento(e)==="Finalizado").length]])document.getElementById(id).textContent=valor;
}
function verAyudaEvento(){GPDialogos.abrir("ayudaEvento");}
function activarFotosEvento(galeria) {
 if(!galeria)return;
 for(const img of Array.from(galeria.querySelectorAll("img"))){
  const b=botonGestion("",()=>{const completa=document.getElementById("fotoEventoCompleta");completa.src=img.src;completa.alt=img.alt;GPDialogos.abrir("visorFotoEvento");},"evento-foto");
  b.setAttribute("aria-label","Ver foto completa: "+img.alt);img.replaceWith(b);b.append(img);
 }
}
function datosGestion(host,campos) {
 const dl=nodoGestion("dl",null,"evento-datos");
 for(const [titulo,valor]of campos){const fila=nodoGestion("div");fila.append(nodoGestion("dt",titulo),nodoGestion("dd",valor===0?"0":String(valor||"No registrado")));dl.append(fila);}host.append(dl);
}
function seccionGestion(titulo){const s=nodoGestion("section",null,"evento-bloque");s.append(nodoGestion("h3",titulo));return s;}
function controlImpulsoEvento(evento){
 const b=botonGestion(evento.impulsoActivo?"Impulso activo":"Impulsar",boton=>impulsarEventoPublicado(evento,boton));
 b.disabled=Boolean(evento.impulsoActivo||evento.moderacionRetirado||!["Activo","Próximo"].includes(estadoEvento(evento)));
 if(b.disabled)b.title=evento.impulsoActivo?"Este evento ya tiene un impulso activo.":"El evento debe estar visible y vigente para impulsarlo.";
 return b;
}
async function impulsarEventoPublicado(evento,boton) {
 if(boton.disabled||!confirm("Se usará un impulso disponible de tu plan para destacar este evento. ¿Quieres continuar?"))return;
 return GPOperaciones.ejecutar("impulsarEvento:"+evento._id,boton,async()=>{
  try{
   const r=await GPOperaciones.crear(API+"/impulsar/evento/"+encodeURIComponent(evento._id),{method:"POST",headers:{Authorization:"Bearer "+TOKEN}});
   const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"No pudimos activar el impulso.");
   await cargarEventos();const actualizado=eventosPropios?.find(e=>String(e._id)===String(evento._id));
   if(document.getElementById("detalleEvento").open&&actualizado)verDetalleEvento(actualizado);
   const mensaje="Impulso activado"+(d.impulsoFin?" hasta "+fechaGestion(d.impulsoFin):"")+".";
   mostrarEstadoLista(mensaje,"success");document.getElementById("mensajeGestionEvento").textContent=mensaje;
  }catch(error){mostrarEstadoLista(error.message,"error");document.getElementById("mensajeGestionEvento").textContent=error.message;}
 });
}
function verDetalleEvento(ev) {
 eventoEnDetalle=ev;const host=document.getElementById("contenidoDetalleEvento");host.replaceChildren();document.getElementById("mensajeGestionEvento").textContent="";
 const principal=nodoGestion("section",null,"evento-bloque evento-principal");const titulo=nodoGestion("h2",ev.titulo||"Evento");titulo.id="detalleEventoTitulo";principal.append(titulo);
 const galeria=ev.moderacionRetirado?null:GPFotosPublicacion.galeria(ev.fotos,API);if(galeria){activarFotosEvento(galeria);principal.append(galeria);}
 datosGestion(principal,[["Código",ev.codigo],["Fecha de inicio",ev.fecha?fechaEvento(ev.fecha)?.toLocaleDateString("es-CO",{timeZone:"America/Bogota",dateStyle:"medium"}):"Por confirmar"],["Hora",ev.hora],["Estado",GPFechasEstados.etiquetaEvento(ev)]]);
 const descripcion=seccionGestion("Descripción");descripcion.append(nodoGestion("p",ev.descripcion||"Este evento no tiene descripción."));
 const informacion=seccionGestion("Información del evento");datosGestion(informacion,[["Ubicación",ev.direccion],["Fecha final",ev.fechaFin?fechaEvento(ev.fechaFin)?.toLocaleDateString("es-CO",{timeZone:"America/Bogota",dateStyle:"medium"}):"Mismo día"],["Tipo",ev.tipoEvento==="privado"?"Privado":"Público"],["Categorías",(ev.etiquetas||[]).join(", ")],["Costo",ev.tieneCosto==="si"?"$ "+ev.valor:"Gratis"],["Reserva",ev.reserva==="si"?"Sí · "+(ev.cupos||"Sin cupos definidos"):"No requiere"],["Intereses registrados",Math.max(0,Number(ev.interesados)||0)],["Visibilidad",GPEstados.visibilidad(ev)]]);
 const acciones=nodoGestion("div",null,"evento-acciones");const comentarios=botonGestion("Comentarios",()=>abrirComentariosEvento(ev));comentarios.disabled=Boolean(ev.moderacionRetirado);
 acciones.append(controlImpulsoEvento(ev),comentarios,botonGestion("¿Necesitas ayuda?",verAyudaEvento));
 host.append(principal,descripcion,informacion,acciones);
 const fotosExtra=nodoGestion("details",null,"evento-agregar-fotos");fotosExtra.append(nodoGestion("summary","Agregar o completar fotos"));informacion.append(fotosExtra);GPFotosPublicacion.agregarControl(fotosExtra,API,TOKEN,"evento",ev);GPDialogos.abrir("detalleEvento");
}
function cerrarDetalleEvento(){GPDialogos.cerrar("detalleEvento");}
function mostrarRespuestaGestion(host,respuesta){
 host.replaceChildren();host.hidden=!respuesta;if(!respuesta)return;
 host.append(nodoGestion("strong","Respuesta del organizador"),nodoGestion("p",respuesta.texto),nodoGestion("small",fechaGestion(respuesta.fecha)));
}
function comentarioGestion(comentario,ev){
 const tarjeta=nodoGestion("article",null,"evento-bloque comentario-gestion");tarjeta.append(nodoGestion("h3",comentario.nombre_usuario||"Asistente"),nodoGestion("small",fechaGestion(comentario.fecha_creacion)),nodoGestion("p",comentario.texto));
 const fotos=nodoGestion("div",null,"publication-photo-display");for(const ruta of comentario.fotos||[]){if(typeof ruta!=="string"||!ruta.startsWith("/eventos/"))continue;const img=nodoGestion("img");img.src=API+ruta;img.alt="Foto del comentario";img.loading="lazy";fotos.append(img);}if(fotos.childElementCount){activarFotosEvento(fotos);tarjeta.append(fotos);}
 const respuesta=nodoGestion("div",null,"comentario-respuesta");mostrarRespuestaGestion(respuesta,comentario.respuestaEntidad);tarjeta.append(respuesta);
 const editar=nodoGestion("details",null,"comentario-editor");const titulo=nodoGestion("summary",comentario.respuestaEntidad?"Editar respuesta":"Responder");editar.append(titulo);
 const form=nodoGestion("form");const label=nodoGestion("label","Tu respuesta como organizador");const input=nodoGestion("textarea");input.maxLength=1500;input.required=true;input.value=comentario.respuestaEntidad?.texto||"";input.setAttribute("aria-label","Respuesta a "+(comentario.nombre_usuario||"asistente"));label.append(input);
 const enviar=botonGestion("Guardar respuesta",()=>{});enviar.type="submit";const cancelar=botonGestion("Cancelar",()=>{input.value=comentario.respuestaEntidad?.texto||"";editar.open=false;titulo.focus();});const aviso=nodoGestion("p",null,"evento-mensaje");aviso.setAttribute("role","status");const controles=nodoGestion("div",null,"evento-acciones");controles.append(enviar,cancelar);form.append(label,nodoGestion("small","Hasta 1500 caracteres."),aviso,controles);editar.append(form);
 form.addEventListener("submit",async e=>{e.preventDefault();if(enviar.disabled)return;if(!input.value.trim()){aviso.textContent="Escribe una respuesta.";input.focus();return;}enviar.disabled=cancelar.disabled=true;input.readOnly=true;protegerComentarios(true);aviso.textContent="Guardando…";
  try{const r=await GPConexion.solicitar(API+"/entidad/eventos/"+encodeURIComponent(ev._id)+"/comentarios/"+encodeURIComponent(comentario._id)+"/respuesta",{method:"PUT",headers:{Authorization:"Bearer "+TOKEN,"Content-Type":"application/json"},body:JSON.stringify({texto:input.value.trim()})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"No pudimos guardar la respuesta.");comentario.respuestaEntidad=d.respuestaEntidad;mostrarRespuestaGestion(respuesta,d.respuestaEntidad);titulo.textContent="Editar respuesta";editar.open=false;aviso.textContent="Respuesta guardada.";titulo.focus();}
  catch(error){aviso.textContent=error.message;}finally{enviar.disabled=cancelar.disabled=false;input.readOnly=false;protegerComentarios(false);}
 });tarjeta.append(editar);
 const reporteEstado=nodoGestion("p",null,"comentario-reporte-estado");reporteEstado.setAttribute("role","status");
 if(comentario.reporte){reporteEstado.textContent=comentario.reporte.estado==="pendiente"?"Reporte en revisión":"Reporte revisado";tarjeta.append(reporteEstado);return tarjeta;}
 const reportar=nodoGestion("details",null,"comentario-editor");reportar.append(nodoGestion("summary","Reportar comentario"));const formulario=nodoGestion("form");const motivo=nodoGestion("select");motivo.required=true;motivo.setAttribute("aria-label","Motivo del reporte");motivo.append(new Option("Selecciona un motivo",""));for(const m of ["Spam","Contenido ofensivo","Información engañosa","Datos personales","Otro"])motivo.add(new Option(m,m));const detalle=nodoGestion("textarea");detalle.maxLength=500;detalle.setAttribute("aria-label","Detalle del reporte");detalle.placeholder="Cuéntanos qué debemos revisar (opcional, excepto Otro).";motivo.addEventListener("change",()=>{detalle.required=motivo.value==="Otro";});const boton=botonGestion("Enviar a revisión",()=>{});boton.type="submit";formulario.append(motivo,detalle,boton,reporteEstado);reportar.append(formulario);tarjeta.append(reportar);
 formulario.addEventListener("submit",async e=>{e.preventDefault();if(boton.disabled)return;boton.disabled=true;motivo.disabled=true;detalle.readOnly=true;protegerComentarios(true);reporteEstado.textContent="Enviando reporte…";
  try{const r=await GPConexion.solicitar(API+"/entidad/eventos/"+encodeURIComponent(ev._id)+"/comentarios/"+encodeURIComponent(comentario._id)+"/reporte",{method:"POST",headers:{Authorization:"Bearer "+TOKEN,"Content-Type":"application/json"},body:JSON.stringify({motivo:motivo.value,detalle:detalle.value.trim()})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"No pudimos enviar el reporte.");reporteEstado.textContent=d.estado==="pendiente"?"Reporte en revisión":"Reporte revisado";reportar.replaceWith(reporteEstado);reporteEstado.tabIndex=-1;reporteEstado.focus();}
  catch(error){reporteEstado.textContent=error.message;boton.disabled=false;motivo.disabled=false;detalle.readOnly=false;}finally{protegerComentarios(false);}
 });return tarjeta;
}
function abrirComentariosEvento(ev){
 cargaComentariosGestion?.abort();cargaComentariosGestion=new AbortController();const version=++versionComentariosGestion;
 const lista=document.getElementById("listaComentariosGestion"),estado=document.getElementById("estadoComentariosGestion"),mas=document.getElementById("masComentariosGestion");
 document.getElementById("eventoComentariosNombre").textContent=ev.titulo||"Evento";lista.replaceChildren();let cursor=null,ocupado=false,hayMas=true;const vistos=new Set();
 async function cargar(){if(ocupado||!hayMas)return;const esOtraPagina=Boolean(cursor);let primerNuevo=null;ocupado=true;mas.disabled=true;estado.textContent="Cargando comentarios…";
  try{const q=cursor?"?cursor="+encodeURIComponent(cursor):"";const r=await GPConexion.solicitar(API+"/entidad/eventos/"+encodeURIComponent(ev._id)+"/comentarios"+q,{headers:{Authorization:"Bearer "+TOKEN},signal:cargaComentariosGestion.signal});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"No pudimos cargar los comentarios.");if(version!==versionComentariosGestion)return;if(!Array.isArray(d.comentarios))throw Error("No pudimos interpretar la lista.");for(const c of d.comentarios){if(vistos.has(String(c._id)))continue;vistos.add(String(c._id));const tarjeta=comentarioGestion(c,ev);if(!primerNuevo)primerNuevo=tarjeta;lista.append(tarjeta);}mas.textContent="Cargar más";cursor=d.siguienteCursor;hayMas=Boolean(d.hayMas&&cursor);mas.hidden=!hayMas;if(esOtraPagina&&primerNuevo){const titulo=primerNuevo.querySelector("h3");titulo.tabIndex=-1;titulo.focus();}estado.textContent=vistos.size? vistos.size+(vistos.size===1?" comentario cargado":" comentarios cargados")+(hayMas?". Puedes cargar más.":"."):"Aún no hay comentarios para este evento.";}
  catch(error){if(version!==versionComentariosGestion||error.name==="AbortError")return;estado.textContent=error.message;mas.hidden=false;mas.textContent="Reintentar";}
  finally{if(version===versionComentariosGestion){ocupado=false;mas.disabled=false;if(mas.textContent!=="Reintentar")mas.textContent="Cargar más";}}
 }
 mas.textContent="Cargar más";mas.hidden=true;mas.onclick=cargar;GPDialogos.abrir("comentariosEventoGestion");cargar();
}
function cerrarComentariosEvento(){if(escriturasComentarios)return;cargaComentariosGestion?.abort();versionComentariosGestion++;GPDialogos.cerrar("comentariosEventoGestion");}

document.getElementById("comentariosEventoGestion").addEventListener("close",()=>{cargaComentariosGestion?.abort();versionComentariosGestion++;});
document.getElementById("visorFotoEvento").addEventListener("close",()=>{document.getElementById("fotoEventoCompleta").removeAttribute("src");});
