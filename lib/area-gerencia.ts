/**
 * Área de una cuenta de gerencia: decide qué bloque del panel /exec va primero. Finanzas abre con el estado de pago de
 * las compras; administración, con la línea de tiempo Concepto → cliente. El resto de los bloques no cambia de orden.
 */
export const AREAS_GERENCIA = ["finanzas", "administracion"] as const;
export type AreaGerencia = (typeof AREAS_GERENCIA)[number];

export const NOMBRE_AREA: Record<AreaGerencia, string> = { finanzas: "Finanzas", administracion: "Administración" };

/** Área por defecto de una cuenta de gerencia nueva (y de las que ya existían). */
export const AREA_POR_DEFECTO: AreaGerencia = "finanzas";

export const esAreaGerencia = (v: unknown): v is AreaGerencia => AREAS_GERENCIA.includes(v as AreaGerencia);
