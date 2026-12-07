// Límite por IP en memoria (un solo contenedor): solo cuentan los intentos de login FALLIDOS.
// El control contra fuerza bruta sobre una cuenta es el bloqueo por cuenta (lib/limites.ts).
export const VENTANA_MS = 15 * 60_000;
export const MAX_POR_IP = 100;
const porIp = new Map<string, { n: number; desde: number }>();

/** Minutos que faltan para que la IP pueda volver a intentar; 0 si no está limitada. */
export function esperaIp(ip: string, ahora = Date.now()): number {
  const e = porIp.get(ip);
  if (!e || ahora - e.desde >= VENTANA_MS || e.n < MAX_POR_IP) return 0;
  return Math.max(1, Math.ceil((e.desde + VENTANA_MS - ahora) / 60_000));
}

export function registrarFalloIp(ip: string, ahora = Date.now()): void {
  if (porIp.size > 10_000) {
    for (const [k, v] of porIp) if (ahora - v.desde >= VENTANA_MS) porIp.delete(k);
  }
  const e = porIp.get(ip);
  if (!e || ahora - e.desde >= VENTANA_MS) porIp.set(ip, { n: 1, desde: ahora });
  else e.n++;
}

export function reiniciarLimiteIp(): void {
  porIp.clear();
}
