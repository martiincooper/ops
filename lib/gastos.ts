// Alta y edición de compras (gastos). Sin "server-only" para probarlo con tsx.
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { EstadoPago, TipoCosto } from "./esquemas";
import { ordenarPorCodigo, partesPorProyecto, repartirProporcional } from "./reparto";

type DB = Database.Database;

export class ErrorGasto extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Dólar del día: pesos chilenos por 1 USD y la fecha local (YYYY-MM-DD) de ese valor. */
export interface TipoCambio {
  valor: number;
  fecha: string;
}

/** Lo que se asigna de la compra (sin envío ni impuesto) a un proyecto, en la moneda del monto de la compra. */
export interface ParteReparto {
  proyecto_id: string;
  monto: number;
}

/**
 * Datos de una compra. Cada monto (compra, envío, impuesto) va en pesos (`*_clp`) o en dólares (`*_usd`). Un monto en
 * dólares se convierte a pesos con el dólar del día al guardar y se conserva el valor en dólares; si viene `*_usd`,
 * manda sobre `*_clp`. `*_usd: null` = ese monto va en pesos.
 */
export interface DatosGasto {
  proyecto_ids: string[];
  item: string;
  descripcion?: string | null;
  /** Monto de la compra, sin envío ni impuesto. */
  monto_clp?: number;
  monto_usd?: number | null;
  envio_clp?: number | null;
  envio_usd?: number | null;
  impuesto_clp?: number | null;
  impuesto_usd?: number | null;
  tipo_costo?: TipoCosto;
  /** Último día (YYYY-MM-DD, inclusive) de un costo recurrente; null = sin fecha de término. Una compra única no lleva. */
  recurrente_hasta?: string | null;
  estado_pago?: EstadoPago;
  /**
   * Reparto por montos: cuánto de la compra (sin envío ni impuesto) va a cada proyecto, en la moneda del monto (pesos
   * o dólares). Debe traer exactamente los proyectos de la compra y sumar el monto. `null` = partes iguales. Al
   * editar, sin enviarlo: se conserva (en proporción si cambia el monto), salvo que cambien los proyectos (entonces
   * partes iguales). El envío y el impuesto siempre se reparten en partes iguales.
   */
  reparto?: ParteReparto[] | null;
}

const CAMPOS_MONTO = ["monto", "envio", "impuesto"] as const;
type CampoMonto = (typeof CAMPOS_MONTO)[number];
type Monto = { clp: number; usd: number | null };
type Montos = Record<CampoMonto, Monto> & { tipo_cambio: number | null; tipo_cambio_fecha: string | null };

const tocaMontos = (c: Partial<DatosGasto>) => CAMPOS_MONTO.some((f) => c[`${f}_clp`] !== undefined || c[`${f}_usd`] !== undefined);

/** Montos guardados de una compra (la compra sin envío ni impuesto). */
function montosGuardados(db: DB, gastoId: string): Montos | null {
  const r = db
    .prepare(
      `SELECT monto_clp, envio_clp, impuesto_clp, monto_usd, envio_usd, impuesto_usd, tipo_cambio, tipo_cambio_fecha
         FROM gastos WHERE id = ?`,
    )
    .get(gastoId) as
    | {
        monto_clp: number;
        envio_clp: number;
        impuesto_clp: number;
        monto_usd: number | null;
        envio_usd: number | null;
        impuesto_usd: number | null;
        tipo_cambio: number | null;
        tipo_cambio_fecha: string | null;
      }
    | undefined;
  if (!r) return null;
  return {
    monto: { clp: r.monto_clp - r.envio_clp - r.impuesto_clp, usd: r.monto_usd },
    envio: { clp: r.envio_clp, usd: r.envio_usd },
    impuesto: { clp: r.impuesto_clp, usd: r.impuesto_usd },
    tipo_cambio: r.tipo_cambio,
    tipo_cambio_fecha: r.tipo_cambio_fecha,
  };
}

/**
 * ¿Hace falta el dólar del día para guardar estos cambios? Sí, si algún monto viene en dólares o si se tocan los
 * montos de una compra que ya tiene montos en dólares (todos se vuelven a convertir con el dólar del día).
 */
