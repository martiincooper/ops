"use client";

import { ChevronDown, CircleAlert, CircleCheck, Landmark, LoaderCircle, Truck } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { SelectorPago } from "@/components/EstadoPago";
import SelectorProyectos from "@/components/SelectorProyectos";
import type { ProyectoActivo } from "@/lib/dominio";
import type { EstadoPago, TipoCosto } from "@/lib/esquemas";
import { ErrorApi, api, clp, cx, dia, tasa, usd } from "@/lib/cliente";
import { TOPE_CLP, leerMonto, textoDeMonto } from "@/lib/montos";
import { partesPorProyecto, repartirMonto } from "@/lib/reparto";
import { campoDeErrorCompra, errorMontoNoPositivo } from "@/lib/errores-compra";
import { hoyLocal } from "@/lib/tiempo";

/** Compra existente a editar. monto_clp es el total (compra + envío + impuesto). */
export interface GastoEditable {
  id: string;
  item: string;
  descripcion: string | null;
  monto_clp: number;
  envio_clp: number;
  impuesto_clp: number;
  /** Montos ingresados en dólares (null = en pesos). */
  monto_usd: number | null;
  envio_usd: number | null;
  impuesto_usd: number | null;
  tipo_cambio: number | null;
  tipo_cambio_fecha: string | null;
  tipo_costo: TipoCosto;
  /** Último día (YYYY-MM-DD, inclusive) de un costo recurrente; null = sin fecha de término. */
  recurrente_hasta: string | null;
  estado_pago: EstadoPago;
  /** parte_compra: lo asignado de la compra a ese proyecto (reparto por montos), en la moneda del monto; null = partes iguales. */
  proyecto_refs: (ProyectoActivo & { parte_compra?: number | null })[];
}

type Moneda = "clp" | "usd";
type TipoCambio = { valor: number; fecha: string };

/** Monto escrito → unidades enteras: pesos, o centavos de dólar. Así las sumas del reparto son exactas. */
const aUnidades = (v: string, enUsd: boolean) => leerMonto(v, enUsd ? "USD" : "CLP").valor ?? 0;
/** Unidades enteras → texto del campo ("1.234,56" o "1.500"). */
const unidadesATexto = (u: number, enUsd: boolean) => textoDeMonto(u, enUsd ? "USD" : "CLP");
/** Texto de un monto guardado en dólares (puede traer decimales de punto flotante). */
const usdATexto = (n: number) => textoDeMonto(Math.round(n * 100), "USD");
/** Lo escrito en un campo → el mismo monto con separadores de miles (al salir del campo); si no se entiende, se deja igual. */
const formatearMonto = (v: string, enUsd: boolean) => {
  const r = leerMonto(v, enUsd ? "USD" : "CLP");
  return r.valor === null ? v : unidadesATexto(r.valor, enUsd);
};
/** Aviso o error de lo escrito en un campo de monto. */
function AvisoMonto({ id, texto, enUsd }: { id: string; texto: string; enUsd: boolean }) {
  const r = leerMonto(texto, enUsd ? "USD" : "CLP");
  if (!r.error && !r.nota) return null;
  return r.error ? (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1 text-xs font-semibold text-error-tinta">
      <CircleAlert size={14} aria-hidden className="mt-px shrink-0" />
      {r.error}
    </p>
  ) : (
    <p id={id} role="status" className="mt-1.5 text-xs text-alerta-tinta">{r.nota}</p>
  );
}
/** Error de un campo, junto a él. */
function ErrorCampo({ id, texto }: { id: string; texto?: string }) {
  if (!texto) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1 text-xs font-semibold text-error-tinta">
      <CircleAlert size={14} aria-hidden className="mt-px shrink-0" />
      {texto}
    </p>
  );
}
type ModoReparto = "igual" | "montos";

interface Props {
  proyectos: ProyectoActivo[];
  proyectosIniciales?: string[];
  /** Si viene, el formulario edita esa compra (PATCH a `urlEdicion`) en vez de registrar una nueva. */
  inicial?: GastoEditable;
  /** Endpoint de alta (POST). Por defecto, el del equipo. */
  url?: string;
  /** Endpoint de edición (PATCH). Por defecto, el del equipo. */
  urlEdicion?: string;
  titulo?: string;
  /** Edición del equipo de una compra aprobada: avisa que, si cambian sus datos, vuelve a quedar pendiente. */
  avisoReabrir?: boolean;
  onGuardado: () => void;
  onCancelar: () => void;
}

export const NOMBRE_TIPO_COSTO: Record<TipoCosto, string> = {
  unico: "Único / fijo",
  diario: "Recurrente diario",
  mensual: "Recurrente mensual",
  anual: "Recurrente anual",
};

/** Fin de un costo recurrente, p. ej. «termina el 31 mar 2027» o, si ya pasó, «terminó el 31 mar 2027». */
export const textoFinRecurrente = (hasta: string) => `${hasta < hoyLocal() ? "terminó" : "termina"} el ${dia(hasta)}`;

