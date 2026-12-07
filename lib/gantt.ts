// Carta Gantt: objetivos con fechas y personas (tablas objetivos / objetivo_personas / subtareas, esquema v13).
// Sin "server-only" para poder probarlo con tsx.
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { equipoActivo } from "./tableros";
import { esFechaValida, esFinDeSemana, sumarDias } from "./tiempo";

type DB = Database.Database;

export class ErrorGantt extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ───────────────────────────── Días hábiles ─────────────────────────────

export function feriadosEntre(db: DB, desde: string, hasta: string): { fecha: string; nombre: string }[] {
  return db
    .prepare("SELECT fecha, nombre FROM feriados WHERE fecha BETWEEN ? AND ? ORDER BY fecha")
    .all(desde, hasta) as { fecha: string; nombre: string }[];
}

/** Día hábil: lunes a viernes que no es feriado. */
export function esHabil(fecha: string, feriados: Set<string>): boolean {
  return !esFinDeSemana(fecha) && !feriados.has(fecha);
}

/** Días hábiles en (desde, hasta]; 0 si hasta <= desde. */
export function diasHabilesEntre(desde: string, hasta: string, feriados: Set<string>): number {
  let n = 0;
  for (let f = sumarDias(desde, 1); f <= hasta; f = sumarDias(f, 1)) if (esHabil(f, feriados)) n++;
  return n;
}

// ───────────────────────────── Colores ─────────────────────────────

export const COLORES_PERSONA = ["cielo", "mango", "rosa", "menta", "violeta", "lima"] as const;
export type ColorPersona = (typeof COLORES_PERSONA)[number];

export function colorDePersona(indice: number): ColorPersona {
  return COLORES_PERSONA[((indice % 6) + 6) % 6];
}

// ───────────────────────────── Objetivos ─────────────────────────────

export interface EntradaObjetivo {
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  personas: string[];
}

export interface Objetivo {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  personas: string[];
  atraso_dias: number;
  subtareas: never[];
}

function validar(db: DB, e: EntradaObjetivo): { nombre: string; personas: string[] } {
  const nombre = e.nombre.trim();
  if (!nombre) throw new ErrorGantt(400, "El nombre es obligatorio");
  if (nombre.length > 120) throw new ErrorGantt(400, "El nombre admite hasta 120 caracteres");
  if (!esFechaValida(e.fecha_inicio) || !esFechaValida(e.fecha_termino)) throw new ErrorGantt(400, "Fecha inválida");
  if (e.fecha_termino < e.fecha_inicio) throw new ErrorGantt(400, "El término no puede ser anterior al inicio");
  const personas = [...new Set(e.personas)];
  const activos = new Set(equipoActivo(db).map((p) => p.id));
  if (personas.some((id) => !activos.has(id))) throw new ErrorGantt(400, "Hay personas que no están activas en el equipo");
  return { nombre, personas };
}

export function crearObjetivo(db: DB, e: EntradaObjetivo, creador: { id: string; nombre: string }): string {
  const { nombre, personas } = validar(db, e);
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(
      "INSERT INTO objetivos (id, nombre, fecha_inicio, fecha_termino, creado_por, creado_por_nombre) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, nombre, e.fecha_inicio, e.fecha_termino, creador.id, creador.nombre);
    const ins = db.prepare("INSERT INTO objetivo_personas (objetivo_id, usuario_id) VALUES (?, ?)");
    for (const p of personas) ins.run(id, p);
  })();
  return id;
}

