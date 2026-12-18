// Selección de un rango de fechas en el calendario de subtareas. Puro y sin servidor: lo usa el cliente y scripts/test-logica.ts.

import { diasEntre, fechaCorta } from "./tiempo";

export interface BorradorFechas {
  inicio: string | null;
  fin: string | null;
}

/**
 * Un toque en un día: el primero fija el inicio; el segundo el término (o el nuevo inicio si es anterior);
 * el tercero empieza de nuevo con ese día como inicio.
 */
export function tocarDia(b: BorradorFechas, fecha: string): BorradorFechas {
  if (!b.inicio || b.fin) return { inicio: fecha, fin: null };
  if (fecha < b.inicio) return { inicio: fecha, fin: null };
  return { inicio: b.inicio, fin: fecha };
}

/** Un borrador de subtarea solo se puede guardar con nombre y las dos fechas. */
export function borradorCompleto(b: BorradorFechas & { nombre: string }): boolean {
  return b.nombre.trim() !== "" && !!b.inicio && !!b.fin;
}

/** Meses ("YYYY-MM") que toca el rango, ambos extremos incluidos. */
export function mesesDelRango(desde: string, hasta: string): string[] {
  const r: string[] = [];
  let [a, m] = desde.split("-").map(Number);
  const [ah, mh] = hasta.split("-").map(Number);
  while (a < ah || (a === ah && m <= mh)) {
    r.push(`${a}-${String(m).padStart(2, "0")}`);
    if (++m > 12) (m = 1), a++;
  }
  return r;
}

/** ¿Cambió el borrador respecto de la subtarea guardada? «Guardar cambios» solo se habilita si cambió. */
export function borradorCambio(b: BorradorFechas & { nombre: string }, original: BorradorFechas & { nombre: string }): boolean {
  return b.nombre.trim() !== original.nombre.trim() || b.inicio !== original.inicio || b.fin !== original.fin;
}

/** Plazo de una subtarea pendiente dicho en palabras, con el tono de su insignia. */
export function plazoSubtarea(s: { fecha_inicio: string; fecha_termino: string }, hoy: string): { texto: string; tono: "error" | "alerta" | "neutro" } {
  const quedan = diasEntre(hoy, s.fecha_termino);
  if (quedan < 0) return { texto: `Atrasada ${-quedan} ${quedan === -1 ? "día" : "días"}`, tono: "error" };
  if (quedan === 0) return { texto: "Vence hoy", tono: "alerta" };
  if (s.fecha_inicio > hoy) return { texto: diasEntre(hoy, s.fecha_inicio) === 1 ? "Empieza mañana" : `Empieza el ${fechaCorta(s.fecha_inicio)}`, tono: "neutro" };
  if (quedan === 1) return { texto: "Vence mañana", tono: "alerta" };
  return { texto: `Vence en ${quedan} días`, tono: "neutro" };
}

/** Pendientes por fecha de término (lo atrasado queda primero); el «Informe Objetivo» siempre al final. */
export function ordenarPendientes<T extends { fecha_inicio: string; fecha_termino: string; informe: boolean }>(l: T[]): T[] {
  return [...l].sort(
    (a, b) => Number(a.informe) - Number(b.informe) || a.fecha_termino.localeCompare(b.fecha_termino) || a.fecha_inicio.localeCompare(b.fecha_inicio),
  );
}
