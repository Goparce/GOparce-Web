(function () {
  "use strict";
  function preparar(evento, propietario, categorias) {
    if (!evento || String(evento.usuario_id) !== String(propietario)) throw Error("No encontramos un evento propio para copiar.");
    if (evento.moderacionRetirado) throw Error("Este evento fue retirado por moderación. No se preparó una copia.");
    const texto = campo => typeof evento[campo] === "string" ? evento[campo] : "";
    const cantidad = campo => typeof evento[campo] === "number" && Number.isFinite(evento[campo]) ? String(evento[campo]) : texto(campo);
    const coordenada = (valor, limite) => {
      if (!["number", "string"].includes(typeof valor) || String(valor).trim() === "") return null;
      const numero = Number(valor); return Number.isFinite(numero) && Math.abs(numero) <= limite ? numero : null;
    };
    const conCosto = evento.tieneCosto === "si", conReserva = evento.reserva === "si";
    return {
      titulo: texto("titulo"), descripcion: texto("descripcion"), fecha: "", fechaFin: "", hora: texto("hora"),
      tipoEvento: evento.tipoEvento === "privado" ? "privado" : "publico",
      tieneCosto: conCosto ? "si" : "no", valor: conCosto ? cantidad("valor") : "",
      reserva: conReserva ? "si" : "no", cupos: conReserva ? cantidad("cupos") : "",
      lat: coordenada(evento.lat, 90), lng: coordenada(evento.lng, 180), direccion: texto("direccion"),
      etiquetas: [...new Set((Array.isArray(evento.etiquetas) ? evento.etiquetas : []).filter(x => categorias.has(x)))].slice(0, 5)
    };
  }
  window.GPBorradorEvento = { preparar };
})();