export function necesitaTipoCambio(db: DB, gastoId: string | null, c: Partial<DatosGasto>): boolean {
  if (CAMPOS_MONTO.some((f) => typeof c[`${f}_usd`] === "number")) return true;
  if (!gastoId || !tocaMontos(c)) return false;
  const m = montosGuardados(db, gastoId);
  return !!m && CAMPOS_MONTO.some((f) => m[f].usd !== null && c[`${f}_usd`] === undefined && c[`${f}_clp`] === undefined);
}

/**
 * Montos finales en pesos. Por cada monto: si viene en dólares, se convierte con `tc` (redondeado al peso); si viene en
 * pesos, queda en pesos; si no viene, se conserva, salvo que esté en dólares y se hayan tocado otros montos: entonces
 * se vuelve a convertir con `tc`, para que toda la compra use el mismo dólar. Sin montos en dólares no hay dólar.
 */
export function resolverMontos(actual: Montos | null, c: Partial<DatosGasto>, tc: TipoCambio | null): Montos {
  const toca = tocaMontos(c);
  let convirtio = false;
  const convertir = (usd: number) => {
    if (!tc) throw new ErrorGasto(503, "No se pudo obtener el dólar del día. Intenta de nuevo en unos minutos o ingresa el monto en pesos.");
    convirtio = true;
    return Math.round(usd * tc.valor);
  };
  const res = {} as Record<CampoMonto, Monto>;
  for (const f of CAMPOS_MONTO) {
    const usd = c[`${f}_usd`];
    const clp = c[`${f}_clp`];
    const antes = actual?.[f] ?? { clp: 0, usd: null };
    if (typeof usd === "number") res[f] = { clp: convertir(usd), usd };
    else if (usd === null || clp !== undefined) res[f] = { clp: clp === undefined ? antes.clp : (clp ?? 0), usd: null };
    else if (toca && antes.usd !== null) res[f] = { clp: convertir(antes.usd), usd: antes.usd };
    else res[f] = antes;
  }
  const conDolares = CAMPOS_MONTO.some((f) => res[f].usd !== null);
  return {
    ...res,
    tipo_cambio: !conDolares ? null : convirtio ? tc!.valor : (actual?.tipo_cambio ?? null),
    tipo_cambio_fecha: !conDolares ? null : convirtio ? tc!.fecha : (actual?.tipo_cambio_fecha ?? null),
  };
}

function exigirMontos(m: Montos) {
  if (m.monto.clp <= 0) throw new ErrorGasto(400, "El monto debe ser mayor a 0");
  if (m.monto.clp + m.envio.clp + m.impuesto.clp > 1_000_000_000) throw new ErrorGasto(400, "Monto fuera de rango");
}

/**
 * Proyectos que pueden recibir costo: activos o entregados (legado: compras que llegan después de la entrega), o (al
 * editar) los que la compra ya tenía aunque estén en pausa.
 */
function exigirProyectos(db: DB, ids: string[], yaVinculados: Set<string> = new Set()) {
  const activo = db.prepare("SELECT 1 FROM proyectos WHERE id = ? AND estado IN ('concepto', 'prototipado', 'pruebas', 'entregado')");
  if (ids.some((id) => !yaVinculados.has(id) && !activo.get(id))) throw new ErrorGasto(400, "Proyecto inexistente, en pausa o no activo");
}

/** El monto de la compra en su unidad entera: centavos de dólar si se ingresó en dólares; si no, pesos. */
const unidades = (m: Monto) => (m.usd !== null ? Math.round(m.usd * 100) : m.clp);
const textoUnidades = (n: number, enUsd: boolean) =>
  enUsd ? `US$${(n / 100).toFixed(2).replace(".", ",")}` : `$${n.toLocaleString("es-CL")}`;

/**
 * Valida un reparto por montos contra los proyectos y el monto de la compra, y lo devuelve en unidades enteras
 * (pesos o centavos de dólar) en el orden de `proyectoIds`.
 */
