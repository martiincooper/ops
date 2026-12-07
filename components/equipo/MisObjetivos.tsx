"use client";

import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorApi, api, cx } from "@/lib/cliente";
import type { ColorPersona, ObjetivoPersona } from "@/lib/gantt";
import { diaSemana, esFinDeSemana, fechaCorta, sumarDias } from "@/lib/tiempo";

interface Datos {
  hoy: string;
  color: ColorPersona;
  feriados: { fecha: string; nombre: string }[];
  objetivos: ObjetivoPersona[];
}

// Clases completas para que Tailwind las vea.
const BARRA: Record<ColorPersona, string> = {
  cielo: "border-persona-cielo bg-persona-cielo-fondo",
  mango: "border-persona-mango bg-persona-mango-fondo",
  rosa: "border-persona-rosa bg-persona-rosa-fondo",
  menta: "border-persona-menta bg-persona-menta-fondo",
  violeta: "border-persona-violeta bg-persona-violeta-fondo",
  lima: "border-persona-lima bg-persona-lima-fondo",
};
const INICIAL = ["D", "L", "M", "M", "J", "V", "S"];

/** Días de calendario de `desde` a `hasta`, ambos incluidos. */
function diasInclusive(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1;
}

function rango(desde: string, hasta: string): string[] {
  const l: string[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) l.push(f);
  return l;
}

