// El panel servido en /panel usa el mismo servidor que la API.
const API_PANEL = (() => {
  if (location.protocol === "file:") return "http://localhost:3000";
  if (location.protocol === "https:" || location.pathname.startsWith("/panel/")) return location.origin;
  return "http://" + location.hostname + ":3000";
})();

// Modo formulario: reutiliza las validaciones y el guardado de cada sección.
(() => {
 const tipo=new URLSearchParams(location.search).get("emergente");
 if(window.parent===window||!["evento","servicio","noticia","cupon"].includes(tipo))return;
 let cambiado=false,publicado=false;
 const enviar=(tipo,extras={})=>parent.postMessage({tipo,...extras},location.origin);
 function ocupado(){return document.querySelector('[data-guardando="true"],#gp-fotos-pendientes button:disabled')||Array.from(document.querySelectorAll("button:disabled")).some(b=>/Guardando|Publicando/i.test(b.textContent));}
 window.GPFormulario={
   puedeCerrar(){
     if(ocupado())return false;
     const fotos=document.getElementById("gp-fotos-pendientes");
     if(fotos&&!fotos.hidden)return confirm("La publicación ya está guardada, pero quedan fotos pendientes. Si cierras, tendrás que seleccionarlas otra vez. ¿Quieres cerrar?");
     return publicado||!cambiado||confirm("Tienes información sin guardar. ¿Quieres cerrar el formulario?");},
   publicado(incompleto=false){publicado=true;cambiado=false;document.body.classList.toggle("gp-fotos-pendientes",incompleto);enviar("gp-formulario-publicado",{incompleto});}
 };
 document.addEventListener("input",()=>{cambiado=true;});
 document.addEventListener("change",()=>{cambiado=true;});
 document.addEventListener("click",e=>{if(e.target.closest('.tag,.card-cat,[aria-pressed]'))cambiado=true;});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!document.querySelector("dialog[open]")){e.preventDefault();enviar("gp-formulario-cerrar");}});
 addEventListener("DOMContentLoaded",()=>{
   document.body.classList.add("gp-formulario-emergente");
   const estilo=document.createElement("style");estilo.textContent=`
     .gp-formulario-emergente .event-form-heading,.gp-formulario-emergente .coupon-form-heading,.gp-formulario-emergente #tituloServicio,.gp-formulario-emergente #tituloNoticia{display:none!important}
     .gp-formulario-emergente #modalServicio>.modal-content,.gp-formulario-emergente #modalNoticia>.modal-content{width:100%!important;max-width:none!important;max-height:none!important;overflow:visible!important;margin:0!important;padding:20px!important;box-sizing:border-box}
     .gp-formulario-emergente.gp-fotos-pendientes .coupon-dashboard{display:none!important}
     @media(max-width:600px){body.gp-formulario-emergente{padding:10px!important}.gp-formulario-emergente .event-editor{grid-template-columns:minmax(0,1fr)!important;grid-template-areas:"form" "map" "preview"!important}.gp-formulario-emergente #modalServicio>.modal-content,.gp-formulario-emergente #modalNoticia>.modal-content{padding:14px!important}}
     .gp-formulario-emergente input:not([type="checkbox"]):not([type="radio"]),.gp-formulario-emergente select,.gp-formulario-emergente textarea{background:#f6f2fa!important;color:#242229!important;border:1px solid #b7a5c6!important}
     .gp-formulario-emergente input:focus-visible,.gp-formulario-emergente select:focus-visible,.gp-formulario-emergente textarea:focus-visible{outline:2px solid #5b3a78;outline-offset:2px}
     .gp-formulario-emergente #modalServicio[open],.gp-formulario-emergente #modalNoticia[open]{display:block!important;height:auto!important;inset:auto!important}
     html{background:#f7f6f8}body.gp-formulario-emergente{padding:16px!important;margin:0!important;min-height:0!important}
     .gp-formulario-emergente .corner-back-wrap,.gp-formulario-emergente #btnVolverEventos,.gp-formulario-emergente .coupon-history{display:none!important}
     .gp-formulario-emergente .event-editor,.gp-formulario-emergente .coupon-dashboard{margin:0!important;width:100%!important;max-width:none!important}
     .gp-formulario-emergente .coupon-create-row{grid-template-columns:minmax(0,1fr)!important}.gp-formulario-emergente .coupon-preview-panel{display:none!important}
     .gp-formulario-emergente #eventos-publicados>:not(#estadoListaEvento){display:none!important}
     body.gp-formulario-emergente.mural-page> :not(dialog):not(script):not(style):not(.gp-feedback){display:none!important}
     .gp-formulario-emergente #modalServicio,.gp-formulario-emergente #modalNoticia{position:static!important;width:100%!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;box-shadow:none!important;padding:0!important;overflow:visible!important;background:transparent!important}
     .gp-formulario-emergente #modalServicio::backdrop,.gp-formulario-emergente #modalNoticia::backdrop{background:#f7f6f8}
   `;document.head.append(estilo);
   if(tipo==="servicio"||tipo==="noticia"){
     document.querySelector(tipo==="servicio"?"#sTitulo":"#nTitulo")?.focus({preventScroll:true});
     requestAnimationFrame(()=>window.scrollTo(0,0));
     const d=document.getElementById(tipo==="servicio"?"modalServicio":"modalNoticia");
     d.addEventListener("cancel",e=>{e.preventDefault();enviar("gp-formulario-cerrar");});
     d.addEventListener("close",()=>{if(!publicado)enviar("gp-formulario-cerrar");});
   }
 });
})();