/** Interruptor con icono, título y descripción (envío, impuesto). */
function Interruptor({
  id,
  activo,
  onCambio,
  icono,
  titulo,
  descripcion,
}: {
  id: string;
  activo: boolean;
  onCambio: () => void;
  icono: React.ReactNode;
  titulo: string;
  descripcion: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-desc`}
      onClick={onCambio}
      className="flex w-full items-center gap-3 px-4 py-3 text-left"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-marca-suave text-marca-tinta">{icono}</span>
      <span className="min-w-0 flex-1">
        <span id={`${id}-titulo`} className="block text-sm font-semibold text-tinta">{titulo}</span>
        <span id={`${id}-desc`} className="block text-xs text-tinta-3">{descripcion}</span>
      </span>
      <span aria-hidden className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors", activo ? "bg-marca" : "bg-tinta-3/35")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", activo ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

/** Selector CLP / US$ de un monto. */
function SelectorMoneda({ id, moneda, onCambio, etiqueta }: { id: string; moneda: Moneda; onCambio: (m: Moneda) => void; etiqueta: string }) {
  return (
    <span role="radiogroup" aria-label={`Moneda: ${etiqueta}`} id={id} className="inline-flex rounded-full bg-superficie p-0.5 ring-1 ring-linea">
      {(["clp", "usd"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={moneda === m}
          onClick={() => moneda !== m && onCambio(m)}
          className={cx("min-h-11 rounded-full px-3 py-0.5 text-xs font-semibold transition", moneda === m ? "bg-marca text-white" : "text-tinta-3 hover:text-tinta")}
        >
          {m === "clp" ? "CLP" : "US$"}
        </button>
      ))}
    </span>
  );
}

/**
 * Campo de monto en pesos chilenos (enteros, con separador de miles al escribir) o en dólares (hasta 2 decimales).
 * En dólares muestra debajo el equivalente en pesos con el dólar del día.
 */
function CampoMonto({
  id,
  etiqueta,
  moneda,
  onMoneda,
  valor,
  onCambio,
  tc,
  ayuda,
  error,
}: {
  id: string;
  etiqueta: string;
  /** Error de validación al guardar (el que se lee del texto va aparte, en AvisoMonto). */
  error?: string;
  moneda: Moneda;
  onMoneda: (m: Moneda) => void;
  valor: string;
  onCambio: (v: string) => void;
  tc: TipoCambio | null;
  ayuda?: string;
}) {
  const enUsd = moneda === "usd";
  const n = aUnidades(valor, enUsd) / (enUsd ? 100 : 1);
  const lectura = leerMonto(valor, enUsd ? "USD" : "CLP");
  const invalido = Boolean(lectura.error || error);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="etiqueta mb-0">
          {etiqueta} {enUsd ? "en dólares (US$)" : "en pesos chilenos (CLP)"}
        </label>
        <SelectorMoneda id={`${id}-moneda`} moneda={moneda} etiqueta={etiqueta} onCambio={onMoneda} />
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-tinta-3">{enUsd ? "US$" : "$"}</span>
        <input
          id={id}
          type="text"
          inputMode={enUsd ? "decimal" : "numeric"}
          autoComplete="off"
          aria-describedby={`${id}-ayuda ${id}-aviso${error ? ` ${id}-error` : ""}`}
          aria-invalid={invalido ? true : undefined}
          value={valor}
          onChange={(e) => onCambio(e.target.value)}
          onBlur={() => {
            const f = formatearMonto(valor, enUsd);
            if (f !== valor) onCambio(f);
          }}
          placeholder={enUsd ? "0,00" : "0"}
          className={cx("campo bg-superficie tabular-nums", enUsd ? "pl-12" : "pl-8")}
        />
      </div>
      <p id={`${id}-ayuda`} className="mt-1.5 text-xs text-tinta-3">
        {enUsd
          ? n > 0
            ? tc
              ? `≈ ${clp(Math.round(n * tc.valor))} CLP con el dólar del día`
              : "Se convierte a pesos con el dólar del día al guardar"
            : "Hasta 2 decimales. Ej: 120,50"
          : ayuda}
      </p>
      <AvisoMonto id={`${id}-aviso`} texto={valor} enUsd={enUsd} />
      <ErrorCampo id={`${id}-error`} texto={lectura.error ? undefined : error} />
    </div>
  );
}

/**
 * Reparto de la compra entre sus proyectos (dos o más). «Partes iguales»: el total se divide entre todos. «Por
 * montos»: se escribe cuánto de la compra va a cada proyecto y abajo se ve cuánto falta o sobra para completar el
 * monto; el envío y el impuesto se suman después, en partes iguales.
 */
function EditorReparto({
  uid,
  proyectos,
  modo,
  onModo,
  partes,
  onParte,
  enUsd,
  totalU,
  partesClp,
  extrasClp,
}: {
  uid: string;
  /** Proyectos elegidos, en el orden de la compra. */
  proyectos: ProyectoActivo[];
  modo: ModoReparto;
  onModo: (m: ModoReparto) => void;
  /** Texto de cada campo, por id de proyecto. */
  partes: Record<string, string>;
  onParte: (id: string, v: string) => void;
  enUsd: boolean;
  /** Monto de la compra en unidades enteras (pesos o centavos de dólar). */
  totalU: number;
  /** Lo que le toca a cada proyecto en pesos, con envío e impuesto (null = todavía no se puede calcular). */
  partesClp: number[] | null;
  extrasClp: number;
}) {
  const fmt = (u: number) => (enUsd ? usd(u / 100) : clp(u));
  const asignadoU = proyectos.reduce((s, p) => s + aUnidades(partes[p.id] ?? "", enUsd), 0);
  const faltaU = totalU - asignadoU;
  const sinLlenar = proyectos.filter((p) => !partes[p.id]);
  return (
    <div className="mt-3 rounded-2xl bg-superficie p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span id={`${uid}-reparto`} className="text-sm font-semibold text-tinta">Reparto entre proyectos</span>
        <div className="segmentos" role="radiogroup" aria-labelledby={`${uid}-reparto`}>
          {(["igual", "montos"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={modo === m}
              onClick={() => onModo(m)}
              className={cx("segmento min-h-11 px-3 py-1 text-xs sm:min-h-0", modo === m && "bg-marca text-white shadow-sm hover:text-white")}
            >
              {m === "igual" ? "Partes iguales" : "Por montos"}
            </button>
          ))}
        </div>
      </div>
      <ul className="space-y-2">
        {proyectos.map((p, i) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>
              {/* Un solo campo vacío: un toque le asigna lo que falta */}
              {modo === "montos" && !partes[p.id] && faltaU > 0 && sinLlenar.length === 1 ? (
                <button type="button" onClick={() => onParte(p.id, unidadesATexto(faltaU, enUsd))} className="mt-0.5 min-h-11 rounded-full bg-marca-suave px-2.5 py-1 text-xs font-semibold text-marca-tinta">
                  Poner lo que falta
                </button>
              ) : (
                <span className="block truncate text-xs text-tinta-3">{p.nombre}</span>
              )}
            </span>
            {modo === "igual" ? (
              <span className="shrink-0 font-semibold tabular-nums text-tinta">{partesClp ? clp(partesClp[i] ?? 0) : "—"}</span>
            ) : (
              <>
                <span className="relative w-36 shrink-0">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-tinta-3">{enUsd ? "US$" : "$"}</span>
                  <input
                    type="text"
                    inputMode={enUsd ? "decimal" : "numeric"}
                    autoComplete="off"
                    aria-label={`Monto de la compra para ${p.codigo}`}
                    aria-describedby={`${uid}-cuadre ${uid}-aviso-${p.id}`}
                    aria-invalid={leerMonto(partes[p.id] ?? "", enUsd ? "USD" : "CLP").error ? true : undefined}
                    value={partes[p.id] ?? ""}
                    onChange={(e) => onParte(p.id, e.target.value)}
                    onBlur={() => {
                      const f = formatearMonto(partes[p.id] ?? "", enUsd);
                      if (f !== (partes[p.id] ?? "")) onParte(p.id, f);
                    }}
                    placeholder={enUsd ? "0,00" : "0"}
                    className={cx("campo py-2 pr-3 text-right tabular-nums", enUsd ? "pl-11" : "pl-7")}
                  />
                </span>
              </>
            )}
            <span className="w-full">
              <AvisoMonto id={`${uid}-aviso-${p.id}`} texto={modo === "montos" ? (partes[p.id] ?? "") : ""} enUsd={enUsd} />
            </span>
          </li>
        ))}
      </ul>
      {modo === "montos" && (
        <p
          id={`${uid}-cuadre`}
          role="status"
          className={cx(
            "mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl px-3 py-2 text-sm",
            totalU <= 0 ? "bg-suave text-tinta-3" : faltaU === 0 ? "bg-ok-fondo text-ok-tinta" : faltaU > 0 ? "bg-alerta-fondo text-alerta-tinta" : "bg-error-fondo text-error-tinta",
          )}
        >
          {totalU <= 0 ? (
            "Ingresa primero el monto de la compra."
          ) : (
            <>
              <span className="tabular-nums">
                <b className="font-semibold">{fmt(asignadoU)}</b> de {fmt(totalU)}
              </span>
              <span className="flex items-center gap-1 font-semibold tabular-nums">
                {faltaU === 0 ? <CircleCheck size={15} aria-hidden /> : <CircleAlert size={15} aria-hidden />}
                {faltaU === 0 ? "Suma el monto" : faltaU > 0 ? `Faltan ${fmt(faltaU)}` : `Sobran ${fmt(-faltaU)}`}
              </span>
            </>
          )}
        </p>
      )}
      {modo === "montos" && partesClp && (extrasClp > 0 || enUsd) && (
        <p className="mt-2 text-xs text-tinta-3">
          {extrasClp > 0 ? `Más envío e impuesto (${clp(extrasClp)}) en partes iguales, cada proyecto queda en:` : "En pesos, cada proyecto queda en:"}{" "}
          {proyectos.map((p, i) => (
            <span key={p.id} className="mr-1 inline-block whitespace-nowrap">
              <span className="font-mono text-marca-tinta">{p.codigo}</span> <span className="font-semibold text-tinta">{clp(partesClp[i] ?? 0)}</span>
              {i < proyectos.length - 1 ? " ·" : ""}
            </span>
          ))}
        </p>
      )}
      {modo === "igual" && extrasClp > 0 && <p className="mt-2 text-xs text-tinta-3">Con el envío y el impuesto incluidos.</p>}
    </div>
  );
}

/**
 * Compra: nombre, descripción, monto, envío e impuesto opcionales, tipo de costo, estado de pago (por enviar a pago,
 * esperando pago o comprada) y uno o más proyectos. Cada monto va en pesos o en dólares (selector CLP / US$): los de
 * dólares se convierten a pesos con el dólar del día al guardar (no cambian después, salvo que se vuelvan a editar).
 * Con varios proyectos se reparte en partes iguales (el total) o por montos: se indica cuánto de la compra va a cada
 * proyecto, debe sumar el monto, y el envío y el impuesto van en partes iguales. Con `inicial`, edita una compra existente (en cualquier estado: p. ej. agregar el impuesto de aduana a una compra ya aprobada).
 */
export default function FormGasto({
  proyectos: activos,
  proyectosIniciales,
  inicial,
  url = "/api/gastos",
  urlEdicion,
  titulo,
  avisoReabrir = false,
  onGuardado,
  onCancelar,
}: Props) {
  // Al editar, los proyectos que la compra ya tenía siguen disponibles aunque ya no estén activos.
  const proyectos = (inicial
    ? [...activos, ...inicial.proyecto_refs.filter((r) => !activos.some((p) => p.id === r.id))]
    : [...activos]
  ).sort((a, b) => (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  /** Ids elegidos en orden de código: el mismo de los chips, las filas del reparto y las listas guardadas. */
  const porCodigo = (xs: string[]) => proyectos.filter((p) => xs.includes(p.id)).map((p) => p.id);
  const validos = inicial
    ? inicial.proyecto_refs.map((r) => r.id)
    : (proyectosIniciales ?? []).filter((id) => proyectos.some((p) => p.id === id));
  const [ids, setIds] = useState<string[]>(porCodigo(validos.length ? validos : proyectos[0] ? [proyectos[0].id] : []));
  const [item, setItem] = useState(inicial?.item ?? "");
  const [descripcion, setDescripcion] = useState(inicial?.descripcion ?? "");
  const [monto, setMonto] = useState(
    inicial ? (inicial.monto_usd !== null ? usdATexto(inicial.monto_usd) : textoDeMonto(inicial.monto_clp - inicial.envio_clp - inicial.impuesto_clp, "CLP")) : "",
  );
  const [monedaMonto, setMonedaMonto] = useState<Moneda>(inicial?.monto_usd != null ? "usd" : "clp");
  const [conEnvio, setConEnvio] = useState(Boolean(inicial?.envio_clp || inicial?.envio_usd));
  const [envio, setEnvio] = useState(inicial?.envio_usd ? usdATexto(inicial.envio_usd) : inicial?.envio_clp ? textoDeMonto(inicial.envio_clp, "CLP") : "");
  const [monedaEnvio, setMonedaEnvio] = useState<Moneda>(inicial?.envio_usd ? "usd" : "clp");
  const [conImpuesto, setConImpuesto] = useState(Boolean(inicial?.impuesto_clp || inicial?.impuesto_usd));
  const [impuesto, setImpuesto] = useState(
    inicial?.impuesto_usd ? usdATexto(inicial.impuesto_usd) : inicial?.impuesto_clp ? textoDeMonto(inicial.impuesto_clp, "CLP") : "",
  );
  const [monedaImpuesto, setMonedaImpuesto] = useState<Moneda>(inicial?.impuesto_usd ? "usd" : "clp");
  // Dólar del día: solo para la vista previa; al guardar, el servidor lo vuelve a pedir y convierte.
  const [tc, setTc] = useState<TipoCambio | null>(null);
  const [errorTc, setErrorTc] = useState(false);
  const [tipo, setTipo] = useState<TipoCosto>(inicial?.tipo_costo ?? "unico");
  const [pago, setPago] = useState<EstadoPago>(inicial?.estado_pago ?? "comprada");
  // Fin de un costo recurrente: sin fecha de término (indefinido) o el último día en que se paga.
  const [conFin, setConFin] = useState(Boolean(inicial?.recurrente_hasta));
  const [hasta, setHasta] = useState(inicial?.recurrente_hasta ?? "");
  // Reparto por montos: lo que se escribe para cada proyecto, en la moneda del monto de la compra.
  const conReparto = !!inicial && inicial.proyecto_refs.length > 1 && inicial.proyecto_refs.every((r) => r.parte_compra != null);
  const [modo, setModo] = useState<ModoReparto>(conReparto ? "montos" : "igual");
  const [partes, setPartes] = useState<Record<string, string>>(() =>
    conReparto
      ? Object.fromEntries(inicial.proyecto_refs.map((r) => [r.id, inicial.monto_usd !== null ? usdATexto(r.parte_compra!) : textoDeMonto(r.parte_compra!, "CLP")]))
      : {},
  );
  const [detalles, setDetalles] = useState(Boolean(inicial?.descripcion) || (inicial ? inicial.tipo_costo !== "unico" : false));
  const [ocupado, setOcupado] = useState(false);
  /** Errores por campo (item, monto, envio, impuesto, proyectos, total, reparto); `general` va bajo el botón. */
  const [errores, setErrores] = useState<Record<string, string>>({});
  const raiz = useRef<HTMLFormElement>(null);
  const quitar = (...campos: string[]) =>
    setErrores((e) => (campos.some((c) => c in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !campos.includes(k))) : e));
  const uid = useId(); // ids únicos: puede haber más de un formulario en pantalla (registrar + editar)

  const usaDolares =
    monedaMonto === "usd" || (conEnvio && monedaEnvio === "usd") || (conImpuesto && monedaImpuesto === "usd");
  useEffect(() => {
    if (!usaDolares || tc) return;
    let vigente = true;
    api<TipoCambio>("/api/tipo-cambio")
      .then((t) => vigente && (setTc(t), setErrorTc(false)))
      .catch(() => vigente && setErrorTc(true));
    return () => {
      vigente = false;
    };
  }, [usaDolares, tc]);

  /** Monto ingresado (en su moneda) y su equivalente en pesos (null = en dólares sin dólar del día todavía). */
  const valorDe = (v: string, m: Moneda, activo = true) => {
    const lectura = activo ? leerMonto(v, m === "usd" ? "USD" : "CLP") : { valor: 0 };
    const n = (lectura.valor ?? 0) / (m === "usd" ? 100 : 1);
    const error = "error" in lectura ? lectura.error : undefined;
    return { n, clp: m === "clp" ? n : tc ? Math.round(n * tc.valor) : null, m, error };
  };
  const vCompra = valorDe(monto, monedaMonto);
  const vEnvio = valorDe(envio, monedaEnvio, conEnvio);
  const vImpuesto = valorDe(impuesto, monedaImpuesto, conImpuesto);
  const compra = vCompra.clp ?? 0;
  const costoEnvio = vEnvio.clp ?? 0;
  const costoImpuesto = vImpuesto.clp ?? 0;
  const totalConocido = [vCompra, vEnvio, vImpuesto].every((v) => v.clp !== null);
  const total = compra + costoEnvio + costoImpuesto;
  const pasaDelTope = total > TOPE_CLP;
  const errorMonto = vCompra.error ?? vEnvio.error ?? vImpuesto.error;
  // Reparto
  const enUsd = monedaMonto === "usd";
  const porMontos = ids.length > 1 && modo === "montos";
  const totalU = aUnidades(monto, enUsd);
  const partesU = ids.map((id) => aUnidades(partes[id] ?? "", enUsd));
  const faltaU = totalU - partesU.reduce((a, b) => a + b, 0);
  const repartoListo = !porMontos || (totalU > 0 && faltaU === 0 && partesU.every((u) => u > 0));
  const partesClp = totalConocido && repartoListo ? partesPorProyecto(compra, costoEnvio + costoImpuesto, porMontos ? partesU : null, ids.length) : null;
  /** "$9.700" o, si se ingresó en dólares, "US$10,00 ≈ $9.700". */
  const texto = (v: { n: number; clp: number | null; m: Moneda }) =>
    v.m === "clp" ? clp(v.n) : `${usd(v.n)}${v.clp !== null ? ` ≈ ${clp(v.clp)}` : ""}`;
  const extras = [vEnvio.n > 0 && `envío ${texto(vEnvio)}`, vImpuesto.n > 0 && `impuesto ${texto(vImpuesto)}`].filter(Boolean);

  /** Campo (id del control) de cada error, en el orden en que aparecen en el formulario. */
  const ORDEN = ["item", "monto", "proyectos", "reparto", "envio", "impuesto", "total", "hasta"];
  const idControl = (k: string) => `${uid}-${k === "reparto" ? "reparto-campo" : k}`;

  /** Pone los errores, enfoca el primer campo inválido y lo deja a la vista. */
  function mostrar(nuevos: Record<string, string>) {
    setErrores(nuevos);
    const primero = ORDEN.find((k) => nuevos[k]);
    if (!primero) return;
    const el = raiz.current?.querySelector<HTMLElement>(`#${CSS.escape(idControl(primero))}`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  async function guardar() {
    const e: Record<string, string> = {};
    if (!ids.length) e.proyectos = "Elige al menos un proyecto";
    if (!item.trim()) e.item = "Escribe el nombre de la compra";
    if (vCompra.error) e.monto = vCompra.error;
    else if (vCompra.n <= 0) e.monto = errorMontoNoPositivo(monto);
    if (conEnvio) {
      if (vEnvio.error) e.envio = vEnvio.error;
      else if (vEnvio.n <= 0) e.envio = "Ingresa el costo del envío o desactívalo";
    }
    if (conImpuesto) {
      if (vImpuesto.error) e.impuesto = vImpuesto.error;
      else if (vImpuesto.n <= 0) e.impuesto = "Ingresa el monto del impuesto o desactívalo";
    }
    if (tipo !== "unico" && conFin && !hasta) e.hasta = "Elige el último día del pago o déjalo sin fecha de término";
    if (pasaDelTope) e.total = `El total (compra + envío + impuesto) supera el máximo de $${TOPE_CLP.toLocaleString("es-CL")}`;
    if (porMontos) {
      const fmt = (u: number) => (enUsd ? usd(u / 100) : clp(u));
      const malo = ids.map((id) => leerMonto(partes[id] ?? "", enUsd ? "USD" : "CLP").error).find(Boolean);
      if (malo) e.reparto = malo;
      else if (partesU.some((u) => u <= 0)) e.reparto = "Indica cuánto de la compra va a cada proyecto, o quita el que no corresponde";
      else if (totalU > 0 && faltaU !== 0) e.reparto = faltaU > 0 ? `Faltan ${fmt(faltaU)} por repartir entre los proyectos` : `Lo repartido se pasa del monto por ${fmt(-faltaU)}`;
    }
    if (Object.keys(e).length) {
      if (e.hasta) setDetalles(true); // el campo está dentro de «Más detalles»
      return mostrar(e);
    }
    setErrores({});
    setOcupado(true);
    try {
      const datos = {
        proyecto_ids: ids,
        item: item.trim(),
        descripcion: descripcion.trim() || null,
        // Cada monto en su moneda: los de dólares los convierte el servidor con el dólar del día
        ...(monedaMonto === "usd" ? { monto_usd: vCompra.n } : { monto_clp: vCompra.n, monto_usd: null }),
        ...(!conEnvio
          ? { envio_clp: null, envio_usd: null }
          : monedaEnvio === "usd"
            ? { envio_usd: vEnvio.n }
            : { envio_clp: vEnvio.n, envio_usd: null }),
        ...(!conImpuesto
          ? { impuesto_clp: null, impuesto_usd: null }
          : monedaImpuesto === "usd"
            ? { impuesto_usd: vImpuesto.n }
            : { impuesto_clp: vImpuesto.n, impuesto_usd: null }),
        tipo_costo: tipo,
        recurrente_hasta: tipo !== "unico" && conFin ? hasta : null,
        estado_pago: pago,
        // Reparto por montos (en la moneda del monto); null = partes iguales
        reparto: porMontos ? ids.map((id, i) => ({ proyecto_id: id, monto: enUsd ? partesU[i] / 100 : partesU[i] })) : null,
      };
      if (inicial) await api(urlEdicion ?? `/api/gastos/${inicial.id}`, { method: "PATCH", json: datos });
      else await api(url, { method: "POST", json: datos });
      onGuardado();
    } catch (err) {
      const msg = err instanceof ErrorApi ? err.message : "No se pudo guardar. Revisa tu conexión e intenta de nuevo.";
      mostrar({ [err instanceof ErrorApi ? campoDeErrorCompra(msg, porMontos) : "general"]: msg });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form
      ref={raiz}
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!ocupado) void guardar();
      }}
      className="animate-aparecer space-y-4 rounded-3xl bg-suave p-4"
    >
      <p className="font-semibold text-tinta">{titulo ?? (inicial ? "Editar compra" : "Registrar compra")}</p>
      <div>
        <label htmlFor={`${uid}-item`} className="etiqueta">Nombre</label>
        <input
          id={`${uid}-item`}
          value={item}
          maxLength={120}
          aria-invalid={errores.item ? true : undefined}
          aria-describedby={errores.item ? `${uid}-item-error` : undefined}
          onChange={(e) => {
            setItem(e.target.value);
            quitar("item", "general");
          }}
          placeholder="Ej: ST-Link V3 Mini"
          className="campo bg-superficie"
        />
        <ErrorCampo id={`${uid}-item-error`} texto={errores.item} />
      </div>
      <CampoMonto
        id={`${uid}-monto`}
        etiqueta="Monto"
        moneda={monedaMonto}
        onMoneda={(m) => {
          setMonedaMonto(m);
          setMonto("");
          setPartes({}); // lo repartido estaba en la otra moneda
          quitar("monto", "total", "reparto", "general");
        }}
        valor={monto}
        error={errores.monto}
        onCambio={(v) => {
          setMonto(v);
          quitar("monto", "total", "reparto", "general");
        }}
        tc={tc}
        ayuda={`Sin decimales. Ej: 15.990. Máximo ${TOPE_CLP.toLocaleString("es-CL")} en total (compra + envío + impuesto)`}
      />
      {usaDolares && (
        <p className="rounded-2xl bg-superficie px-4 py-2.5 text-xs text-tinta-2">
          {tc ? (
            <>
              Dólar del día: <b className="font-semibold text-tinta">{tasa(tc.valor)}</b> ({dia(tc.fecha)}). Los montos en US$ se
              guardan en pesos con el dólar del día en que se guarda la compra.
            </>
          ) : errorTc ? (
            "No se pudo obtener el dólar del día; se volverá a intentar al guardar."
          ) : (
            "Obteniendo el dólar del día…"
          )}
          {inicial?.tipo_cambio && inicial.tipo_cambio_fecha && (
            <span className="mt-0.5 block text-tinta-3">
              Convertida antes con {tasa(inicial.tipo_cambio)} ({dia(inicial.tipo_cambio_fecha)}); al guardar se convierte con el de hoy.
            </span>
          )}
        </p>
      )}

      <div>
        <span className="etiqueta">Proyectos (puedes elegir varios)</span>
        <div id={`${uid}-proyectos`} tabIndex={-1} role="group" aria-label="Proyectos de la compra" aria-invalid={errores.proyectos ? true : undefined} aria-describedby={errores.proyectos ? `${uid}-proyectos-error` : undefined} className="outline-none">
          <SelectorProyectos
            etiqueta="Proyectos de la compra"
            proyectos={proyectos}
            valor={ids}
            onCambio={(v) => {
              setIds(porCodigo(v));
              quitar("proyectos", "reparto", "general");
            }}
          />
        </div>
        <ErrorCampo id={`${uid}-proyectos-error`} texto={errores.proyectos} />
        {ids.length > 1 && (
          <EditorReparto
            uid={uid}
            proyectos={ids.map((id) => proyectos.find((p) => p.id === id)).filter((p): p is ProyectoActivo => !!p)}
            modo={modo}
            onModo={(m) => {
              setModo(m);
              // «Por montos» parte del reparto igual: se ajusta en vez de calcular
              if (m === "montos" && totalU > 0 && ids.every((id) => !partes[id])) {
                const igual = repartirMonto(totalU, ids.length);
                setPartes(Object.fromEntries(ids.map((id, i) => [id, unidadesATexto(igual[i], enUsd)])));
              }
              quitar("reparto", "general");
            }}
            partes={partes}
            onParte={(id, v) => {
              setPartes((a) => ({ ...a, [id]: v }));
              quitar("reparto", "general");
            }}
            enUsd={enUsd}
            totalU={totalU}
            partesClp={partesClp}
            extrasClp={costoEnvio + costoImpuesto}
          />
        )}
        <div id={`${uid}-reparto-campo`} tabIndex={-1} role="group" aria-label="Reparto entre proyectos" aria-invalid={errores.reparto ? true : undefined} aria-describedby={errores.reparto ? `${uid}-reparto-error` : undefined} className="outline-none">
          <ErrorCampo id={`${uid}-reparto-error`} texto={errores.reparto} />
        </div>
      </div>

      <div className="rounded-2xl bg-superficie">
        <Interruptor
          id={`${uid}-envio`}
          activo={conEnvio}
          onCambio={() => {
            setConEnvio((v) => !v);
            quitar("envio", "total", "general");
          }}
          icono={<Truck size={17} />}
          titulo="Agregar envío"
          descripcion="Opcional: costo de despacho pagado aparte"
        />
        {conEnvio && (
          <div className="animate-aparecer border-t border-linea px-4 pb-4 pt-3">
            <CampoMonto
              id={`${uid}-envio`}
              etiqueta="Costo de envío"
              moneda={monedaEnvio}
              onMoneda={(m) => {
                setMonedaEnvio(m);
                setEnvio("");
                quitar("envio", "total", "general");
              }}
              valor={envio}
              error={errores.envio}
              onCambio={(v) => {
                setEnvio(v);
                quitar("envio", "total", "general");
              }}
              tc={tc}
            />
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-superficie">
        <Interruptor
          id={`${uid}-impuesto`}
          activo={conImpuesto}
          onCambio={() => {
            setConImpuesto((v) => !v);
            quitar("impuesto", "total", "general");
          }}
          icono={<Landmark size={17} />}
          titulo="Agregar impuesto"
          descripcion="Opcional: impuesto extra, p. ej. aduana o internación"
        />
        {conImpuesto && (
          <div className="animate-aparecer border-t border-linea px-4 pb-4 pt-3">
            <CampoMonto
              id={`${uid}-impuesto`}
              etiqueta="Impuesto"
              moneda={monedaImpuesto}
              onMoneda={(m) => {
                setMonedaImpuesto(m);
                setImpuesto("");
                quitar("impuesto", "total", "general");
              }}
              valor={impuesto}
              error={errores.impuesto}
              onCambio={(v) => {
                setImpuesto(v);
                quitar("impuesto", "total", "general");
              }}
              tc={tc}
            />
          </div>
        )}
      </div>

      {vCompra.n > 0 && (extras.length > 0 || usaDolares || pasaDelTope) && (
        <p className="flex items-baseline justify-between gap-3 rounded-2xl bg-marca-suave px-4 py-3 text-sm text-marca-tinta">
          <span>
            Total en pesos{" "}
            {extras.length > 0 && <span className="text-xs">(compra {texto(vCompra)} + {extras.join(" + ")})</span>}
          </span>
          <span className="whitespace-nowrap text-base font-bold tabular-nums">{totalConocido ? clp(total) : "—"}</span>
        </p>
      )}
      {(errores.total || pasaDelTope) && (
        <p id={`${uid}-total`} tabIndex={-1} role="alert" className="flex items-start gap-1 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm font-semibold text-error-tinta">
          <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          {pasaDelTope ? `El total (compra + envío + impuesto) supera el máximo de $${TOPE_CLP.toLocaleString("es-CL")}` : errores.total}
        </p>
      )}
      <SelectorPago id={`${uid}-pago`} valor={pago} onCambio={setPago} />

      <div className="rounded-2xl bg-superficie">
        <button
          type="button"
          aria-expanded={detalles}
          aria-controls={`${uid}-detalles`}
          onClick={() => setDetalles((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span>
            <span className="block text-sm font-semibold text-tinta">Más detalles</span>
            <span className="block text-xs text-tinta-3">Opcional: descripción y tipo de costo (único o recurrente)</span>
          </span>
          <ChevronDown size={18} aria-hidden className={cx("shrink-0 text-tinta-3 transition-transform", detalles && "rotate-180")} />
        </button>
        {detalles && (
          <div id={`${uid}-detalles`} className="animate-aparecer space-y-4 border-t border-linea px-4 pb-4 pt-3">
            <div>
              <label htmlFor={`${uid}-desc`} className="etiqueta">Descripción</label>
              <textarea
                id={`${uid}-desc`}
                rows={2}
                maxLength={500}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Para qué es, proveedor, cantidad…"
                className="campo resize-none"
              />
            </div>
            <div>
              <span className="etiqueta" id={`${uid}-tipo`}>Tipo de costo</span>
              <div role="radiogroup" aria-labelledby={`${uid}-tipo`} className="flex flex-wrap gap-2">
                {(Object.keys(NOMBRE_TIPO_COSTO) as TipoCosto[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={tipo === t}
                    onClick={() => setTipo(t)}
                    className={cx(
                      "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      tipo === t ? "bg-marca text-white shadow-sm" : "bg-superficie text-tinta-2 ring-1 ring-linea hover:ring-marca/40",
                    )}
                  >
                    {NOMBRE_TIPO_COSTO[t]}
                  </button>
                ))}
              </div>
            </div>
            {tipo !== "unico" && (
              <div>
                <span className="etiqueta" id={`${uid}-fin`}>¿Hasta cuándo se paga?</span>
                <div role="radiogroup" aria-labelledby={`${uid}-fin`} className="flex flex-wrap gap-2">
                  {([
                    [false, "Sin fecha de término"],
                    [true, "Hasta una fecha"],
                  ] as const).map(([valor, nombre]) => (
                    <button
                      key={nombre}
                      type="button"
                      role="radio"
                      aria-checked={conFin === valor}
                      onClick={() => (setConFin(valor), quitar("hasta"))}
                      className={cx(
                        "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                        conFin === valor ? "bg-marca text-white shadow-sm" : "bg-superficie text-tinta-2 ring-1 ring-linea hover:ring-marca/40",
                      )}
                    >
                      {nombre}
                    </button>
                  ))}
                </div>
                {conFin && (
                  <div className="mt-3">
                    <label htmlFor={`${uid}-hasta`} className="etiqueta">Último día del pago</label>
                    <input
                      id={`${uid}-hasta`}
                      type="date"
                      className="campo"
                      value={hasta}
                      aria-invalid={Boolean(errores.hasta)}
                      aria-describedby={errores.hasta ? `${uid}-hasta-error` : `${uid}-hasta-ayuda`}
                      onChange={(e) => (setHasta(e.target.value), quitar("hasta"))}
                    />
                    {errores.hasta ? (
                      <ErrorCampo id={`${uid}-hasta-error`} texto={errores.hasta} />
                    ) : (
                      <p id={`${uid}-hasta-ayuda`} className="mt-1.5 text-xs text-tinta-3">
                        Después de ese día deja de contar en el costo recurrente de gerencia. Lo ya pagado sigue en el total.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {avisoReabrir && (
        <p className="flex items-start gap-2 rounded-2xl bg-alerta-fondo px-4 py-2.5 text-sm text-alerta-tinta">
          <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          Esta compra ya está aprobada. Si cambias sus datos, vuelve a quedar pendiente hasta que la jefatura la apruebe de nuevo.
        </p>
      )}
      {errores.general && <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{errores.general}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={ocupado} className="boton-primario flex-1 py-3">
          {ocupado && <LoaderCircle size={16} className="animate-spin" />} {inicial ? "Guardar cambios" : "Guardar compra"}
        </button>
        <button type="button" onClick={onCancelar} className="boton-texto min-h-11">Cancelar</button>
      </div>
    </form>
  );
}