function pesosDelReparto(reparto: ParteReparto[], proyectoIds: string[], compra: Monto): number[] {
  const enUsd = compra.usd !== null;
  const porId = new Map(reparto.map((r) => [r.proyecto_id, r.monto]));
  if (porId.size !== reparto.length || reparto.length !== proyectoIds.length || proyectoIds.some((id) => !porId.has(id)))
    throw new ErrorGasto(400, "Indica cuánto de la compra va a cada proyecto elegido");
  const entero = (n: number) => Math.abs(n - Math.round(n)) < 1e-6;
  if (reparto.some((r) => !entero(enUsd ? r.monto * 100 : r.monto)))
    throw new ErrorGasto(400, enUsd ? "Los montos en dólares llevan hasta 2 decimales" : "Los montos en CLP no llevan decimales");
  const pesos = proyectoIds.map((id) => Math.round(enUsd ? porId.get(id)! * 100 : porId.get(id)!));
  if (pesos.some((p) => p <= 0)) throw new ErrorGasto(400, "Cada proyecto debe llevar un monto mayor a 0");
  const suma = pesos.reduce((a, b) => a + b, 0);
  const total = unidades(compra);
  if (suma !== total)
    throw new ErrorGasto(
      400,
      `Lo asignado a los proyectos (${textoUnidades(suma, enUsd)}) no suma el monto de la compra (${textoUnidades(total, enUsd)})`,
    );
  return pesos;
}

/**
 * Guarda lo que le toca a cada proyecto (la suma siempre cuadra con el total). Sin `pesos`: el total en partes iguales.
 * Con `pesos` (reparto por montos, en el orden de `proyectoIds`): la compra en esa proporción y el envío y el impuesto
 * en partes iguales; `parte_compra` guarda lo asignado a cada proyecto en la moneda del monto de la compra.
 */
function repartir(db: DB, gastoId: string, m: Montos, idsEntrada: string[], pesosEntrada: number[] | null) {
  // Orden por código de proyecto: el peso que sobra de un reparto igual va al primero
  const codigos = db.prepare("SELECT id, codigo FROM proyectos WHERE id IN (" + idsEntrada.map(() => "?").join(",") + ")").all(...idsEntrada) as { id: string; codigo: string }[];
  const porId = new Map(codigos.map((c) => [c.id, c.codigo]));
  const { ids: proyectoIds, pesos } = ordenarPorCodigo(idsEntrada.map((id) => ({ id, codigo: porId.get(id) ?? id })), pesosEntrada);
  db.prepare("DELETE FROM gasto_proyectos WHERE gasto_id = ?").run(gastoId);
  const enUsd = m.monto.usd !== null;
  // Los pesos se llevan al monto actual de la compra (ya lo suman, salvo que el monto haya cambiado sin nuevo reparto)
  const asignado = pesos && proyectoIds.length > 1 ? repartirProporcional(unidades(m.monto), pesos) : null;
  const partes = partesPorProyecto(m.monto.clp, m.envio.clp + m.impuesto.clp, asignado, proyectoIds.length);
  const ins = db.prepare("INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp, parte_compra) VALUES (?, ?, ?, ?)");
  proyectoIds.forEach((p, i) => ins.run(gastoId, p, partes[i], asignado ? (enUsd ? asignado[i] / 100 : asignado[i]) : null));
}

/**
 * Vuelve a repartir una compra entre los proyectos que le quedan (p. ej. al eliminar uno de sus proyectos). Si tenía
 * reparto por montos, los que quedan conservan su proporción; si no, partes iguales.
 */
export function recalcularReparto(db: DB, gastoId: string): void {
  const m = montosGuardados(db, gastoId);
  const filas = db
    .prepare("SELECT proyecto_id, parte_compra FROM gasto_proyectos WHERE gasto_id = ? ORDER BY monto_clp DESC, proyecto_id")
    .all(gastoId) as { proyecto_id: string; parte_compra: number | null }[];
  if (!m || !filas.length) return;
  repartir(db, gastoId, m, filas.map((f) => f.proyecto_id), pesosGuardados(filas, m.monto.usd !== null));
}

/** Reparto por montos guardado, en unidades enteras y en el orden de `filas`; null si la compra va en partes iguales. */
function pesosGuardados(filas: { parte_compra: number | null }[], enUsd: boolean): number[] | null {
  if (filas.length < 2 || filas.some((f) => f.parte_compra === null)) return null;
  return filas.map((f) => Math.round(enUsd ? f.parte_compra! * 100 : f.parte_compra!));
}

