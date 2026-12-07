// Fechas de negocio en la zona horaria de la empresa (por defecto America/Santiago).
// Nunca usar toISOString().split("T")[0] para "hoy": eso es la fecha UTC.

export const TZ_NEGOCIO = process.env.TZ_NEGOCIO || "America/Santiago";


const fmtFecha = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ_NEGOCIO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const fmtHora = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ_NEGOCIO,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Instante actual como ISO-8601 UTC (con Z). */
export function ahoraIso(): string {
  return new Date().toISOString();
}

/** Fecha local (YYYY-MM-DD) de un instante. */
export function fechaLocal(instante: Date | string = new Date()): string {
  const d = typeof instante === "string" ? new Date(instante) : instante;
  return fmtFecha.format(d);
}

/** Hora local (HH:MM) de un instante. */
export function horaLocal(instante: Date | string): string {
  const d = typeof instante === "string" ? new Date(instante) : instante;
  return fmtHora.format(d);
}

const MESES_ABREV = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const fmtPartes = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Instante almacenado → Date. Un valor sin desplazamiento ("2026-12-07 13:06:00", como deja
 * SQLite datetime('now')) es UTC; JavaScript lo leería como hora local del navegador.
 */
export function instanteAlmacenado(valor: string | Date): Date {
  if (valor instanceof Date) return valor;
  const v = valor.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00Z`);
  const iso = v.includes("T") ? v : v.replace(" ", "T");
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`);
}

function partesSantiago(valor: string | Date) {
  const o: Record<string, string> = {};
  for (const p of fmtPartes.formatToParts(instanteAlmacenado(valor))) o[p.type] = p.value;
  return { dia: Number(o.day), mes: MESES_ABREV[Number(o.month) - 1], anio: o.year, hora: `${o.hour}:${o.minute}` };
}

/** Fecha y hora de un instante en America/Santiago: "7 dic, 10:06". */
export function fechaHoraSantiago(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  const d = instanteAlmacenado(valor);
  if (Number.isNaN(d.getTime())) return "—";
  const p = partesSantiago(d);
  return `${p.dia} ${p.mes}, ${p.hora}`;
}

/** Fecha de un instante en America/Santiago: "7 dic 2026". */
export function fechaSantiago(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  const d = instanteAlmacenado(valor);
  if (Number.isNaN(d.getTime())) return "—";
  const p = partesSantiago(d);
  return `${p.dia} ${p.mes} ${p.anio}`;
}

/** Fecha de negocio YYYY-MM-DD (sin desplazar de zona): "7 dic 2026". */
export function fechaNegocio(fecha: string | null | undefined): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return "—";
  const [y, m, d] = fecha.slice(0, 10).split("-").map(Number);
  return `${d} ${MESES_ABREV[m - 1]} ${y}`;
}

export function hoyLocal(): string {
  return fechaLocal(new Date());
}

/** Suma (o resta) días a una fecha YYYY-MM-DD, sin depender de la zona horaria. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Días de calendario de `desde` a `hasta` (negativo si `hasta` es anterior). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);
}

/** 0 = domingo … 6 = sábado */
export function diaSemana(fecha: string): number {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay();
}

export function esFinDeSemana(fecha: string): boolean {
  const d = diaSemana(fecha);
  return d === 0 || d === 6;
}

export function esFechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const d = new Date(`${fecha}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** "Jueves, 1 de octubre" */
export function fechaLarga(fecha: string): string {
  const [, m, d] = fecha.split("-").map(Number);
  return `${DIAS[diaSemana(fecha)]}, ${d} de ${MESES[m - 1]}`;
}

/** "jue 1 oct" */
export function fechaCorta(fecha: string): string {
  const [, m, d] = fecha.split("-").map(Number);
  return `${DIAS[diaSemana(fecha)].slice(0, 3).toLowerCase()} ${d} ${MESES[m - 1].slice(0, 3)}`;
}

/** "lunes 7 de diciembre" */
export function fechaEnPalabras(fecha: string): string {
  const [, m, d] = fecha.split("-").map(Number);
  return `${DIAS[diaSemana(fecha)].toLowerCase()} ${d} de ${MESES[m - 1]}`;
}

/** "23 nov – 4 dic" */
export function rangoCorto(desde: string, hasta: string): string {
  const f = (x: string) => {
    const [, m, d] = x.split("-").map(Number);
    return `${d} ${MESES[m - 1].slice(0, 3).toLowerCase()}`;
  };
  return `${f(desde)} – ${f(hasta)}`;
}

/** "jue 1 oct"; con el año ("jue 1 oct 2027") cuando no es el del `hoy` dado. */
export function fechaCortaAnio(fecha: string, hoy: string): string {
  return fecha.slice(0, 4) === hoy.slice(0, 4) ? fechaCorta(fecha) : `${fechaCorta(fecha)} ${fecha.slice(0, 4)}`;
}

/** Aviso (solo informativo) si el día es feriado o fin de semana; null si es un día hábil. */
export function avisoDiaNoHabil(fecha: string, feriados: { fecha: string; nombre: string }[]): string | null {
  const f = feriados.find((x) => x.fecha === fecha);
  if (f) return `Ese día es feriado (${f.nombre}): no hace falta marcarlo`;
  if (esFinDeSemana(fecha)) return "Ese día es fin de semana: no hace falta marcarlo";
  return null;
}
