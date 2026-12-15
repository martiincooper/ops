// Carta Gantt: objetivos con fechas y personas (tablas objetivos / objetivo_personas / subtareas, esquema v13).
// Sin "server-only" para poder probarlo con tsx.
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { equipoActivo, type Persona } from "./tableros";
import { ahoraIso, diaSemana, esFechaValida, esFinDeSemana, fechaCorta, hoyLocal, sumarDias } from "./tiempo";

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

// ───────────────────────────── Ventana de 28 días ─────────────────────────────

/** Ventana de 4 semanas (lunes a domingo). Por defecto: el lunes de dos semanas antes de la semana de `hoy`. */
export function ventana(hoy: string, desde?: string | null): { desde: string; hasta: string } {
  let d = desde;
  if (!d || !esFechaValida(d) || diaSemana(d) !== 1) {
    const lunes = sumarDias(hoy, -((diaSemana(hoy) + 6) % 7));
    d = sumarDias(lunes, -14);
  }
  return { desde: d, hasta: sumarDias(d, 27) };
}

// ───────────────────────────── Colores ─────────────────────────────

export const COLORES_PERSONA = [
  "cielo", "mango", "rosa", "menta", "violeta", "lima", "coral", "turquesa", "ambar", "indigo", "uva", "oliva",
] as const;
export type ColorPersona = (typeof COLORES_PERSONA)[number];

/**
 * Color para una persona nueva: el menos usado de la paleta entre los ya guardados; los empates se resuelven por el
 * orden de la paleta. Con más de 12 personas se repite el menos usado. El color se guarda y no se vuelve a calcular.
 */
export function asignarColor(enUso: Iterable<string | null | undefined>): ColorPersona {
  const usos = new Map<ColorPersona, number>(COLORES_PERSONA.map((c) => [c, 0]));
  for (const c of enUso) if (usos.has(c as ColorPersona)) usos.set(c as ColorPersona, usos.get(c as ColorPersona)! + 1);
  let mejor: ColorPersona = COLORES_PERSONA[0];
  for (const c of COLORES_PERSONA) if (usos.get(c)! < usos.get(mejor)!) mejor = c;
  return mejor;
}

/** Color que se guardará para el próximo integrante del equipo de esta empresa. */
export function colorParaNuevoUsuario(db: DB): ColorPersona {
  const filas = db.prepare("SELECT color FROM usuarios WHERE rol = 'team' AND color IS NOT NULL").all() as { color: string }[];
  return asignarColor(filas.map((f) => f.color));
}

/** Color guardado de una persona; filas sin color (cuentas de registros heredadas) usan el primero de la paleta. */
export function colorGuardado(color: string | null | undefined): ColorPersona {
  return (COLORES_PERSONA as readonly string[]).includes(color ?? "") ? (color as ColorPersona) : COLORES_PERSONA[0];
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
  atrasado: boolean;
  fase: FaseObjetivo;
  subtareas: SubtareaAdmin[];
}

export type FaseObjetivo = "plan" | "curso" | "cerrado";

/**
 * Regla única del atraso de un objetivo (fila y KPI «Objetivos atrasados»): su término ya pasó y no está entregado,
 * es decir, no tiene subtareas o le queda alguna sin hacer. Con todo entregado no está atrasado.
 */
export function objetivoAtrasado(fecha_termino: string, hoy: string, subtareas: { hecha: boolean }[]): boolean {
  if (fecha_termino >= hoy) return false;
  return subtareas.length === 0 || subtareas.some((s) => !s.hecha);
}

/** Fase del objetivo según sus personas: sin personas o todas en plan → plan; todas cerradas → cerrado; si no, en curso. */
export function faseObjetivo(fases: FaseObjetivo[]): FaseObjetivo {
  if (fases.length === 0 || fases.every((f) => f === "plan")) return "plan";
  return fases.every((f) => f === "cerrado") ? "cerrado" : "curso";
}

