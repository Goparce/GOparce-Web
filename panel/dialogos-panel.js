(function () {
  "use strict";
  const origenes = new WeakMap(), preparados = new WeakSet();
  function obtener(id) { return typeof id === "string" ? document.getElementById(id) : id; }
  function abrir(id) {
    const dialogo = obtener(id);
    if (!dialogo || dialogo.open) return;
    if (!preparados.has(dialogo)) {
      dialogo.addEventListener("cancel", evento => {
        if (dialogo.dataset.guardando === "true") evento.preventDefault();
      });
      dialogo.addEventListener("close", () => {
        for (const aviso of dialogo.querySelectorAll(".gp-feedback")) document.body.prepend(aviso);
        const origen = origenes.get(dialogo);
        origenes.delete(dialogo);
        if (origen?.isConnected && !origen.disabled) origen.focus();
      });
      preparados.add(dialogo);
    }
    origenes.set(dialogo, document.activeElement);
    dialogo.showModal();
    const titulo = dialogo.querySelector("h1, h2, h3");
    if (titulo) { titulo.tabIndex = -1; titulo.focus(); }
  }
  function cerrar(id, confirmado = false) {
    const dialogo = obtener(id);
    if (!dialogo?.open || (!confirmado && dialogo.dataset.guardando === "true")) return;
    dialogo.close();
  }
  window.GPDialogos = { abrir, cerrar };
})();