/** Días hábiles en (desde, hasta]. Igual que lib/gantt, que no se importa aquí porque arrastra módulos de servidor. */
function habilesEntre(desde: string, hasta: string, feriados: Set<string>): number {
  let n = 0;
  for (let f = sumarDias(desde, 1); f <= hasta; f = sumarDias(f, 1)) if (!esFinDeSemana(f) && !feriados.has(f)) n++;
  return n;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Fondo de una columna de día: fin de semana gris, feriado naranja. */
function fondoDia(f: string, feriados: Set<string>) {
  return feriados.has(f) ? "bg-alerta-fondo" : esFinDeSemana(f) ? "bg-linea" : "";
}

function Tarjeta({ o, d, abierta, onAlternar }: { o: ObjetivoPersona; d: Datos; abierta: boolean; onAlternar: () => void }) {
  const feriados = new Set(d.feriados.map((f) => f.fecha));
  const cerrado = o.fase === "cerrado";
  const atrasado = !cerrado && o.fecha_termino < d.hoy;
  const futuro = o.fecha_inicio > d.hoy;
  const listas = o.subtareas.filter((s) => s.hecha).length;
  const total = o.subtareas.length;

  const estado = cerrado
    ? { texto: "Entregado", clase: "bg-ok-fondo text-ok-tinta" }
    : atrasado
      ? { texto: "Atrasado", clase: "bg-atraso/15 text-error-tinta" }
      : futuro
        ? { texto: "Próximo", clase: "bg-suave text-tinta-2" }
        : o.fase === "plan"
          ? { texto: "Arma tu plan", clase: "bg-indigo-suave text-indigo-tinta" }
          : { texto: "En curso", clase: "bg-pastel-menta text-ok-tinta" };
  const tercera = cerrado
    ? { titulo: "Estado", valor: "Listo" }
    : atrasado
      ? { titulo: "Atraso", valor: `Atraso ${plural(habilesEntre(o.fecha_termino, d.hoy, feriados), "día hábil", "días hábiles")}` }
      : futuro
        ? { titulo: "Inicia", valor: `Parte en ${plural(diasInclusive(d.hoy, o.fecha_inicio) - 1, "día", "días")}` }
        : { titulo: "Plazo", valor: `Quedan ${plural(diasInclusive(d.hoy, o.fecha_termino), "día", "días")}` };
  const pct = o.fase === "plan" || total === 0 ? 0 : Math.round((listas / total) * 100);
  const dias = rango(o.fecha_inicio, o.fecha_termino);
  const columnas = { gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` };

  return (
    <li className="rounded-3xl border border-linea bg-superficie">
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={abierta}
        className="flex min-h-11 w-full flex-col gap-3 rounded-3xl p-4 text-left"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className={cx("mb-1.5 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", estado.clase)}>{estado.texto}</span>
            <span className="block break-words text-base font-semibold text-tinta">{o.nombre}</span>
          </span>
          {!cerrado && <ChevronDown size={20} className={cx("mt-1 shrink-0 text-tinta-3 transition-transform", abierta && "rotate-180")} />}
        </span>
        <span className="grid grid-cols-3 gap-2 text-center">
          {[
            { titulo: "Inicio", valor: fechaCorta(o.fecha_inicio) },
            { titulo: "Término", valor: fechaCorta(o.fecha_termino) },
            tercera,
          ].map((c) => (
            <span key={c.titulo} className={cx("rounded-2xl px-1.5 py-2", c.titulo === "Atraso" ? "bg-atraso/15" : "bg-suave")}>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-tinta-3">{c.titulo}</span>
              <span className="block text-sm font-semibold text-tinta">{c.valor}</span>
            </span>
          ))}
        </span>
        <span>
          <span className="mb-1 block text-xs text-tinta-2">{o.fase === "plan" ? plural(total, "subtarea", "subtareas") : `${listas} de ${total} listas`}</span>
          <span className="block h-2 overflow-hidden rounded-full bg-suave">
            <span className={cx("block h-full rounded-full", atrasado ? "bg-atraso" : "bg-indigo")} style={{ width: `${pct}%` }} />
          </span>
        </span>
      </button>

      {abierta && !cerrado && (
        <div className="space-y-4 border-t border-linea p-4">
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className={cx("rounded-full px-3 py-1", o.fase === "plan" ? "bg-indigo text-white" : "bg-suave text-tinta-2")}>1 Arma tu plan</span>
            <span className={cx("rounded-full px-3 py-1", o.fase === "curso" ? "bg-indigo text-white" : "bg-suave text-tinta-2")}>2 Marca lo listo</span>
          </div>

          <div className="grid text-center text-[10px] font-semibold text-tinta-3" style={columnas} aria-hidden="true">
            {dias.map((f) => (
              <span key={f} className={cx("py-0.5", fondoDia(f, feriados))}>{INICIAL[diaSemana(f)]}</span>
            ))}
          </div>

          {total === 0 ? (
            <p className="text-sm text-tinta-2">Aún no tienes subtareas aquí. Agrega la primera para armar tu plan.</p>
          ) : (
            <ol className="space-y-4">
              {o.subtareas.map((s, i) => (
                <li key={s.id} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-suave text-xs font-bold text-indigo-tinta">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 break-words text-sm font-semibold text-tinta">
                      {s.hecha && <Check size={14} className="shrink-0 text-ok-tinta" aria-label="Lista" />}
                      {s.nombre}
                    </p>
                    <p className="mb-1.5 text-xs text-tinta-3">
                      {fechaCorta(s.fecha_inicio)} al {fechaCorta(s.fecha_termino)} · {plural(diasInclusive(s.fecha_inicio, s.fecha_termino), "día", "días")}
                      {s.de_jefatura && ` · Agregada por ${s.creado_por_nombre}`}
                    </p>
                    <div className="relative grid h-6 overflow-hidden rounded-lg" style={columnas} aria-hidden="true">
                      {dias.map((f) => (
                        <span key={f} className={cx(fondoDia(f, feriados), f === d.hoy && "rounded-sm outline outline-2 -outline-offset-2 outline-indigo")} />
                      ))}
                      <span
                        className={cx("absolute inset-y-1 rounded-md border", BARRA[d.color])}
                        style={{
                          left: `${((diasInclusive(o.fecha_inicio, s.fecha_inicio) - 1) / dias.length) * 100}%`,
                          width: `${(diasInclusive(s.fecha_inicio, s.fecha_termino) / dias.length) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}

/** «Mis objetivos»: los objetivos asignados a la persona, con sus subtareas sobre una pista de días. Solo lectura por ahora. */
export default function MisObjetivos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);

  useEffect(() => {
    api<Datos>("/api/objetivos").then(setDatos, (e: ErrorApi) => setError(e.message));
  }, []);

  if (error) return <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>;
  if (!datos) return <LoaderCircle size={20} className="mx-auto animate-spin text-tinta-3" aria-label="Cargando objetivos" />;

  const ahora = datos.objetivos.filter((o) => o.fecha_inicio <= datos.hoy);
  const luego = datos.objetivos.filter((o) => o.fecha_inicio > datos.hoy);
  const grupo = (titulo: string, lista: ObjetivoPersona[]) =>
    lista.length > 0 && (
      <div>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-tinta-3">{titulo}</h3>
        <ul className="space-y-3">
          {lista.map((o) => (
            <Tarjeta key={o.id} o={o} d={datos} abierta={abierto === o.id} onAlternar={() => setAbierto(abierto === o.id ? null : o.id)} />
          ))}
        </ul>
      </div>
    );

  return (
    <section aria-labelledby="mis-objetivos" className="space-y-4">
      <h2 id="mis-objetivos" className="titulo-seccion">Mis objetivos</h2>
      {datos.objetivos.length === 0 ? (
        <p className="tarjeta p-5 text-sm text-tinta-2">Aún no tienes objetivos asignados.</p>
      ) : (
        <>
          {grupo("Ahora", ahora)}
          {grupo("Lo que viene", luego)}
        </>
      )}
    </section>
  );
}