function validar(db: DB, e: EntradaObjetivo): { nombre: string; personas: string[] } {
  const nombre = e.nombre.trim();
  if (!nombre) throw new ErrorGantt(400, "El nombre es obligatorio");
  if (nombre.length > 120) throw new ErrorGantt(400, "El nombre admite hasta 120 caracteres");
  if (!esFechaValida(e.fecha_inicio) || !esFechaValida(e.fecha_termino)) throw new ErrorGantt(400, "Fecha inválida");
  if (e.fecha_termino < e.fecha_inicio) throw new ErrorGantt(400, "El término no puede ser anterior al inicio");
  const personas = [...new Set(e.personas)];
  if (personas.length === 0) throw new ErrorGantt(400, "Elige al menos una persona");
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
      .prepare("SELECT 1 FROM subtareas WHERE objetivo_id = ? AND fechas_objetivo = 0 AND (fecha_inicio < ? OR fecha_termino > ?) LIMIT 1")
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
    db.prepare("UPDATE subtareas SET fecha_inicio = ?, fecha_termino = ? WHERE objetivo_id = ? AND fechas_objetivo = 1").run(
      e.fecha_inicio, e.fecha_termino, id,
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

/**
 * Objetivos con sus personas (ids), por fecha de inicio. Con ventana: los que la tocan, más los que tienen trabajo
 * atrasado (alguna subtarea sin hacer con término pasado): lo futuro no se cuela en una ventana pasada.
 */
export function leerObjetivos(db: DB, hoy: string, v?: { desde: string; hasta: string }): Objetivo[] {
  const filas = db
    .prepare(
      `SELECT id, nombre, fecha_inicio, fecha_termino FROM objetivos
       WHERE @desde IS NULL OR (fecha_inicio <= @hasta AND fecha_termino >= @desde)
          OR EXISTS (SELECT 1 FROM subtareas s WHERE s.objetivo_id = objetivos.id AND s.hecha_en IS NULL AND s.fecha_termino < @hoy)
       ORDER BY fecha_inicio, fecha_termino, creado_en, id`,
    )
    .all({ desde: v?.desde ?? null, hasta: v?.hasta ?? null, hoy }) as Pick<Objetivo, "id" | "nombre" | "fecha_inicio" | "fecha_termino">[];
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
  const fases = new Map<string, FaseObjetivo[]>();
  for (const f of db.prepare("SELECT objetivo_id, fase FROM objetivo_personas").all() as { objetivo_id: string; fase: FaseObjetivo }[]) {
    const l = fases.get(f.objetivo_id);
    if (l) l.push(f.fase);
    else fases.set(f.objetivo_id, [f.fase]);
  }
  const subs = leerSubtareasAdmin(db, hoy);
  const atrasados = filas.filter((o) => objetivoAtrasado(o.fecha_termino, hoy, subs.get(o.id) ?? []));
  const feriados = new Set(
    atrasados.length ? feriadosEntre(db, atrasados.reduce((m, o) => (o.fecha_termino < m ? o.fecha_termino : m), hoy), hoy).map((f) => f.fecha) : [],
  );
  const tarde = new Set(atrasados.map((o) => o.id));
  return filas.map((o) => ({
    ...o,
    personas: personas.get(o.id) ?? [],
    atrasado: tarde.has(o.id),
    atraso_dias: tarde.has(o.id) ? diasHabilesEntre(o.fecha_termino, hoy, feriados) : 0,
    fase: faseObjetivo(fases.get(o.id) ?? []),
    subtareas: subs.get(o.id) ?? [],
  }));
}

export interface SubtareaAdmin {
  id: string;
  usuario_id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  hecha: boolean;
  hecha_en: string | null;
  atraso_dias: number;
  bloqueo: string | null;
  /** Hilo de notas: la jefatura escribe y la persona responde; del más antiguo al más reciente. */
  mensajes: MensajeSubtarea[];
  de_jefatura: boolean;
  /** «Informe Objetivo»: lo agrega la aplicación; no se edita ni se elimina. */
  informe: boolean;
  fase: "plan" | "curso" | "cerrado";
}

export interface MensajeSubtarea {
  id: string;
  autor_nombre: string;
  /** true: lo escribió un administrador; false: la persona asignada. */
  de_jefatura: boolean;
  texto: string;
  creado_en: string;
}

/** Hilos de las subtareas que devuelve `filtro` (SQL sobre subtareas s), por subtarea. */
function mensajesPorSubtarea(db: DB, filtro: string, ...params: unknown[]): Map<string, MensajeSubtarea[]> {
  const filas = db
    .prepare(
      `SELECT m.id, m.subtarea_id, m.autor_nombre, m.de_jefatura, m.texto, m.creado_en
       FROM subtarea_mensajes m JOIN subtareas s ON s.id = m.subtarea_id WHERE ${filtro}
       ORDER BY m.creado_en, m.rowid`,
    )
    .all(...params) as (Omit<MensajeSubtarea, "de_jefatura"> & { subtarea_id: string; de_jefatura: number })[];
  const por = new Map<string, MensajeSubtarea[]>();
  for (const { subtarea_id, de_jefatura, ...m } of filas) {
    const fila = { ...m, de_jefatura: de_jefatura === 1 };
    const l = por.get(subtarea_id);
    if (l) l.push(fila);
    else por.set(subtarea_id, [fila]);
  }
  return por;
}

/** Subtareas de todos los objetivos, por objetivo y ordenadas por inicio. Atraso: sin hacer y término pasado, en días hábiles. */
function leerSubtareasAdmin(db: DB, hoy: string): Map<string, SubtareaAdmin[]> {
  const filas = db
    .prepare(
      `SELECT s.id, s.objetivo_id, s.usuario_id, s.nombre, s.fecha_inicio, s.fecha_termino, s.hecha_en, s.bloqueo, s.de_jefatura, s.informe, op.fase
       FROM subtareas s JOIN objetivo_personas op ON op.objetivo_id = s.objetivo_id AND op.usuario_id = s.usuario_id
       ORDER BY s.informe, s.fecha_inicio, s.fecha_termino, s.creado_en, s.id`,
    )
    .all() as (Omit<SubtareaAdmin, "hecha" | "atraso_dias" | "de_jefatura" | "informe" | "mensajes"> & { objetivo_id: string; de_jefatura: number; informe: number })[];
  const hilos = mensajesPorSubtarea(db, "1");
  const tarde = filas.filter((s) => s.hecha_en === null && s.fecha_termino < hoy);
  const feriados = new Set(
    tarde.length ? feriadosEntre(db, tarde.reduce((m, s) => (s.fecha_termino < m ? s.fecha_termino : m), hoy), hoy).map((f) => f.fecha) : [],
  );
  const por = new Map<string, SubtareaAdmin[]>();
  for (const { objetivo_id, de_jefatura, informe, ...s } of filas) {
    const fila: SubtareaAdmin = {
      ...s,
      hecha: s.hecha_en !== null,
      atraso_dias: s.hecha_en === null && s.fecha_termino < hoy ? diasHabilesEntre(s.fecha_termino, hoy, feriados) : 0,
      mensajes: hilos.get(s.id) ?? [],
      de_jefatura: de_jefatura === 1,
      informe: informe === 1,
    };
    const l = por.get(objetivo_id);
    if (l) l.push(fila);
    else por.set(objetivo_id, [fila]);
  }
  return por;
}

// ───────────────────────────── Subtareas de la persona ─────────────────────────────

/** Estado de una subtarea borrada (todo menos id y objetivo/persona): «Deshacer» la vuelve a crear con esto. */
export interface EstadoSubtarea {
  hecha_en: string | null;
  hecha_por_nombre: string | null;
  bloqueo: string | null;
  bloqueo_en: string | null;
  creado_por_nombre: string;
  de_jefatura: number;
  /** 1: usa las fechas del objetivo y las sigue cuando cambian. */
  fechas_objetivo: number;
  /** El hilo de notas; al restaurar cada mensaje recibe un id nuevo. */
  mensajes: Omit<MensajeSubtarea, "id">[];
}

export interface SubtareaBorrada extends EstadoSubtarea, EntradaSubtarea {
  id: string;
  objetivo_id: string;
  usuario_id: string;
}

const COLUMNAS_ESTADO = ["hecha_en", "hecha_por_nombre", "bloqueo", "bloqueo_en", "de_jefatura", "fechas_objetivo"] as const;

/** Devuelve la fila a su estado anterior (hecha, bloqueo, hilo de notas) tras crearla de nuevo. */
function aplicarEstado(db: DB, id: string, r: Partial<EstadoSubtarea>): void {
  const cols = COLUMNAS_ESTADO.filter((c) => r[c] !== undefined);
  if (cols.length > 0) {
    const valores = Object.fromEntries(cols.map((c) => [c, r[c]]));
    db.prepare(`UPDATE subtareas SET ${cols.map((c) => `${c} = @${c}`).join(", ")} WHERE id = @id`).run({ ...valores, id });
  }
  const insertar = db.prepare("INSERT INTO subtarea_mensajes (id, subtarea_id, autor_nombre, de_jefatura, texto, creado_en) VALUES (?, ?, ?, ?, ?, ?)");
  for (const m of r.mensajes ?? []) insertar.run(randomUUID(), id, m.autor_nombre, m.de_jefatura ? 1 : 0, m.texto, m.creado_en);
}

/** La fila que «Deshacer» necesita para volver a crear la subtarea, con su hilo. undefined si no existe. */
function leerBorrada(db: DB, id: string, usuarioId?: string): SubtareaBorrada | undefined {
  const fila = db
    .prepare(
      `SELECT id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, hecha_en, hecha_por_nombre, bloqueo, bloqueo_en, creado_por_nombre, de_jefatura, fechas_objetivo
       FROM subtareas WHERE id = ?${usuarioId === undefined ? "" : " AND usuario_id = ?"}`,
    )
    .get(...(usuarioId === undefined ? [id] : [id, usuarioId])) as Omit<SubtareaBorrada, "mensajes"> | undefined;
  if (!fila) return undefined;
  const mensajes = (mensajesPorSubtarea(db, "s.id = ?", id).get(id) ?? []).map(({ id: _id, ...m }) => m);
  return { ...fila, mensajes };
}

/** Largo máximo de un mensaje del hilo de notas. */
export const MAX_MENSAJE = 500;

/**
 * Agrega un mensaje al hilo de la subtarea. La jefatura escribe en cualquiera; la persona (`usuarioId`) solo en las suyas.
 * Devuelve el mensaje creado.
 */
export function escribirMensajeSubtarea(
  db: DB,
  id: string,
  autor: { nombre: string },
  deJefatura: boolean,
  texto: string,
  ahora: string,
  usuarioId?: string,
): MensajeSubtarea {
  const existe = usuarioId === undefined
    ? db.prepare("SELECT 1 FROM subtareas WHERE id = ?").get(id)
    : db.prepare("SELECT 1 FROM subtareas WHERE id = ? AND usuario_id = ?").get(id, usuarioId);
  if (!existe) throw new ErrorGantt(404, "Subtarea no encontrada");
  const t = texto.trim();
  if (t === "") throw new ErrorGantt(400, "Escribe el mensaje");
  if (t.length > MAX_MENSAJE) throw new ErrorGantt(400, `El mensaje admite hasta ${MAX_MENSAJE} caracteres`);
  const m: MensajeSubtarea = { id: randomUUID(), autor_nombre: autor.nombre, de_jefatura: deJefatura, texto: t, creado_en: ahora };
  db.prepare("INSERT INTO subtarea_mensajes (id, subtarea_id, autor_nombre, de_jefatura, texto, creado_en) VALUES (?, ?, ?, ?, ?, ?)").run(
    m.id,
    id,
    m.autor_nombre,
    deJefatura ? 1 : 0,
    m.texto,
    m.creado_en,
  );
  return m;
}

export interface EntradaSubtarea {
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
}

/** Con «mismas fechas del objetivo» mandan las fechas vigentes del objetivo, no las recibidas. */
function conFechasDelObjetivo(e: EntradaSubtarea, objetivo: { fecha_inicio: string; fecha_termino: string }, igual: boolean): EntradaSubtarea {
  return igual ? { nombre: e.nombre, fecha_inicio: objetivo.fecha_inicio, fecha_termino: objetivo.fecha_termino } : e;
}

/** Una subtarea nunca existe sin nombre (1–120), inicio y término, y cae dentro de las fechas del objetivo. */
export function validarSubtarea(e: EntradaSubtarea, objetivo: { fecha_inicio: string; fecha_termino: string }): string {
  const nombre = e.nombre.trim();
  if (!nombre) throw new ErrorGantt(400, "El nombre es obligatorio");
  if (nombre.length > 120) throw new ErrorGantt(400, "El nombre admite hasta 120 caracteres");
  if (!esFechaValida(e.fecha_inicio) || !esFechaValida(e.fecha_termino)) throw new ErrorGantt(400, "Fecha inválida");
  if (e.fecha_termino < e.fecha_inicio) throw new ErrorGantt(400, "El término no puede ser anterior al inicio");
  if (e.fecha_inicio < objetivo.fecha_inicio || e.fecha_termino > objetivo.fecha_termino)
    throw new ErrorGantt(400, "Las fechas deben quedar dentro del objetivo");
  return nombre;
}

export interface SubtareaPersona {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  hecha: boolean;
  bloqueo: string | null;
  /** Hilo de notas con la jefatura; del más antiguo al más reciente. */
  mensajes: MensajeSubtarea[];
  de_jefatura: boolean;
  creado_por_nombre: string;
  /** «Informe Objetivo»: lo agrega la aplicación; no se edita ni se elimina. */
  informe: boolean;
}

export interface ObjetivoPersona {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  fase: "plan" | "curso" | "cerrado";
  comenzado_en: string | null;
  cerrado_en: string | null;
  subtareas: SubtareaPersona[];
  /** Nombres de las otras personas de la empresa asignadas al mismo objetivo. */
  compartido_con: string[];
  /** El objetivo anterior de la persona que sigue sin cerrarse y con cuántas subtareas pendientes; null si no hay. */
  anterior_pendiente: { nombre: string; faltan: number } | null;
}

/** Días que un objetivo cerrado sigue visible para la persona. */
const DIAS_CERRADO_VISIBLE = 7;

/** Objetivos de la persona: no cerrados, más los cerrados hace como mucho 7 días; solo sus propias subtareas. */
export function objetivosDePersona(db: DB, usuarioId: string, ahora: string): ObjetivoPersona[] {
  const limite = new Date(Date.parse(ahora) - DIAS_CERRADO_VISIBLE * 86_400_000).toISOString();
  const objetivos = db
    .prepare(
      `SELECT o.id, o.nombre, o.fecha_inicio, o.fecha_termino, op.fase, op.comenzado_en, op.cerrado_en
       FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
       WHERE op.usuario_id = ? AND (op.fase <> 'cerrado' OR op.cerrado_en >= ?)
       ORDER BY o.fecha_inicio, o.fecha_termino, o.creado_en, o.id`,
    )
    .all(usuarioId, limite) as Omit<ObjetivoPersona, "subtareas" | "anterior_pendiente" | "compartido_con">[];
  const subs = db
    .prepare(
      `SELECT id, objetivo_id, nombre, fecha_inicio, fecha_termino, hecha_en, bloqueo, de_jefatura, creado_por_nombre, informe
       FROM subtareas WHERE usuario_id = ? ORDER BY informe, fecha_inicio, fecha_termino, creado_en, id`,
    )
    .all(usuarioId) as (Omit<SubtareaPersona, "hecha" | "de_jefatura" | "informe" | "mensajes"> & { objetivo_id: string; hecha_en: string | null; de_jefatura: number; informe: number })[];
  const hilos = mensajesPorSubtarea(db, "s.usuario_id = ?", usuarioId);
  const porObjetivo = new Map<string, SubtareaPersona[]>();
  for (const { objetivo_id, hecha_en, de_jefatura, informe, ...s } of subs) {
    const fila = { ...s, hecha: hecha_en !== null, de_jefatura: de_jefatura === 1, informe: informe === 1, mensajes: hilos.get(s.id) ?? [] };
    const l = porObjetivo.get(objetivo_id);
    if (l) l.push(fila);
    else porObjetivo.set(objetivo_id, [fila]);
  }
  const otros = db
    .prepare(
      `SELECT op.objetivo_id, u.nombre FROM objetivo_personas op JOIN usuarios u ON u.id = op.usuario_id
       WHERE op.usuario_id <> ? AND op.objetivo_id IN (SELECT objetivo_id FROM objetivo_personas WHERE usuario_id = ?)
       ORDER BY u.nombre COLLATE NOCASE, u.id`,
    )
    .all(usuarioId, usuarioId) as { objetivo_id: string; nombre: string }[];
  const conQuien = new Map<string, string[]>();
  for (const { objetivo_id, nombre } of otros) conQuien.set(objetivo_id, [...(conQuien.get(objetivo_id) ?? []), nombre]);
  return objetivos.map((o) => ({ ...o, subtareas: porObjetivo.get(o.id) ?? [], compartido_con: conQuien.get(o.id) ?? [], anterior_pendiente: anteriorPendiente(db, usuarioId, o.id) }));
}

export interface ObjetivoEntregado {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  cerrado_en: string;
  subtareas: number;
}

/** Objetivos que la persona ya entregó (fase cerrado), el más reciente primero. */
export function objetivosEntregados(db: DB, usuarioId: string): ObjetivoEntregado[] {
  return db
    .prepare(
      `SELECT o.id, o.nombre, o.fecha_inicio, o.fecha_termino, op.cerrado_en,
              (SELECT COUNT(*) FROM subtareas s WHERE s.objetivo_id = o.id AND s.usuario_id = op.usuario_id) AS subtareas
       FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
       WHERE op.usuario_id = ? AND op.fase = 'cerrado' AND op.cerrado_en IS NOT NULL
       ORDER BY op.cerrado_en DESC, o.id`,
    )
    .all(usuarioId) as ObjetivoEntregado[];
}

/** Objetivo de la persona con la fecha de inicio anterior más cercana que tiene subtareas suyas y no está cerrado. */
export function anteriorPendiente(db: DB, usuarioId: string, objetivoId: string): { nombre: string; faltan: number } | null {
  const a = db
    .prepare(
      `SELECT o.nombre, op.fase,
              (SELECT COUNT(*) FROM subtareas s WHERE s.objetivo_id = o.id AND s.usuario_id = op.usuario_id AND s.hecha_en IS NULL) AS faltan
       FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
       WHERE op.usuario_id = @u AND o.id <> @id
         AND o.fecha_inicio < (SELECT fecha_inicio FROM objetivos WHERE id = @id)
         AND EXISTS (SELECT 1 FROM subtareas s WHERE s.objetivo_id = o.id AND s.usuario_id = op.usuario_id)
       ORDER BY o.fecha_inicio DESC, o.creado_en DESC, o.id DESC LIMIT 1`,
    )
    .get({ u: usuarioId, id: objetivoId }) as { nombre: string; fase: string; faltan: number } | undefined;
  return a && a.fase !== "cerrado" ? { nombre: a.nombre, faltan: a.faltan } : null;
}

/** Color de la persona en la carta: el que se le guardó al crearla. */
export function colorDeUsuario(db: DB, usuarioId: string): ColorPersona {
  const f = db.prepare("SELECT color FROM usuarios WHERE id = ?").get(usuarioId) as { color: string | null } | undefined;
  return colorGuardado(f?.color);
}

function asignacion(db: DB, objetivoId: string, usuarioId: string) {
  const o = db
    .prepare(
      `SELECT o.fecha_inicio, o.fecha_termino, op.fase FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
       WHERE op.objetivo_id = ? AND op.usuario_id = ?`,
    )
    .get(objetivoId, usuarioId) as { fecha_inicio: string; fecha_termino: string; fase: string } | undefined;
  if (!o) throw new ErrorGantt(404, "Objetivo no encontrado");
  if (o.fase === "cerrado") throw new ErrorGantt(409, "Este objetivo ya está cerrado");
  return o;
}

export const NOMBRE_INFORME = "Informe Objetivo";

/**
 * Cada persona con subtareas en un objetivo tiene además su «Informe Objetivo», con las fechas del objetivo: se agrega con
 * la primera subtarea y se va con la última. Con la fase cerrada no se agrega. Se llama tras crear, borrar o reabrir.
 */
function sincronizarInforme(db: DB, objetivoId: string, usuarioId: string): void {
  const c = db
    .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(informe), 0) AS informes FROM subtareas WHERE objetivo_id = ? AND usuario_id = ?")
    .get(objetivoId, usuarioId) as { total: number; informes: number };
  if (c.total === c.informes) {
    db.prepare("DELETE FROM subtareas WHERE objetivo_id = ? AND usuario_id = ? AND informe = 1").run(objetivoId, usuarioId);
  } else if (c.informes === 0) {
    db.prepare(
      `INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre, fechas_objetivo, informe)
       SELECT ?, o.id, op.usuario_id, ?, o.fecha_inicio, o.fecha_termino, 'Aether Ops', 1, 1
       FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
       WHERE op.objetivo_id = ? AND op.usuario_id = ? AND op.fase <> 'cerrado'`,
    ).run(randomUUID(), NOMBRE_INFORME, objetivoId, usuarioId);
  }
}

function exigirNoInforme(db: DB, id: string): void {
  if (db.prepare("SELECT 1 FROM subtareas WHERE id = ? AND informe = 1").get(id))
    throw new ErrorGantt(409, "El Informe Objetivo es obligatorio: no se edita ni se elimina");
}

export function crearSubtarea(
  db: DB,
  objetivoId: string,
  persona: { id: string; nombre: string },
  entrada: EntradaSubtarea,
  restaurar?: Partial<EstadoSubtarea>,
): string {
  const o = asignacion(db, objetivoId, persona.id);
  const e = conFechasDelObjetivo(entrada, o, restaurar?.fechas_objetivo === 1);
  const nombre = validarSubtarea(e, o);
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(
      "INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre, de_jefatura) VALUES (?, ?, ?, ?, ?, ?, ?, 0)",
    ).run(id, objetivoId, persona.id, nombre, e.fecha_inicio, e.fecha_termino, restaurar?.creado_por_nombre ?? persona.nombre);
    if (restaurar) aplicarEstado(db, id, restaurar);
    sincronizarInforme(db, objetivoId, persona.id);
  })();
  return id;
}

