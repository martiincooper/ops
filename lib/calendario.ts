// Selección de un rango de fechas en el calendario de subtareas. Puro y sin servidor: lo usa el cliente y scripts/test-logica.ts.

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
