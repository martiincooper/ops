import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock,
  Coins,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutList,
  MessagesSquare,
  Minus,
  PackageCheck,
  PauseCircle,
  Receipt,
  Repeat,
  Wallet,
  Workflow,
  ChevronsRight,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import BotonSalir from "@/components/BotonSalir";
import EditorMetas from "@/components/EditorMetas";
import { ESTADO_PAGO } from "@/components/EstadoPago";
import Marca from "@/components/Marca";
import { Avatar } from "@/components/ui";
import { empresaDe, requirePagina } from "@/lib/auth";
import { puedeUsarPortal } from "@/lib/chat/modulos";
import { getDbEmpresa } from "@/lib/db";
import { EMPRESAS, empresaPorClave } from "@/lib/empresas";
import { etiquetasEje } from "@/lib/eje-tiempo";
import { type DiasPorEtapa, ETAPAS_DESARROLLO, NOMBRE_ESTADO, diasEntre } from "@/lib/etapas";
import { escalaCosto, rellenoCosto, type EscalaCosto } from "@/lib/escala-costo";
import { METAS_DEFECTO } from "@/lib/metas";
import {
  DIAS_POR_VENCER,
  type EstadoKpi,
  type HitoExec,
  type MontoPorPeriodo,
  PERIODOS_COSTO,
  type PeriodoCosto,
  type ProyectoEnCurso,
  type SituacionCosto,
  type TipoCostoRecurrente,
  metricasExec,
} from "@/lib/tableros";
import { fechaCorta, fechaLarga, hoyLocal } from "@/lib/tiempo";
import { cx } from "@/lib/cliente";
import { desgloseRecurrente } from "@/lib/reparto";

export const dynamic = "force-dynamic";