function subtareaPropia(db: DB, id: string, usuarioId: string): string {
  const s = db.prepare("SELECT objetivo_id FROM subtareas WHERE id = ? AND usuario_id = ?").get(id, usuarioId) as { objetivo_id: string } | undefined;
  if (!s) throw new ErrorGantt(404, "Subtarea no encontrada");
  return s.objetivo_id;
}

export function cambiarSubtarea(db: DB, id: string, usuarioId: string, e: EntradaSubtarea): void {
  const o = asignacion(db, subtareaPropia(db, id, usuarioId), usuarioId);
  exigirNoInforme(db, id);
  const nombre = validarSubtarea(e, o);
  // Al elegir otras fechas la subtarea deja de seguir las del objetivo; cambiar solo el nombre no la suelta.
  db.prepare(
    `UPDATE subtareas SET nombre = @nombre, fecha_inicio = @inicio, fecha_termino = @termino,
            fechas_objetivo = CASE WHEN fecha_inicio = @inicio AND fecha_termino = @termino THEN fechas_objetivo ELSE 0 END
     WHERE id = @id`,
  ).run({ nombre, inicio: e.fecha_inicio, termino: e.fecha_termino, id });
}

function quitarSubtarea(db: DB, fila: SubtareaBorrada): void {
  db.transaction(() => {
    db.prepare("DELETE FROM subtareas WHERE id = ?").run(fila.id);
    sincronizarInforme(db, fila.objetivo_id, fila.usuario_id);
  })();
}

