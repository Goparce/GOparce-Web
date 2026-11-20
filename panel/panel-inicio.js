const API = API_PANEL;
const TOKEN = localStorage.getItem("authToken");
const buscar = id => document.getElementById(id);
const dialogo = buscar("modalDetalle");
let rawUser = null;
try { rawUser = JSON.parse(localStorage.getItem("usuario") || "null"); } catch (_) {}
const user = Array.isArray(rawUser) ? rawUser[0] : rawUser;
let fotoUrlPanel = null;
let botonDetalle;
let solicitudComentarios;

function texto(valor, alterno = "") {
  return valor == null || String(valor).trim() === "" ? alterno : String(valor);
}

function crear(tag, clase, contenido) {
  const nodo = document.createElement(tag);
  if (clase) nodo.className = clase;
  if (contenido != null) nodo.textContent = contenido;
  return nodo;
}

function numero(valor) {
  return Math.max(0, Number(valor) || 0);
}

function fechaOrden(valor) {
  const fecha = Date.parse(valor || "");
  return Number.isFinite(fecha) ? fecha : Infinity;
}

function fechaBonita(valor) {
  const dia = String(valor || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return dia && Number.isFinite(Date.parse(dia))
    ? new Date(dia).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "Fecha por confirmar";
}

function mostrarError(contenedor, mensaje, reintentar) {
  contenedor.replaceChildren(crear("p", "empty error-text", mensaje));
  if (reintentar) contenedor.append(boton("Reintentar", reintentar));
}

function boton(titulo, accion) {
  const control = crear("button", "btn btn-outline", titulo);
  control.type = "button";
  control.addEventListener("click", () => accion(control));
  return control;
}

async function obtenerJson(ruta, opciones = {}) {
  const solicitar = (ruta === "/eventos" || ruta.startsWith("/impulsar/")) && opciones.method === "POST" ? GPOperaciones.crear : GPConexion.solicitar;
  const respuesta = await solicitar(API + ruta, {
    ...opciones,
    headers: { Authorization: "Bearer " + TOKEN, ...opciones.headers }
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || "No se pudo cargar la información.");
  return datos;
}

function prepararPerfil() {
  const nombre = [user.nombre, user.apellido].filter(Boolean).join(" ").trim();
  buscar("nombreSaludo").textContent = nombre.split(" ")[0] || "parce";
  buscar("saludoUsuario").textContent = user.tipo === "organizacion" ? "Panel de organización" : "Panel de tu negocio";
  buscar("entidadPerfil").textContent = texto(user.entidad, "Tu espacio de gestión");
  buscar("avatarFallback").textContent = [user.nombre, user.apellido].map(x => texto(x).trim()[0] || "").join("").toUpperCase() || "GP";
  cargarFotoPerfil();
}

async function cargarPlanPanel() {
  const estado=buscar("planPerfil"), reintentar=buscar("reintentarPlan");
  reintentar.hidden=true;reintentar.disabled=true;
  estado.textContent="Consultando plan…";
  try {
    const datos=await obtenerJson("/mi-plan");
    const nombres={gratis:"Gratis",bronce:"Bronce",plata:"Plata",oro:"Oro",full:"Full"};
    const nombre=nombres[String(datos.codigo || "").toLowerCase()];
    if(!nombre)throw new Error("Plan no reconocido");
    estado.textContent="Plan "+nombre;
    buscar("planActualDialogo").textContent="Tu plan actual es "+nombre+".";
  } catch {
    estado.textContent="Plan no disponible";
    buscar("planActualDialogo").textContent="No pudimos consultar tu plan actual. Puedes volver a intentarlo desde tu tarjeta de perfil.";
    reintentar.hidden=false;
  } finally {reintentar.disabled=false;}
}

async function cargarFotoPerfil() {
  try {
    const respuesta = await GPConexion.solicitar(API + "/usuarios/" + encodeURIComponent(user._id) + "/foto", {
      headers: { Authorization: "Bearer " + TOKEN }
    });
    if (!respuesta.ok) return;
    fotoUrlPanel = URL.createObjectURL(await respuesta.blob());
    const foto = buscar("fotoPerfilPanel");
    foto.src = fotoUrlPanel;
    foto.style.display = "block";
    buscar("avatarFallback").style.display = "none";
  } catch (_) { /* Se muestran las iniciales si la foto no está disponible. */ }
}

function tarjeta(titulo, estado, claseEstado = "badge") {
  const nodo = crear("article", "content-card");
  const fila = crear("div", "content-top");
  fila.append(crear("h3", "", titulo));
  if (estado) fila.append(crear("span", claseEstado, estado));
  nodo.append(fila);
  return nodo;
}

function metadatos(nodo, campos) {
  const fila = crear("div", "content-meta");
  for (const campo of campos.filter(Boolean)) fila.append(crear("span", "", campo));
  nodo.append(fila);
}

function actualizarPendientes() {
  buscar("pendientes").hidden = buscar("estadoIdentidadPanel").hidden && buscar("avisoCupon").hidden;
}

async function cargarIdentidadPanel() {
  const bloque = buscar("estadoIdentidadPanel");
  try {
    const datos = await obtenerJson("/identidad");
    bloque.hidden = !["sin_enviar", "pendiente", "rechazada"].includes(datos.estado);
    document.body.dataset.publicacionBloqueada = String(!bloque.hidden);
    if (bloque.hidden) return;
    buscar("tituloIdentidadPanel").textContent = datos.estado === "pendiente"
      ? "Identidad en revisión" : datos.estado === "rechazada" ? "Envía una nueva foto del documento" : "Verifica tu identidad";
    buscar("textoIdentidadPanel").textContent = datos.estado === "pendiente"
      ? "Puedes preparar tu perfil mientras revisamos tu documento." : "Completa la verificación para poder publicar.";
  } catch {
    bloque.hidden = !user.requiereVerificacionIdentidad;
    document.body.dataset.publicacionBloqueada = String(!bloque.hidden);
    buscar("tituloIdentidadPanel").textContent = "Verificación de identidad";
    buscar("textoIdentidadPanel").textContent = "No pudimos consultar tu estado. Inténtalo desde la verificación.";
  } finally {
    actualizarPendientes();
  }
}

function estadoEvento(evento) {
  return evento.estadoActual || "Activo";
}

function mostrarEvento(evento) {
  const estado = estadoEvento(evento);
  const nodo = tarjeta(texto(evento.titulo, "Evento sin título"), estado === "Activo" ? GPFechasEstados.etiquetaEvento(evento) : estado,
    estado === "Próximo" ? "badge badge-warn" : "badge");
  metadatos(nodo, [
    fechaBonita(evento.fecha) + (evento.hora ? " · " + evento.hora : ""),
    texto(evento.direccion),
    numero(evento.interesados) + " intereses"
  ]);
  if (evento.impulsoActivo && evento.impulsoFin) {
    nodo.append(crear("p", "", "Impulsado hasta " + new Date(evento.impulsoFin).toLocaleString("es-CO",
      { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" })));
  }
  const acciones = crear("div", "card-actions");
  const impulsar = boton(evento.impulsoActivo ? "Impulso activo" : "Impulsar",
    control => ejecutarEvento(control, "/impulsar/" + encodeURIComponent(evento._id), {}, "Evento impulsado."));
  impulsar.disabled = Boolean(evento.impulsoActivo);
  if (!evento.impulsoActivo) impulsar.dataset.requierePublicacion = "";
  const duplicar = boton("Duplicar", control => duplicarEvento(evento, control));
  duplicar.dataset.requierePublicacion = "";
  acciones.append(boton("Ver detalle", control => verDetalle(evento, control)), impulsar, duplicar);
  nodo.append(acciones);
  return nodo;
}

async function cargarEventos() {
  const contenedor = buscar("contenedorEventos");
  try {
    const eventos = await obtenerJson("/mis/eventos");
    const proximos = eventos.filter(e => !e.moderacionRetirado && estadoEvento(e) === "Próximo");
    const activos = eventos.filter(e => !e.moderacionRetirado && estadoEvento(e) === "Activo");
    const ordenar = (a, b) => fechaOrden(a.fecha) - fechaOrden(b.fecha) || texto(a.hora).localeCompare(texto(b.hora));
    const visibles = [...proximos.sort(ordenar), ...activos.sort(ordenar)].slice(0, 3);
    buscar("totalEventos").textContent = proximos.length;
    buscar("interesadosEventos").textContent = eventos.reduce((total, e) => total + numero(e.interesados), 0);
    contenedor.replaceChildren(...visibles.map(mostrarEvento));
    if (!visibles.length) contenedor.append(crear("p", "empty", "Aún no tienes eventos próximos ni vigentes."));
    renderizarGrafico(eventos);
  } catch {
    buscar("totalEventos").textContent="—";
    buscar("interesadosEventos").textContent="—";
    mostrarError(contenedor, "No pudimos cargar tus eventos.", cargarEventos);
    mostrarError(buscar("graficoInteresados"), "No pudimos calcular los intereses.");
  }
}

function renderizarGrafico(eventos) {
  const grafico = buscar("graficoInteresados");
  const destacados = [...eventos].filter(e => numero(e.interesados) > 0)
    .sort((a, b) => numero(b.interesados) - numero(a.interesados)).slice(0, 5);
  grafico.replaceChildren();
  if (!destacados.length) {
    grafico.append(crear("p", "empty", "Aún no hay intereses registrados."));
    return;
  }
  for (const evento of destacados) {
    const fila = crear("div", "interest-row");
    const pista = crear("div", "interest-track");
    pista.setAttribute("aria-hidden", "true");
    const barra = crear("div", "interest-fill");
    barra.style.width = (numero(evento.interesados) / numero(destacados[0].interesados) * 100) + "%";
    pista.append(barra);
    fila.append(crear("span", "", texto(evento.titulo, "Evento")), pista, crear("strong", "", numero(evento.interesados)));
    grafico.append(fila);
  }
}

async function cargarMural() {
  const contenedor = buscar("contenedorMural");
  const estado = buscar("estadoMural");
  try {
    const mural = await obtenerJson("/mis/muro");
    estado.textContent = !mural ? "Pendiente" : mural.moderacionRetirado ? "Retirado" : "Publicado";
    estado.className = !mural ? "badge badge-warn" : mural.moderacionRetirado ? "badge badge-muted" : "badge";
    if (!mural) {
      contenedor.replaceChildren(crear("p", "empty", "Agrega una ubicación y presenta tu negocio u organización."));
      return;
    }
    const nodo = tarjeta(texto(mural.titulo, "Mi mural"));
    nodo.append(crear("p", "", texto(mural.descripcion, "Sin descripción.")));
    if (mural.direccion) metadatos(nodo, [mural.direccion]);
    contenedor.replaceChildren(nodo);
  } catch {
    estado.textContent = "Sin datos";
    estado.className = "badge badge-muted";
    mostrarError(contenedor, "No pudimos cargar tu mural.", cargarMural);
  }
}

async function cargarPublicacionesMural() {
  const host = buscar("publicacionesMural");
  const resultados = await Promise.allSettled([obtenerJson("/mis/servicios"), obtenerJson("/mis/noticias")]);
  host.replaceChildren();
  for (const [posicion, etiqueta] of ["Servicio", "Noticia"].entries()) {
    const resultado = resultados[posicion];
    if (resultado.status === "rejected") {
      host.append(crear("p", "error-text", "No pudimos cargar " + (posicion === 0 ? "los servicios." : "las noticias.")));
      continue;
    }
    const items = resultado.value.filter(item => !item.moderacionRetirado && (posicion !== 0 || GPFechasEstados.estadoServicio(item) === "Activo"));
    const item = items[0];
    if (!item) {
      host.append(crear("p", "empty", posicion === 0 ? "No tienes servicios activos." : "Aún no tienes noticias publicadas."));
      continue;
    }
    const enlace = crear("a", "publicacion-reciente");
    enlace.href = "mural.html?tipo=" + (posicion === 0 ? "servicio" : "noticia")
      + "&publicacion=" + encodeURIComponent(item._id);
    enlace.setAttribute("aria-label", "Ver " + etiqueta.toLowerCase() + ": " + texto(item.titulo, etiqueta));
    const nodo = tarjeta(texto(item.titulo, etiqueta), etiqueta);
    metadatos(nodo, [fechaBonita(item.fecha_publicacion || item.fecha_creacion), "Ver detalle"]);
    enlace.append(nodo);
    host.append(enlace);
  }
  if (resultados.some(r => r.status === "rejected")) host.append(boton("Reintentar", cargarPublicacionesMural));
}

function textoBeneficio(cupon) {
  if (cupon.tipoPromo === "porcentaje") return texto(cupon.valorPromo, "0") + "% de descuento";
  if (cupon.tipoPromo === "valor") return "$" + texto(cupon.valorPromo, "0") + " de descuento";
  if (cupon.tipoPromo === "2x1") return "Promoción 2x1";
  return [texto(cupon.tipoPromo), texto(cupon.valorPromo)].filter(Boolean).join(" · ") || "Promoción";
}

function finCupon(cupon) {
  const dia = String(cupon.fechaFin || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return dia ? Date.parse(dia + "T23:59:59-05:00") : NaN;
}

function vencePronto(cupon) {
  const restante = finCupon(cupon) - Date.now();
  return restante >= 0 && restante <= 7 * 24 * 60 * 60 * 1000;
}

function tarjetaCupon(cupon) {
  const agotado = cupon.estadoActual === "Agotado";
  const pronto = !agotado && vencePronto(cupon);
  const nodo = tarjeta(texto(cupon.nombre, "Cupón"), agotado ? "Agotado" : pronto ? "Por vencer" : "Vigente",
    agotado ? "badge badge-muted" : pronto ? "badge badge-warn" : "badge");
  nodo.append(crear("p", "", textoBeneficio(cupon)));
  const ilimitado = /^(ilimitad[oa]|sin l[ií]mite)$/i.test(texto(cupon.cantidad).trim());
  const cantidad = Number(cupon.cantidad);
  const disponible = ilimitado ? "Disponibilidad ilimitada" : Number.isFinite(cantidad)
    ? Math.max(0, cantidad - numero(cupon.adquiridos)) + " disponibles" : "";
  metadatos(nodo, ["Válido hasta " + fechaBonita(cupon.fechaFin), disponible]);
  return nodo;
}

async function cargarCupones() {
  const host = buscar("contenedorCupones");
  const aviso = buscar("avisoCupon");
  try {
    const propios = await obtenerJson("/mis/cupones?incluirCanjes=1");
    const visibles = propios.filter(c => !c.moderacionRetirado);
    const vigentes = visibles.filter(c => c.estadoActual === "Activo")
      .sort((a, b) => fechaOrden(a.fechaFin) - fechaOrden(b.fechaFin));
    const agotados = visibles.filter(c => c.estadoActual === "Agotado" && (!Number.isFinite(finCupon(c)) || finCupon(c) >= Date.now()));
    const porVencer = vigentes.filter(vencePronto);
    buscar("totalCupones").textContent = vigentes.length;
    const totalCanjes = propios.every(c => Number.isFinite(c.canjesRegistrados))
      ? propios.reduce((total, c) => total + numero(c.canjesRegistrados), 0) : null;
    buscar("resumenCupones").textContent = [
      agotados.length + (agotados.length === 1 ? " agotado" : " agotados"),
      totalCanjes == null ? "" : totalCanjes + (totalCanjes === 1 ? " canje registrado" : " canjes registrados")
    ].filter(Boolean).join(" · ");
    aviso.hidden = porVencer.length === 0;
    if (porVencer.length) {
      buscar("tituloAvisoCupon").textContent = porVencer.length === 1 ? "Un cupón próximo a vencer" : porVencer.length + " cupones próximos a vencer";
      buscar("textoAvisoCupon").textContent = texto(porVencer[0].nombre, "Cupón") + " vence el " + fechaBonita(porVencer[0].fechaFin) + ".";
    }
    host.replaceChildren(...[...vigentes, ...agotados].slice(0, 3).map(tarjetaCupon));
    if (!host.childElementCount) host.append(crear("p", "empty", "No tienes cupones vigentes ni agotados por mostrar."));
  } catch {
    aviso.hidden = true;
    buscar("totalCupones").textContent="—";
    buscar("resumenCupones").textContent="";
    mostrarError(host, "No pudimos cargar tus cupones.", cargarCupones);
  } finally {
    actualizarPendientes();
  }
}

async function cargarComentariosPanel(eventoId, signal) {
  const host = buscar("detalleComentarios");
  host.replaceChildren(crear("p", "loading", "Cargando comentarios…"));
  try {
    const comentarios = await obtenerJson("/eventos/" + encodeURIComponent(eventoId) + "/comentarios?limite=20", { signal });
    if (signal.aborted) return;
    host.replaceChildren();
    if (!comentarios.length) {
      host.append(crear("p", "empty", "Aún no hay comentarios para este evento."));
      return;
    }
    for (const comentario of comentarios) {
      const nodo = crear("article", "content-card");
      nodo.append(crear("strong", "", texto(comentario.nombre_usuario, "Turista")), crear("p", "", texto(comentario.texto)));
      if (comentario.fecha_creacion) nodo.append(crear("small", "", new Date(comentario.fecha_creacion).toLocaleString("es-CO")));
      for (const ruta of (Array.isArray(comentario.fotos) ? comentario.fotos.slice(0, 4) : [])) {
        if (typeof ruta !== "string" || !ruta.startsWith("/eventos/")) continue;
        const imagen = document.createElement("img");
        imagen.src = API + ruta;
        imagen.alt = "Foto adjunta al comentario";
        imagen.loading = "lazy";
        imagen.width = 160;
        nodo.append(imagen);
      }
      host.append(nodo);
    }
  } catch {
    if (!signal.aborted) mostrarError(host, "No pudimos cargar los comentarios.");
  }
}

function verDetalle(evento, control) {
  botonDetalle = control;
  buscar("detalleTitulo").textContent = texto(evento.titulo, "Evento");
  buscar("detalleDescripcion").textContent = texto(evento.descripcion, "Sin descripción.");
  buscar("detalleFecha").textContent = fechaBonita(evento.fecha) + (evento.hora ? " · " + evento.hora : "");
  buscar("detalleUbicacion").textContent = texto(evento.direccion, "Ubicación no disponible");
  buscar("detalleEstado").textContent = "Estado: " + GPFechasEstados.etiquetaEvento(evento);
  buscar("detalleExtra").textContent = numero(evento.interesados) + " intereses"
    + (evento.etiquetas?.length ? " · Categorías: " + evento.etiquetas.join(", ") : "");
  solicitudComentarios = new AbortController();
  cargarComentariosPanel(evento._id, solicitudComentarios.signal);
  dialogo.showModal();
  buscar("detalleTitulo").focus();
}

dialogo.addEventListener("close", () => {
  solicitudComentarios?.abort();
  botonDetalle?.focus();
});

async function ejecutarEvento(control, ruta, opciones, mensaje) {
  control.disabled = true;
  try {
    await obtenerJson(ruta, { method: "POST", ...opciones });
    alert(mensaje);
    await cargarEventos();
  } catch (error) {
    alert(error.message);
  } finally {
    control.disabled = false;
  }
}

function duplicarEvento(evento, control) {
  if (control.disabled) return;
  const id = String(evento._id || "");
  if (!/^[a-f0-9]{24}$/i.test(id) || evento.moderacionRetirado) {
    alert("No se puede preparar una copia de este evento."); return;
  }
  control.disabled = true;
  window.location.assign("crear-evento.html?duplicar=" + encodeURIComponent(id) + "#crear-evento");
}

async function cerrarSesion() {
  let revocacionConfirmada = false;
  try {
    const respuesta = await GPConexion.solicitar(API + "/logout", { method: "POST", headers: { Authorization: "Bearer " + TOKEN } });
    revocacionConfirmada = respuesta.ok || respuesta.status === 401;
  } catch (_) {}
  localStorage.removeItem("authToken");
  localStorage.removeItem("usuario");
  if (!revocacionConfirmada) {
    alert("Se cerró la sesión en este dispositivo, pero no se confirmó la revocación en el servidor. El token podría seguir vigente hasta 12 horas.");
  }
  location.replace("login.html");
}

if (!TOKEN || !user?._id || !["negocio", "organizacion"].includes(String(user.tipo || "").toLowerCase())) {
  localStorage.removeItem("authToken");
  localStorage.removeItem("usuario");
  location.replace("login.html");
} else {
  buscar("cerrarSesion").addEventListener("click", cerrarSesion);
  const crearDialogo = buscar("crearPublicacionDialogo");
  buscar("crearPublicacion").addEventListener("click", () => {
    crearDialogo.showModal();
    buscar("tituloCrearPublicacion").focus();
  });
  window.addEventListener("pagehide", evento => { if (!evento.persisted && fotoUrlPanel) URL.revokeObjectURL(fotoUrlPanel); });
  prepararPerfil();
  cargarPlanPanel();
  buscar("reintentarPlan").addEventListener("click",cargarPlanPanel);
  const planDialogo=buscar("mejorarPlanDialogo");
  buscar("mejorarPlan").addEventListener("click",()=>{planDialogo.showModal();buscar("tituloMejorarPlan").focus();});
  planDialogo.addEventListener("close",()=>buscar("mejorarPlan").focus());
  cargarIdentidadPanel();
  cargarEventos();
  cargarMural();
  cargarPublicacionesMural();
  cargarCupones();
}

// El panel permanece abierto mientras se completa una publicación.
(() => {
 const dialogo=buscar("formularioPublicacion"), marco=buscar("contenidoFormularioPublicacion");
 const rutas={evento:"crear-evento.html?emergente=evento#crear-evento",servicio:"mural.html?emergente=servicio&crear=servicio",noticia:"mural.html?emergente=noticia&crear=noticia",cupon:"cupones.html?emergente=cupon"};
 let origen=null;
 function cerrar(){
   const formulario=marco.contentWindow?.GPFormulario;
   if(formulario && !formulario.puedeCerrar())return;
   dialogo.close();marco.removeAttribute("src");
   cargarEventos();cargarMural();cargarPublicacionesMural();cargarCupones();
   origen?.focus();
 }
 document.querySelectorAll("[data-formulario]").forEach(boton=>boton.addEventListener("click",()=>{
   origen=buscar("crearPublicacion");buscar("crearPublicacionDialogo").close();
   buscar("tituloFormularioPublicacion").textContent="Crear "+({cupon:"cupón"}[boton.dataset.formulario]||boton.dataset.formulario);
   buscar("estadoFormularioPublicacion").hidden=true;
   marco.title=buscar("tituloFormularioPublicacion").textContent;
   marco.src=rutas[boton.dataset.formulario];dialogo.showModal();buscar("cerrarFormularioPublicacion").focus();
 }));
 buscar("cerrarFormularioPublicacion").addEventListener("click",cerrar);
 dialogo.addEventListener("cancel",e=>{e.preventDefault();cerrar();});
 window.addEventListener("message",e=>{
   if(e.origin!==location.origin||e.source!==marco.contentWindow||!dialogo.open)return;
   if(e.data?.tipo==="gp-formulario-cerrar")cerrar();
   if(e.data?.tipo==="gp-formulario-publicado"){
     if(!e.data.incompleto){
       const terminar=()=>{if(!dialogo.open)return;const ocupado=marco.contentDocument?.querySelector('[data-guardando="true"]');if(ocupado){setTimeout(terminar,50);return;}cerrar();};
       setTimeout(terminar,0);
     }
     else{const aviso=buscar("estadoFormularioPublicacion");aviso.textContent="La publicación se guardó. Completa las fotos pendientes en el aviso de abajo.";aviso.hidden=false;}
   }
 });
})();
