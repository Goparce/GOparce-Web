"use strict";
const campos = ["_id", "codigo", "tipo", "nombre", "apellido", "entidad", "cedula", "celular", "correo", "fecha_creacion", "cambiosCorreo", "cambiosCelular", "requiereVerificacionIdentidad"];
function datosCuenta(usuario) {
  const resultado = {};
  for (const campo of campos) if (usuario[campo] != null) resultado[campo] = usuario[campo];
  resultado._id = String(usuario._id);
  resultado.cambiosCorreo = Number(usuario.cambiosCorreo) || 0;
  resultado.cambiosCelular = Number(usuario.cambiosCelular) || 0;
  return resultado;
}
module.exports = { campos, datosCuenta };