/** Borra una subtarea propia y devuelve la fila borrada, para poder deshacer. */
export function borrarSubtarea(db: DB, id: string, usuarioId: string): SubtareaBorrada {
  asignacion(db, subtareaPropia(db, id, usuarioId), usuarioId);
  exigirNoInforme(db, id);
  const fila = leerBorrada(db, id, usuarioId)!;
  quitarSubtarea(db, fila);
  return fila;
}

// ───────────────────────────── Comenzar, marcar y cerrar ─────────────────────────────

/** Comenzar: plan → curso, desde la fecha de inicio y con al menos una subtarea propia. */
export function comenzarObjetivo(db: DB, objetivoId: string, usuarioId: string, hoy: string, ahora: string): void {
  const o = asignacion(db, objetivoId, usuarioId);
  if (o.fase === "curso") throw new ErrorGantt(409, "Este objetivo ya comenzó");
  if (hoy < o.fecha_inicio) throw new ErrorGantt(409, `Podrás comenzar el ${fechaCorta(o.fecha_inicio)}`);
  const n = db.prepare("SELECT COUNT(*) AS n FROM subtareas WHERE objetivo_id = ? AND usuario_id = ?").get(objetivoId, usuarioId) as { n: number };
  if (n.n === 0) throw new ErrorGantt(409, "Agrega una subtarea para comenzar");
  db.prepare("UPDATE objetivo_personas SET fase = 'curso', comenzado_en = ? WHERE objetivo_id = ? AND usuario_id = ?").run(ahora, objetivoId, usuarioId);
}

