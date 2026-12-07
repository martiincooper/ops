// Selección de un rango de fechas en el calendario de subtareas. Puro y sin servidor: lo usa el cliente y scripts/test-logica.ts.

import { fechaCorta } from "./tiempo";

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

/** Iniciales de la cabecera de días, de domingo (0) a sábado (6): martes «M» y miércoles «X». */
export const INICIAL_DIA = ["D", "L", "M", "X", "J", "V", "S"];

/** Texto de ayuda de un día de la cabecera: «mar 8 · Feriado: Inmaculada Concepción», «sáb 12 · Fin de semana». */
export function etiquetaDia(fecha: string, nombreFeriado: string | undefined): string {
  const base = `${fechaCorta(fecha).split(" ")[0]} ${Number(fecha.slice(8))}`;
  if (nombreFeriado) return `${base} · Feriado: ${nombreFeriado}`;
  const d = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6 ? `${base} · Fin de semana` : base;
}

/** ¿Cambió el borrador respecto de la subtarea guardada? «Guardar cambios» solo se habilita si cambió. */
export function borradorCambio(b: BorradorFechas & { nombre: string }, original: BorradorFechas & { nombre: string }): boolean {
  return b.nombre.trim() !== original.nombre.trim() || b.inicio !== original.inicio || b.fin !== original.fin;
}
