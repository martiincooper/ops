import "server-only";
import type { DB } from "./db";
import type { Usuario } from "./auth";
import type { Empresa } from "./empresas";
import type { EstadoPago, TipoCosto } from "./esquemas";
import { TZ_NEGOCIO, fechaLarga, fechaLocal, hoyLocal, sumarDias } from "./tiempo";

export interface ProyectoActivo {
  id: string;
  codigo: string;
  nombre: string;
}

export interface ProyectoRef {
  id: string;
  codigo: string;
  nombre: string;
}

/** Proyecto de una compra con lo que le toca. */
export interface ProyectoDeGasto extends ProyectoRef {
  /** Lo que le toca del total, en pesos (su parte de la compra + envío e impuesto en partes iguales). */
  monto_clp: number;
  /** Reparto por montos: lo asignado de la compra, en la moneda del monto (pesos o dólares). null = partes iguales. */
  parte_compra: number | null;
}

/** Día completo marcado como no disponible. */
export interface Ausencia {
  id: string;
  fecha: string;
  motivo: string | null;
}

export interface GastoResumen {
  id: string;
  /** Quién la registró y si es la persona que consulta (solo las propias se pueden eliminar). */
  persona: string;
  propia: boolean;
  item: string;
  descripcion: string | null;
  proyectos: string[]; // códigos
  /** Proyectos con id (para editar la compra) y lo que le toca a cada uno. */
  proyecto_refs: ProyectoDeGasto[];
  /** Total pagado (compra + envío + impuesto). */
  monto_clp: number;
  /** Parte del total que fue envío (0 = sin envío). */
  envio_clp: number;
  /** Parte del total que fue impuesto extra, p. ej. aduana (0 = sin impuesto). */
  impuesto_clp: number;
  /** Montos ingresados en dólares (null = ese monto se ingresó en pesos); los *_clp ya están convertidos. */
  monto_usd: number | null;
  envio_usd: number | null;
  impuesto_usd: number | null;
  /** Pesos por dólar con que se convirtió (null = todo en pesos) y la fecha de ese dólar. */
  tipo_cambio: number | null;
  tipo_cambio_fecha: string | null;
  tipo_costo: TipoCosto;
  /** Último día (YYYY-MM-DD, inclusive) de un costo recurrente; null = sin fecha de término. */
  recurrente_hasta: string | null;
  /** Por enviar a pago, esperando pago o comprada (aparte de la validación). */
  estado_pago: EstadoPago;
  estado: "pendiente" | "aprobado" | "rechazado";
  creado_en: string;
  editado_en: string | null;
  editado_por_nombre: string | null;
}

export interface EstadoDia {
  empresa: { clave: string; nombre: string };
  hoy: string;
  hoy_texto: string;
  tz: string;
  no_disponible_hoy: Ausencia | null;
  /** Días no disponibles desde hoy. */
  no_disponible: Ausencia[];
  proyectos: ProyectoActivo[];
  /** Proyecto activo usado más recientemente: preselección en los formularios. */
  ultimo_proyecto_id: string | null;
  gastos_hoy: GastoResumen[];
  /** Feriados desde hoy hasta un año adelante (para avisar al marcar un día no disponible). */
  feriados: { fecha: string; nombre: string }[];
}

export function proyectosActivos(db: DB): ProyectoActivo[] {
  return db
    .prepare(
      `SELECT id, codigo, nombre FROM proyectos
        WHERE estado IN ('concepto', 'prototipado', 'pruebas')
        ORDER BY codigo`,
    )
    .all() as ProyectoActivo[];
}

/** Días no disponibles desde una fecha (las ausencias parciales de versiones anteriores se ignoran). */
export function ausenciasDesde(db: DB, usuarioId: string, desde: string): Ausencia[] {
  return db
    .prepare(
      `SELECT id, fecha, motivo FROM ausencias_ooo
        WHERE usuario_id = ? AND fecha >= ? AND dia_completo = 1
        ORDER BY fecha`,
    )
    .all(usuarioId, desde) as Ausencia[];
}