/**
 * Registra una compra. Se guarda monto_clp = compra + envío + impuesto (total pagado, en pesos) y el envío y el
 * impuesto aparte; los montos en dólares se convierten con `tipoCambio` (el dólar del día) y se guardan también en
 * dólares. Con varios proyectos se reparte en partes iguales o, con `reparto`, por montos. Sin estado de pago, queda
 * como comprada. `aprobadaPor`: la registra la jefatura y queda aprobada de inmediato.
 */
export function crearGasto(
  db: DB,
  op: {
    usuarioId: string;
    bitacoraId: string | null;
    datos: DatosGasto;
    aprobadaPor?: { id: string; nombre: string };
    ahora: string;
    tipoCambio?: TipoCambio | null;
  },
): string {
  const g = op.datos;
  exigirProyectos(db, g.proyecto_ids);
  const m = resolverMontos(null, g, op.tipoCambio ?? null);
  exigirMontos(m);
  const id = randomUUID();
  const total = m.monto.clp + m.envio.clp + m.impuesto.clp;
  const pesos = g.reparto ? pesosDelReparto(g.reparto, g.proyecto_ids, m.monto) : null;
  const a = op.aprobadaPor;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO gastos (id, usuario_id, bitacora_id, item, descripcion, monto_clp, envio_clp, impuesto_clp,
                           monto_usd, envio_usd, impuesto_usd, tipo_cambio, tipo_cambio_fecha, tipo_costo,
                           recurrente_hasta, estado_pago, estado, validado_por, validado_por_nombre, validado_en, de_jefatura)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      op.usuarioId,
      op.bitacoraId,
      g.item,
      g.descripcion || null,
      total,
      m.envio.clp,
      m.impuesto.clp,
      m.monto.usd,
      m.envio.usd,
      m.impuesto.usd,
      m.tipo_cambio,
      m.tipo_cambio_fecha,
      g.tipo_costo ?? "unico",
      (g.tipo_costo ?? "unico") === "unico" ? null : (g.recurrente_hasta ?? null),
      g.estado_pago ?? "comprada",
      a ? "aprobado" : "pendiente",
      a?.id ?? null,
      a?.nombre ?? null,
      a ? op.ahora : null,
      a ? 1 : 0,
    );
    repartir(db, id, m, g.proyecto_ids, pesos);
  })();
  return id;
}

/** Lo que la jefatura validó de una compra: si cambia después de aprobada, hay que validarla de nuevo. */
function datosValidados(db: DB, gastoId: string): string {
  return JSON.stringify([
    db
      .prepare("SELECT item, descripcion, monto_clp, envio_clp, impuesto_clp, monto_usd, envio_usd, impuesto_usd, tipo_costo FROM gastos WHERE id = ?")
      .get(gastoId),
    db.prepare("SELECT proyecto_id, monto_clp, parte_compra FROM gasto_proyectos WHERE gasto_id = ? ORDER BY proyecto_id").all(gastoId),
  ]);
}

/**
 * Edita una compra en cualquier estado (el impuesto de aduana o el precio final pueden llegar después de aprobada).
 * Solo cambian los campos enviados (también el estado de pago y la fecha de término de un costo recurrente). La validación se conserva, salvo con `editor.reabrir`
 * (ediciones del equipo, que puede editar cualquier compra de la empresa): si la compra estaba aprobada y cambian sus
 * datos (nombre, descripción, montos, tipo de costo, proyectos o reparto), vuelve a «pendiente» para que la jefatura
 * la valide de nuevo. Cambiar solo el estado de pago o la fecha de término de un recurrente no la reabre. Si se tocan los montos y
 * alguno está en dólares, se convierten con `tipoCambio` (el dólar del día de la edición). Siempre se vuelve a repartir
 * entre los proyectos (ver `DatosGasto.reparto`).
 */