export function cambiarObjetivo(db: DB, id: string, e: EntradaObjetivo, ahora: string): void {
  if (!db.prepare("SELECT 1 FROM objetivos WHERE id = ?").get(id)) throw new ErrorGantt(404, "Objetivo no encontrado");
  const { nombre, personas } = validar(db, e);
  db.transaction(() => {
    const fuera = db
      .prepare("SELECT 1 FROM subtareas WHERE objetivo_id = ? AND (fecha_inicio < ? OR fecha_termino > ?) LIMIT 1")
      .get(id, e.fecha_inicio, e.fecha_termino);
    if (fuera) throw new ErrorGantt(400, "Hay subtareas fuera de las fechas nuevas");
    const nuevas = new Set(personas);
    const actuales = db
      .prepare(
        `SELECT op.usuario_id, u.nombre, (SELECT COUNT(*) FROM subtareas s WHERE s.objetivo_id = op.objetivo_id AND s.usuario_id = op.usuario_id) AS subtareas
         FROM objetivo_personas op JOIN usuarios u ON u.id = op.usuario_id WHERE op.objetivo_id = ?`,
      )
      .all(id) as { usuario_id: string; nombre: string; subtareas: number }[];
    const quitadas = actuales.filter((a) => !nuevas.has(a.usuario_id));
    const conSubtareas = quitadas.find((a) => a.subtareas > 0);
    if (conSubtareas) throw new ErrorGantt(400, `${conSubtareas.nombre} tiene subtareas en este objetivo: elimínalas primero`);
    db.prepare("UPDATE objetivos SET nombre = ?, fecha_inicio = ?, fecha_termino = ?, editado_en = ? WHERE id = ?").run(
      nombre, e.fecha_inicio, e.fecha_termino, ahora, id,
    );
    const del = db.prepare("DELETE FROM objetivo_personas WHERE objetivo_id = ? AND usuario_id = ?");
    for (const q of quitadas) del.run(id, q.usuario_id);
    const tenia = new Set(actuales.map((a) => a.usuario_id));
    const ins = db.prepare("INSERT INTO objetivo_personas (objetivo_id, usuario_id) VALUES (?, ?)");
    for (const p of personas) if (!tenia.has(p)) ins.run(id, p);
  })();
}

export function borrarObjetivo(db: DB, id: string): void {
  if (!db.prepare("DELETE FROM objetivos WHERE id = ?").run(id).changes) throw new ErrorGantt(404, "Objetivo no encontrado");
}

/** Objetivos con sus personas (ids), por fecha de inicio. Atrasado: término pasado y alguna subtarea sin hacer. */
export function leerObjetivos(db: DB, hoy: string): Objetivo[] {
  const filas = db
    .prepare("SELECT id, nombre, fecha_inicio, fecha_termino FROM objetivos ORDER BY fecha_inicio, fecha_termino, creado_en, id")
    .all() as Omit<Objetivo, "personas" | "atraso_dias" | "subtareas">[];
  const personas = new Map<string, string[]>();
  for (const p of db
    .prepare(
      "SELECT op.objetivo_id, op.usuario_id FROM objetivo_personas op JOIN usuarios u ON u.id = op.usuario_id ORDER BY u.nombre COLLATE NOCASE",
    )
    .all() as { objetivo_id: string; usuario_id: string }[]) {
    const l = personas.get(p.objetivo_id);
    if (l) l.push(p.usuario_id);
    else personas.set(p.objetivo_id, [p.usuario_id]);
  }
  const conPendientes = new Set(
    (db.prepare("SELECT DISTINCT objetivo_id FROM subtareas WHERE hecha_en IS NULL").all() as { objetivo_id: string }[]).map((r) => r.objetivo_id),
  );
  const atrasados = filas.filter((o) => o.fecha_termino < hoy && conPendientes.has(o.id));
  const feriados = new Set(
    atrasados.length ? feriadosEntre(db, atrasados.reduce((m, o) => (o.fecha_termino < m ? o.fecha_termino : m), hoy), hoy).map((f) => f.fecha) : [],
  );
  return filas.map((o) => ({
    ...o,
    personas: personas.get(o.id) ?? [],
    atraso_dias: o.fecha_termino < hoy && conPendientes.has(o.id) ? diasHabilesEntre(o.fecha_termino, hoy, feriados) : 0,
    subtareas: [],
  }));
}