/** Cerrar: curso → cerrado, solo con todas las subtareas propias hechas (y al menos una). */
export function cerrarObjetivo(db: DB, objetivoId: string, usuarioId: string, ahora: string): void {
  const o = asignacion(db, objetivoId, usuarioId);
  if (o.fase === "plan") throw new ErrorGantt(409, "Aún no comienza este objetivo");
  const c = db
    .prepare("SELECT COUNT(*) AS total, COUNT(hecha_en) AS hechas FROM subtareas WHERE objetivo_id = ? AND usuario_id = ?")
    .get(objetivoId, usuarioId) as { total: number; hechas: number };
  if (c.total === 0) throw new ErrorGantt(409, "Agrega una subtarea para cerrar");
  const faltan = c.total - c.hechas;
  if (faltan > 0) throw new ErrorGantt(409, faltan === 1 ? "Falta 1 subtarea para cerrar" : `Faltan ${faltan} subtareas para cerrar`);
  db.prepare("UPDATE objetivo_personas SET fase = 'cerrado', cerrado_en = ? WHERE objetivo_id = ? AND usuario_id = ?").run(ahora, objetivoId, usuarioId);
}

/** Marcar o desmarcar una subtarea propia: solo con el objetivo en curso. Marcarla quita el bloqueo. */
export function marcarSubtarea(db: DB, id: string, usuario: { id: string; nombre: string }, hecha: boolean, ahora: string): void {
  const o = asignacion(db, subtareaPropia(db, id, usuario.id), usuario.id);
  if (o.fase === "plan") throw new ErrorGantt(409, "Aún no comienza este objetivo");
  if (hecha)
    db.prepare("UPDATE subtareas SET hecha_en = ?, hecha_por_nombre = ?, bloqueo = NULL, bloqueo_en = NULL WHERE id = ?").run(ahora, usuario.nombre, id);
  else db.prepare("UPDATE subtareas SET hecha_en = NULL, hecha_por_nombre = NULL WHERE id = ?").run(id);
}