const fmt = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const clp = (n: number) => fmt.format(n);
const compacto = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toLocaleString("es-CL", { maximumFractionDigits: 1 })} M` : clp(n);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Estados: color reservado + ícono + texto (nunca solo color).
const ESTADO: Record<EstadoKpi, { texto: string; clase: string; barra: string; Icono: typeof CircleCheck }> = {
  en_meta: { texto: "En meta", clase: "bg-ok-fondo text-ok-tinta", barra: "bg-ok", Icono: CircleCheck },
  en_riesgo: { texto: "En riesgo", clase: "bg-alerta-fondo text-alerta-tinta", barra: "bg-alerta", Icono: AlertTriangle },
  fuera: { texto: "Fuera de meta", clase: "bg-error-fondo text-error-tinta", barra: "bg-error", Icono: CircleX },
  sin_datos: { texto: "Sin datos", clase: "bg-suave text-tinta-3", barra: "bg-tinta-3", Icono: Minus },
};
const KPI_COSTO: Record<SituacionCosto, EstadoKpi> = { dentro: "en_meta", en_riesgo: "en_riesgo", fuera: "fuera", sin_estimacion: "sin_datos" };

// Etapas: rampa ordinal de un solo tono (concepto claro → pruebas oscuro), validada contra la superficie.
// La pausa no es avance: gris con trama.
const ETAPA_COLOR: Record<keyof DiasPorEtapa, string> = {
  concepto: "#0bc075",
  prototipado: "#007c4e",
  pruebas: "#045036",
  pausado: "repeating-linear-gradient(135deg, #a9acbe 0 3px, #dcdde7 3px 6px)",
};
const ORDEN_ETAPAS: (keyof DiasPorEtapa)[] = ["concepto", "prototipado", "pruebas", "pausado"];
/** Fila de la línea de tiempo: en celular, código y estado arriba y la barra abajo; en escritorio, una sola línea. */
const FILA = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)_6.5rem]";
const colorDe = (e: string) => (e in ETAPA_COLOR ? ETAPA_COLOR[e as keyof DiasPorEtapa] : "#a9acbe");

// Tipo de costo: único (marca, esmeralda) y recurrente (índigo, siempre con el ícono ↻). Par validado para daltonismo y separado
// de los colores de estado (ok / alerta / error), que quedan reservados para el Costo vs BOM.
type TipoCostoVista = "unico" | "recurrente";
const COLOR_COSTO: Record<TipoCostoVista, string> = { unico: "bg-marca", recurrente: "bg-recurrente" };
const NOMBRE_COSTO: Record<TipoCostoVista, string> = { unico: "Único / fijo", recurrente: "Recurrente" };
const PERIODO: Record<PeriodoCosto, { nombre: string; sufijo: string }> = {
  dia: { nombre: "Día", sufijo: "/ día" },
  mes: { nombre: "Mes", sufijo: "/ mes" },
  anio: { nombre: "Año", sufijo: "/ año" },
};
/** Cada tipo recurrente y la unidad en que se registra su monto. */
const TIPO_RECURRENTE: Record<TipoCostoRecurrente, { nombre: string; unidad: PeriodoCosto }> = {
  diario: { nombre: "Diario", unidad: "dia" },
  mensual: { nombre: "Mensual", unidad: "mes" },
  anual: { nombre: "Anual", unidad: "anio" },
};
/** Fila del desglose por proyecto: en celular, proyecto y monto arriba y la barra abajo; en escritorio, una línea. */
const FILA_COSTO =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(14rem,1.2fr)_minmax(0,1fr)_5.5rem_8.5rem]";

/** Porcentaje de cada tipo sobre el total, en enteros que suman 100 («<1%» si es mínimo pero no cero). */
function porcentajes(unico: number, recurrente: number): Record<TipoCostoVista, string> {
  const total = unico + recurrente;
  if (total <= 0) return { unico: "0%", recurrente: "0%" };
  const pu = Math.round((unico / total) * 100);
  const texto = (valor: number, pct: number, otro: number) => (valor > 0 && pct <= 0 ? "<1%" : otro > 0 && pct >= 100 ? ">99%" : `${pct}%`);
  return { unico: texto(unico, pu, recurrente), recurrente: texto(recurrente, 100 - pu, unico) };
}

/** Días de atraso de un proyecto «atrasado»: nunca 0 ni NaN aunque falte el dato. */
function diasAtraso(diasRestantes: number | null | undefined): number {
  return Math.max(1, -(diasRestantes ?? 0));
}

/** Entrega frente a lo estimado: «20 d atraso» o «A tiempo (15 d antes)». */
function textoEntrega(desvio: number): string {
  return desvio > 0 ? `${desvio} d atraso` : desvio < 0 ? `A tiempo (${-desvio} d antes)` : "A tiempo";
}

function MuestraCosto({ tipo }: { tipo: TipoCostoVista }) {
  return <span aria-hidden className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]", COLOR_COSTO[tipo])} />;
}

/** Barra apilada único | recurrente (2 px de separación). `ancho`: % del largo disponible, para una escala común. */
function BarraTipoCosto({ unico, recurrente, alto = "h-3", ancho = 100 }: { unico: number; recurrente: number; alto?: string; ancho?: number }) {
  const texto = `${NOMBRE_COSTO.unico} ${clp(unico)} · ${NOMBRE_COSTO.recurrente} ${clp(recurrente)}`;
  return (
    <div
      className={cx("flex gap-[2px] overflow-hidden rounded-full", alto)}
      style={{ width: `${Math.max(0, Math.min(100, ancho))}%`, minWidth: unico + recurrente > 0 ? 6 : 0 }}
      role="img"
      aria-label={texto}
      title={texto}
    >
      {(["unico", "recurrente"] as const).map((t) => {
        const v = t === "unico" ? unico : recurrente;
        return v > 0 ? <span key={t} className={COLOR_COSTO[t]} style={{ flexGrow: v, flexBasis: 0, minWidth: 3 }} /> : null;
      })}
    </div>
  );
}

/** Costo recurrente con su periodo, p. ej. «↻ $18.000 / mes». */
function MontoRecurrente({ monto, periodo, className }: { monto: number; periodo: PeriodoCosto; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold tabular-nums text-recurrente-tinta", className)}>
      <Repeat size={12} aria-label="Recurrente" /> {clp(monto)} {PERIODO[periodo].sufijo}
    </span>
  );
}

function Chip({ e, texto }: { e: EstadoKpi; texto?: string }) {
  const { texto: t, clase, Icono } = ESTADO[e];
  return (
    <span className={cx("chip shrink-0 whitespace-nowrap", clase)}>
      <Icono size={13} aria-hidden /> {texto ?? t}
    </span>
  );
}

function Muestra({ etapa }: { etapa: keyof DiasPorEtapa | "plan" }) {
  return (
    <span
      aria-hidden
      className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]", etapa === "plan" && "bg-marca-suave ring-1 ring-marca/25")}
      style={etapa === "plan" ? undefined : { background: ETAPA_COLOR[etapa] }}
    />
  );
}

const MAX_HITOS_VISIBLES = 3;

/** Un hito logrado: ícono de check, título y fecha corta; el detalle va en el tooltip. */
function HitoItem({ h, fecha }: { h: HitoExec; fecha: (f: string) => string }) {
  return (
    <li className="flex items-start gap-1.5 text-xs text-tinta-2" title={h.detalle ?? undefined}>
      <CircleCheck size={13} className="mt-px shrink-0 text-ok-tinta" aria-hidden />
      <span className="min-w-0 flex-1 break-words">{h.titulo}</span>
      <span className="shrink-0 tabular-nums text-tinta-3">{fecha(h.fecha)}</span>
    </li>
  );
}

/** Hitos de la etapa de un proyecto en el Pipeline: los más nuevos primero, 3 visibles y el resto en «+N más». */
function HitosEtapa({ hitos, fecha }: { hitos: HitoExec[]; fecha: (f: string) => string }) {
  if (hitos.length === 0) return null;
  const nuevos = [...hitos].reverse();
  const resto = nuevos.slice(MAX_HITOS_VISIBLES);
  return (
    <div className="mt-2 border-t border-linea pt-2">
      <ul className="space-y-1" aria-label="Hitos logrados">
        {nuevos.slice(0, MAX_HITOS_VISIBLES).map((h) => (
          <HitoItem key={h.id} h={h} fecha={fecha} />
        ))}
      </ul>
      {resto.length > 0 && (
        <details className="mt-1 print:open">
          <summary className="cursor-pointer text-xs font-semibold text-marca-tinta">+{resto.length} más</summary>
          <ul className="mt-1 space-y-1">
            {resto.map((h) => (
              <HitoItem key={h.id} h={h} fecha={fecha} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Leyenda({ conPlan = false }: { conPlan?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-tinta-3">
      {ORDEN_ETAPAS.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <Muestra etapa={k} /> {NOMBRE_ESTADO[k]}
        </li>
      ))}
      {conPlan && (
        <li className="flex items-center gap-1.5">
          <Muestra etapa="plan" /> Plan hasta la entrega estimada
        </li>
      )}
    </ul>
  );
}

/**
 * Barra de costo (bullet): relleno con el color del estado sobre pista del mismo tono; la marca es el 100% del BOM y
 * la banda sombreada, la tolerancia. La escala es compartida por la sección. Con `desborda`, el valor pasa el tope y se
 * dibuja una flecha al final con la etiqueta del porcentaje.
 */
function BarraCosto({ pct, escala, estado, titulo }: { pct: number; escala: EscalaCosto; estado: EstadoKpi; titulo: string }) {
  const { barra } = ESTADO[estado];
  const { ancho, desborda } = rellenoCosto(pct, escala);
  return (
    <div className="relative h-3 rounded-full" title={titulo} role="img" aria-label={titulo}>
      <div className={cx("absolute inset-0 rounded-full opacity-20", barra)} />
      <div
        className="absolute inset-y-0 rounded-r-full bg-tinta/10"
        style={{ left: `${escala.marca}%`, width: `${Math.max(0, escala.banda - escala.marca)}%` }}
        data-banda-tolerancia
        aria-hidden
      />
      <div className={cx("absolute inset-y-0 left-0 rounded-full", barra)} style={{ width: `${ancho}%`, minWidth: pct > 0 ? 6 : 0 }} />
      <div className="absolute -top-1 h-5 w-[3px] rounded-full bg-tinta ring-2 ring-white" style={{ left: `calc(${escala.marca}% - 1.5px)` }} data-marca-100 aria-hidden />
      {desborda && (
        <span className="absolute -top-1 right-0 inline-flex h-5 items-center rounded-full bg-white px-1 text-[11px] font-semibold tabular-nums text-tinta ring-1 ring-linea" data-desborde aria-hidden>
          <ChevronsRight size={12} />
          {`>${escala.max}%`}
        </span>
      )}
    </div>
  );
}

/** Días por etapa apilados (2px de separación). */
function BarraEtapas({ d, alto = "h-3" }: { d: DiasPorEtapa; alto?: string }) {
  const visibles = ORDEN_ETAPAS.filter((k) => d[k] > 0);
  const texto = visibles.map((k) => `${NOMBRE_ESTADO[k]} ${d[k]} d`).join(" · ");
  return (
    <div className={cx("flex w-full gap-[2px] overflow-hidden rounded-full", alto)} role="img" aria-label={texto || "Sin días registrados"}>
      {visibles.map((k) => (
        <div key={k} title={`${NOMBRE_ESTADO[k]}: ${d[k]} días`} style={{ flexGrow: d[k], flexBasis: 0, background: ETAPA_COLOR[k] }} />
      ))}
      {visibles.length === 0 && <div className="flex-1 bg-marca-suave" />}
    </div>
  );
}

/**
 * Número principal. En celular: una fila (ícono · número · estado); en escritorio: tarjeta alta. `extra` (mini
 * gráfico) va a la derecha del número o, con `extraEnEtiqueta` (números largos como montos), en la línea de la
 * etiqueta, para que los números de las cuatro tarjetas queden alineados.
 */
function Tile({
  href,
  icono: Icono,
  tono,
  chip,
  valor,
  etiqueta,
  extra,
  extraEnEtiqueta = false,
  nota,
}: {
  href: string;
  icono: typeof Clock;
  tono: string;
  chip: React.ReactNode;
  valor: string;
  etiqueta: string;
  extra?: React.ReactNode;
  extraEnEtiqueta?: boolean;
  nota?: string;
}) {
  return (
    <a href={href} className="tarjeta flex items-center gap-3 p-4 transition hover:-translate-y-0.5 sm:flex-col sm:items-stretch sm:p-5">
      <span className="flex items-center justify-between gap-2">
        <span className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl", tono)}>
          <Icono size={20} aria-hidden />
        </span>
        <span className="hidden sm:inline-flex">{chip}</span>
      </span>
      <span className="flex min-w-0 flex-1 items-end justify-between gap-3">
        <span className={cx("min-w-0", extraEnEtiqueta && "sm:flex-1")}>
          <span className="block text-3xl font-bold tracking-tight text-tinta sm:text-4xl">{valor}</span>
          {extra && extraEnEtiqueta ? (
            <span className="flex items-center gap-3">
              <span className="shrink-0 text-sm text-tinta-3">{etiqueta}</span>
              <span className="hidden min-w-0 flex-1 sm:block [&>*]:w-full">{extra}</span>
            </span>
          ) : (
            <span className="block text-sm text-tinta-3">{etiqueta}</span>
          )}
          {nota && (
            <span className="mt-0.5 inline-flex items-center gap-1 text-sm font-semibold text-alerta-tinta">
              <AlertTriangle size={14} aria-hidden /> {nota}
            </span>
          )}
        </span>
        {extra && !extraEnEtiqueta && <span className="hidden sm:mb-1 sm:flex sm:w-1/2 sm:justify-end [&>*]:w-full">{extra}</span>}
      </span>
      <span className="flex flex-col items-end gap-2 sm:hidden">
        {chip}
        {extra}
      </span>
    </a>
  );
}

function Seccion({ id, icono: Icono, tono, titulo, chip, accion, children }: { id: string; icono: typeof Clock; tono: string; titulo: string; chip?: React.ReactNode; accion?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="tarjeta min-w-0 scroll-mt-36 p-5 sm:scroll-mt-24 sm:p-6">
      <header className="mb-5 flex items-center gap-3">
        <span className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl", tono)}>
          <Icono size={20} aria-hidden />
        </span>
        <h2 className="min-w-0 flex-1 text-lg font-semibold leading-snug text-tinta">{titulo}</h2>
        {chip}
      </header>
      {accion && <div className="-mt-2 mb-5">{accion}</div>}
      {children}
    </section>
  );
}

export default async function Exec({ searchParams }: { searchParams: Promise<{ empresa?: string; periodo?: string }> }) {
  const u = await requirePagina(["executive", "admin"]);
  const q = await searchParams;
  // Parámetros inválidos → URL canónica (empresa desconocida del administrador; periodo que no existe)
  const periodoValido = PERIODOS_COSTO.find((p) => p === q.periodo);
  const empresaInvalida = u.rol === "admin" && q.empresa !== undefined && !empresaPorClave(q.empresa);
  if (empresaInvalida || (q.periodo !== undefined && !periodoValido)) {
    const s = new URLSearchParams();
    if (u.rol === "admin" && !empresaInvalida && q.empresa) s.set("empresa", q.empresa);
    if (periodoValido && periodoValido !== "mes") s.set("periodo", periodoValido);
    redirect(s.size ? `/exec?${s}` : "/exec");
  }
  const empresa = empresaDe(u, q.empresa); // gerencia: siempre la propia; admin: la elegida
  const hoy = hoyLocal();
  const m = metricasExec(getDbEmpresa(empresa.clave), hoy);
  const { costo, tiempo, pipeline, entregados, metas, desglose, pagos, indefinido } = m;
  const escalaCostos = escalaCosto(metas.tolerancia_costo_pct, costo.proyectos.map((p) => p.pct));
  const escalaEntregados = escalaCosto(metas.tolerancia_costo_pct, entregados.map((p) => p.pct_costo));

  // Costo recurrente por día, mes o año (?periodo=dia|mes|anio; por defecto, mes)
  const periodo: PeriodoCosto = periodoValido ?? "mes";
  const sufijo = PERIODO[periodo].sufijo;
  const rec: MontoPorPeriodo = desglose.recurrente.por_periodo;
  const partesRec = desgloseRecurrente(rec[periodo], desglose.recurrente.por_tipo.map((t) => t.por_periodo.anio));
  const pctTipo = porcentajes(desglose.unico_clp, desglose.recurrente_clp);
  const maxProyecto = Math.max(1, ...desglose.proyectos.map((p) => p.total_clp));
  /** Enlace a esta vista conservando la empresa (administradores) y el periodo del costo recurrente. */
  const hrefExec = (op: { empresa?: string; periodo?: PeriodoCosto }) => {
    const s = new URLSearchParams();
    if (u.rol === "admin") s.set("empresa", op.empresa ?? empresa.clave);
    const p = op.periodo ?? periodo;
    if (p !== "mes") s.set("periodo", p);
    return s.size ? `/exec?${s}` : "/exec";
  };

  const anio = hoy.slice(0, 4);
  const fecha = (f: string) => fechaCorta(f).replace(/^\S+ /, "") + (f.slice(0, 4) !== anio ? ` ${f.slice(2, 4)}` : ""); // "3 oct" / "29 ene 27"
  const cargadas = pipeline.etapas.filter((e) => e.saturada);

  // ── Línea de tiempo (concepto → cliente): un eje común para todos los proyectos en desarrollo
  const proyectosT = tiempo.proyectos;
  const d0 = proyectosT.length ? proyectosT.map((p) => p.fecha_inicio).sort()[0] : hoy;
  const fin = [hoy, ...proyectosT.map((p) => p.fecha_entrega_estimada)].sort().reverse()[0];
  const span = Math.max(30, diasEntre(d0, fin));
  const total = span + Math.round(span * 0.03);
  const pos = (f: string) => Math.max(0, Math.min(100, (diasEntre(d0, f) / total) * 100));
  const ejeEscritorio = etiquetasEje(d0, total, 8);
  const ejeCelular = etiquetasEje(d0, total, 4);
  const meses = etiquetasEje(d0, total, 99).slice(1); // una línea por inicio de mes dentro del eje
  /** Primera etiqueta pegada al borde izquierdo y las del extremo derecho hacia adentro, para que no se corten. */
  const anclaje = (f: string) => (pos(f) < 6 ? "" : pos(f) > 94 ? "-translate-x-full" : "-translate-x-1/2");

  const estadoPlazo = (p: ProyectoEnCurso) =>
    p.situacion === "atrasado" ? (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-error-tinta">
        <CircleX size={13} aria-hidden /> {diasAtraso(p.dias_restantes)} d atraso
      </span>
    ) : p.situacion === "por_vencer" ? (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-alerta-tinta">
        <AlertTriangle size={13} aria-hidden /> faltan {p.dias_restantes} d
      </span>
    ) : (
      <span className="whitespace-nowrap text-xs text-tinta-3">faltan {p.dias_restantes} d</span>
    );

  const totalPipeline = Math.max(1, pipeline.en_desarrollo);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-linea/70 bg-fondo/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 lg:px-8">
          <Marca conTexto={false} />
          <div className="min-w-0">
            <p className="text-base font-semibold text-tinta">Gerencia General</p>
            <p className="text-xs text-tinta-3">
              {empresa.nombre} · {fechaLarga(hoy)}
            </p>
          </div>
          {u.rol === "admin" && (
            <nav aria-label="Empresa" className="segmentos bg-superficie shadow-tarjeta">
              {EMPRESAS.map((e) => (
                <Link
                  key={e.clave}
                  href={hrefExec({ empresa: e.clave })}
                  aria-current={e.clave === empresa.clave ? "page" : undefined}
                  className={cx("segmento", e.clave === empresa.clave && "bg-marca text-white shadow-sm hover:text-white")}
                >
                  {e.nombre}
                </Link>
              ))}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-2">
            {u.rol === "admin" && (
              <Link href={`/admin?empresa=${empresa.clave}`} title="Jefatura" aria-label="Jefatura" className="boton-icono bg-superficie">
                <LayoutList size={18} />
              </Link>
            )}
            {puedeUsarPortal(u) && (
              <Link href="/gerencia" title="Portal gerencial (asistente)" aria-label="Portal gerencial" className="boton-suave min-h-11 bg-superficie">
                <MessagesSquare size={16} aria-hidden /> <span className="sm:hidden">Portal</span>
                <span className="hidden sm:inline">Portal gerencial</span>
              </Link>
            )}
            <Link href="/cambiar-pin" aria-label="Cambiar código" title="Cambiar código" className="boton-icono bg-superficie">
              <KeyRound size={18} />
            </Link>
            <BotonSalir conTexto={false} className="bg-superficie" />
            <span className="flex items-center gap-2" title={u.rol === "admin" ? `${u.nombre} (vista de administrador)` : u.nombre}>
              <Avatar nombre={u.nombre} tamano={40} />
              <span className="hidden min-w-0 text-sm leading-tight sm:block">
                <span className="block max-w-40 truncate font-semibold text-tinta">{u.nombre}</span>
                {u.rol === "admin" && <span className="block text-xs text-tinta-3">(vista de administrador)</span>}
              </span>
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 lg:px-8">
        <h1 className="sr-only">Panel de gerencia de {empresa.nombre}</h1>

        {cargadas.length > 0 && (
          <div role="alert" className="flex items-center gap-3 rounded-3xl bg-alerta-fondo px-5 py-4 text-alerta-tinta">
            <AlertTriangle size={22} className="shrink-0" aria-hidden />
            <p className="text-sm sm:text-base">
              <b className="font-semibold">{cargadas.map((e) => `${e.nombre}: ${e.proyectos.length} proyectos`).join(" · ")}.</b> Sumar proyectos ahora
              retrasa los que están en curso.
            </p>
          </div>
        )}

        {/* ── Resumen: cuatro números */}
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          <Tile
            href="#costo"
            icono={Wallet}
            tono="bg-pastel-durazno text-alerta-tinta"
            chip={<Chip e={costo.estado} />}
            valor={costo.con_estimacion ? `${costo.dentro}/${costo.con_estimacion}` : "—"}
            etiqueta="dentro del costo BOM"
          />
          <Tile
            href="#desglose"
            icono={Coins}
            tono="bg-recurrente-fondo text-recurrente-tinta"
            chip={
              rec[periodo] > 0 ? (
                <span className="chip bg-recurrente-fondo text-recurrente-tinta" title={`Costo recurrente vigente ${sufijo}`}>
                  <Repeat size={13} aria-label="Recurrente" /> {clp(rec[periodo])} {sufijo}
                </span>
              ) : (
                <span className="chip bg-suave text-tinta-3">Sin recurrentes</span>
              )
            }
            valor={clp(desglose.total_clp)}
            etiqueta="costo total"
            extraEnEtiqueta
            extra={
              desglose.total_clp > 0 ? (
                <span className="block w-24 sm:w-full">
                  <BarraTipoCosto unico={desglose.unico_clp} recurrente={desglose.recurrente_clp} alto="h-2.5" />
                </span>
              ) : undefined
            }
          />
          <Tile
            href="#plazo"
            icono={Clock}
            tono="bg-pastel-azul text-pastel-azul-tinta"
            chip={<Chip e={tiempo.estado} />}
            valor={tiempo.en_desarrollo ? `${tiempo.en_plazo}/${tiempo.en_desarrollo}` : "—"}
            etiqueta="a tiempo para su entrega"
            nota={tiempo.por_vencer > 0 ? `${tiempo.por_vencer} por vencer` : undefined}
          />
          <Tile
            href="#pipeline"
            icono={Workflow}
            tono="bg-pastel-lila text-pastel-lila-tinta"
            chip={cargadas.length > 0 ? <Chip e="en_riesgo" texto="Cargado" /> : <span className="chip bg-suave text-tinta-3">Normal</span>}
            valor={`${pipeline.en_desarrollo}`}
            etiqueta="en desarrollo"
            extra={
              /* Mini pipeline: proyectos por etapa */
              <span className="flex h-7 w-24 gap-[2px] overflow-hidden rounded-lg sm:w-1/2" role="img" aria-label={pipeline.etapas.map((e) => `${e.nombre} ${e.proyectos.length}`).join(", ")}>
                {pipeline.etapas.map((e) =>
                  e.proyectos.length ? (
                    <span
                      key={e.estado}
                      title={`${e.nombre}: ${e.proyectos.length}`}
                      className={cx("flex items-center justify-center text-xs font-bold", e.estado === "concepto" ? "text-tinta" : "text-white")}
                      style={{ flexGrow: e.proyectos.length / totalPipeline, flexBasis: 0, background: ETAPA_COLOR[e.estado] }}
                    >
                      {e.proyectos.length}
                    </span>
                  ) : null,
                )}
                {pipeline.en_desarrollo === 0 && <span className="flex-1 bg-suave" />}
              </span>
            }
          />
        </div>

        {/* ── 1. Costo vs BOM */}
        <Seccion id="costo" icono={Wallet} tono="bg-pastel-durazno text-alerta-tinta" titulo="Costo vs BOM" chip={<Chip e={costo.estado} />}
          accion={u.rol === "admin" ? <EditorMetas empresa={empresa.clave} metas={metas} defecto={METAS_DEFECTO} /> : undefined}>
          <p className="mb-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-3xl font-bold tracking-tight text-tinta">{clp(costo.total_clp)}</span>
            <span className="text-sm text-tinta-3">de {clp(costo.estimado_clp)} estimados</span>
            <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-full bg-suave px-2.5 py-0.5 text-xs font-medium text-tinta-2">
              <span>{`+${clp(costo.periodo_clp)} en 14 días`}</span>
              <span aria-hidden>·</span>
              <span>{`${clp(costo.periodo_anterior_clp)} los 14 anteriores`}</span>
              <span className="inline-flex items-center gap-1 font-semibold text-tinta">
                {costo.periodo_clp > costo.periodo_anterior_clp ? (
                  <ArrowUp size={13} aria-hidden />
                ) : costo.periodo_clp < costo.periodo_anterior_clp ? (
                  <ArrowDown size={13} aria-hidden />
                ) : (
                  <Minus size={13} aria-hidden />
                )}
                {`${costo.periodo_clp > costo.periodo_anterior_clp ? "más que" : costo.periodo_clp < costo.periodo_anterior_clp ? "menos que" : "igual que"} los 14 anteriores`}
              </span>
            </span>
          </p>
          {costo.proyectos.length === 0 ? (
            <p className="text-sm text-tinta-3">Sin proyectos en curso.</p>
          ) : (
            <ul className="grid gap-x-10 gap-y-4 md:grid-cols-2">
              {costo.proyectos.map((p) => {
                const sinCompras = p.total_clp === 0;
                return (
                  <li key={p.id} className="min-w-0">
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate" title={p.nombre}>
                        <span className="whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>{" "}
                        <span className="text-tinta-2">{p.nombre}</span>
                      </span>
                      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                        {p.estado === "pausado" && (
                          <span className="inline-flex items-center gap-1 self-center rounded-full bg-suave px-2 py-0.5 text-[11px] font-medium text-tinta-2">
                            <PauseCircle size={12} aria-hidden /> En pausa
                          </span>
                        )}
                        {sinCompras ? (
                          <span className="text-xs text-tinta-3">Sin compras</span>
                        ) : (
                          <>
                            <b className="font-semibold text-tinta">{p.pct === null ? "—" : `${p.pct === 0 ? "<1" : p.pct}%`}</b>
                            <span className="ml-1.5 text-xs text-tinta-3" title={clp(p.total_clp)}>{compacto(p.total_clp)}</span>
                          </>
                        )}
                      </span>
                    </div>
                    {p.pct !== null ? (
                      <BarraCosto
                        pct={p.pct}
                        escala={escalaCostos}
                        estado={KPI_COSTO[p.situacion]}
                        titulo={sinCompras ? "Sin compras" : `${clp(p.total_clp)} de ${clp(p.estimado_clp)} (${p.pct}%)`}
                      />
                    ) : (
                      <p className="text-xs text-tinta-3">Sin estimación BOM{p.estado === "pausado" ? " · En pausa" : ""}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {pipeline.pausados.length > 0 && (
            <div className="mt-5 border-t border-linea pt-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-tinta">
                <PauseCircle size={14} aria-hidden /> Proyectos en pausa ({pipeline.pausados.length})
              </h3>
              <ul className="grid gap-x-10 gap-y-2 md:grid-cols-2" data-pausados>
                {pipeline.pausados.map((p) => (
                  <li key={p.id} className="flex min-w-0 items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate" title={p.nombre}>
                      <span className="whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>{" "}
                      <span className="text-tinta-2">{p.nombre}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-tinta-3">
                      {p.dias_en_etapa} d en pausa · {p.costo_clp === 0 ? "Sin compras" : clp(p.costo_clp)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-tinta-3">Los pausados no cuentan en tiempo ni en el pipeline; aparecen en las barras de costo solo si ya gastaron.</p>
            </div>
          )}
          <p className="mt-4 flex items-center gap-2 text-xs text-tinta-3">
            <span aria-hidden className="inline-block h-3 w-[3px] rounded-full bg-tinta" /> 100% del BOM
            <span aria-hidden className="ml-2 inline-block h-3 w-5 rounded-sm bg-tinta/10" /> {`+${metas.tolerancia_costo_pct}% tolerancia`}
          </p>
        </Seccion>

        {/* ── 2. Desglose de costos: total (único vs recurrente), recurrente por periodo y por proyecto */}
        <Seccion id="desglose" icono={Coins} tono="bg-recurrente-fondo text-recurrente-tinta" titulo="Desglose de costos">
          {desglose.compras === 0 ? (
            <p className="text-sm text-tinta-3">Sin compras registradas.</p>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Total: único vs recurrente */}
                <div className="flex min-w-0 flex-col gap-4 self-start rounded-3xl bg-suave p-4 sm:p-5 lg:justify-between">
                  <div>
                    <p className="text-sm font-medium text-tinta-2">Costo total</p>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-3xl font-bold tracking-tight text-tinta">{clp(desglose.total_clp)}</span>
                      <span className="text-sm text-tinta-3">
                        {desglose.compras} {desglose.compras === 1 ? "compra" : "compras"} · todos los proyectos
                      </span>
                    </p>
                  </div>
                  <div>
                    <BarraTipoCosto unico={desglose.unico_clp} recurrente={desglose.recurrente_clp} alto="h-4" />
                    <ul className="mt-4 grid grid-cols-2 gap-3">
                      {(["unico", "recurrente"] as const).map((t) => (
                        <li key={t} className="min-w-0">
                          <span className="flex items-center gap-1.5 text-sm text-tinta-2">
                            <MuestraCosto tipo={t} /> {NOMBRE_COSTO[t]}
                            {t === "recurrente" && <Repeat size={13} className="text-recurrente-tinta" aria-hidden />}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                            <b className="text-xl font-bold text-tinta">{clp(t === "unico" ? desglose.unico_clp : desglose.recurrente_clp)}</b>
                            <span className="text-sm text-tinta-3">{pctTipo[t]}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-xs text-tinta-3">
                    {desglose.por_validar_clp > 0 ? `Incluye ${clp(desglose.por_validar_clp)} por validar. ` : ""}Envío e impuesto incluidos; sin
                    rechazadas.
                  </p>
                </div>

                {/* Recurrente vigente, llevado al periodo elegido */}
                <div className="min-w-0 rounded-3xl bg-recurrente-fondo/70 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-recurrente-tinta">
                      <Repeat size={15} aria-hidden /> Costo recurrente
                    </p>
                    <nav aria-label="Ver el costo recurrente por" className="inline-flex items-center gap-0.5 rounded-full bg-superficie p-0.5 shadow-sm">
                      {PERIODOS_COSTO.map((p) => (
                        <Link
                          key={p}
                          href={hrefExec({ periodo: p })}
                          scroll={false}
                          replace
                          aria-current={p === periodo ? "true" : undefined}
                          className={cx(
                            "inline-flex min-h-11 items-center rounded-full px-3 text-xs font-semibold transition",
                            p === periodo ? "bg-recurrente text-white" : "text-tinta-3 hover:text-tinta",
                          )}
                        >
                          {PERIODO[p].nombre}
                        </Link>
                      ))}
                    </nav>
                  </div>
                  {desglose.recurrente.costos.length === 0 ? (
                    <p className="mt-3 text-sm text-tinta-2">
                      Sin costos recurrentes. Al registrar una compra se puede marcar como recurrente diaria, mensual o anual.
                    </p>
                  ) : (
                    <>
                      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                        <span className="text-3xl font-bold tracking-tight text-tinta">{clp(rec[periodo])}</span>
                        <span className="text-lg font-semibold text-tinta-2">{sufijo}</span>
                      </p>
                      <p className="text-xs text-tinta-3">
                        ≈{" "}
                        {PERIODOS_COSTO.filter((p) => p !== periodo)
                          .map((p) => `${clp(rec[p])} ${PERIODO[p].sufijo}`)
                          .join(" · ")}
                      </p>
                      <ul className="mt-4 space-y-3">
                        {desglose.recurrente.por_tipo.map((t, i) => (
                          <li key={t.tipo}>
                            <div className="flex items-end justify-between gap-x-3 text-sm">
                              <span className="min-w-0">
                                <b className="font-semibold text-tinta">{TIPO_RECURRENTE[t.tipo].nombre}</b>
                                <span className="block text-xs text-tinta-3">
                                  {t.costos} {t.costos === 1 ? "costo" : "costos"} · {clp(t.monto_clp)} {PERIODO[TIPO_RECURRENTE[t.tipo].unidad].sufijo}
                                </span>
                              </span>
                              <span className="whitespace-nowrap tabular-nums">
                                <b className="font-semibold text-tinta">{clp(partesRec.montos[i])}</b>{" "}
                                <span className="text-xs text-tinta-3">{sufijo}</span>
                              </span>
                            </div>
                            <div
                              className="mt-1.5 h-2 rounded-full bg-superficie"
                              role="img"
                              aria-label={`${TIPO_RECURRENTE[t.tipo].nombre}: ${partesRec.pct[i]}% del costo recurrente`}
                            >
                              <div
                                className="h-full rounded-full bg-recurrente"
                                style={{ width: `${(t.por_periodo.anio / Math.max(1, rec.anio)) * 100}%`, minWidth: 6 }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </div>

              {/* Por proyecto: misma escala para todos; el largo es el costo total */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-sm font-semibold text-tinta">Por proyecto</h3>
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-tinta-3">
                  {(["unico", "recurrente"] as const).map((t) => (
                    <li key={t} className="flex items-center gap-1.5">
                      <MuestraCosto tipo={t} /> {NOMBRE_COSTO[t]}
                    </li>
                  ))}
                  <li className="flex items-center gap-1">
                    <Repeat size={12} className="text-recurrente-tinta" aria-hidden /> recurrente vigente {sufijo}
                  </li>
                </ul>
              </div>
              <ul className="mt-3 space-y-3 sm:space-y-2.5">
                {desglose.proyectos.map((p) => {
                  const r = p.recurrente_por_periodo[periodo];
                  return (
                    <li key={p.id} className={FILA_COSTO}>
                      <span className="flex min-w-0 items-center gap-1.5 text-sm" title={p.nombre}>
                        <span className="line-clamp-2 min-w-0">
                          <span className="hidden whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta sm:inline">{p.codigo}</span>{" "}
                          <span className="text-tinta-2">{p.nombre}</span>
                        </span>
                        {p.estado === "entregado" && (
                          <span className="chip shrink-0 whitespace-nowrap bg-ok-fondo text-ok-tinta">
                            <PackageCheck size={13} aria-hidden /> Entregado
                          </span>
                        )}
                        {p.estado === "pausado" && (
                          <span className="chip shrink-0 whitespace-nowrap bg-suave text-tinta-3">
                            <PauseCircle size={13} aria-hidden /> En pausa
                          </span>
                        )}
                      </span>
                      <div className="order-last col-span-2 sm:order-none sm:col-span-1">
                        <BarraTipoCosto unico={p.unico_clp} recurrente={p.recurrente_clp} ancho={(p.total_clp / maxProyecto) * 100} />
                      </div>
                      <span className="text-right">
                        <b className="block text-sm font-semibold tabular-nums text-tinta">{clp(p.total_clp)}</b>
                        {r > 0 && <MontoRecurrente monto={r} periodo={periodo} className="sm:hidden" />}
                      </span>
                      <span className="hidden text-right sm:block">
                        {r > 0 ? <MontoRecurrente monto={r} periodo={periodo} /> : <span className="text-xs text-tinta-3">—</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>

              {/* Cada costo recurrente, a un clic */}
              {desglose.recurrente.costos.length > 0 && (
                <details className="group mt-5 rounded-2xl bg-suave">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-tinta-2 [&::-webkit-details-marker]:hidden">
                    <Repeat size={15} className="text-recurrente-tinta" aria-hidden /> Costos recurrentes ({desglose.recurrente.costos.length})
                    <ChevronDown size={16} className="ml-auto text-tinta-3 transition group-open:rotate-180" aria-hidden />
                  </summary>
                  <ul className="divide-y divide-linea border-t border-linea">
                    {desglose.recurrente.costos.map((c, i) => {
                      const unidad = TIPO_RECURRENTE[c.tipo].unidad;
                      return (
                        <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_9rem_8rem]">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-tinta" title={c.item}>
                              {c.item}
                            </span>
                            <span className="block text-xs text-tinta-3">
                              {c.proyectos.map((p, j) => (
                                <span key={p.codigo}>
                                  {j > 0 && " · "}
                                  <span className="whitespace-nowrap font-mono font-semibold text-marca-tinta" title={p.nombre}>
                                    {p.codigo}
                                  </span>
                                </span>
                              ))}
                              {" · "}último registro {fecha(c.ultimo_registro)}
                              {c.registros > 1 && ` · ${c.registros} registros (${clp(c.pagado_clp)} en total)`}
                            </span>
                          </span>
                          <span className="hidden sm:block">
                            <span className="chip bg-recurrente-fondo text-recurrente-tinta">
                              <Repeat size={12} aria-hidden /> {TIPO_RECURRENTE[c.tipo].nombre}
                            </span>
                          </span>
                          <span className="whitespace-nowrap text-right text-sm tabular-nums">
                            <b className="font-semibold text-tinta">{clp(c.monto_clp)}</b> <span className="text-xs text-tinta-3">{PERIODO[unidad].sufijo}</span>
                          </span>
                          <span className={cx("col-span-2 text-right text-xs tabular-nums text-tinta-3 sm:col-span-1", unidad === periodo && "hidden sm:block")}>
                            {unidad === periodo ? "" : `≈ ${clp(c.por_periodo[periodo])} ${sufijo}`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </>
          )}
        </Seccion>

        {/* ── Estado de pago: por enviar, esperando pago y compradas */}
        <Seccion id="pagos" icono={Receipt} tono="bg-pastel-menta text-ok-tinta" titulo="Estado de pago de las compras">
          <div className="grid gap-4 lg:grid-cols-3">
            {pagos.map((g) => {
              const { nombre, ayuda, clase, Icono } = ESTADO_PAGO[g.estado_pago];
              return (
                <div key={g.estado_pago} className="flex min-w-0 flex-col rounded-3xl bg-suave p-4">
                  <div className="flex items-center gap-3">
                    <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", clase)}>
                      <Icono size={18} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-tinta">{nombre}</span>
                      <span className="block text-xs text-tinta-3">{ayuda}</span>
                    </span>
                  </div>
                  <p className="mt-3 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-2xl font-bold tracking-tight text-tinta">{clp(g.total_clp)}</span>
                    <span className="text-sm text-tinta-3">
                      {g.compras} {g.compras === 1 ? "compra" : "compras"}
                    </span>
                  </p>
                  {g.por_validar_clp > 0 && <p className="text-xs text-tinta-3">Incluye {clp(g.por_validar_clp)} por validar</p>}
                  {g.items.length === 0 ? (
                    <p className="mt-3 text-sm text-tinta-3">Sin compras.</p>
                  ) : (
                    <ul className="mt-3 max-h-96 divide-y divide-linea overflow-y-auto rounded-2xl bg-superficie">
                      {g.items.map((c) => (
                        <li key={c.id} className="flex items-start gap-3 px-3 py-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start gap-1.5 text-sm font-medium text-tinta">
                              <span className="line-clamp-2 min-w-0" title={c.item}>
                                {c.item}
                              </span>
                              {c.tipo_costo !== "unico" && <Repeat size={12} className="mt-1 shrink-0 text-recurrente-tinta" aria-label="Recurrente" />}
                            </span>
                            <span className="block text-xs text-tinta-3">
                              {c.proyectos.map((p, j) => (
                                <span key={p.codigo}>
                                  {j > 0 && " · "}
                                  <span className="whitespace-nowrap font-mono font-semibold text-marca-tinta" title={p.nombre}>
                                    {p.codigo}
                                  </span>
                                </span>
                              ))}
                              {" · "}
                              {c.persona} · <span className="whitespace-nowrap">{fecha(c.fecha)}</span>
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <b className="block text-sm font-semibold tabular-nums text-tinta">{clp(c.monto_clp)}</b>
                            {c.por_validar && <span className="block text-[11px] text-alerta-tinta">por validar</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </Seccion>

        {/* ── 3. Concepto → cliente: línea de tiempo */}
        <Seccion id="plazo" icono={Clock} tono="bg-pastel-azul text-pastel-azul-tinta" titulo="Concepto → cliente" chip={<Chip e={tiempo.estado} />}>
          {proyectosT.length === 0 ? (
            <p className="text-sm text-tinta-3">Sin proyectos en desarrollo.</p>
          ) : (
            <>
              {/* «Hoy» sobre el eje, en su propia fila: nunca tapa un mes */}
              <div className={FILA} aria-hidden>
                <span className="hidden sm:block" />
                <div className="relative col-span-2 h-5 text-[11px] sm:col-span-1">
                  <span className="absolute z-10 -translate-x-1/2 rounded-full bg-tinta px-1.5 font-semibold text-white" style={{ left: `${pos(hoy)}%` }}>
                    Hoy
                  </span>
                </div>
              </div>
              {/* eje de meses: el año en la primera etiqueta y en cada enero */}
              <div className={cx(FILA, "mb-1")} aria-hidden>
                <span className="hidden sm:block" />
                <div className="relative col-span-2 h-5 text-[11px] text-tinta-3 sm:col-span-1">
                  {[
                    { eje: ejeCelular, clase: "sm:hidden" },
                    { eje: ejeEscritorio, clase: "hidden sm:inline" },
                  ].flatMap(({ eje, clase }) =>
                    eje.map((x) => (
                      <span key={`${clase}${x.f}`} className={cx("absolute whitespace-nowrap", anclaje(x.f), clase)} style={{ left: `${pos(x.f)}%` }}>
                        {x.etiqueta}
                      </span>
                    )),
                  )}
                </div>
              </div>
              <ul className="space-y-3 sm:space-y-2">
                {proyectosT.map((p) => (
                  <li key={p.id} className={FILA}>
                    <span className="min-w-0 truncate text-sm" title={p.nombre}>
                      <span className="whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>
                      <span className="block truncate text-xs text-tinta-2 sm:ml-1.5 sm:inline sm:text-sm">{p.nombre}</span>
                    </span>
                    <div
                      className="relative order-last col-span-2 h-6 sm:order-none sm:col-span-1"
                      role="img"
                      aria-label={`${p.codigo}: ${p.tramos.map((t) => `${NOMBRE_ESTADO[t.estado]} ${t.dias} d`).join(", ")}; entrega estimada ${fecha(p.fecha_entrega_estimada)}${p.hitos.length ? `; hitos: ${p.hitos.map((h) => `${h.titulo} (${NOMBRE_ESTADO[h.etapa]}, ${fecha(h.fecha)})`).join(", ")}` : ""}`}
                    >
                      {meses.map((x) => (
                        <span key={x.f} aria-hidden className="absolute inset-y-0 w-px bg-linea" style={{ left: `${pos(x.f)}%` }} />
                      ))}
                      {/* plan: inicio → entrega estimada */}
                      <span
                        className="absolute inset-y-[5px] rounded-full bg-marca-suave ring-1 ring-inset ring-marca/15"
                        style={{ left: `${pos(p.fecha_inicio)}%`, width: `${pos(p.fecha_entrega_estimada) - pos(p.fecha_inicio)}%` }}
                        title={`Plan: ${fecha(p.fecha_inicio)} → ${fecha(p.fecha_entrega_estimada)} (${p.dias_estimados} días)`}
                      />
                      {/* avance real por etapa, hasta hoy */}
                      <span
                        className="absolute inset-y-[5px] flex gap-[2px] overflow-hidden rounded-full"
                        style={{ left: `${pos(p.fecha_inicio)}%`, width: `${Math.max(0.6, pos(hoy) - pos(p.fecha_inicio))}%` }}
                      >
                        {p.tramos
                          .filter((t) => t.dias > 0)
                          .map((t, i) => (
                            <span
                              key={i}
                              title={`${NOMBRE_ESTADO[t.estado]}: ${fecha(t.desde)} → ${t.hasta === hoy ? "hoy" : fecha(t.hasta)} (${t.dias} días)`}
                              style={{ flexGrow: t.dias, flexBasis: 0, background: colorDe(t.estado) }}
                            />
                          ))}
                      </span>
                      <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-tinta/60" style={{ left: `${pos(hoy)}%` }} />
                      {p.hitos.map((h) => (
                        <span
                          key={h.id}
                          className="absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-white ring-2 ring-tinta"
                          style={{ left: `${pos(h.fecha)}%` }}
                          title={`${h.titulo} · ${NOMBRE_ESTADO[h.etapa]} · ${fecha(h.fecha)}`}
                        />
                      ))}
                      {p.situacion === "atrasado" && (
                        <span
                          className="absolute inset-y-0 w-[3px] rounded-full bg-error ring-2 ring-white"
                          style={{ left: `calc(${pos(p.fecha_entrega_estimada)}% - 1.5px)` }}
                          title={`Entrega estimada: ${fecha(p.fecha_entrega_estimada)}`}
                        />
                      )}
                    </div>
                    <span className="text-right">{estadoPlazo(p)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Leyenda conPlan />
                <span className="flex items-center gap-1.5 text-xs text-tinta-3">
                  <AlertTriangle size={13} className="text-alerta-tinta" aria-hidden /> vence en ≤14 días
                </span>
                <span className="flex items-center gap-1.5 text-xs text-tinta-3">
                  <span aria-hidden className="inline-block h-3 w-[3px] rounded-full bg-error" /> Entrega estimada vencida
                </span>
                <span className="flex items-center gap-1.5 text-xs text-tinta-3">
                  <span aria-hidden className="inline-block h-2.5 w-2.5 rotate-45 rounded-[2px] bg-white ring-2 ring-tinta" /> Hito logrado
                </span>
              </div>
            </>
          )}
        </Seccion>

        {/* ── 4. Pipeline */}
        <Seccion
          id="pipeline"
          icono={Workflow}
          tono="bg-pastel-lila text-pastel-lila-tinta"
          titulo="Pipeline"
          chip={cargadas.length > 0 ? <Chip e="en_riesgo" texto="Cargado" /> : <span className="chip bg-suave text-tinta-3">Normal</span>}
        >
          <div className="grid gap-3 md:grid-cols-3">
            {pipeline.etapas.map((e) => (
              <div key={e.estado} className={cx("min-w-0 rounded-3xl p-4", e.saturada ? "bg-alerta-fondo/70 ring-2 ring-alerta/50" : "bg-suave")}>
                <div className="mb-3 flex items-center gap-2">
                  <Muestra etapa={e.estado} />
                  <h3 className="text-sm font-semibold text-tinta">{e.nombre}</h3>
                  {e.saturada && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-alerta-tinta">
                      <AlertTriangle size={13} aria-hidden /> Cargada
                    </span>
                  )}
                  <span className="ml-auto text-3xl font-bold leading-none tabular-nums text-tinta">{e.proyectos.length}</span>
                </div>
                <ul className="space-y-2">
                  {e.proyectos.map((p) => (
                    <li key={p.id} className="rounded-2xl bg-superficie px-3 py-2.5" title={`${p.nombre} · ${p.dias_en_etapa} días en ${e.nombre.toLowerCase()}`}>
                      <div className="flex items-center gap-2">
                        <span className="line-clamp-2 min-w-0 flex-1 text-sm">
                          <span className="whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>{" "}
                          <span className="text-tinta-2">{p.nombre}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-suave px-2 py-0.5 text-xs font-semibold tabular-nums text-tinta-2">{p.dias_en_etapa} d</span>
                      </div>
                      {p.situacion === "atrasado" && (
                        <span className="chip mt-1.5 whitespace-nowrap bg-error-fondo text-error-tinta">
                          <CircleX size={13} aria-hidden /> {diasAtraso(p.dias_restantes)} d atraso
                        </span>
                      )}
                      {p.situacion === "por_vencer" && (
                        <span className="chip mt-1.5 whitespace-nowrap bg-alerta-fondo text-alerta-tinta">
                          <AlertTriangle size={13} aria-hidden /> Por vencer
                        </span>
                      )}
                      <HitosEtapa hitos={p.hitos.filter((h) => h.etapa === e.estado)} fecha={fecha} />
                    </li>
                  ))}
                  {e.proyectos.length === 0 && <li className="px-1 text-xs text-tinta-3">—</li>}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-tinta-3">
            <span>d = días en la etapa</span>
            {pipeline.pausados.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5">
                <PauseCircle size={14} aria-hidden /> En pausa:
                {pipeline.pausados.map((p) => (
                  <span key={p.id} title={p.nombre} className="rounded-full bg-suave px-2 py-0.5 text-tinta-2">
                    <span className="font-mono font-semibold text-marca-tinta">{p.codigo}</span> {p.nombre} · {p.dias_en_etapa} d
                  </span>
                ))}
              </span>
            )}
          </div>
        </Seccion>

        {/* ── Entregados */}
        <Seccion id="entregados" icono={PackageCheck} tono="bg-ok-fondo text-ok-tinta" titulo={`Entregados (${entregados.length})`}>
          {entregados.length === 0 ? (
            <p className="text-sm text-tinta-3">Aún no hay proyectos entregados.</p>
          ) : (
            <div className="space-y-2">
              {entregados.map((p) => (
                <details key={p.id} className="group rounded-2xl bg-suave">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <span className="w-full min-w-0 truncate text-sm sm:w-auto sm:flex-1" title={p.nombre}>
                      <span className="whitespace-nowrap font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>{" "}
                      <span className="font-medium text-tinta">{p.nombre}</span>
                    </span>
                    <span className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
                      <span className="whitespace-nowrap text-sm font-bold tabular-nums text-tinta" title="Días de concepto a cliente">
                        {p.dias_concepto_cliente === null ? "—" : `${p.dias_concepto_cliente} d`}
                      </span>
                      {p.desvio_dias === null ? (
                        <Chip e="sin_datos" texto="Sin fecha" />
                      ) : p.desvio_dias <= 0 ? (
                        <Chip e="en_meta" texto={textoEntrega(p.desvio_dias)} />
                      ) : (
                        <Chip e="fuera" texto={textoEntrega(p.desvio_dias)} />
                      )}
                      <Chip e={p.costo} texto={p.pct_costo === null ? "Sin BOM" : `${p.pct_costo}% BOM`} />
                      <ChevronDown size={18} className="text-tinta-3 transition group-open:rotate-180" aria-hidden />
                    </span>
                  </summary>
                  <div className="grid gap-5 border-t border-linea px-4 py-4 sm:grid-cols-[1.4fr_1fr_1fr]">
                    <div>
                      <p className="mb-2 text-xs text-tinta-3">
                        {fecha(p.fecha_inicio)} → {p.fecha_entregado ? fecha(p.fecha_entregado) : "?"}
                      </p>
                      <BarraEtapas d={p.dias_por_etapa} />
                      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-tinta-2">
                        {ORDEN_ETAPAS.filter((k) => p.dias_por_etapa[k] > 0).map((k) => (
                          <li key={k} className="flex items-center gap-1.5">
                            <Muestra etapa={k} /> {NOMBRE_ESTADO[k]} <b className="font-semibold text-tinta">{p.dias_por_etapa[k]} d</b>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="text-xs text-tinta-3">Entrega</p>
                      <p className="text-2xl font-bold text-tinta">{p.desvio_dias === null ? "—" : textoEntrega(p.desvio_dias)}</p>
                      <p className="text-xs text-tinta-3">estimada {fecha(p.fecha_entrega_estimada)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-tinta-3">Costo final</p>
                      <p className="text-2xl font-bold text-tinta">{p.pct_costo === null ? "—" : `${p.pct_costo}%`}</p>
                      <p className="mb-2 text-xs text-tinta-3">
                        {clp(p.costo_clp)} de {clp(p.estimado_clp)}
                      </p>
                      {p.pct_costo !== null && (
                        <BarraCosto
                          pct={p.pct_costo}
                          escala={escalaEntregados}
                          estado={p.costo}
                          titulo={`${clp(p.costo_clp)} de ${clp(p.estimado_clp)} (${p.pct_costo}%)`}
                        />
                      )}
                    </div>
                    {p.hitos.length > 0 && (
                      <div className="sm:col-span-3">
                        <p className="mb-2 text-xs text-tinta-3">Hitos logrados ({p.hitos.length})</p>
                        <div className="grid gap-3 sm:grid-cols-3">
                          {ETAPAS_DESARROLLO.map((et) => {
                            const hs = p.hitos.filter((h) => h.etapa === et);
                            return hs.length === 0 ? null : (
                              <div key={et} className="min-w-0">
                                <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-tinta">
                                  <Muestra etapa={et} /> {NOMBRE_ESTADO[et]}
                                </h4>
                                <ul className="space-y-1">
                                  {hs.map((h) => (
                                    <HitoItem key={h.id} h={h} fecha={fecha} />
                                  ))}
                                </ul>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
          {/* Indefinido: gastos de áreas (no de un proyecto) como inversión total; fuera de «Costo vs BOM» y del desglose */}
          {(indefinido.areas.length > 0 || indefinido.items.length > 0) && (
            <details id="indefinido" className="group mt-4 scroll-mt-36 rounded-2xl bg-suave sm:scroll-mt-24">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-2 text-sm sm:flex-1">
                  <Layers size={15} className="shrink-0 text-tinta-3" aria-hidden />
                  <span className="font-medium text-tinta">Indefinido</span>
                  <span className="text-tinta-3">· inversión total en áreas</span>
                </span>
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-tinta-3">
                    {indefinido.items.length} {indefinido.items.length === 1 ? "compra" : "compras"}
                  </span>
                  <b className="whitespace-nowrap text-sm font-bold tabular-nums text-tinta">{clp(indefinido.total_clp)}</b>
                  <ChevronDown size={16} className="shrink-0 text-tinta-3 transition group-open:rotate-180" aria-hidden />
                </span>
              </summary>
              <div className="px-4 pb-4">
                <p className="text-xs text-tinta-3">
                  Gastos de áreas, no de un proyecto: no suman al costo vs BOM ni al desglose.
                  {indefinido.por_validar_clp > 0 ? ` Incluye ${clp(indefinido.por_validar_clp)} por validar.` : ""}
                </p>
                {indefinido.areas.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2" aria-label="Total por área">
                    {indefinido.areas.map((a) => (
                      <li key={a.id} className="inline-flex items-baseline gap-2 rounded-full bg-superficie px-3 py-1.5 text-sm">
                        <span className="font-mono text-xs font-semibold text-marca-tinta" title={a.nombre}>{a.codigo}</span>
                        <span className="text-tinta-2">{a.nombre}</span>
                        <b className="font-semibold tabular-nums text-tinta">{clp(a.total_clp)}</b>
                        {a.estado === "pausado" && <span className="text-xs text-tinta-3">· en pausa</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {indefinido.items.length === 0 ? (
                  <p className="mt-3 text-sm text-tinta-3">Sin compras registradas en áreas.</p>
                ) : (
                  <ul className="mt-3 max-h-[32rem] divide-y divide-linea overflow-y-auto rounded-2xl bg-superficie">
                    {indefinido.items.map((c) => (
                      <li key={`${c.gasto_id}-${c.area.id}`} className="flex items-start gap-3 px-4 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start gap-1.5 text-sm font-medium text-tinta">
                            <span className="line-clamp-2 min-w-0" title={c.item}>{c.item}</span>
                            {c.tipo_costo !== "unico" && <Repeat size={12} className="mt-1 shrink-0 text-recurrente-tinta" aria-label="Recurrente" />}
                          </span>
                          {c.descripcion && <span className="line-clamp-2 block text-xs text-tinta-2">{c.descripcion}</span>}
                          <span className="block text-xs text-tinta-3">
                            <span className="whitespace-nowrap font-mono font-semibold text-marca-tinta" title={c.area.nombre}>{c.area.codigo}</span>
                            {" · "}
                            {c.persona} · <span className="whitespace-nowrap">{fecha(c.fecha)}</span> · {ESTADO_PAGO[c.estado_pago].corto}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <b className="block text-sm font-semibold tabular-nums text-tinta">{clp(c.monto_clp)}</b>
                          {c.total_compra_clp !== null && <span className="block text-[11px] text-tinta-3">de {clp(c.total_compra_clp)}</span>}
                          {c.estado === "pendiente" && <span className="block text-[11px] text-alerta-tinta">por validar</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          )}
        </Seccion>

        {/* ── Definiciones, a un clic */}
        <details className="tarjeta group px-5 py-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-tinta-2 [&::-webkit-details-marker]:hidden">
            <HelpCircle size={16} aria-hidden /> ¿Cómo se calcula?
            <ChevronDown size={16} className="ml-auto transition group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed text-tinta-2">
            <li>
              <b className="text-tinta">Costo vs BOM:</b> compras aprobadas y por validar (envío e impuesto incluidos; sin rechazadas) frente a la estimación BOM de cada proyecto no
              entregado. Hasta +{metas.tolerancia_costo_pct}% es «en riesgo»; más, «fuera de meta».
            </li>
            <li>
              <b className="text-tinta">Chip de 14 días:</b> lo comprado (aprobado y por validar, con envío e impuesto) en los últimos 14 días,
              incluido hoy, frente a los 14 días inmediatamente anteriores. Dice «más que», «menos que» o «igual que» los 14 anteriores.
            </li>
            <li>
              <b className="text-tinta">A tiempo y por vencer:</b> un proyecto en desarrollo está a tiempo si su entrega estimada no ha pasado.
              «Por vencer» (⚠) es el que está a tiempo pero vence en {DIAS_POR_VENCER} días o menos; sigue contando como a tiempo.
            </li>
            <li>
              <b className="text-tinta">Proyectos en pausa:</b> no cuentan en «a tiempo», ni en «en desarrollo» ni en el pipeline; se listan aparte.
              Sus compras sí suman al costo: aparecen en «Costo vs BOM» mientras tengan gasto y en el desglose.
            </li>
            <li>
              <b className="text-tinta">Porcentajes:</b> se redondean al entero más cercano; un costo mayor que cero pero menor a 1% del BOM se
              muestra como «&lt;1%».
            </li>
            <li>
              <b className="text-tinta">Desglose de costos:</b> todas las compras aprobadas y por validar (envío e impuesto incluidos) de
              todos los proyectos, también los entregados y en pausa (sin las áreas indefinidas), separadas en costo único y recurrente. El costo recurrente se
              lleva a día, mes o año: diario × 365 y mensual × 12 dan el valor anual; mes = año ÷ 12 y día = año ÷ 365. Si el mismo
              costo recurrente (mismo nombre y proyectos) se registra varias veces, por ejemplo cada mes, para el costo por periodo
              cuenta solo el registro más reciente; todos los pagos suman al costo total.
            </li>
            <li>
              <b className="text-tinta">Indefinido:</b> gastos de áreas (oficina, marketing, etc.) y no de un proyecto. No suman al costo vs
              BOM, al desglose ni al costo total: se muestran como inversión total al final de «Entregados», compra por compra, con lo que le toca a cada área.
            </li>
            <li>
              <b className="text-tinta">Estado de pago:</b> compras aprobadas y por validar (sin rechazadas), separadas en por enviar a pago (se
              enviarán a procesar más adelante), esperando pago (ya enviadas, falta pagarlas) y compradas (ya pagadas). Lo marca quien registra
              la compra y lo actualiza la persona o la jefatura. Todas suman al costo, estén pagadas o no. Todos los montos están en pesos: las compras ingresadas en dólares se convierten con el dólar del día en que se
              registran o editan.
            </li>
            <li>
              <b className="text-tinta">Concepto → cliente:</b> días desde el inicio del proyecto hasta la entrega. La meta es la fecha estimada que la
              jefatura registra al crear el proyecto. Los colores muestran en qué etapa estuvo cada tramo.
            </li>
            <li>
              <b className="text-tinta">Pipeline:</b> proyectos sin entregar, por etapa. Con más de {pipeline.aviso_por_etapa} en una misma etapa aparece
              un aviso: no es un tope, es una señal para no sumar carga.
            </li>
            <li>
              <b className="text-tinta">Entregados:</b> no cuentan arriba; cada uno muestra sus días reales, su entrega frente a la fecha estimada y su
              costo final frente al BOM.
            </li>
          </ul>
        </details>

      </main>
    </div>
  );
}
