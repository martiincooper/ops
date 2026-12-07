import { diasEntre } from "./etapas";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export type EtiquetaEje = {
  /** Primer día del mes que marca la etiqueta (la primera queda en el inicio del eje). */
  f: string;
  /** «oct 2026» / «ene 2027» con año; «nov» sin él. */
  etiqueta: string;
  /** Primera etiqueta o enero: nunca se descarta. */
  obligatoria: boolean;
};

/**
 * Etiquetas del eje de meses de la línea de tiempo. La primera es el mes de la primera barra (`inicio`) y lleva el año,
 * igual que cada enero (nunca un año de dos dígitos tras un mes). Si hay más de `max`, se omiten meses intermedios,
 * pero jamás la primera ni un enero. «Hoy» no entra: se dibuja en su propia fila sobre el eje.
 */
export function etiquetasEje(inicio: string, totalDias: number, max = 8): EtiquetaEje[] {
  let [y, m] = inicio.split("-").map(Number);
  const todas: EtiquetaEje[] = [];
  for (let i = 0; ; i++) {
    const f = `${y}-${String(m).padStart(2, "0")}-01`;
    if (i > 0 && diasEntre(inicio, f) > totalDias) break;
    const obligatoria = i === 0 || m === 1;
    todas.push({ f, etiqueta: MESES[m - 1] + (obligatoria ? ` ${y}` : ""), obligatoria });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const paso = Math.max(1, Math.ceil(todas.length / Math.max(1, max)));
  const idxObl = todas.flatMap((e, i) => (e.obligatoria ? [i] : []));
  return todas.filter((e, i) => e.obligatoria || (i % paso === 0 && idxObl.every((j) => Math.abs(j - i) >= paso)));
}