/** Declarar, cambiar o quitar el bloqueo («No puedo avanzar») de una subtarea propia sin hacer, con el objetivo en plan o curso. */
export function cambiarBloqueoSubtarea(db: DB, id: string, usuarioId: string, bloqueo: string | null, ahora: string): void {
  const objetivoId = subtareaPropia(db, id, usuarioId);
  asignacion(db, objetivoId, usuarioId);
  const s = db.prepare("SELECT hecha_en FROM subtareas WHERE id = ?").get(id) as { hecha_en: string | null };
  if (s.hecha_en !== null) throw new ErrorGantt(409, "La subtarea ya está hecha");
  const motivo = bloqueo === null ? "" : bloqueo.trim();
  if (motivo.length > 280) throw new ErrorGantt(400, "El motivo admite hasta 280 caracteres");
  if (motivo === "") db.prepare("UPDATE subtareas SET bloqueo = NULL, bloqueo_en = NULL WHERE id = ?").run(id);
  else db.prepare("UPDATE subtareas SET bloqueo = ?, bloqueo_en = ? WHERE id = ?").run(motivo, ahora, id);
}

export interface ResumenObjetivos {
  pendientes: number;
  listas: number;
  total: number;
  /** % de subtareas listas; null si no hay subtareas. */
  pct: number | null;
  /** Primero la subtarea atrasada más antigua; si no hay, la que vence antes. */
  proxima: { nombre: string; fecha: string; atrasada: boolean; bloqueada: boolean } | null;
  atrasadas: number;
  /** Subtareas pendientes con aviso de bloqueo (en objetivos en curso). */
  bloqueadas: number;
  /** Objetivos en fase «Arma tu plan». */
  porPlanificar: number;
  /** Objetivos entregados que la persona aún ve. */
  entregados: number;
  desglose: { nombre: string; pendientes: number }[];
  /** Frases que describen el estado real de la persona bajo el número de pendientes. */
  descripcion: string[];
}

/** Resumen de la tarjeta «Resumen»: subtareas y avance de los objetivos en curso, más lo que está por planificar y lo entregado. */
export function resumenObjetivos(objetivos: ObjetivoPersona[], hoy: string): ResumenObjetivos {
  const enCurso = objetivos.filter((o) => o.fase === "curso");
  let listas = 0;
  let total = 0;
  let atrasadas = 0;
  let bloqueadas = 0;
  let proxima: ResumenObjetivos["proxima"] = null;
  const desglose = enCurso.map((o) => {
    let pendientes = 0;
    for (const s of o.subtareas) {
      total++;
      if (s.hecha) {
        listas++;
        continue;
      }
      pendientes++;
      const atrasada = s.fecha_termino < hoy;
      const bloqueada = s.bloqueo !== null;
      if (atrasada) atrasadas++;
      if (bloqueada) bloqueadas++;
      if (!proxima || (atrasada && !proxima.atrasada) || (atrasada === proxima.atrasada && s.fecha_termino < proxima.fecha))
        proxima = { nombre: s.nombre, fecha: s.fecha_termino, atrasada, bloqueada };
    }
    return { nombre: o.nombre, pendientes };
  });
  const porPlanificar = objetivos.filter((o) => o.fase === "plan").length;
  const entregados = objetivos.filter((o) => o.fase === "cerrado").length;
  const descripcion: string[] = [];
  if (enCurso.length === 0) descripcion.push(porPlanificar > 0 ? `Sin objetivo en curso · ${porPlanificar} por planificar` : "Sin objetivo en curso");
  else descripcion.push(enCurso.length === 1 ? "en tu objetivo en curso" : `en tus ${enCurso.length} objetivos en curso`);
  if (entregados > 0) descripcion.push(entregados === 1 ? "Entregaste 1 objetivo" : `Entregaste ${entregados} objetivos`);
  if (bloqueadas > 0) descripcion.push(bloqueadas === 1 ? "1 bloqueada" : `${bloqueadas} bloqueadas`);
  return {
    pendientes: total - listas,
    listas,
    total,
    pct: total ? Math.round((listas / total) * 100) : null,
    proxima,
    atrasadas,
    bloqueadas,
    porPlanificar,
    entregados,
    desglose,
    descripcion,
  };
}

