// Escala compartida de las barras de Costo vs BOM: una por sección, para que la marca de 100 % y la banda de
// tolerancia queden en el mismo lugar en todas las filas. Sin "server-only" para probarla con tsx.

/** Tope de la escala, en % del BOM: más allá se muestra la marca de desborde. */
export const TOPE_ESCALA_PCT = 200;

export interface EscalaCosto {
  /** Valor (en % del BOM) que ocupa todo el ancho de la pista. */
  max: number;
  /** Posición de la marca de 100 %, 0–100 (% del ancho). */
  marca: number;
  /** Fin de la banda de tolerancia (100 + tolerancia), 0–100 (% del ancho). */
  banda: number;
}

/** max(100 + tolerancia, ...porcentajes), con tope de 200 %. Ignora null y negativos. */
export function escalaCosto(tolerancia: number, pcts: (number | null | undefined)[]): EscalaCosto {
  const mayor = Math.max(100 + tolerancia, ...pcts.map((p) => p ?? 0));
  const max = Math.min(TOPE_ESCALA_PCT, mayor);
  return { max, marca: (100 / max) * 100, banda: (Math.min(100 + tolerancia, max) / max) * 100 };
}

/** Ancho del relleno (0–100 % de la pista) y si el valor pasa el tope de la escala. */
export function rellenoCosto(pct: number, escala: EscalaCosto): { ancho: number; desborda: boolean } {
  const p = Math.max(pct, 0);
  return { ancho: Math.min(100, (p / escala.max) * 100), desborda: p > escala.max };
}
