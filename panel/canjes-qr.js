(function () {
  "use strict";
  function iniciar(tipo) {
    if (!["cupon", "beneficio"].includes(tipo)) throw Error("Tipo de canje inválido");
    const codigo = new URLSearchParams(location.search).get("codigo") || "";
    if (location.search) history.replaceState(null, "", location.pathname);
    const buscar = id => document.getElementById(id);
    const boton = buscar(tipo === "cupon" ? "redimir" : "confirmar");
    const cancelar = buscar("cancelar");
    const consultar = buscar("consultar");
    const ruta = location.origin + "/api/canjear-" + tipo + "/" + encodeURIComponent(codigo);
    let cargando = false, enviando = false, clave = null, incierto = false;
    function mensaje(texto, ok = false) {
      buscar("estado").textContent = texto;
      buscar("estado").className = "notice" + (ok ? " ok" : "");
    }
    function ocultarAcciones() {
      buscar("acciones").classList.add("hidden");
      buscar("aviso").classList.add("hidden");
    }
    function fila(etiqueta, valor) {
      if (valor == null || valor === "") return;
      const row = document.createElement("div"), label = document.createElement("strong");
      label.textContent = etiqueta + ": ";
      row.append(label, document.createTextNode(String(valor)));
      buscar("filas").append(row);
    }
    function mostrar(datos) {
      const item = tipo === "cupon" ? datos.cupon || {} : datos.recompensa || {};
      buscar("titulo").textContent = item.nombre || (tipo === "cupon" ? "Cupón" : "Beneficio");
      buscar("filas").replaceChildren();
      fila("Código", item.codigo);
      fila("Proveedor", item.proveedorNombre);
      fila("Descripción", item.descripcion);
      fila("Condiciones", item.condiciones);
      fila("Promoción", tipo === "cupon" ? [item.tipoPromo, item.valorPromo].filter(Boolean).join(": ") : [item.mecanicaPromocion, item.valorPromocion].filter(Boolean).join(": "));
      if (tipo === "cupon") {
        fila("Vigencia hasta", item.fechaFin);
        fila("Canjes realizados", Number(datos.redenciones || 0) + " / " + datos.limite);
      } else fila("Puntos usados", datos.costoPuntos);
      fila("QR válido hasta", new Date(datos.qrExpiraEn || datos.venceQr).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" }) + " (hora de Colombia)");
      buscar("resumen").classList.remove("hidden");
      // Un canje previo no equivale a la confirmación que se está intentando ahora.
      buscar("sello").classList.add("hidden");
      const disponible = tipo === "beneficio" || Boolean(datos.disponible);
      boton.disabled = !disponible;
      boton.textContent = disponible ? (tipo === "cupon" ? "Redimir" : "Confirmar entrega y redimir") : "Canjes completados";
      buscar("mensaje").textContent = disponible ? "Revisa los datos. Abrir este QR no registra un canje." : "Este cupón ya alcanzó su límite de canjes.";
      buscar("acciones").classList.toggle("hidden", !disponible);
      buscar("aviso").classList.toggle("hidden", !disponible);
    }
    async function cargar() {
      if (cargando || enviando) return;
      cargando = true; boton.disabled = true; consultar.disabled = true;
      try {
        if (!/^[A-Za-z0-9_-]{40,50}$/.test(codigo)) throw Error("El QR está incompleto. Pide al cliente que genere uno nuevo.");
        const respuesta = await fetch(ruta, { cache: "no-store" });
        const datos = await respuesta.json();
        if (!respuesta.ok) throw Error(datos.error || "No se pudo validar el QR.");
        mostrar(datos); consultar.classList.add("hidden"); mensaje("Confirma únicamente al entregar el producto o beneficio.");
      } catch (error) {
        ocultarAcciones(); buscar("titulo").textContent = "No se pudo validar";
        consultar.classList.remove("hidden");
        mensaje(error.message || "Sin conexión. Vuelve a abrir el QR para consultar su estado.");
      } finally { cargando = false; consultar.disabled = false; }
    }
    function nuevaClave() {
      const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
      return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
    }
    async function confirmar() {
      if (enviando || cargando || boton.disabled) return;
      if (!incierto && !confirm("¿Confirmas que entregaste el producto o beneficio? Se registrará un canje.")) return;
      enviando = true; boton.disabled = true; cancelar.disabled = true;
      mensaje(incierto ? "Comprobando la misma confirmación…" : "Registrando el canje…");
      try {
        if (!clave) clave = nuevaClave();
        const respuesta = await fetch(ruta, { method: "POST", cache: "no-store", headers: { "X-Idempotency-Key": clave } });
        const datos = await respuesta.json();
        if (!respuesta.ok) {
          if (respuesta.status >= 500 || [408, 429].includes(respuesta.status)) throw Error(datos.error || "No se pudo confirmar el resultado.");
          ocultarAcciones(); mensaje(datos.error || "No se pudo registrar el canje."); return;
        }
        incierto = false;
        buscar("sello").textContent = tipo === "cupon" ? "REDIMIDO" : "USADO";
        buscar("sello").classList.remove("hidden");
        buscar("mensaje").textContent = "Entrega y canje confirmados.";
        if (tipo === "cupon") {
          fila("Resultado confirmado", Number(datos.redenciones) + " / " + datos.limite + " canjes");
        }
        ocultarAcciones(); mensaje("Canje registrado correctamente.", true);
        // Para otro uso intencional se debe volver a abrir el QR y revisar sus datos.
        boton.disabled = true;
      } catch (_) {
        incierto = true; boton.disabled = false; boton.textContent = "Comprobar confirmación";
        mensaje("No pudimos confirmar la respuesta. Pulsa Comprobar confirmación: se reintentará la misma operación sin consumir otro canje. Mantén esta página abierta.");
      } finally { enviando = false; cancelar.disabled = false; }
    }
    cancelar.addEventListener("click", () => {
      if (enviando) return;
      if (incierto) {
        mensaje("La confirmación pudo haberse guardado. Pulsa Comprobar confirmación para conocer el resultado."); return;
      }
      ocultarAcciones(); mensaje("Cerraste la validación. No se envió una confirmación desde esta página.", true);
    });
    boton.addEventListener("click", confirmar);
    consultar.addEventListener("click", cargar);
    window.addEventListener("beforeunload", evento => {
      if (enviando || incierto) { evento.preventDefault(); evento.returnValue = ""; }
    });
    cargar();
  }
  window.GPCanjesQR = { iniciar };
})();
