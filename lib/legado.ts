// Legado: proyectos ya entregados, con lo que cada persona aportó. El equipo y la jefatura los consultan y siguen
// registrando o corrigiendo sus compras (las del equipo pasan por la misma validación: quedan pendientes).
// Sin "server-only" para poder probarlo con tsx.
import type Database from "better-sqlite3";
import type { EtapaDesarrollo } from "./etapas";
import { leerHitos } from "./hitos";

type DB = Database.Database;

/** Lo que una persona registró en compras para el proyecto (su parte de cada compra, sin rechazadas). */
export interface AportePersona {
  persona: string;
  compras: number;
  total_clp: number;
  /** Parte del total aún por validar. */
  por_validar_clp: number;
}

export interface HitoLegado {
  id: number;
  etapa: EtapaDesarrollo;
  titulo: string;
  detalle: string | null;
  fecha: string;
  creado_por_nombre: string;
}

export interface ProyectoLegado {
  id: string;
  codigo: string;
  nombre: string;
  fecha_inicio: string;
  fecha_entrega_estimada: string;
  /** Fecha en que pasó a «entregado» (historial de etapas); null = sin historial. */
  fecha_entregado: string | null;
  /** Costo estimado BOM. */
  estimado_clp: number;
  /** Costo total: compras aprobadas y por validar (sin rechazadas), envío e impuesto incluidos. */
  costo_clp: number;
  por_validar_clp: number;
  compras: number;
  /** Personas que registraron compras, de mayor a menor aporte. */
  aportes: AportePersona[];
  /** Hitos logrados, en orden cronológico. */
  hitos: HitoLegado[];
}

/** Proyectos entregados, del más recientemente entregado al más antiguo. */
export function proyectosLegado(db: DB): ProyectoLegado[] {
  const proyectos = db
    .prepare(
      `SELECT p.id, p.codigo, p.nombre, p.fecha_inicio, p.fecha_entrega_objetivo AS fecha_entrega_estimada,
              p.presupuesto_clp AS estimado_clp,
              (SELECT e.desde FROM proyecto_etapas e WHERE e.proyecto_id = p.id AND e.estado = 'entregado'
                ORDER BY e.desde DESC, e.id DESC LIMIT 1) AS fecha_entregado
         FROM proyectos p WHERE p.estado = 'entregado'`,
    )
    .all() as Omit<ProyectoLegado, "costo_clp" | "por_validar_clp" | "compras" | "aportes" | "hitos">[];
  const qAportes = db.prepare(
    `SELECT u.nombre AS persona, COUNT(*) AS compras, SUM(gp.monto_clp) AS total_clp,
            SUM(CASE WHEN g.estado = 'pendiente' THEN gp.monto_clp ELSE 0 END) AS por_validar_clp
       FROM gasto_proyectos gp JOIN gastos g ON g.id = gp.gasto_id JOIN usuarios u ON u.id = g.usuario_id
      WHERE gp.proyecto_id = ? AND g.estado <> 'rechazado'
      GROUP BY g.usuario_id
      ORDER BY total_clp DESC, u.nombre COLLATE NOCASE`,
  );
  const hitos = leerHitos(db);
  return proyectos
    .map((p) => {
      const aportes = qAportes.all(p.id) as AportePersona[];
      return {
        ...p,
        costo_clp: aportes.reduce((s, a) => s + a.total_clp, 0),
        por_validar_clp: aportes.reduce((s, a) => s + a.por_validar_clp, 0),
        compras: aportes.reduce((s, a) => s + a.compras, 0),
        aportes,
        hitos: (hitos.get(p.id) ?? []).map(({ id, etapa, titulo, detalle, fecha, creado_por_nombre }) => ({
          id,
          etapa,
          titulo,
          detalle,
          fecha,
          creado_por_nombre,
        })),
      };
    })
    .sort((a, b) => (b.fecha_entregado ?? "").localeCompare(a.fecha_entregado ?? "") || a.codigo.localeCompare(b.codigo));
}
