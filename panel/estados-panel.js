(function () {
  "use strict";
  function visibilidad(item) { return item.moderacionRetirado ? "Retirado por moderación" : "Publicado"; }
  function etiqueta(item) {
    const nodo = document.createElement("span");
    nodo.className = "status" + (item.moderacionRetirado ? " withdrawn" : "");
    nodo.textContent = visibilidad(item); return nodo;
  }
  window.GPEstados = { visibilidad, etiqueta };
})();
