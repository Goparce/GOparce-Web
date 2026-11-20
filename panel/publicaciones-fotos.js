(function () {
  const MAX_GLOBAL = 4;
  const MAX_BYTES = 2 * 1024 * 1024;
  const TIPOS = new Set(["image/jpeg", "image/png", "image/webp"]);
  const urlPreviews = new WeakMap();

  function configurar(inputId, previewId) {
    const input = document.getElementById(inputId);
    const host = document.getElementById(previewId);
    if (!input || !host) return;
    input.addEventListener("change", () => {
      limpiarPreviews(host);
      const files = Array.from(input.files || []);
      const invalido = files.length > MAX_GLOBAL || files.some(file => !TIPOS.has(file.type) || file.size <= 0 || file.size > MAX_BYTES);
      if (invalido) {
        input.value = "";
        host.replaceChildren();
        alert("Selecciona hasta 4 imágenes JPG, PNG o WebP. Cada imagen debe pesar menos de 2 MB.");
        return;
      }
      files.forEach((file, index) => {
        const figure = document.createElement("figure");
        figure.className = "publication-photo-preview";
        const image = document.createElement("img");
        const url = URL.createObjectURL(file);
        image.src = url;
        image.alt = "Vista previa de la foto " + (index + 1);
        const caption = document.createElement("figcaption");
        caption.textContent = file.name;
        figure.append(image, caption);
        host.appendChild(figure);
        const list = urlPreviews.get(host) || [];
        list.push(url);
        urlPreviews.set(host, list);
      });
    });
  }
  function limpiarPreviews(host) {
    (urlPreviews.get(host) || []).forEach(url => URL.revokeObjectURL(url));
    urlPreviews.set(host, []);
  }
  function limpiar(inputId, previewId) {
    const input = document.getElementById(inputId);
    const host = document.getElementById(previewId);
    if (input) input.value = "";
    if (host) {
      limpiarPreviews(host);
      host.replaceChildren();
    }
  }
  async function validarPlan(api, token, files, existentes = 0) {
    if (!files.length) return;
    const response = await GPConexion.solicitar(api + "/mi-plan", { headers: { Authorization: "Bearer " + token } });
    const plan = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(plan.error || "No se pudo comprobar el límite de fotos del plan.");
    if (!plan.subirFotos) throw new Error("La carga de fotos no está habilitada en el plan asignado");
    const limite = Number(plan.fotosPorPublicacion);
    if (!Number.isInteger(limite) || limite < 0 || limite > MAX_GLOBAL) throw new Error("No se pudo comprobar el límite de fotos del plan.");
    if (files.length + existentes > limite) throw new Error("Tu plan permite hasta " + limite + " foto(s) por publicación. Ya hay " + existentes + ".");
  }
  const pendientes = new Map();
  window.addEventListener("beforeunload", evento => {
    if (!pendientes.size) return;
    evento.preventDefault(); evento.returnValue = "";
  });
  function claveFoto() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, x => x.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
  }
  function mostrarPendientes() {
    let host = document.getElementById("gp-fotos-pendientes");
    if (!host) {
      host = document.createElement("section"); host.id = "gp-fotos-pendientes";
      host.className = "gp-feedback"; host.setAttribute("aria-live", "polite");
      document.body.prepend(host);
    }
    const dialogo = document.querySelector("dialog[open]");
    const destino = dialogo?.querySelector(".modal-content, .details-content") || document.body;
    if (host.parentElement !== destino) destino.prepend(host);
    host.replaceChildren(); host.hidden = pendientes.size === 0;
    for (const cola of pendientes.values()) {
      const bloque = document.createElement("div");
      const texto = document.createElement("p");
      texto.textContent = cola.error
        ? `La publicación ya existe. Quedan ${cola.archivos.length} foto(s) por confirmar. ${cola.error} Conserva esta pestaña abierta para reintentar con los mismos archivos.`
        : `Guardando fotos de la publicación: ${cola.total - cola.archivos.length} de ${cola.total} confirmadas…`;
      const boton = document.createElement("button"); boton.type = "button";
      boton.textContent = "Completar fotos"; boton.disabled = cola.ocupada;
      boton.onclick = async () => {
        try { await subir(cola.api, cola.token, cola.tipo, cola.id, []); }
        catch (_) { /* El estado y los archivos pendientes permanecen visibles. */ }
      };
      bloque.append(texto, boton); host.append(bloque);
    }
  }
  async function subir(api, token, tipo, id, files) {
    const clave = tipo + ":" + id;
    if (!pendientes.has(clave)) {
      if (!files.length) return 0;
      pendientes.set(clave, { api, token, tipo, id, total: files.length,
        archivos: files.map(file => ({ file, clave: claveFoto() })), ocupada: false, error: "" });
    }
    const cola = pendientes.get(clave);
    if (cola.ocupada) throw Error("La carga de estas fotos sigue en proceso.");
    cola.ocupada = true; cola.error = ""; mostrarPendientes();
    try {
      while (cola.archivos.length) {
        const { file, clave: claveArchivo } = cola.archivos[0];
        const response = await GPConexion.solicitar(api + "/publicaciones/" + encodeURIComponent(tipo) + "/" + encodeURIComponent(id) + "/fotos", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": file.type, "X-Idempotency-Key": claveArchivo }, body: file
        });
        const data = await response.json().catch(() => { throw Error("No pudimos confirmar la foto. Reintenta la carga."); });
        if (!response.ok) throw Error(data.error || "No se pudo guardar una de las fotos.");
        if (!data.foto) throw Error("El servidor no confirmó la foto. Reintenta la carga.");
        cola.archivos.shift(); mostrarPendientes();
      }
      pendientes.delete(clave);
      window.dispatchEvent(new CustomEvent("gp:fotos-actualizadas", { detail: { tipo, id } }));
      return cola.total;
    } catch (error) {
      cola.error = error.message || "No pudimos confirmar la carga.";
      error.fotosGuardadas = cola.total - cola.archivos.length;
      throw error;
    } finally {
      cola.ocupada = false; mostrarPendientes();
    }
  }
  function agregarControl(host, api, token, tipo, item) {
    if (item.moderacionRetirado) return;
    const bloque = document.createElement("section");
    const titulo = document.createElement("h3"); titulo.textContent = "Agregar o completar fotos";
    const label = document.createElement("label"); label.textContent = "Fotos JPG, PNG o WebP de hasta 2 MB cada una";
    const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.accept = "image/jpeg,image/png,image/webp";
    label.append(input);
    const estado = document.createElement("p"); estado.setAttribute("role", "status");
    estado.textContent = (item.fotos || []).length + " foto(s) guardadas. Se conserva el límite de tu plan.";
    const guardar = document.createElement("button"); guardar.type = "button"; guardar.textContent = "Guardar fotos";
    guardar.disabled = true;
    input.addEventListener("change", () => { guardar.disabled = !input.files.length; });
    guardar.onclick = async () => {
      if (guardar.disabled) return;
      const archivos = Array.from(input.files || []);
      if (!archivos.length || archivos.some(f => !TIPOS.has(f.type) || f.size <= 0 || f.size > MAX_BYTES)) {
        estado.textContent = "Elige imágenes JPG, PNG o WebP de hasta 2 MB cada una."; return;
      }
      guardar.disabled = input.disabled = true; estado.textContent = "Comprobando el plan…";
      try {
        await validarPlan(api, token, archivos, (item.fotos || []).length);
        estado.textContent = "Guardando fotos…";
        await subir(api, token, tipo, item._id, archivos);
        input.value = "";
        estado.textContent = "Fotos guardadas. Cierra y abre el detalle para ver la galería actualizada.";
      } catch (error) { estado.textContent = error.message + (pendientes.has(tipo + ":" + item._id) ? " Usa Completar fotos en el aviso de esta página." : ""); }
      finally { input.disabled = false; guardar.disabled = !input.files.length || pendientes.has(tipo + ":" + item._id); }
    };
    bloque.append(titulo, label, estado, guardar); host.append(bloque);
  }
  function galeria(urls, api) {
    const items = Array.isArray(urls) ? urls.filter(url => typeof url === "string" && url.startsWith("/publicaciones/")) : [];
    if (!items.length) return null;
    const host = document.createElement("div");
    host.className = "publication-photo-display";
    items.slice(0, MAX_GLOBAL).forEach((url, index) => {
      const image = document.createElement("img");
      image.src = api + url;
      image.alt = "Foto " + (index + 1) + " de la publicación";
      image.loading = "lazy";
      host.appendChild(image);
    });
    return host;
  }
  window.GPFotosPublicacion = { configurar, validarPlan, subir, limpiar, galeria, agregarControl };
})();
