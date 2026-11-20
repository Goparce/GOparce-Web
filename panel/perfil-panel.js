const API = API_PANEL;
const token = localStorage.getItem("authToken");
const buscar = id => document.getElementById(id);
let usuario;
try { usuario = JSON.parse(localStorage.getItem("usuario") || "null"); } catch (_) {}
if (Array.isArray(usuario)) usuario = usuario[0];

const tiposFoto = ["image/jpeg", "image/png", "image/webp"];
const limiteFoto = 2 * 1024 * 1024;
const contactos = [
  ["telefonoContacto", "Teléfono público", "tel", 24],
  ["correoContacto", "Correo público", "email", 254],
  ["whatsappContacto", "WhatsApp público", "tel", 24],
  ["sitioWeb", "Sitio web (HTTPS)", "url", 300]
];
const redes = [
  ["facebook", "Facebook", "text", 300],
  ["instagram", "Instagram", "text", 300],
  ["tiktok", "TikTok", "text", 300]
];
let perfil = {};
let fotoGuardada;
let candidata;
let guardandoDatos = false;
const editores = [];
const editoresPrivados = [];
let cuentaCargada = false;
let consultandoCuenta = false;

function nodo(tipo, texto, clase) {
  const e = document.createElement(tipo);
  if (texto !== undefined) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

function boton(texto, clase = "btn-outline") {
  const e = nodo("button", texto, "btn " + clase);
  e.type = "button";
  return e;
}

function cerrarSesion() {
  localStorage.removeItem("authToken");
  localStorage.removeItem("usuario");
  location.replace("login.html");
}

async function pedir(ruta, opciones = {}, admitirAusente = false) {
  const respuesta = await GPConexion.solicitar(API + ruta, {
    ...opciones, headers: { Authorization: "Bearer " + token, ...opciones.headers }
  });
  if (respuesta.status === 401) cerrarSesion();
  if (admitirAusente && respuesta.status === 404) return null;
  if (!respuesta.ok) {
    const datos = await respuesta.json().catch(() => ({}));
    throw new Error(datos.error || "No pudimos completar la acción. Intenta de nuevo.");
  }
  return respuesta;
}

async function json(ruta, opciones) {
  return (await pedir(ruta, opciones)).json();
}

function enviarDatos(ruta, valores) {
  return json(ruta, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(valores)
  });
}

function rutaUsuario() { return "/usuarios/" + encodeURIComponent(usuario._id); }
function rutaEntidad() { return "/entidades/" + encodeURIComponent(usuario._id); }

function mensaje(id, texto, error = false) {
  const host = buscar(id);
  host.textContent = texto;
  host.classList.toggle("error-text", error);
}

function activarVista(tab, moverFoco = false) {
  for (const id of ["publico", "cuenta"]) {
    const activo = id === tab;
    const botonTab = buscar("tab-" + id);
    botonTab.setAttribute("aria-selected", String(activo));
    botonTab.tabIndex = activo ? 0 : -1;
    buscar(id).hidden = !activo;
    if (activo && moverFoco) botonTab.focus();
  }
}

function prepararVistas() {
  for (const id of ["publico", "cuenta"]) {
    const control = buscar("tab-" + id);
    control.addEventListener("click", () => activarVista(id));
    control.addEventListener("keydown", evento => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
      evento.preventDefault();
      const destino = evento.key === "Home" ? "publico" : evento.key === "End" ? "cuenta" : id === "publico" ? "cuenta" : "publico";
      activarVista(destino, true);
    });
  }
}

function datosEn(host, datos, vacio = "Sin completar") {
  host.replaceChildren();
  for (const [etiqueta, valor] of datos) {
    const fila = nodo("div");
    fila.append(nodo("dt", etiqueta), nodo("dd", String(valor || "").trim() || vacio));
    host.append(fila);
  }
}

