(function () {
  "use strict";
  const ocupadas = new Set();
  const pendientes = new Map();
  function identificador() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, x => x.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
  }
  async function crear(url, opciones) {
    // Un reintento con el mismo contenido conserva su clave si se perdió la respuesta.
    const contenido = JSON.parse(opciones.body || "{}");
    // Estos campos los genera el servidor y cambian entre reintentos del formulario.
    for (const campo of ["codigo", "fecha_publicacion", "fecha_creacion"]) delete contenido[campo];
    const firma = url + "\n" + JSON.stringify(contenido);
    let almacenamiento;
    if (crypto.subtle) {
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(firma));
      almacenamiento = "goParceOperacion:" + Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("");
    }
    if (!pendientes.has(firma)) {
      let anterior;
      try { anterior = almacenamiento && sessionStorage.getItem(almacenamiento); } catch (_) {}
      pendientes.set(firma, anterior || identificador());
    }
    try { if (almacenamiento) sessionStorage.setItem(almacenamiento, pendientes.get(firma)); } catch (_) {}
    const respuesta = await GPConexion.solicitar(url, { ...opciones, headers: { ...opciones.headers, "X-Idempotency-Key": pendientes.get(firma) } });
    if (respuesta.ok) await respuesta.clone().json();
    if (respuesta.ok || (respuesta.status >= 400 && respuesta.status < 500)) {
      pendientes.delete(firma);
      try { if (almacenamiento) sessionStorage.removeItem(almacenamiento); } catch (_) {}
    }
    return respuesta;
  }
  async function ejecutar(clave, boton, accion) {
    if (ocupadas.has(clave)) return;
    ocupadas.add(clave);
    const titulo = boton?.textContent;
    const dialogo = boton?.closest?.("dialog");
    if (dialogo) dialogo.dataset.guardando = "true";
    if (boton) { boton.disabled = true; boton.textContent = "Guardando…"; }
    try { return await accion(); }
    catch (_) { alert("No se pudo confirmar el guardado. Conservamos los datos; revisa la conexión e inténtalo de nuevo sin cambiar el formulario."); }
    finally {
      ocupadas.delete(clave);
      if (dialogo) delete dialogo.dataset.guardando;
      if (boton) { boton.disabled = false; boton.textContent = titulo; }
    }
  }
  window.GPOperaciones = { crear, ejecutar };
})();
