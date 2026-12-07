/** Lectura de montos escritos a la chilena: el punto y la coma separan miles; solo 1–2 dígitos al final son decimales. */

export type MonedaMonto = "CLP" | "USD";

export interface MontoLeido {
  /** Pesos enteros (CLP) o centavos de dólar (USD); null si está vacío o hay un error. */
  valor: number | null;
  /** Aviso que no impide guardar: se descartaron caracteres, o se redondearon decimales de pesos. */
  nota?: string;
  /** Lo que impide guardar el monto. */
  error?: string;
}

/** Tope en pesos de un monto (y del total compra + envío + impuesto). */
export const TOPE_CLP = 1_000_000_000;
/** Tope en dólares de un monto (el mismo del servidor). */
export const TOPE_USD = 1_000_000;

const miles = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
const fmtMiles = (n: number) => miles.format(n);

export const MSG_NEGATIVO = "El monto no puede ser negativo";
export const MSG_TOPE_CLP = `El monto máximo es $${fmtMiles(TOPE_CLP)}`;
export const MSG_TOPE_USD = `El monto máximo es US$${fmtMiles(TOPE_USD)}`;
const NOTA_CARACTERES = "Se quitaron caracteres que no son números";

export function leerMonto(texto: string, moneda: MonedaMonto): MontoLeido {
  const t = texto.trim();
  if (t.startsWith("-")) return { valor: null, error: MSG_NEGATIVO };
  const limpio = t.replace(/\s/g, "");
  const util = limpio.replace(/[^\d.,]/g, "");
  const descartados = util.length !== limpio.length;
  const nota = descartados ? NOTA_CARACTERES : undefined;
  if (!/\d/.test(util)) return { valor: null, nota };

  // Un separador seguido de 1–2 dígitos al final son decimales; todos los demás separan miles.
  const m = /[.,](\d{1,2})$/.exec(util);
  const decimales = m?.[1] ?? "";
  const enteros = (m ? util.slice(0, m.index) : util).replace(/[.,]/g, "");
  const entero = Number(enteros || "0");

  if (moneda === "USD") {
    const centavos = entero * 100 + Number(decimales.padEnd(2, "0") || "0");
    if (centavos > TOPE_USD * 100) return { valor: null, nota, error: MSG_TOPE_USD };
    return { valor: centavos, nota };
  }
  const redondea = decimales !== "" && Number(decimales.padEnd(2, "0")) >= 50;
  const pesos = entero + (redondea ? 1 : 0);
  if (pesos > TOPE_CLP) return { valor: null, nota, error: MSG_TOPE_CLP };
  const avisoPesos = Number(decimales || "0") > 0 ? `Los pesos no llevan decimales: se guardó $${fmtMiles(pesos)}` : undefined;
  return { valor: pesos, nota: [avisoPesos, nota].filter(Boolean).join(". ") || undefined };
}

/** Valor leído → texto del campo con separadores de miles: 1500 → "1.500"; 123456 centavos → "1.234,56". */
export function textoDeMonto(valor: number, moneda: MonedaMonto): string {
  if (moneda === "CLP") return fmtMiles(valor);
  const c = String(valor % 100).padStart(2, "0");
  return `${fmtMiles(Math.floor(valor / 100))},${c}`;
}