// El mismo editor de eventos puede abrirse sobre cualquier sección del panel.
window.GPVentanas = window.GPVentanas || {};
window.GPVentanas.crearEvento = function ({ duplicar = "", alCerrar = () => {} } = {}) {
  let dialogo=document.getElementById("gpEditorEventoDialogo");
  if(dialogo?.open)return;
  if(!dialogo){
    dialogo=document.createElement("dialog");dialogo.id="gpEditorEventoDialogo";dialogo.className="gp-editor-evento";dialogo.setAttribute("aria-labelledby","gpEditorEventoTitulo");
    const barra=document.createElement("header"),titulo=document.createElement("h2"),cerrar=document.createElement("button"),aviso=document.createElement("p"),marco=document.createElement("iframe");
    barra.className="gp-editor-barra";titulo.id="gpEditorEventoTitulo";titulo.textContent="Crear evento";cerrar.type="button";cerrar.textContent="✕";cerrar.setAttribute("aria-label","Cerrar formulario");aviso.hidden=true;aviso.setAttribute("role","status");marco.title="Crear evento";barra.append(titulo,cerrar);dialogo.append(barra,aviso,marco);document.body.append(dialogo);
  }
  const marco=dialogo.querySelector("iframe"),aviso=dialogo.querySelector("p"),boton=dialogo.querySelector("button"),origen=document.activeElement;
  function cerrar(){if(!dialogo.open)return;if(marco.contentWindow?.GPFormulario&&!marco.contentWindow.GPFormulario.puedeCerrar())return;dialogo.close();}
  function recibir(e){if(e.origin!==location.origin||e.source!==marco.contentWindow)return;
    if(e.data?.tipo==="gp-formulario-cerrar")cerrar();
    if(e.data?.tipo==="gp-formulario-publicado"){
      if(e.data.incompleto){aviso.hidden=false;aviso.textContent="El evento se guardó. Completa las fotos pendientes en el aviso de abajo.";}
      else setTimeout(cerrar,0);
    }
  }
  const cancelar=e=>{e.preventDefault();cerrar();};
  dialogo.addEventListener("cancel",cancelar);boton.onclick=cerrar;window.addEventListener("message",recibir);
  dialogo.addEventListener("close",()=>{window.removeEventListener("message",recibir);dialogo.removeEventListener("cancel",cancelar);marco.removeAttribute("src");alCerrar();origen?.focus();},{once:true});
  const q=new URLSearchParams({emergente:"evento"});if(duplicar)q.set("duplicar",duplicar);aviso.hidden=true;dialogo.querySelector("h2").textContent=duplicar?"Duplicar evento":"Crear evento";
  marco.src="crear-evento.html?"+q+"#crear-evento";dialogo.showModal();boton.focus();
};
