// Cupo de archivos de una solicitud (en el navegador y en las pruebas): cuántos caben todavía y qué hacer con un lote.
// Sin "server-only" ni acceso a disco; el servidor sigue validando por contenido y por límite.
/** Archivos que admite una solicitud (el servidor lo reimporta de aquí). */
export const FOTOS_MAX_POR_SOLICITUD = 6;

export interface PlanAdjuntos<T> {
  /** Archivos del lote que caben, en el orden elegido. */
  aceptadas: T[];
  /** Archivos del lote que quedaron fuera por el límite. */
  excedidas: T[];
  /** Cuántos archivos más caben tras aceptar el lote. */
  quedan: number;
  /** Explicación para la persona (null si todo cupo). */
  aviso: string | null;
}

const archivos = (n: number) => `${n} ${n === 1 ? "archivo" : "archivos"}`;

/** Texto de cuántos archivos quedan por adjuntar en el requerimiento. */
export const textoQuedan = (quedan: number) =>
  quedan > 0
    ? `Puedes adjuntar ${archivos(quedan)} más en este requerimiento`
    : `Este requerimiento ya tiene el máximo de ${FOTOS_MAX_POR_SOLICITUD} archivos`;

/** Reparte un lote entre lo que cabe y lo que no, contando los archivos ya enviados y los pendientes en la bandeja. */
export function planificarAdjuntos<T extends { name: string }>(existentes: number, pendientes: number, lote: T[], max = FOTOS_MAX_POR_SOLICITUD): PlanAdjuntos<T> {
  const libres = Math.max(0, max - existentes - pendientes);
  const aceptadas = lote.slice(0, libres);
  const excedidas = lote.slice(libres);
  const quedan = libres - aceptadas.length;
  if (!excedidas.length) return { aceptadas, excedidas, quedan, aviso: null };
  const fuera = excedidas.map((f) => `«${f.name}»`).join(", ");
  const aviso = aceptadas.length
    ? `${textoQuedan(libres)}: se agregaron ${aceptadas.length} y quedaron fuera ${fuera}`
    : `${textoQuedan(libres)}: no se agregó ${fuera}`;
  return { aceptadas, excedidas, quedan, aviso };
}

/** Nombre de archivo entre «» al final de un error del servidor («…(«foto.png»)»); null si el error no nombra uno. */
export function archivoDelError(mensaje: string): string | null {
  const m = /«([^«»]+)»\)?\s*$/.exec(mensaje);
  return m ? m[1] : null;
}
