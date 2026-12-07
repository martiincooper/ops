// Mensajes de validación en español claro, sin nombre de campo ni texto en inglés de Zod.
// Sin "server-only" para poder probarlo con tsx. Los esquemas importan este módulo para activar el mapa de errores.
import { z } from "zod";

const ENTERO = "Usa un número entero (sin decimales)";

/** Mapa de errores de Zod en español: solo se usa cuando el esquema no trae su propio mensaje. */
z.config({
  customError: (iss) => {
    switch (iss.code) {
      case "invalid_type":
        if (iss.input === undefined || iss.input === null) return "Falta un dato obligatorio";
        if (iss.expected === "int") return ENTERO;
        if (iss.expected === "number" || iss.expected === "nan") return "Escribe un número válido";
        if (iss.expected === "string") return "Escribe un texto válido";
        if (iss.expected === "boolean") return "Elige sí o no";
        if (iss.expected === "array") return "Falta elegir al menos un elemento de la lista";
        return "El dato no tiene el formato esperado";
      case "too_small":
        if (iss.origin === "string") return `Debe tener al menos ${iss.minimum} caracteres`;
        if (iss.origin === "array" || iss.origin === "set") return `Debe tener al menos ${iss.minimum} elementos`;
        return `El valor no puede ser menor que ${iss.minimum}`;
      case "too_big":
        if (iss.origin === "string") return `Puede tener hasta ${iss.maximum} caracteres`;
        if (iss.origin === "array" || iss.origin === "set") return `Puede tener hasta ${iss.maximum} elementos`;
        return `El valor no puede ser mayor que ${iss.maximum}`;
      case "invalid_format":
        return iss.format === "email" ? "Escribe un email válido" : "El texto no tiene el formato esperado";
      case "invalid_value":
        return "Elige una de las opciones disponibles";
      case "not_multiple_of":
        return ENTERO;
      case "unrecognized_keys":
        return "Hay datos que no se reconocen";
      case "invalid_union":
        return "El dato no tiene el formato esperado";
      default:
        return "Dato inválido";
    }
  },
});

/** Primer problema de un ZodError, solo el mensaje (nunca «campo: mensaje»). */
export function mensajeZod(e: z.ZodError): string {
  return e.issues[0]?.message || "Datos inválidos";
}
