"use client";

import { Check, ChevronLeft, ChevronRight, LoaderCircle, MessageSquare, Plus, Target, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Dialogo from "@/components/Dialogo";
import Toast, { type AvisoToast } from "@/components/Toast";
import { ErrorApi, api, cuerpoRestaurarSubtarea, cx } from "@/lib/cliente";
import type { ColorPersona, MensajeSubtarea, SubtareaBorrada } from "@/lib/gantt";
import HiloNotas from "@/components/HiloNotas";
import { diaSemana, fechaLocal, fechaNegocio, sumarDias } from "@/lib/tiempo";
import { AccionVacio, Cargando, Vacio, conEmpresa, escribirUrl, useDatos, type Alcance } from "./comun";

type Color = ColorPersona;

interface Persona {
  id: string;
  nombre: string;
  color: Color;
  ausente: { motivo: string | null } | null;
  total: number;
  entregadas: number;
  atrasado: boolean;
  bloqueo: boolean;
}

interface Kpis {
  ausentes: { cantidad: number; detalle: { nombre: string; motivo: string | null }[] };
  subtareas_atrasadas: { cantidad: number; nombres: string[] };
  con_bloqueo: { cantidad: number; nombres: string[] };
  objetivos_atrasados: { cantidad: number; nombres: string[] };
}

interface Objetivo {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  personas: string[];
  atraso_dias: number;
  atrasado: boolean;
  fase: "plan" | "curso" | "cerrado";
  subtareas: Subtarea[];
}

interface Subtarea {
  id: string;
  usuario_id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  hecha: boolean;
  hecha_en: string | null;
  atraso_dias: number;
  bloqueo: string | null;
  mensajes: MensajeSubtarea[];
  de_jefatura: boolean;
  fase: "plan" | "curso" | "cerrado";
}

interface Datos {
  hoy: string;
  desde: string;
  hasta: string;
  feriados: { fecha: string; nombre: string }[];
  equipo: Persona[];
  objetivos: Objetivo[];
  kpis: Kpis;
}

// Clases completas (Tailwind solo genera las que ve escritas)
const PUNTO: Record<Color, string> = {
  cielo: "bg-persona-cielo",
  mango: "bg-persona-mango",
  rosa: "bg-persona-rosa",
  menta: "bg-persona-menta",
  violeta: "bg-persona-violeta",
  lima: "bg-persona-lima",
  coral: "bg-persona-coral",
  turquesa: "bg-persona-turquesa",
  ambar: "bg-persona-ambar",
  indigo: "bg-persona-indigo",
  uva: "bg-persona-uva",
  oliva: "bg-persona-oliva",
};

const BARRA_FUERTE: Record<Color, string> = {
  cielo: "bg-persona-cielo",
  mango: "bg-persona-mango",
  rosa: "bg-persona-rosa",
  menta: "bg-persona-menta",
  violeta: "bg-persona-violeta",
  lima: "bg-persona-lima",
  coral: "bg-persona-coral",
  turquesa: "bg-persona-turquesa",
  ambar: "bg-persona-ambar",
  indigo: "bg-persona-indigo",
  uva: "bg-persona-uva",
  oliva: "bg-persona-oliva",
};
const BARRA_PLAN: Record<Color, string> = {
  cielo: "border-persona-cielo bg-persona-cielo-fondo",
  mango: "border-persona-mango bg-persona-mango-fondo",
  rosa: "border-persona-rosa bg-persona-rosa-fondo",
  menta: "border-persona-menta bg-persona-menta-fondo",
  violeta: "border-persona-violeta bg-persona-violeta-fondo",
  lima: "border-persona-lima bg-persona-lima-fondo",
  coral: "border-persona-coral bg-persona-coral-fondo",
  turquesa: "border-persona-turquesa bg-persona-turquesa-fondo",
  ambar: "border-persona-ambar bg-persona-ambar-fondo",
  indigo: "border-persona-indigo bg-persona-indigo-fondo",
  uva: "border-persona-uva bg-persona-uva-fondo",
  oliva: "border-persona-oliva bg-persona-oliva-fondo",
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const corta = fechaNegocio;
const rango = (o: { fecha_inicio: string; fecha_termino: string }) => `${corta(o.fecha_inicio)} – ${corta(o.fecha_termino)}`;

function Punto({ color }: { color: Color }) {
  return <span aria-hidden="true" className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", PUNTO[color])} />;
}

export default function Standup({
  empresa,
  alcance,
  inicial,
  onAlcance,
}: {
  empresa: string;
  alcance: Alcance;
  /** Ventana y persona que traía la URL. */
  inicial: { desde?: string; persona?: string };
  onAlcance: (a: Alcance) => void;
}) {
  // undefined = ventana por defecto del servidor. Ventana y persona viven también en la URL (`desde`, `persona`).
  const [desde, setDesdeEstado] = useState<string | undefined>(inicial.desde);
  const setDesde = (d: string | undefined) => {
    setDesdeEstado(d);
    escribirUrl({ desde: d });
  };
  const [filtro, setFiltroEstado] = useState<string | null>(inicial.persona ?? null);
  const setFiltro = (id: string | null) => {
    setFiltroEstado(id);
    escribirUrl({ persona: id });
  };
  const base = conEmpresa("/api/admin/objetivos", empresa, { alcance, ...(filtro ? { persona: filtro } : {}) });
  const { datos, error, cargando, recargar } = useDatos<Datos>(desde ? `${base}${base.includes("?") ? "&" : "?"}desde=${desde}` : base);
  // undefined = cerrado, null = nuevo, Objetivo = edición
  const [editando, setEditando] = useState<Objetivo | null | undefined>(undefined);
  const [agregando, setAgregando] = useState<Objetivo | undefined>(undefined);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [toast, setToast] = useState<AvisoToast | null>(null);
  const cerrarToast = useCallback(() => setToast(null), []);
  // Eliminar una subtarea cuesta poco de deshacer: aviso de 5 s con «Deshacer», que la vuelve a crear igual.
  const subtareaBorrada = (fila: SubtareaBorrada) =>
    setToast({
      texto: "Subtarea eliminada",
      accion: {
        etiqueta: "Deshacer",
        alHacer: () => {
          api(conEmpresa(`/api/admin/objetivos/${fila.objetivo_id}/subtareas`, empresa), {
            method: "POST",
            json: { ...cuerpoRestaurarSubtarea(fila), usuario_id: fila.usuario_id },
          })
            .then(recargar)
            .catch((e: Error) => setToast({ texto: e.message || "No se pudo deshacer", tono: "error" }));
        },
      },
    });

  const porId = new Map((datos?.equipo ?? []).map((p) => [p.id, p]));
  // El filtro es del cliente: si la persona ya no está en el alcance, equivale a «Todos»
  const persona = filtro && porId.has(filtro) ? filtro : null;
  const objetivos = (datos?.objetivos ?? [])
    .filter((o) => !persona || o.personas.includes(persona) || o.subtareas.some((x) => x.usuario_id === persona))
    .map((o) => (persona ? { ...o, subtareas: o.subtareas.filter((x) => x.usuario_id === persona) } : o));
  // Una persona que ya no está en el alcance equivale a «Todos»: se limpia también de la URL
  useEffect(() => {
    if (datos && filtro && !datos.equipo.some((p) => p.id === filtro)) escribirUrl({ persona: null });
  }, [datos, filtro]);
  const sinSupervisados = alcance === "mios" && !!datos && datos.equipo.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {datos && (
          <>
            <button type="button" onClick={() => setDesde(sumarDias(datos.desde, -14))} className="boton-suave min-h-11">
              <ChevronLeft size={16} /> Anterior
            </button>
            <button type="button" onClick={() => setDesde(undefined)} className="boton-suave min-h-11">
              Hoy
            </button>
            <button type="button" onClick={() => setDesde(sumarDias(datos.desde, 14))} className="boton-suave min-h-11">
              Siguiente <ChevronRight size={16} />
            </button>
            <p className="text-sm font-semibold text-tinta" aria-live="polite">
              {corta(datos.desde)} – {corta(datos.hasta)}
            </p>
          </>
        )}
        <button type="button" onClick={() => setEditando(null)} className="boton-primario ml-auto !w-auto !py-3 min-h-11">
          <Plus size={18} /> Nuevo objetivo
        </button>
      </div>

      {datos && !sinSupervisados && <Kpis k={datos.kpis} />}

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tinta-2" aria-label="Leyenda">
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-md bg-marca" />Objetivo</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-full border-2 border-persona-cielo bg-persona-cielo-fondo" />Planificada</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-full bg-persona-cielo" />Entregada</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-full bg-atraso" />Días de atraso</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-sm border border-linea bg-[#eef6f1]" />Fin de semana</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-5 rounded-sm border border-linea bg-amber-100" />Feriado</li>
      </ul>

      <Cargando cargando={cargando && !datos} error={error} />

      {sinSupervisados ? (
        <Vacio>
          No supervisas a nadie en esta empresa.
          <AccionVacio onClick={() => onAlcance("todos")}>Ver todo el equipo</AccionVacio>
        </Vacio>
      ) : (
        datos && (
          <div className="tarjeta p-0">
            <Filtro equipo={datos.equipo} objetivos={datos.objetivos.length} elegida={persona} onElegir={setFiltro} />
            {objetivos.length === 0 && (
              <div className="px-6 py-10 text-center text-sm text-tinta-3">
                {persona ? (
                  <>
                    {porId.get(persona)!.nombre} no tiene objetivos en estas fechas.
                    <AccionVacio onClick={() => setFiltro(null)}>Quitar filtro</AccionVacio>
                  </>
                ) : (
                  "Aún no hay objetivos en estas fechas. Crea el primero."
                )}
              </div>
            )}
            <div className="overflow-x-auto">
            <div className="min-w-[1040px]">
              <div className="flex border-b border-linea">
                <div className={COLUMNA_NOMBRES} />
                <Pista datos={datos}>
                  <Cabecera datos={datos} />
                </Pista>
              </div>
              <ul className="divide-y divide-linea">
                {objetivos.map((o) => {
                  // Las entregadas se quedan en la carta, marcadas (casilla con ✓, barra sólida, nombre tachado)
                  const visibles = o.subtareas;
                  return (
                    <li key={o.id} className="bg-suave/60">
                      <div className="flex items-stretch">
                        <div className={cx(COLUMNA_NOMBRES, "px-4 py-3")}>
                          <p title={o.nombre} className="text-[15px] font-semibold text-tinta">{o.nombre}</p>
                          <p className="mt-0.5 text-xs text-tinta-2">
                            {rango(o)} · <Estado o={o} />
                          </p>
                          <FasePildora fase={o.fase} />
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {o.personas.map((id) => {
                              const p = porId.get(id);
                              return p ? (
                                <span key={id} className="flex items-center gap-1.5 text-xs font-semibold text-tinta">
                                  <Punto color={p.color} />
                                  {p.nombre}
                                </span>
                              ) : null;
                            })}
                            <button type="button" onClick={() => setEditando(o)} className="boton-suave min-h-11 !px-3 !py-1 text-xs">
                              Editar
                            </button>
                            <button type="button" onClick={() => setAgregando(o)} className="boton-suave min-h-11 !px-3 !py-1 text-xs">
                              + Subtarea
                            </button>
                          </div>
                        </div>
                        <Pista datos={datos} centrada>
                          <Barra o={o} datos={datos} />
                        </Pista>
                      </div>
                      {visibles.length === 0 ? (
                        <p className="bg-superficie px-4 py-3 text-xs text-tinta-2">
                          Aún sin subtareas.
                        </p>
                      ) : (
                        <ul className="divide-y divide-linea bg-superficie">
                          {visibles.map((x) => (
                            <FilaSubtarea
                              key={x.id}
                              x={x}
                              persona={porId.get(x.usuario_id)}
                              datos={datos}
                              empresa={empresa}
                              abierta={abierta === x.id}
                              onAbrir={() => setAbierta(abierta === x.id ? null : x.id)}
                              onCerrar={() => setAbierta((a) => (a === x.id ? null : a))}
                              onCambio={recargar}
                              onBorrada={subtareaBorrada}
                            />
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            </div>
          </div>
        )
      )}

      <Toast aviso={toast} onCerrar={cerrarToast} />

      {datos && agregando && (
        <DialogoSubtarea
          empresa={empresa}
          objetivo={agregando}
          equipo={datos.equipo}
          preseleccion={persona}
          onCerrar={() => setAgregando(undefined)}
          onGuardado={() => {
            setAgregando(undefined);
            recargar();
          }}
        />
      )}

      {datos && editando !== undefined && (
        <DialogoObjetivo
          empresa={empresa}
          objetivo={editando}
          equipo={datos.equipo}
          hoy={datos.hoy}
          onCerrar={() => setEditando(undefined)}
          onGuardado={(g) => {
            setEditando(undefined);
            recargar();
            // Fuera de la ventana el objetivo no se vería: se avisa con las fechas y un atajo para llegar a ellas.
            if (g && (g.fecha_termino < datos.desde || g.fecha_inicio > datos.hasta))
              setToast({
                texto: `Objetivo ${g.creado ? "creado" : "actualizado"} (${rango(g)})`,
                accion: { etiqueta: "Ir a esas fechas", alHacer: () => setDesde(sumarDias(g.fecha_inicio, -((diaSemana(g.fecha_inicio) + 6) % 7))) },
              });
          }}
        />
      )}
    </div>
  );
}

const TARJETA_KPI: { clave: keyof Kpis; nombre: string; clases: string }[] = [
  { clave: "ausentes", nombre: "Ausentes hoy", clases: "bg-persona-cielo-fondo text-persona-cielo-tinta" },
  { clave: "subtareas_atrasadas", nombre: "Subtareas atrasadas", clases: "bg-persona-rosa-fondo text-persona-rosa-tinta" },
  { clave: "con_bloqueo", nombre: "Con bloqueo", clases: "bg-persona-mango-fondo text-persona-mango-tinta" },
  { clave: "objetivos_atrasados", nombre: "Objetivos atrasados", clases: "bg-pastel-lila text-pastel-lila-tinta" },
];

function detalleKpi(k: Kpis, clave: keyof Kpis): string {
  if (clave === "ausentes") return k.ausentes.detalle.map((a) => (a.motivo ? `${a.nombre} · ${a.motivo}` : a.nombre)).join(", ") || "Nadie";
  return k[clave].nombres.join(", ") || (clave === "objetivos_atrasados" ? "Ninguno" : "Nadie");
}

function Kpis({ k }: { k: Kpis }) {
  return (
    <ul className="flex flex-wrap gap-3" aria-label="Resumen del standup">
      {TARJETA_KPI.map((t) => (
        <li key={t.clave} className={cx("box-border min-w-0 flex-[1_1_200px] rounded-[20px] px-5 py-4", t.clases)}>
          <p className="m-0 text-[13px] font-bold">{t.nombre}</p>
          <p className="mt-1 text-[30px] font-bold leading-[1.1] text-tinta">{k[t.clave].cantidad}</p>
          <p className="mt-1 text-[13px] text-tinta">{detalleKpi(k, t.clave)}</p>
        </li>
      ))}
    </ul>
  );
}

/** Filtro por persona, al tope de la tarjeta: «Todos» y un botón por persona del alcance. */
function Filtro({
  equipo,
  objetivos,
  elegida,
  onElegir,
}: {
  equipo: Persona[];
  objetivos: number;
  elegida: string | null;
  onElegir: (id: string | null) => void;
}) {
  const base = "min-h-11 rounded-2xl border-2 px-3 py-2 text-left transition";
  const estilo = (activo: boolean) => cx(base, activo ? "border-marca bg-marca-suave" : "border-linea bg-superficie hover:bg-suave");
  return (
    <div className="flex flex-wrap gap-2 border-b border-linea p-3" role="group" aria-label="Filtrar por persona">
      <button type="button" aria-pressed={elegida === null} onClick={() => onElegir(null)} className={estilo(elegida === null)}>
        <span className="block text-sm font-semibold text-tinta">Todos</span>
        <span className="block text-xs text-tinta-2">
          {equipo.length} {equipo.length === 1 ? "persona" : "personas"} · {objetivos} {objetivos === 1 ? "objetivo" : "objetivos"}
        </span>
      </button>
      {equipo.map((p) => (
        <button key={p.id} type="button" aria-pressed={elegida === p.id} onClick={() => onElegir(p.id)} className={estilo(elegida === p.id)}>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-tinta">
            <Punto color={p.color} />
            {p.nombre}
          </span>
          <span className="block text-xs text-tinta-2">
            {p.ausente
              ? `No disponible${p.ausente.motivo ? ` · ${p.ausente.motivo}` : ""}`
              : p.total === 0
                ? "Sin subtareas"
                : `${p.entregadas} de ${p.total} entregadas`}
          </span>
          {(p.atrasado || p.bloqueo) && (
            <span className="block text-xs font-bold text-error-tinta">{[p.atrasado && "Atrasado", p.bloqueo && "Bloqueo"].filter(Boolean).join(" · ")}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Columna de nombres: se queda pegada a la izquierda mientras se desplazan los días; angosta en teléfono. */
const COLUMNA_NOMBRES = "sticky left-0 z-10 w-36 shrink-0 bg-superficie sm:w-[380px]";

const DIAS_VENTANA = 28;
const ANCHO_DIA = 100 / DIAS_VENTANA;
const INICIALES = ["D", "L", "M", "M", "J", "V", "S"];

/** Las 28 fechas de la ventana. */
const diasDe = (desde: string) => Array.from({ length: DIAS_VENTANA }, (_, i) => sumarDias(desde, i));

/** Pista de 28 columnas: línea por día, línea fuerte por semana, fines de semana, feriados y hoy. */
function Pista({ datos, centrada, children }: { datos: Datos; centrada?: boolean; children: React.ReactNode }) {
  const feriados = new Set(datos.feriados.map((f) => f.fecha));
  const dias = diasDe(datos.desde);
  return (
    <div
      className={cx("relative min-w-0 flex-1 border-l border-linea", centrada && "flex items-center")}
      style={{
        backgroundImage: "linear-gradient(to right,#bcd6c8 1px,transparent 1px),linear-gradient(to right,#d8eee2 1px,transparent 1px)",
        backgroundSize: `${ANCHO_DIA * 7}% 100%,${ANCHO_DIA}% 100%`,
      }}
    >
      {dias.map((f, i) => {
        const fer = feriados.has(f);
        const finde = diaSemana(f) === 0 || diaSemana(f) === 6;
        return fer || finde ? (
          <div
            key={f}
            aria-hidden="true"
            className="absolute bottom-0 top-0"
            style={{ left: `${i * ANCHO_DIA}%`, width: `${ANCHO_DIA}%`, background: fer ? "var(--color-amber-100)" : "#eef6f1" }}
          />
        ) : null;
      })}
      {dias.includes(datos.hoy) && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 top-0 box-border border-x-2 border-marca bg-marca/10"
          style={{ left: `${dias.indexOf(datos.hoy) * ANCHO_DIA}%`, width: `${ANCHO_DIA}%` }}
        />
      )}
      <div className="relative w-full">{children}</div>
    </div>
  );
}

function Cabecera({ datos }: { datos: Datos }) {
  const feriados = new Map(datos.feriados.map((f) => [f.fecha, f.nombre]));
  const dias = diasDe(datos.desde);
  // Meses: tramos consecutivos con el mismo mes
  const meses: { clave: string; mes: number; n: number; inicio: boolean }[] = [];
  dias.forEach((f, i) => {
    const clave = f.slice(0, 7);
    const ult = meses[meses.length - 1];
    if (ult && ult.clave === clave) ult.n++;
    else meses.push({ clave, mes: Number(f.slice(5, 7)) - 1, n: 1, inicio: i > 0 });
  });
  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${DIAS_VENTANA}, minmax(0, 1fr))` }}>
        {meses.map((m) => (
          <div
            key={m.clave}
            className={cx("truncate px-2 pt-1.5 text-[11px] font-bold uppercase tracking-wide text-tinta-2", m.inicio && "border-l border-linea")}
            style={{ gridColumn: `span ${m.n}` }}
          >
            {MESES[m.mes]}
          </div>
        ))}
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${DIAS_VENTANA}, minmax(0, 1fr))` }}>
        {dias.map((f) => {
          const nombre = feriados.get(f);
          const finde = diaSemana(f) === 0 || diaSemana(f) === 6;
          return (
            <div
              key={f}
              title={nombre ? `Feriado: ${nombre}` : undefined}
              className={cx(
                "flex flex-col py-1.5 text-center text-[11px] leading-tight",
                f === datos.hoy ? "font-bold text-marca-tinta" : nombre ? "font-semibold text-amber-700" : finde ? "font-medium text-[#5b7368]" : "font-semibold text-tinta-2",
              )}
            >
              <span>{INICIALES[diaSemana(f)]}</span>
              <span>{Number(f.slice(8))}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Barra del objetivo recortada a la ventana; sin barra si queda fuera. */
function Barra({ o, datos }: { o: Objetivo; datos: Datos }) {
  if (o.fecha_termino < datos.desde || o.fecha_inicio > datos.hasta)
    return <p className="px-3 py-2 text-xs text-tinta-2">Fuera de estas fechas · {rango(o)}</p>;
  const dias = diasDe(datos.desde);
  const ini = o.fecha_inicio < datos.desde ? 0 : dias.indexOf(o.fecha_inicio);
  const fin = o.fecha_termino > datos.hasta ? DIAS_VENTANA - 1 : dias.indexOf(o.fecha_termino);
  const recIzq = o.fecha_inicio < datos.desde;
  const recDer = o.fecha_termino > datos.hasta;
  return (
    <div
      role="img"
      aria-label={`${o.nombre}: ${rango(o)}${continua(recIzq, recDer)}`}
      title={`${o.nombre}: ${rango(o)}${continua(recIzq, recDer)}`}
      className={cx("flex h-[18px] items-center justify-between bg-marca text-white", recIzq ? "rounded-l-none" : "rounded-l-md", recDer ? "rounded-r-none" : "rounded-r-md")}
      style={{ marginLeft: `${ini * ANCHO_DIA}%`, width: `${(fin - ini + 1) * ANCHO_DIA}%` }}
    >
      {recIzq ? <ChevronLeft size={14} strokeWidth={3} aria-hidden="true" /> : <span />}
      {recDer ? <ChevronRight size={14} strokeWidth={3} aria-hidden="true" /> : <span />}
    </div>
  );
}

/** Aviso de que la barra sigue más allá de la ventana visible. */
const continua = (izq: boolean, der: boolean) => (izq && der ? " (continúa antes y después de estas fechas)" : izq ? " (continúa desde antes de estas fechas)" : der ? " (continúa después de estas fechas)" : "");

const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

/** Línea de detalle de una subtarea según su estado. */
function detalle(x: Subtarea, hoy: string): { texto: string; tarde: boolean } {
  if (x.hecha && x.hecha_en) return { texto: `Entregada ${corta(fechaLocal(x.hecha_en))}`, tarde: false };
  if (x.atraso_dias > 0)
    return { texto: `Atrasada ${plural(x.atraso_dias, "día hábil", "días hábiles")}, vencía ${corta(x.fecha_termino)}`, tarde: true };
  if (x.fecha_termino < hoy) return { texto: `Venció ${corta(x.fecha_termino)}`, tarde: true };
  if (x.fecha_termino === hoy) return { texto: "Vence hoy", tarde: false };
  if (x.fecha_termino === sumarDias(hoy, 1)) return { texto: `Vence mañana, ${corta(x.fecha_termino)}`, tarde: false };
  return { texto: `${corta(x.fecha_inicio)} al ${corta(x.fecha_termino)}`, tarde: false };
}

/** Barra de la subtarea (sólida si está hecha, suave con borde si es plan) y, si está atrasada, tramo coral hasta hoy. Recortada a la ventana. */
function BarraSubtarea({ x, color, datos }: { x: Subtarea; color: Color; datos: Datos }) {
  const dias = diasDe(datos.desde);
  const idx = (f: string) => (f < datos.desde ? 0 : f > datos.hasta ? DIAS_VENTANA - 1 : dias.indexOf(f));
  const visible = (a: string, b: string) => b >= datos.desde && a <= datos.hasta;
  const retraso = !x.hecha && x.fecha_termino < datos.hoy;
  const ini = idx(x.fecha_inicio);
  const fin = idx(x.fecha_termino);
  const iniAtraso = idx(sumarDias(x.fecha_termino, 1));
  const finAtraso = idx(datos.hoy);
  const propia = visible(x.fecha_inicio, x.fecha_termino);
  const recIzq = x.fecha_inicio < datos.desde;
  const recDer = x.fecha_termino > datos.hasta;
  const tramo = retraso && visible(sumarDias(x.fecha_termino, 1), datos.hoy);
  if (!propia && !tramo) return null;
  return (
    <>
      {propia && (
        <div
          role="img"
          aria-label={`${x.nombre}: ${corta(x.fecha_inicio)} al ${corta(x.fecha_termino)}${continua(recIzq, recDer)}`}
          title={`${x.nombre}: ${corta(x.fecha_inicio)} al ${corta(x.fecha_termino)}${continua(recIzq, recDer)}`}
          className={cx("absolute top-1/2 flex h-3.5 -translate-y-1/2 items-center justify-between", x.hecha ? "text-white" : "text-tinta", x.hecha ? BARRA_FUERTE[color] : cx("box-border border-2", BARRA_PLAN[color]), retraso ? "rounded-l-full" : "rounded-full")}
          style={{ left: `${ini * ANCHO_DIA}%`, width: `${(fin - ini + 1) * ANCHO_DIA}%` }}
        >
          {recIzq ? <ChevronLeft size={12} strokeWidth={3} aria-hidden="true" /> : <span />}
          {recDer ? <ChevronRight size={12} strokeWidth={3} aria-hidden="true" /> : <span />}
        </div>
      )}
      {tramo && (
        <div
          role="img"
          aria-label={`Atraso hasta hoy: ${plural(x.atraso_dias, "día hábil", "días hábiles")}`}
          className="absolute top-1/2 h-3.5 -translate-y-1/2 rounded-r-full bg-atraso"
          style={{ left: `${iniAtraso * ANCHO_DIA}%`, width: `${(finAtraso - iniAtraso + 1) * ANCHO_DIA}%` }}
        />
      )}
    </>
  );
}

function FilaSubtarea({
  x,
  persona,
  datos,
  empresa,
  abierta,
  onAbrir,
  onCerrar,
  onCambio,
  onBorrada,
}: {
  x: Subtarea;
  persona: Persona | undefined;
  datos: Datos;
  empresa: string;
  abierta: boolean;
  onAbrir: () => void;
  onCerrar: () => void;
  onCambio: () => void;
  onBorrada: (fila: SubtareaBorrada) => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const color = persona?.color ?? "cielo";
  const d = detalle(x, datos.hoy);
  const enPlan = x.fase === "plan";

  async function llamar(fn: () => Promise<unknown>, alTerminar?: () => void) {
    setOcupado(true);
    setError(null);
    try {
      await fn();
      alTerminar?.();
      onCambio();
    } catch (e) {
      setError((e as ErrorApi).message);
    } finally {
      setOcupado(false);
    }
  }
  const url = conEmpresa(`/api/admin/subtareas/${x.id}`, empresa);
  const patch = (json: object, alTerminar?: () => void) => llamar(() => api(url, { method: "PATCH", json }), alTerminar);

  return (
    <li>
      <div className="flex items-stretch">
        <div className={cx(COLUMNA_NOMBRES, "flex items-center gap-2 py-1 pl-4 pr-2")}>
          <button
            type="button"
            role="checkbox"
            aria-checked={x.hecha}
            aria-label={x.hecha ? `Desmarcar «${x.nombre}»` : `Marcar «${x.nombre}» como entregada`}
            title={enPlan && !x.hecha ? "Aún no comienza este objetivo" : undefined}
            aria-describedby={enPlan && !x.hecha ? `razon-${x.id}` : undefined}
            disabled={ocupado || (enPlan && !x.hecha)}
            onClick={() => patch({ hecha: !x.hecha })}
            className={cx(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-50",
            )}
          >
            <span
              className={cx(
                "flex h-6 w-6 items-center justify-center rounded-full border-2",
                x.hecha ? "border-tinta bg-tinta text-white" : "border-tinta-3 bg-superficie",
              )}
            >
              {x.hecha && <Check size={14} strokeWidth={3} />}
            </span>
          </button>
          <button
            type="button"
            onClick={onAbrir}
            aria-haspopup="dialog"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm text-tinta">
                {persona && <Punto color={persona.color} />}
                <span className="shrink-0 text-xs font-semibold">{persona?.nombre.split(" ")[0]}</span>
                <span title={x.nombre} className={cx("truncate font-medium", x.hecha && "text-tinta-2 line-through")}>{x.nombre}</span>
              </span>
              <span className={cx("block text-xs", d.tarde ? "font-semibold text-error-tinta" : "text-tinta-2")}>{d.texto}</span>
              {enPlan && !x.hecha && (
                <span id={`razon-${x.id}`} className="block text-xs text-tinta-2">
                  Aún no comienza: lo inicia {persona?.nombre.split(" ")[0] ?? "la persona"}
                </span>
              )}
              {x.bloqueo && !x.hecha && <span className="block text-xs text-error-tinta">Bloqueo: {x.bloqueo}</span>}
            </span>
            {x.mensajes.length > 0 && (
              // Si lo último lo escribió la persona, la respuesta espera a la jefatura: se destaca.
              <span
                className={cx(
                  "flex shrink-0 items-center gap-1 rounded-full text-xs font-semibold",
                  x.mensajes[x.mensajes.length - 1].de_jefatura ? "text-marca-tinta" : "bg-marca px-2 py-0.5 text-white",
                )}
              >
                <MessageSquare size={14} aria-hidden="true" />
                {!x.mensajes[x.mensajes.length - 1].de_jefatura ? "Respuesta" : x.mensajes.length === 1 ? "Nota" : `${x.mensajes.length} notas`}
              </span>
            )}
          </button>
        </div>
        <Pista datos={datos} centrada>
          <div className="relative h-11">
            <BarraSubtarea x={x} color={color} datos={datos} />
          </div>
        </Pista>
      </div>
      {abierta && (
        <Dialogo titulo={`Notas de «${x.nombre}»`} onCerrar={onCerrar}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-[85dvh] w-full max-w-lg animate-subir flex-col rounded-t-[2rem] bg-superficie shadow-tarjeta sm:h-[70vh] sm:rounded-[2rem]"
          >
            <div className="flex items-start gap-3 border-b border-linea px-6 py-4">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-lg font-semibold text-tinta">{x.nombre}</h3>
                <p className="flex items-center gap-1.5 text-sm text-tinta-2">
                  {persona && <Punto color={persona.color} />}
                  {persona?.nombre ?? "Sin persona"} · {d.texto}
                </p>
              </div>
              <button type="button" onClick={onCerrar} aria-label="Cerrar" className="boton-icono h-11 w-11">
                <X size={18} />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col bg-suave/60 px-4 py-4">
              <HiloNotas
                mensajes={x.mensajes}
                url={conEmpresa(`/api/admin/subtareas/${x.id}/mensajes`, empresa)}
                soyJefatura
                idCampo={`nota-${x.id}`}
                etiqueta={`Nota para ${persona?.nombre.split(" ")[0] ?? "la persona"}`}
                vacio={`Aún no hay notas. ${persona?.nombre.split(" ")[0] ?? "La persona"} verá lo que escribas en su subtarea y podrá responder.`}
                autoFocus
                onEnviado={onCambio}
              />
            </div>
            <div className="flex items-center border-t border-linea px-4 py-2">
              {error && (
                <p role="alert" className="m-0 flex-1 text-sm text-error-tinta">
                  {error}
                </p>
              )}
              <button
                type="button"
                disabled={ocupado}
                onClick={() => llamar(async () => onBorrada((await api<{ subtarea: SubtareaBorrada }>(url, { method: "DELETE" })).subtarea))}
                className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-error-tinta"
              >
                <Trash2 size={16} /> Eliminar subtarea
              </button>
            </div>
          </div>
        </Dialogo>
      )}
      {!abierta && error && (
        <p role="alert" className="bg-error-fondo px-4 py-2 text-sm text-error-tinta">
          {error}
        </p>
      )}
    </li>
  );
}

function DialogoSubtarea({
  empresa,
  objetivo,
  equipo,
  preseleccion,
  onCerrar,
  onGuardado,
}: {
  empresa: string;
  objetivo: Objetivo;
  equipo: Persona[];
  preseleccion: string | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [persona, setPersona] = useState(
    preseleccion && objetivo.personas.includes(preseleccion) ? preseleccion : objetivo.personas.length === 1 ? objetivo.personas[0] : "",
  );
  const [inicio, setInicio] = useState("");
  const [termino, setTermino] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gente = equipo.filter((p) => objetivo.personas.includes(p.id));
  const completo = nombre.trim() !== "" && persona !== "" && inicio !== "" && termino !== "";

  async function agregar() {
    setOcupado(true);
    setError(null);
    try {
      await api(conEmpresa(`/api/admin/objetivos/${objetivo.id}/subtareas`, empresa), {
        method: "POST",
        json: { nombre, usuario_id: persona, fecha_inicio: inicio, fecha_termino: termino },
      });
      onGuardado();
    } catch (e) {
      setError((e as ErrorApi).message);
      setOcupado(false);
    }
  }

  return (
    <Dialogo titulo="Agregar subtarea" onCerrar={onCerrar}>
      <form
        noValidate
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (completo) agregar();
        }}
        className="max-h-[92dvh] w-full max-w-lg animate-subir space-y-4 overflow-y-auto rounded-t-[2rem] bg-superficie p-6 shadow-tarjeta sm:rounded-[2rem]"
      >
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <h3 id="titulo-subtarea" className="text-lg font-semibold text-tinta">Agregar subtarea</h3>
            <p className="text-sm text-tinta-2">{objetivo.nombre}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="boton-icono h-11 w-11">
            <X size={18} />
          </button>
        </div>
        <div>
          <label htmlFor="sub-nombre" className="etiqueta">Nombre</label>
          <input id="sub-nombre" className="campo" maxLength={120} placeholder="Qué hay que hacer" value={nombre} onChange={(e) => (setNombre(e.target.value), setError(null))} autoFocus />
        </div>
        <fieldset>
          <legend className="etiqueta">Para quién</legend>
          {gente.length === 0 ? (
            <p className="text-sm text-tinta-2">Este objetivo no tiene personas. Agrégalas con «Editar».</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {gente.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={persona === p.id}
                  onClick={() => (setPersona(p.id), setError(null))}
                  className={cx(
                    "flex min-h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold text-tinta",
                    persona === p.id ? "border-marca bg-marca-suave" : "border-linea bg-superficie",
                  )}
                >
                  <Punto color={p.color} />
                  {p.nombre}
                </button>
              ))}
            </div>
          )}
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sub-inicio" className="etiqueta">Inicio</label>
            <input id="sub-inicio" type="date" className="campo" value={inicio} min={objetivo.fecha_inicio} max={objetivo.fecha_termino} onChange={(e) => (setInicio(e.target.value), setError(null))} />
          </div>
          <div>
            <label htmlFor="sub-termino" className="etiqueta">Término</label>
            <input id="sub-termino" type="date" className="campo" value={termino} min={inicio || objetivo.fecha_inicio} max={objetivo.fecha_termino} onChange={(e) => (setTermino(e.target.value), setError(null))} />
          </div>
        </div>
        <p className="text-xs text-tinta-2">Solo se aceptan fechas dentro del objetivo: {rango(objetivo)}.</p>
        {error && (
          <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!completo || ocupado} className="boton-primario !w-auto min-h-11 !py-3">
            {ocupado && <LoaderCircle size={18} className="animate-spin" />}
            Agregar
          </button>
          <button type="button" onClick={onCerrar} disabled={ocupado} className="boton-suave min-h-11">
            Cancelar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

const FASES = {
  plan: { texto: "Planificado · lo inicia la persona", clase: "bg-suave text-tinta-2" },
  curso: { texto: "En curso", clase: "bg-marca/10 text-marca-tinta" },
  cerrado: { texto: "Cerrado", clase: "bg-suave text-ok-tinta" },
} as const;

/** Fase del objetivo; explica por qué las casillas de sus subtareas están desactivadas mientras no comienza. */
function FasePildora({ fase }: { fase: Objetivo["fase"] }) {
  const f = FASES[fase];
  return <span className={cx("mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", f.clase)}>{f.texto}</span>;
}

function Estado({ o }: { o: Objetivo }) {
  if (o.atrasado)
    return (
      <span className="font-bold text-error-tinta">
        {o.atraso_dias > 0 ? `Atrasado ${o.atraso_dias} ${o.atraso_dias === 1 ? "día hábil" : "días hábiles"}` : "Atrasado"}
        {o.subtareas.length === 0 && " · sin subtareas"}
      </span>
    );
  if (o.subtareas.length === 0) return <span className="font-semibold text-tinta-2">Aún sin subtareas</span>;
  return <span className="font-semibold text-ok-tinta">En plazo</span>;
}

function DialogoObjetivo({
  empresa,
  objetivo,
  equipo,
  hoy,
  onCerrar,
  onGuardado,
}: {
  empresa: string;
  objetivo: Objetivo | null;
  equipo: Persona[];
  hoy: string;
  onCerrar: () => void;
  onGuardado: (g?: { nombre: string; fecha_inicio: string; fecha_termino: string; creado: boolean }) => void;
}) {
  const [nombre, setNombre] = useState(objetivo?.nombre ?? "");
  const [inicio, setInicio] = useState(objetivo?.fecha_inicio ?? hoy);
  const [termino, setTermino] = useState(objetivo?.fecha_termino ?? hoy);
  const [personas, setPersonas] = useState(new Set(objetivo?.personas ?? []));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  async function enviar(fn: () => Promise<unknown>, guardado?: { nombre: string; fecha_inicio: string; fecha_termino: string; creado: boolean }) {
    setOcupado(true);
    setError(null);
    try {
      await fn();
      onGuardado(guardado);
    } catch (e) {
      setError((e as ErrorApi).message);
      setConfirmando(false);
      setOcupado(false);
    }
  }

  const guardar = () =>
    enviar(() =>
      api(objetivo ? conEmpresa(`/api/admin/objetivos/${objetivo.id}`, empresa) : conEmpresa("/api/admin/objetivos", empresa), {
        method: objetivo ? "PUT" : "POST",
        json: { nombre, fecha_inicio: inicio, fecha_termino: termino, personas: [...personas] },
      }),
      { nombre: nombre.trim(), fecha_inicio: inicio, fecha_termino: termino, creado: !objetivo },
    );
  const eliminar = () => enviar(() => api(conEmpresa(`/api/admin/objetivos/${objetivo!.id}`, empresa), { method: "DELETE" }));

  function alternar(id: string) {
    setError(null);
    setPersonas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <Dialogo titulo={objetivo ? "Editar objetivo" : "Nuevo objetivo"} onCerrar={onCerrar}>
      <form
        noValidate
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
        className="max-h-[92dvh] w-full max-w-lg animate-subir space-y-4 overflow-y-auto rounded-t-[2rem] bg-superficie p-6 shadow-tarjeta sm:rounded-[2rem]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pastel-azul text-pastel-azul-tinta">
            <Target size={22} />
          </span>
          <h3 id="titulo-objetivo" className="flex-1 text-lg font-semibold text-tinta">
            {objetivo ? "Editar objetivo" : "Nuevo objetivo"}
          </h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="boton-icono h-11 w-11">
            <X size={18} />
          </button>
        </div>

        <div>
          <label htmlFor="obj-nombre" className="etiqueta">Nombre</label>
          <input id="obj-nombre" className="campo" maxLength={120} value={nombre} onChange={(e) => (setNombre(e.target.value), setError(null))} autoFocus />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="obj-inicio" className="etiqueta">Inicio</label>
            <input id="obj-inicio" type="date" className="campo" value={inicio} onChange={(e) => (setInicio(e.target.value), setError(null))} />
          </div>
          <div>
            <label htmlFor="obj-termino" className="etiqueta">Término</label>
            <input id="obj-termino" type="date" className="campo" value={termino} min={inicio} onChange={(e) => (setTermino(e.target.value), setError(null))} />
          </div>
        </div>

        <fieldset>
          <legend className="etiqueta">A quién afecta</legend>
          <div className="flex flex-wrap gap-2">
            {equipo.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={personas.has(p.id)}
                onClick={() => alternar(p.id)}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold text-tinta",
                  personas.has(p.id) ? "border-marca bg-marca-suave" : "border-linea bg-superficie",
                )}
              >
                <Punto color={p.color} />
                {p.nombre}
              </button>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={ocupado} className="boton-primario !w-auto min-h-11 !py-3">
            {ocupado && !confirmando && <LoaderCircle size={18} className="animate-spin" />}
            Guardar
          </button>
          <button type="button" onClick={onCerrar} disabled={ocupado} className="boton-suave min-h-11">
            Cancelar
          </button>
          {objetivo && !confirmando && (
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              disabled={ocupado}
              className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-error-tinta"
            >
              <Trash2 size={16} /> Eliminar objetivo
            </button>
          )}
        </div>

        {objetivo && confirmando && (
          <div className="space-y-2 rounded-2xl bg-error-fondo p-4">
            <p className="text-sm text-error-tinta">
              Se eliminará «{objetivo.nombre}» con todas sus subtareas. Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={eliminar} disabled={ocupado} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-error-tinta px-4 text-sm font-semibold text-white disabled:opacity-50">
                {ocupado && <LoaderCircle size={16} className="animate-spin" />}
                Sí, eliminar
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={ocupado} className="boton-suave min-h-11">
                No, conservar
              </button>
            </div>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