function restantesContacto(campo) {
  return Math.max(0, Math.min(2, 2 - (Number(usuario[campo === "correo" ? "cambiosCorreo" : "cambiosCelular"]) || 0)));
}
function actualizarLimitesContacto() {
  buscar("limitesContacto").textContent = "Cambios restantes · Correo: " + restantesContacto("correo") + " · Celular: " + restantesContacto("celular") + ".";
}
async function cargarCuenta() {
  if (consultandoCuenta) return;
  if (guardandoDatos || editoresPrivados.some(e => e.editando())) {
    mensaje("estadoCuenta", "Termina o cancela la edición antes de actualizar los datos de la cuenta."); return;
  }
  consultandoCuenta = true; cuentaCargada = false;
  buscar("actualizarCuenta").disabled = true;
  buscar("editor-privado").hidden = true;
  buscar("datosPrivados").replaceChildren(); buscar("limitesContacto").textContent = "";
  editoresPrivados.forEach(e => e.bloquear());
  mensaje("estadoCuenta", "Consultando los datos actuales de la cuenta…");
  try {
    const datos = await json("/mi-cuenta", { cache: "no-store" });
    if (String(datos._id) !== String(usuario._id) || !["negocio", "organizacion"].includes(datos.tipo)) throw Error("La cuenta cambió. Vuelve a abrir el perfil con la cuenta original.");
    guardarUsuario(datos); cuentaCargada = true;
    mostrarCuenta(); actualizarLimitesContacto();
    editoresPrivados.forEach(e => { e.refrescar(); e.habilitar(); });
    buscar("editor-privado").hidden = false;
    mensaje("estadoCuenta", "Datos de cuenta actualizados.");
  } catch (error) { mensaje("estadoCuenta", error.message || "No pudimos consultar la cuenta. Puedes reintentar con Actualizar datos de cuenta.", true); }
  finally { consultandoCuenta = false; buscar("actualizarCuenta").disabled = false; }
}

function mostrarCuenta() {
  const documento = String(usuario.cedula || "").trim();
  const oculto = documento.length > 4 ? "•••• " + documento.slice(-4) : documento ? "••••" : "";
  const fecha = usuario.fecha_creacion ? new Date(usuario.fecha_creacion) : null;
  const fechaValida = fecha && Number.isFinite(fecha.getTime())
    ? fecha.toLocaleDateString("es-CO", {
      day: "numeric", month: "short", year: "numeric",
      timeZone: /^\d{4}-\d{2}-\d{2}$/.test(usuario.fecha_creacion) ? "UTC" : "America/Bogota"
    }) : "";
  datosEn(buscar("datosPrivados"), [
    ["Representante", [usuario.nombre, usuario.apellido].filter(Boolean).join(" ")],
    ["Código de usuario", usuario.codigo || "Pendiente de asignación"],
      ["Documento", oculto],
    ["Cuenta creada", fechaValida]
  ]);
}

function guardarUsuario(valores) {
  Object.assign(usuario, valores);
  localStorage.setItem("usuario", JSON.stringify(usuario));
}

function renderPublico() {
  buscar("ubicacion").textContent = perfil.direccion || "Aún no has agregado una dirección.";
}

