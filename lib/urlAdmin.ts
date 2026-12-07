import { ESTADOS_PAGO, type EstadoPago } from "./esquemas";
import { diaSemana, esFechaValida } from "./tiempo";

/** Filtros del panel admin que viven en la URL (junto a `empresa`, `vista` y `alcance`). */
export interface FiltrosAdmin {
  /** Lunes de la ventana del Gantt; undefined = la ventana por defecto. */
  desde?: string;
  /** Persona del filtro del standup. */
  persona?: string;
  /** Compras: «Por validar» (pendiente) o «Todas». */
  estado: "pendiente" | "todos";
  pago: EstadoPago | "todos";
  /** Clave del módulo propuesto abierto en su detalle. */
  modulo?: string;
}

export const PARAMS_FILTRO = ["desde", "persona", "estado", "pago", "modulo"] as const;

const CLAVE = /^[A-Za-z0-9_-]{1,64}$/;

/** Lee los filtros; los valores inválidos caen al valor por defecto, sin error. */
export function leerFiltros(q: { get(nombre: string): string | null | undefined }): FiltrosAdmin {
  const desde = q.get("desde") ?? "";
  const persona = q.get("persona") ?? "";
  const modulo = q.get("modulo") ?? "";
  const pago = q.get("pago") as EstadoPago;
  return {
    desde: esFechaValida(desde) && diaSemana(desde) === 1 ? desde : undefined,
    persona: CLAVE.test(persona) ? persona : undefined,
    estado: q.get("estado") === "todos" ? "todos" : "pendiente",
    pago: (ESTADOS_PAGO as readonly string[]).includes(pago) ? pago : "todos",
    modulo: CLAVE.test(modulo) ? modulo : undefined,
  };
}

/** Pone (o quita, con null/undefined) parámetros de una query y devuelve la query resultante, sin «?». */
export function conParametros(search: string, cambios: Record<string, string | null | undefined>): string {
  const q = new URLSearchParams(search);
  for (const [k, v] of Object.entries(cambios)) {
    if (v === null || v === undefined || v === "") q.delete(k);
    else q.set(k, v);
  }
  return q.toString();
}