/** Carga de «Mis objetivos»: los objetivos de la persona, su color y los feriados del rango. */
export function cargaMisObjetivos(db: DB, usuarioId: string) {
  const objetivos = objetivosDePersona(db, usuarioId, ahoraIso());
  const feriados = objetivos.length
    ? feriadosEntre(
        db,
        objetivos.reduce((m, o) => (o.fecha_inicio < m ? o.fecha_inicio : m), objetivos[0].fecha_inicio),
        objetivos.reduce((m, o) => (o.fecha_termino > m ? o.fecha_termino : m), objetivos[0].fecha_termino),
      )
    : [];
  const hoy = hoyLocal();
  // Proyecto de Overleaf que cada persona copia para su informe. Va por entorno y no en el código: el repositorio es público.
  const plantilla_informe = process.env.INFORME_PLANTILLA_URL?.trim() || null;
  return { hoy, color: colorDeUsuario(db, usuarioId), feriados, objetivos, resumen: resumenObjetivos(objetivos, hoy), plantilla_informe };
}

// ───────────────────────────── Subtareas desde el admin ─────────────────────────────

/**
 * Agrega la misma subtarea a varias personas del objetivo: cada una recibe la suya, con su propio avance, bloqueo e hilo
 * de notas. Todas o ninguna. Devuelve los ids en el orden de `usuarioIds`.
 */
export function crearSubtareasAdmin(
  db: DB,
  objetivoId: string,
  usuarioIds: string[],
  e: EntradaSubtarea,
  admin: { nombre: string },
  opciones: { fechasObjetivo?: boolean; restaurar?: Partial<EstadoSubtarea> } = {},
): string[] {
  return db.transaction(() =>
    usuarioIds.map((u) => crearSubtareaAdmin(db, objetivoId, u, e, admin, opciones.restaurar, opciones.fechasObjetivo)),
  )();
}

/**
 * Agrega una subtarea para una persona del objetivo. Si su fase estaba cerrada, vuelve a `curso`. Con `fechasObjetivo`
 * usa las fechas del objetivo y las sigue cuando cambian.
 */
export function crearSubtareaAdmin(
  db: DB,
  objetivoId: string,
  usuarioId: string,
  entrada: EntradaSubtarea,
  admin: { nombre: string },
  restaurar?: Partial<EstadoSubtarea>,
  fechasObjetivo = restaurar?.fechas_objetivo === 1,
): string {
  const o = db.prepare("SELECT fecha_inicio, fecha_termino FROM objetivos WHERE id = ?").get(objetivoId) as
    | { fecha_inicio: string; fecha_termino: string }
    | undefined;
  if (!o) throw new ErrorGantt(404, "Objetivo no encontrado");
  const e = conFechasDelObjetivo(entrada, o, fechasObjetivo);
  const nombre = validarSubtarea(e, o);
  const op = db.prepare("SELECT fase FROM objetivo_personas WHERE objetivo_id = ? AND usuario_id = ?").get(objetivoId, usuarioId) as
    | { fase: string }
    | undefined;
  if (!op) throw new ErrorGantt(400, "La persona no participa en este objetivo");
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(
      "INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre, de_jefatura, fechas_objetivo) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
    ).run(id, objetivoId, usuarioId, nombre, e.fecha_inicio, e.fecha_termino, restaurar?.creado_por_nombre ?? admin.nombre, fechasObjetivo ? 1 : 0);
    // Deshacer devuelve la fila como estaba: no reabre un objetivo que se cerró con ella.
    if (restaurar) aplicarEstado(db, id, restaurar);
    else reabrirSiCerrado(db, objetivoId, usuarioId);
    sincronizarInforme(db, objetivoId, usuarioId);
  })();
  return id;
}

function reabrirSiCerrado(db: DB, objetivoId: string, usuarioId: string): void {
  db.prepare("UPDATE objetivo_personas SET fase = 'curso', cerrado_en = NULL WHERE objetivo_id = ? AND usuario_id = ? AND fase = 'cerrado'").run(
    objetivoId,
    usuarioId,
  );
}

export interface CambioSubtareaAdmin {
  hecha?: boolean;
}

/** Marca o desmarca la subtarea. Las notas van en su hilo (escribirMensajeSubtarea). */
export function cambiarSubtareaAdmin(db: DB, id: string, c: CambioSubtareaAdmin, admin: { nombre: string }, ahora: string): void {
  const s = db
    .prepare(
      `SELECT s.objetivo_id, s.usuario_id, op.fase FROM subtareas s
       JOIN objetivo_personas op ON op.objetivo_id = s.objetivo_id AND op.usuario_id = s.usuario_id WHERE s.id = ?`,
    )
    .get(id) as { objetivo_id: string; usuario_id: string; fase: string } | undefined;
  if (!s) throw new ErrorGantt(404, "Subtarea no encontrada");
  if (c.hecha === true && s.fase === "plan") throw new ErrorGantt(409, "Aún no comienza este objetivo");
  db.transaction(() => {
    if (c.hecha === true) {
      db.prepare(
        "UPDATE subtareas SET hecha_en = COALESCE(hecha_en, ?), hecha_por_nombre = CASE WHEN hecha_en IS NULL THEN ? ELSE hecha_por_nombre END, bloqueo = NULL, bloqueo_en = NULL WHERE id = ?",
      ).run(ahora, admin.nombre, id);
    } else if (c.hecha === false) {
      db.prepare("UPDATE subtareas SET hecha_en = NULL, hecha_por_nombre = NULL WHERE id = ?").run(id);
      reabrirSiCerrado(db, s.objetivo_id, s.usuario_id);
      sincronizarInforme(db, s.objetivo_id, s.usuario_id);
    }
  })();
}