export function editarGasto(
  db: DB,
  gastoId: string,
  c: Partial<DatosGasto>,
  editor: { nombre: string; ahora: string; reabrir?: boolean },
  tipoCambio: TipoCambio | null = null,
): void {
  const actual = db.prepare("SELECT item, descripcion, tipo_costo, recurrente_hasta, estado_pago, estado FROM gastos WHERE id = ?").get(gastoId) as
    | { item: string; descripcion: string | null; tipo_costo: TipoCosto; recurrente_hasta: string | null; estado_pago: EstadoPago; estado: string }
    | undefined;
  if (!actual) throw new ErrorGasto(404, "Compra no encontrada");
  if (actual.estado === "rechazado" && c.estado_pago !== undefined && c.estado_pago !== actual.estado_pago) {
    throw new ErrorGasto(409, "Una compra rechazada no tiene estado de pago que cambiar");
  }

  const filas = db.prepare("SELECT proyecto_id, parte_compra FROM gasto_proyectos WHERE gasto_id = ? ORDER BY proyecto_id").all(gastoId) as {
    proyecto_id: string;
    parte_compra: number | null;
  }[];
  const vinculados = filas.map((r) => r.proyecto_id);
  if (c.proyecto_ids) exigirProyectos(db, c.proyecto_ids, new Set(vinculados));

  const antes = montosGuardados(db, gastoId);
  const m = resolverMontos(antes, c, tipoCambio);
  exigirMontos(m);
  const total = m.monto.clp + m.envio.clp + m.impuesto.clp;
  const proyectos = c.proyecto_ids ?? vinculados;
  // Reparto: el enviado; si no se envía, se conserva el guardado mientras los proyectos sean los mismos.
  let pesos: number[] | null = null;
  if (c.reparto) pesos = pesosDelReparto(c.reparto, proyectos, m.monto);
  else if (c.reparto === undefined && proyectos.length === vinculados.length && proyectos.every((id) => vinculados.includes(id))) {
    const guardados = pesosGuardados(filas, antes?.monto.usd != null);
    if (guardados) pesos = proyectos.map((id) => guardados[vinculados.indexOf(id)]);
  }

  const tipo = c.tipo_costo ?? actual.tipo_costo;
  const hasta = tipo === "unico" ? null : c.recurrente_hasta === undefined ? actual.recurrente_hasta : c.recurrente_hasta;

  db.transaction(() => {
    const reabrible = editor.reabrir && actual.estado === "aprobado";
    const antesDeEditar = datosValidados(db, gastoId);
    db.prepare(
      `UPDATE gastos SET item = ?, descripcion = ?, monto_clp = ?, envio_clp = ?, impuesto_clp = ?,
              monto_usd = ?, envio_usd = ?, impuesto_usd = ?, tipo_cambio = ?, tipo_cambio_fecha = ?, tipo_costo = ?,
              recurrente_hasta = ?, estado_pago = ?
        WHERE id = ?`,
    ).run(
      c.item ?? actual.item,
      c.descripcion === undefined ? actual.descripcion : c.descripcion || null,
      total,
      m.envio.clp,
      m.impuesto.clp,
      m.monto.usd,
      m.envio.usd,
      m.impuesto.usd,
      m.tipo_cambio,
      m.tipo_cambio_fecha,
      tipo,
      hasta,
      c.estado_pago ?? actual.estado_pago,
      gastoId,
    );
    if (proyectos.length) repartir(db, gastoId, m, proyectos, pesos);
    // Cambiar solo el estado de pago no es editar: no marca «Editada por».
    if (datosValidados(db, gastoId) === antesDeEditar) return;
    db.prepare("UPDATE gastos SET editado_en = ?, editado_por_nombre = ? WHERE id = ?").run(editor.ahora, editor.nombre, gastoId);
    if (reabrible)
      db.prepare("UPDATE gastos SET estado = 'pendiente', validado_por = NULL, validado_por_nombre = NULL, validado_en = NULL WHERE id = ?").run(gastoId);
  })();
}

/**
 * Elimina una compra en cualquier estado, con su reparto entre proyectos (gasto_proyectos: ON DELETE CASCADE). Con
 * `usuarioId` (equipo) solo las propias; 404 si no existe o es de otra persona.
 */
export function eliminarGasto(db: DB, gastoId: string, usuarioId?: string): void {
  const r = usuarioId
    ? db.prepare("DELETE FROM gastos WHERE id = ? AND usuario_id = ?").run(gastoId, usuarioId)
    : db.prepare("DELETE FROM gastos WHERE id = ?").run(gastoId);
  if (r.changes === 0) throw new ErrorGasto(404, "Compra no encontrada");
}
