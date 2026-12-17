import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { leerEtapas } from "@/lib/etapas";
import { leerHitos } from "@/lib/hitos";
import { esquemaProyectoNuevo } from "@/lib/esquemas";
import { HttpError, leerJson, manejar } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Lo que borra eliminar el proyecto (misma regla que DELETE): lo exclusivo se borra, lo compartido se reparte. */
function usoDe(db: ReturnType<typeof import("better-sqlite3")>, id: string) {
  const n = (sql: string) => (db.prepare(sql).get(id, id) as { n: number }).n;
  const exclusivos = (tabla: string, col: string) =>
    n(`SELECT COUNT(*) n FROM (SELECT ${col} FROM ${tabla} GROUP BY ${col} HAVING COUNT(*) = 1 AND MAX(proyecto_id = ?) = 1 AND ? IS NOT NULL)`);
  const compartidas = (db.prepare("SELECT COUNT(*) n FROM gasto_proyectos WHERE proyecto_id = ?").get(id) as { n: number }).n;
  const compras = exclusivos("gasto_proyectos", "gasto_id");
  return { objetivos: exclusivos("tarea_proyectos", "tarea_id"), compras, compartidas: compartidas - compras };
}

export const GET = manejar(async (req: NextRequest) => {
  const { db } = await contexto(req, ["admin"]);
  const etapas = leerEtapas(db);
  const hitos = leerHitos(db);
  const proyectos = (
    db
      .prepare(
        `SELECT id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado, categoria,
                -- Mismo costo acumulado que ve gerencia: compras aprobadas y por validar, sin las rechazadas
                (SELECT COALESCE(SUM(gp.monto_clp), 0) FROM gasto_proyectos gp JOIN gastos g ON g.id = gp.gasto_id
                  WHERE gp.proyecto_id = proyectos.id AND g.estado <> 'rechazado') AS gastado_clp
           FROM proyectos ORDER BY categoria = 'indefinido', estado IN ('entregado', 'pausado'), codigo`,
      )
      .all() as { id: string }[]
  ).map((p) => ({ ...p, uso: usoDe(db, p.id), etapas: (etapas.get(p.id) ?? []).map(({ id, estado, desde }) => ({ id, estado, desde })), hitos: hitos.get(p.id) ?? [] }));
  return NextResponse.json({ proyectos });
});

export const POST = manejar(async (req: NextRequest) => {
  const { db } = await contexto(req, ["admin"]);
  const p = await leerJson(req, esquemaProyectoNuevo);
  if (db.prepare("SELECT 1 FROM proyectos WHERE codigo = ?").get(p.codigo)) {
    throw new HttpError(409, `El código ${p.codigo} ya existe`);
  }
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado, categoria)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, p.codigo, p.nombre, p.presupuesto_clp, p.fecha_inicio, p.fecha_entrega_objetivo, p.estado, p.categoria);
    // El proyecto entra a su primera etapa en su fecha de inicio
    db.prepare("INSERT INTO proyecto_etapas (proyecto_id, estado, desde) VALUES (?, ?, ?)").run(id, p.estado, p.fecha_inicio);
  })();
  return NextResponse.json({ id }, { status: 201 });
});