function redSocial(tipo, valor) {
  if (!valor || /^https?:\/\//i.test(valor)) return valor;
  const cuenta = valor.replace(/^@/, "");
  if (!cuenta) return "";
  const dominio = { instagram: "instagram.com/", facebook: "facebook.com/", tiktok: "tiktok.com/@" };
  return "https://" + dominio[tipo] + encodeURIComponent(cuenta);
}

function editor(host, configuracion) {
  const { id, titulo, ayuda, campos, valores, guardar, publico = true, accion = "Editar", puedeEditar = () => true } = configuracion;
  const seccion = nodo("article", undefined, "panel-card perfil-seccion");
  seccion.dataset.editor = id;
  const fila = nodo("div", undefined, "section-heading");
  const encabezado = nodo("div");
  const h2 = nodo("h3", titulo);
  h2.id = id + "-titulo";
  seccion.setAttribute("aria-labelledby", h2.id);
  encabezado.append(h2);
  if (ayuda) encabezado.append(nodo("p", ayuda));
  const editar = boton(accion);
  editar.setAttribute("aria-label", accion === "Editar" ? "Editar " + titulo.toLowerCase() : accion);
  editar.disabled = true;
  fila.append(encabezado, editar);
  const resumen = nodo("dl", undefined, "perfil-datos");
  const form = nodo("form");
  form.method = "post";
  form.hidden = true;
  const listaCampos = nodo("div", undefined, "perfil-datos");
  const entradas = {};
  const contadores = {};
  for (const [campo, etiqueta, tipo, limite] of campos) {
    const campoHost = nodo("div", undefined, "perfil-campo" + (tipo === "textarea" ? " perfil-campo-completo" : ""));
    const label = nodo("label", etiqueta);
    const input = nodo(tipo === "textarea" ? "textarea" : "input");
    input.id = id + "-" + campo;
    label.htmlFor = input.id;
    if (tipo !== "textarea") input.type = tipo;
    if (limite) input.maxLength = limite;
    if (!publico) {
      input.required = true;
      input.autocomplete = tipo === "tel" ? "tel-national" : "email";
      if (tipo === "tel") input.pattern = "[0-9]{10}";
    }
    campoHost.append(label, input);
    if (tipo === "textarea" && limite) {
      const contador = nodo("small", "", "panel-muted");
      contador.id = input.id + "-contador";
      input.setAttribute("aria-describedby", contador.id);
      contadores[campo] = () => { contador.textContent = input.value.length + " de " + limite + " caracteres"; };
      input.addEventListener("input", contadores[campo]);
      campoHost.append(contador);
    }
    listaCampos.append(campoHost);
    entradas[campo] = input;
  }
  const acciones = nodo("div", undefined, "perfil-acciones");
  const aplicar = boton("Guardar cambios", "btn-primary");
  aplicar.type = "submit";
  const cancelar = boton("Cancelar");
  acciones.append(aplicar, cancelar);
  const feedback = nodo("p", "", "perfil-mensaje");
  feedback.setAttribute("role", "status");
  form.append(listaCampos, acciones);
  seccion.append(fila, resumen, form, feedback);
  host.append(seccion);

  function refrescar() {
    if (!puedeEditar()) editar.disabled = true;
    const datos = valores();
    datosEn(resumen, campos.map(([campo, etiqueta]) => [etiqueta, datos[campo]]));
  }
  function informar(texto, error = false) {
    feedback.textContent = texto;
    feedback.classList.toggle("error-text", error);
  }
  function cerrar() {
    form.hidden = true;
    resumen.hidden = false;
    editar.hidden = false;
    editar.focus();
    refrescar();
  }
  editar.addEventListener("click", () => {
    if (!puedeEditar()) return;
    const datos = valores();
    for (const [campo, input] of Object.entries(entradas)) {
      input.value = datos[campo] || "";
      if (!publico) input.readOnly = restantesContacto(campo) === 0;
      contadores[campo]?.();
    }
    informar("");
    editar.hidden = resumen.hidden = true;
    form.hidden = false;
    Object.values(entradas)[0].focus();
  });
  cancelar.addEventListener("click", () => {
    informar("");
    cerrar();
  });
  form.addEventListener("submit", async evento => {
    evento.preventDefault();
    if (!puedeEditar()) { informar("No hay cambios disponibles para este contacto.", true); return; }
    if (guardandoDatos) {
      informar("Espera a que termine el guardado en la otra sección.", true);
      return;
    }
    guardandoDatos = true;
    aplicar.disabled = cancelar.disabled = true;
    Object.values(entradas).forEach(input => { input.readOnly = true; });
    informar("Guardando…");
    try {
      const cambios = Object.fromEntries(Object.entries(entradas).map(([campo, input]) => [campo, input.value.trim()]));
      await guardar(cambios);
      cerrar();
      informar("Cambios guardados.");
    } catch (error) {
      informar(error.message || "No pudimos guardar los cambios.", true);
    } finally {
      guardandoDatos = false;
      aplicar.disabled = cancelar.disabled = false;
      Object.entries(entradas).forEach(([campo, input]) => { input.readOnly = !publico && restantesContacto(campo) === 0; });
    }
  });

  refrescar();
  return { refrescar, habilitar: () => { editar.disabled = !puedeEditar(); }, bloquear: () => { editar.disabled = true; }, editando: () => !form.hidden };
}

function prepararEditores() {
  const host = buscar("editores-publicos");
  editores.push(editor(host, {
    id: "estado", titulo: "Estado", ayuda: "Comparte una actualización breve. Hasta 180 caracteres.",
    campos: [["estado", "Estado público", "textarea", 180]], valores: () => perfil,
    guardar: async cambios => {
      const datos = await enviarDatos(rutaUsuario() + "/estado", cambios);
      perfil.estado = datos.estado;
      guardarUsuario({ estadoPerfil: datos.estado });
      renderPublico();
    }
  }));
  for (const [id, titulo, campos] of [
    ["contacto-publico", "Descripción y contacto", [["descripcionPublica", "Descripción pública", "textarea", 500], ...contactos]],
    ["redes", "Redes sociales", redes]
  ]) {
    editores.push(editor(host, {
      id, titulo, campos, valores: () => perfil,
      guardar: async cambios => {
        if (id === "redes") {
          for (const [campo] of redes) cambios[campo] = redSocial(campo, cambios[campo]);
        }
        const datos = await enviarDatos(rutaUsuario(), cambios);
        const actual = Object.fromEntries(Object.keys(cambios).map(campo => [campo, datos[campo] || ""]));
        Object.assign(perfil, actual);
        guardarUsuario(actual);
        renderPublico();
      }
    }));
  }
  editoresPrivados.push(editor(buscar("editor-privado"), {
    id: "contacto-privado", titulo: "Contacto privado", accion: "Editar contacto", publico: false,
    ayuda: "Puedes cambiar el correo y el celular hasta dos veces cada uno.",
    campos: [["celular", "Celular de la cuenta (10 dígitos)", "tel", 10], ["correo", "Correo de la cuenta", "email", 254]],
    valores: () => cuentaCargada ? usuario : {},
    puedeEditar: () => cuentaCargada && (restantesContacto("correo") > 0 || restantesContacto("celular") > 0),
    guardar: async cambios => {
      const datos = await enviarDatos(rutaUsuario(), cambios);
      guardarUsuario({ celular: datos.celular, correo: datos.correo, cambiosCelular: datos.cambiosCelular, cambiosCorreo: datos.cambiosCorreo });
      actualizarLimitesContacto();
    }
  }));
}

async function cargarPublico() {
  const reintentar = buscar("reintentar-publico");
  reintentar.disabled = true;
  try {
    const datos = await json(rutaEntidad() + "/perfil");
    perfil = {
      estado: datos.estado,
      descripcionPublica: datos.descripcion,
      telefonoContacto: datos.telefono,
      correoContacto: datos.correo,
      whatsappContacto: datos.whatsapp,
      sitioWeb: datos.sitioWeb,
      direccion: datos.direccion,
      ...datos.redes
    };
    if (datos.nombre) buscar("entidad").textContent = datos.nombre;
    const total = Number(datos.seguidores) || 0;
    buscar("seguidores").textContent = total.toLocaleString("es-CO") + (total === 1 ? " seguidor" : " seguidores");
    renderPublico();
    editores.forEach(e => { e.refrescar(); e.habilitar(); });
    mensaje("error-previa", "");
    reintentar.hidden = true;
  } catch (error) {
    mensaje("error-previa", "No pudimos cargar el perfil público.", true);
    buscar("ubicacion").textContent = "Ubicación no disponible.";
    reintentar.hidden = false;
  } finally {
    reintentar.disabled = false;
  }
}

async function cargarIdentidad() {
  const estados = {
    sin_enviar: "Envía una foto de tu documento para completar la verificación.",
    pendiente: "Tu documento está en revisión.",
    rechazada: "Necesitas enviar otra foto del documento.",
    aprobada: "Tu identidad fue verificada."
  };
  try {
    const datos = await json("/identidad");
    if (!estados[datos.estado]) return;
    buscar("identidadPerfil").hidden = false;
    buscar("estadoIdentidad").textContent = estados[datos.estado];
    buscar("accesoIdentidad").hidden = datos.estado === "aprobada";
  } catch {
    if (!usuario.requiereVerificacionIdentidad) return;
    buscar("identidadPerfil").hidden = false;
    buscar("estadoIdentidad").textContent = "No pudimos consultar el estado de tu verificación.";
    buscar("accesoIdentidad").hidden = false;
  }
}

function fotoValida(archivo) {
  return tiposFoto.includes(archivo.type) && archivo.size > 0 && archivo.size <= limiteFoto;
}

function mostrarAvatar(url) {
  const img = buscar("fotoPerfil");
  if (fotoGuardada) URL.revokeObjectURL(fotoGuardada);
  fotoGuardada = url;
  if (url) img.src = url;
  else img.removeAttribute("src");
  img.style.display = url ? "block" : "none";
  buscar("iniciales").hidden = Boolean(url);
  buscar("elegirFoto").textContent = url ? "Cambiar foto" : "Agregar foto";
}

async function cargarFoto() {
  try {
    const respuesta = await pedir(rutaUsuario() + "/foto", {}, true);
    if (!respuesta) return;
    const blob = await respuesta.blob();
    if (!fotoGuardada) mostrarAvatar(URL.createObjectURL(blob));
  } catch { /* Las iniciales quedan visibles si la foto no está disponible. */ }
}

function cerrarVistaFoto() {
  if (candidata) URL.revokeObjectURL(candidata.url);
  candidata = null;
  buscar("previaFoto").removeAttribute("src");
  buscar("edicionFoto").hidden = true;
}

function prepararFoto() {
  const archivo = buscar("archivoFoto");
  const elegir = buscar("elegirFoto");
  const guardar = buscar("guardarFoto");
  const cancelar = buscar("cancelarFoto");
  elegir.addEventListener("click", () => archivo.click());
  archivo.addEventListener("change", () => {
    const foto = archivo.files[0];
    archivo.value = "";
    if (!foto) return;
    if (!fotoValida(foto)) {
      mensaje("mensajeFoto", "Elige una foto JPG, PNG o WebP de hasta 2 MB.", true);
      return;
    }
    cerrarVistaFoto();
    candidata = { archivo: foto, url: URL.createObjectURL(foto) };
    buscar("previaFoto").src = candidata.url;
    buscar("edicionFoto").hidden = false;
    mensaje("mensajeFoto", "");
    guardar.focus();
  });
  cancelar.addEventListener("click", () => {
    cerrarVistaFoto();
    mensaje("mensajeFoto", "");
    elegir.focus();
  });
  guardar.addEventListener("click", async () => {
    if (!candidata || guardar.disabled) return;
    elegir.disabled = guardar.disabled = cancelar.disabled = true;
    mensaje("mensajeFoto", "Guardando…");
    try {
      const foto = candidata.archivo;
      await pedir(rutaUsuario() + "/foto", { method: "PUT", headers: { "Content-Type": foto.type }, body: foto });
      mostrarAvatar(URL.createObjectURL(foto));
      cerrarVistaFoto();
      mensaje("mensajeFoto", "Foto actualizada.");
    } catch (error) {
      mensaje("mensajeFoto", error.message, true);
    } finally {
      elegir.disabled = guardar.disabled = cancelar.disabled = false;
      if (!candidata) elegir.focus();
    }
  });
}

if (!token || !usuario?._id || !["negocio", "organizacion"].includes(String(usuario.tipo || "").toLowerCase())) {
  cerrarSesion();
} else {
  buscar("entidad").textContent = usuario.entidad || (usuario.tipo === "organizacion" ? "Mi organización" : "Mi negocio");
  buscar("iniciales").textContent = String(usuario.entidad || usuario.nombre || "GP")
    .trim().split(/\s+/).slice(0, 2).map(palabra => palabra[0]).join("").toUpperCase() || "GP";
  prepararVistas();
  prepararEditores();
  buscar("actualizarCuenta").addEventListener("click", cargarCuenta);
  cargarCuenta();
  prepararFoto();
  buscar("reintentar-publico").addEventListener("click", cargarPublico);
  cargarPublico();
  cargarFoto();
  cargarIdentidad();
  window.addEventListener("pagehide", evento => {
    if (evento.persisted) return;
    if (fotoGuardada) URL.revokeObjectURL(fotoGuardada);
    if (candidata) URL.revokeObjectURL(candidata.url);
  });
}
