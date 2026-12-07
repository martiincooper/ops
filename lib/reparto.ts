/**
 * Reparte un monto en CLP en partes iguales entre n proyectos (sin decimales).
 * El resto se asigna de a $1 a los primeros, así la suma es siempre exactamente el monto.
 */
export function repartirMonto(monto: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(monto / n);
  const resto = monto - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));
}

/**
 * Reparte un monto entero en proporción a `pesos` (enteros ≥ 0). Lo que sobra por el redondeo va de a 1 a las partes
 * con mayor resto (si empatan, a las primeras), así la suma es siempre exactamente el monto. Si los pesos ya suman el
 * monto, cada parte es su peso. Con pesos en cero, partes iguales.
 */
export function repartirProporcional(monto: number, pesos: number[]): number[] {
  const suma = pesos.reduce((a, b) => a + b, 0);
  if (suma <= 0) return repartirMonto(monto, pesos.length);
  // BigInt: monto × peso puede pasar de 2^53 (montos hasta mil millones, pesos en centavos de dólar)
  const total = BigInt(monto);
  const divisor = BigInt(suma);
  const partes = pesos.map((p) => Number((total * BigInt(p)) / divisor));
  const restos = pesos.map((p, i) => ({ i, resto: (total * BigInt(p)) % divisor }));
  restos.sort((a, b) => (a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1));
  let falta = monto - partes.reduce((a, b) => a + b, 0);
  for (const { i } of restos) {
    if (falta-- <= 0) break;
    partes[i]++;
  }
  return partes;
}

/**
 * Lo que le toca a cada proyecto de una compra, en pesos. `pesos` = lo asignado de la compra a cada proyecto (reparto
 * por montos): la compra se reparte en esa proporción y los extras (envío + impuesto) en partes iguales. Sin `pesos`,
 * el total (compra + extras) se reparte en partes iguales entre `n` proyectos. La suma es siempre compra + extras.
 */
export function partesPorProyecto(compra: number, extras: number, pesos: number[] | null, n = pesos?.length ?? 0): number[] {
  if (!pesos) return repartirMonto(compra + extras, n);
  const deExtras = repartirMonto(extras, pesos.length);
  return repartirProporcional(compra, pesos).map((c, i) => c + deExtras[i]);
}

/**
 * Desglose del costo recurrente de un periodo por tipo: montos y porcentajes enteros que suman exactamente el total
 * redondeado y 100 (mayor resto), en proporción a `pesos` (p. ej. el costo anual de cada tipo).
 */
export function desgloseRecurrente(total: number, pesos: number[]): { montos: number[]; pct: number[] } {
  const suma = pesos.reduce((a, b) => a + b, 0);
  if (suma <= 0) return { montos: pesos.map(() => 0), pct: pesos.map(() => 0) };
  return { montos: repartirProporcional(Math.round(total), pesos), pct: repartirProporcional(100, pesos) };
}

/**
 * Pone los proyectos de una compra en orden de código (el de chips, filas y listas) llevando consigo sus `pesos`.
 * Así el peso que sobra de un reparto en partes iguales siempre va al primer proyecto por código.
 */
export function ordenarPorCodigo(proyectos: { id: string; codigo: string }[], pesos: number[] | null = null) {
  const orden = proyectos.map((p, i) => ({ id: p.id, codigo: p.codigo, peso: pesos ? pesos[i] : 0 }));
  orden.sort((a, b) => (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  return { ids: orden.map((o) => o.id), pesos: pesos ? orden.map((o) => o.peso) : null };
}