/** Borra la subtarea y devuelve la fila borrada, para poder deshacer. */
export function borrarSubtareaAdmin(db: DB, id: string): SubtareaBorrada {
  const fila = leerBorrada(db, id);
  if (!fila) throw new ErrorGantt(404, "Subtarea no encontrada");
  exigirNoInforme(db, id);
  quitarSubtarea(db, fila);
  return fila;
}

// ───────────────────────────── Capa de standup sobre la carta ─────────────────────────────

export interface PersonaGantt {
  id: string;
  nombre: string;
  color: ColorPersona;
  ausente: { motivo: string | null } | null;
  total: number;
  entregadas: number;
  atrasado: boolean;
  bloqueo: boolean;
}

export interface KpisGantt {
  ausentes: { cantidad: number; detalle: { nombre: string; motivo: string | null }[] };
  subtareas_atrasadas: { cantidad: number; nombres: string[] };
  con_bloqueo: { cantidad: number; nombres: string[] };
  objetivos_atrasados: { cantidad: number; nombres: string[] };
}

/**
 * Carta con su capa de standup. `ids` = personas del alcance (null: todo el equipo activo).
 * Con alcance acotado solo quedan esas personas, sus subtareas y los objetivos donde participa alguna.
 * El color es la posición en todo el equipo activo; contadores y KPIs no se limitan a la ventana.
 * Sin ventana (`v` null) van todos los objetivos del alcance.
 * `persona` (filtro de la vista): los KPIs cuentan solo a esa persona; si no está en el alcance se ignora. El equipo y los objetivos no cambian.
 */
export function cartaStandup(db: DB, hoy: string, v: { desde: string; hasta: string } | null, ids: Set<string> | null, persona: string | null = null) {
  // Las asignaciones que heredó un administrador (cuenta eliminada) también son personas de la carta, tras el equipo.
  const heredadas = db
    .prepare(
      `SELECT DISTINCT u.id, u.nombre, u.email, u.creado_en, u.color FROM usuarios u
       JOIN objetivo_personas op ON op.usuario_id = u.id WHERE u.admin_id IS NOT NULL ORDER BY u.nombre COLLATE NOCASE`,
    )
    .all() as Persona[];
  const activos = [...equipoActivo(db), ...heredadas.map((h) => ({ ...h, nombre: `${h.nombre} (heredada)` }))];
  const enAlcance = (id: string) => !ids || ids.has(id);
  const nombres = new Map(activos.map((p) => [p.id, p.nombre]));
  const restringir = (os: Objetivo[]): Objetivo[] =>
    ids
      ? os
          .filter((o) => o.personas.some(enAlcance))
          .map((o) => ({ ...o, personas: o.personas.filter(enAlcance), subtareas: o.subtareas.filter((s) => enAlcance(s.usuario_id)) }))
      : os;
  const todos = restringir(leerObjetivos(db, hoy));
  const objetivos = v ? restringir(leerObjetivos(db, hoy, v)) : todos;

  const ooo = db.prepare("SELECT motivo FROM ausencias_ooo WHERE usuario_id = ? AND fecha = ? AND dia_completo = 1");
  const subs = todos.flatMap((o) => o.subtareas);
  const equipo: PersonaGantt[] = activos
    .filter((p) => enAlcance(p.id))
    .map((p) => {
      const mias = subs.filter((s) => s.usuario_id === p.id);
      const a = ooo.get(p.id, hoy) as { motivo: string | null } | undefined;
      return {
        id: p.id,
        nombre: p.nombre,
        color: colorGuardado(p.color),
        ausente: a ? { motivo: a.motivo || null } : null,
        total: mias.length,
        entregadas: mias.filter((s) => s.hecha).length,
        atrasado: mias.some((s) => !s.hecha && s.fecha_termino < hoy),
        bloqueo: mias.some((s) => !s.hecha && s.bloqueo !== null),
      };
    });

  const foco = persona && equipo.some((p) => p.id === persona) ? persona : null;
  const subsK = foco ? subs.filter((s) => s.usuario_id === foco) : subs;
  const equipoK = foco ? equipo.filter((p) => p.id === foco) : equipo;
  const objetivosK = foco
    ? todos.filter((o) => o.personas.includes(foco) || o.subtareas.some((s) => s.usuario_id === foco)).map((o) => ({ ...o, subtareas: o.subtareas.filter((s) => s.usuario_id === foco) }))
    : todos;
  const tarde = subsK.filter((s) => !s.hecha && s.fecha_termino < hoy);
  const unicos = (xs: string[]) => [...new Set(xs)];
  const personasTarde = unicos(tarde.map((s) => nombres.get(s.usuario_id) ?? "").filter(Boolean));
  const bloqueados = equipoK.filter((p) => p.bloqueo).map((p) => p.nombre);
  const objAtrasados = objetivosK.filter((o) => objetivoAtrasado(o.fecha_termino, hoy, o.subtareas)).map((o) => o.nombre);
  const ausentes = equipoK.filter((p) => p.ausente);
  const kpis: KpisGantt = {
    ausentes: { cantidad: ausentes.length, detalle: ausentes.map((p) => ({ nombre: p.nombre, motivo: p.ausente!.motivo })) },
    subtareas_atrasadas: { cantidad: tarde.length, nombres: personasTarde },
    con_bloqueo: { cantidad: bloqueados.length, nombres: bloqueados },
    objetivos_atrasados: { cantidad: objAtrasados.length, nombres: objAtrasados },
  };
  return { equipo, objetivos, kpis };
}