/**
 * Compras de la persona (o, con `todas`, de toda la empresa), de la más reciente a la más antigua; con `pago`, solo las
 * de ese estado de pago; con `proyectoId`, solo las de ese proyecto.
 */
export function gastosRecientes(
  db: DB,
  usuarioId: string,
  limite = 30,
  pago: EstadoPago | null = null,
  todas = false,
  proyectoId: string | null = null,
): GastoResumen[] {
  const filas = db
    .prepare(
      `SELECT g.id, g.item, g.descripcion, g.monto_clp, g.envio_clp, g.impuesto_clp, g.monto_usd, g.envio_usd, g.impuesto_usd,
              g.tipo_cambio, g.tipo_cambio_fecha, g.tipo_costo, g.recurrente_hasta, g.estado_pago, g.estado,
              g.creado_en, g.editado_en, g.editado_por_nombre, u.nombre AS persona, g.usuario_id = ? AS propia
         FROM gastos g JOIN usuarios u ON u.id = g.usuario_id
        WHERE (? = 1 OR g.usuario_id = ?) AND (? IS NULL OR g.estado_pago = ?)
          AND (? IS NULL OR EXISTS (SELECT 1 FROM gasto_proyectos x WHERE x.gasto_id = g.id AND x.proyecto_id = ?))
        ORDER BY g.creado_en DESC
        LIMIT ?`,
    )
    .all(usuarioId, todas ? 1 : 0, usuarioId, pago, pago, proyectoId, proyectoId, limite) as Omit<GastoResumen, "proyectos" | "proyecto_refs">[];
  const qProyectos = db.prepare(
    `SELECT p.id, p.codigo, p.nombre, gp.monto_clp, gp.parte_compra FROM gasto_proyectos gp JOIN proyectos p ON p.id = gp.proyecto_id
      WHERE gp.gasto_id = ? ORDER BY p.codigo`,
  );
  return filas.map((g) => {
    const refs = qProyectos.all(g.id) as ProyectoDeGasto[];
    return { ...g, propia: Boolean(g.propia), proyectos: refs.map((r) => r.codigo), proyecto_refs: refs };
  });
}

export function estadoDia(db: DB, u: Usuario, empresa: Empresa): EstadoDia {
  const hoy = hoyLocal();
  const ausencias = ausenciasDesde(db, u.id, hoy);
  const proyectos = proyectosActivos(db);
  const activos = new Set(proyectos.map((p) => p.id));
  // Proyecto activo de la compra más reciente de la persona: preselección en los formularios.
  const recientes = db
    .prepare(
      `SELECT gp.proyecto_id FROM gasto_proyectos gp JOIN gastos g ON g.id = gp.gasto_id
        WHERE g.usuario_id = ? ORDER BY g.creado_en DESC, gp.proyecto_id LIMIT 20`,
    )
    .all(u.id) as { proyecto_id: string }[];

  return {
    empresa: { clave: empresa.clave, nombre: empresa.nombre },
    hoy,
    hoy_texto: fechaLarga(hoy),
    tz: TZ_NEGOCIO,
    no_disponible_hoy: ausencias.find((a) => a.fecha === hoy) ?? null,
    no_disponible: ausencias,
    proyectos,
    ultimo_proyecto_id: recientes.find((r) => activos.has(r.proyecto_id))?.proyecto_id ?? null,
    gastos_hoy: gastosRecientes(db, u.id, 20).filter((g) => fechaLocal(g.creado_en) === hoy),
    feriados: db.prepare("SELECT fecha, nombre FROM feriados WHERE fecha BETWEEN ? AND ? ORDER BY fecha").all(hoy, sumarDias(hoy, 365)) as {
      fecha: string;
      nombre: string;
    }[],
  };
}
