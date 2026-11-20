(function () {
  "use strict";
  function cuenta() {
    try { const dato = JSON.parse(localStorage.getItem("usuario") || "null"); return String((Array.isArray(dato) ? dato[0] : dato)?._id || ""); }
    catch (_) { return ""; }
  }
  const cuentaInicial = cuenta();
  function aviso(id) {
    let host = document.getElementById(id);
    if (!host) {
      host = document.createElement("section"); host.id = id;
      host.className = "gp-feedback";
      host.setAttribute("role", "status"); host.setAttribute("aria-live", "polite");
      document.body.prepend(host);
    }
    const dialogo = document.querySelector("dialog[open]");
    const destino = dialogo?.querySelector(".modal-content, .details-content") || document.body;
    if (host.parentElement !== destino) destino.prepend(host);
    return host;
  }
  function informar(texto, error = false, reintentar) {
    const host = aviso("gp-conexion-estado"); host.textContent = texto;
    host.classList.toggle("error-text", error); host.hidden = !texto;
    if (reintentar) host.append(botonReintento(reintentar));
  }
  function botonReintento(accion) {
    const boton = document.createElement("button"); boton.type = "button"; boton.textContent = "Reintentar";
    boton.onclick = async () => {
      if (boton.disabled) return;
      boton.disabled = true;
      try { await accion(); }
      catch (error) { informar(error.message, true, accion); }
      finally { boton.disabled = false; }
    };
    return boton;
  }
  function errorEn(host, mensaje, accion) {
    const texto = document.createElement("p"); texto.className = "error-text"; texto.textContent = mensaje;
    host.replaceChildren(texto, botonReintento(accion));
  }
  function sesionVencida(otraCuenta = false) {
    const host = aviso("gp-sesion-estado"); host.replaceChildren();
    host.setAttribute("role", "alert");
    const texto = document.createElement("p");
    texto.textContent = otraCuenta
      ? "Esta pestaña pertenece a otra cuenta. Vuelve a iniciar sesión con la cuenta original para continuar aquí."
      : "Tu sesión venció. Los datos y archivos seleccionados siguen en esta pestaña. Inicia sesión en otra pestaña y después reintenta aquí.";
    const enlace = document.createElement("a"); enlace.href = "login.html";
    enlace.target = "_blank"; enlace.rel = "noopener"; enlace.textContent = "Iniciar sesión en otra pestaña";
    host.append(texto, enlace); host.hidden = false;
  }
  async function solicitar(url, opciones = {}) {
    const headers = new Headers(opciones.headers || {});
    if (headers.has("Authorization")) {
      const actual = cuenta();
      if (cuentaInicial && actual && actual !== cuentaInicial) {
        sesionVencida(true); throw Error("Vuelve a la cuenta original para continuar.");
      }
      const token = localStorage.getItem("authToken");
      if (token) headers.set("Authorization", "Bearer " + token);
    }
    let respuesta;
    try { respuesta = await fetch(url, { ...opciones, headers }); }
    catch (error) {
      if (error.name === "AbortError") throw error;
      throw Error("No se pudo conectar. Los datos siguen en esta pestaña; revisa la conexión y reintenta.");
    }
    if (respuesta.status === 401) {
      sesionVencida(); throw Error("Tu sesión venció. Inicia sesión en otra pestaña y reintenta aquí.");
    }
    if (respuesta.status === 403 || respuesta.status === 429) {
      const datos = await respuesta.clone().json().catch(() => ({}));
      informar(datos.error || (respuesta.status === 429 ? "Alcanzaste el límite permitido. Revisa tu plan." : "No tienes permiso para esta acción."), true);
    }
    return respuesta;
  }
  window.addEventListener("storage", evento => {
    if (!["authToken", "usuario"].includes(evento.key)) return;
    if (cuenta() !== cuentaInicial || !localStorage.getItem("authToken")) return;
    const host = document.getElementById("gp-sesion-estado");
    if (host) { host.hidden = true; informar("Sesión renovada. Puedes reintentar la tarea pendiente."); }
  });
  window.GPConexion = { solicitar, informar, errorEn };
})();
