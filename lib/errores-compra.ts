/** Campo del formulario de compra al que se refiere un error del servidor (mensaje sin prefijo de campo). */
export function campoDeErrorCompra(mensaje: string, repartoPorMontos: boolean): string {
  const m = mensaje.toLowerCase();
  if (m.startsWith("el total ")) return "total";
  if (m.includes("envío") || m.includes("envio")) return "envio";
  if (m.includes("impuesto")) return "impuesto";
  if (m.includes("proyecto")) return repartoPorMontos ? "reparto" : "proyectos";
  if (m.includes("monto")) return "monto";
  if (m.includes("nombre")) return "item";
  return "general";
}

/** Error del monto de la compra cuando no es positivo: vacío pide el monto, «0» explica «mayor a 0». */
export function errorMontoNoPositivo(texto: string): string {
  return /\d/.test(texto) ? "El monto debe ser mayor a 0" : "Ingresa el monto de la compra";
}
