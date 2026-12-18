"use client";

import { ChevronDown, ListChecks, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorApi, api, cuerpoRestaurarSubtarea, cx } from "@/lib/cliente";
import Toast, { type AvisoToast } from "../Toast";
import Anillo from "../Anillo";
import { ConfirmarEnLinea } from "../ConfirmarEnLinea";
import Subtareas from "./Subtareas";
import type { SubtareaBorrada, ObjetivoPersona, ResumenObjetivos } from "@/lib/gantt";
import { diasEntre, esFinDeSemana, fechaCorta, fechaEnPalabras, sumarDias } from "@/lib/tiempo";

interface Datos {
  hoy: string;
  feriados: { fecha: string; nombre: string }[];
  objetivos: ObjetivoPersona[];
  resumen: ResumenObjetivos;
  /** Enlace a la plantilla del «Informe Objetivo» en Overleaf; null si no está configurada. */
  plantilla_informe: string | null;
}

/** Días de calendario de `desde` a `hasta`, ambos incluidos. */
function diasInclusive(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1;
}

/** Días hábiles en (desde, hasta]. Igual que lib/gantt, que no se importa aquí porque arrastra módulos de servidor. */
function habilesEntre(desde: string, hasta: string, feriados: Set<string>): number {
  let n = 0;
  for (let f = sumarDias(desde, 1); f <= hasta; f = sumarDias(f, 1)) if (!esFinDeSemana(f) && !feriados.has(f)) n++;
  return n;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function Tarjeta({ o, d, abierta, onAlternar, onRecargar, onToast, onBorrada, onHoja }: { o: ObjetivoPersona; d: Datos; abierta: boolean; onAlternar: () => void; onRecargar: () => Promise<void>; onToast: (a: AvisoToast) => void; onBorrada: (fila: SubtareaBorrada) => void; onHoja: (abierta: boolean) => void }) {
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState<"comenzar" | "cerrar" | null>(null);
  const botonPrincipal = useRef<HTMLButtonElement>(null);
  const tarjeta = useRef<HTMLLIElement>(null);
  // Al abrir esta tarjeta se cierra la anterior; si estaba más arriba, esta puede quedar fuera de la pantalla.
  useEffect(() => {
    if (abierta && tarjeta.current && tarjeta.current.getBoundingClientRect().top < 0) tarjeta.current.scrollIntoView({ block: "start" });
  }, [abierta]);
  async function accion(f: () => Promise<unknown>) {
    setOcupado(true);
    setAviso(null);
    try {
      await f();
      await onRecargar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo completar la acción");
    }
    setOcupado(false);
  }
  const comenzar = () => {
    setConfirmando(null);
    return accion(() => api(`/api/objetivos/${o.id}/comenzar`, { method: "POST" }));
  };
  const cerrar = () => {
    setConfirmando(null);
    return accion(() => api(`/api/objetivos/${o.id}/cerrar`, { method: "POST" }));
  };
  const feriados = new Set(d.feriados.map((f) => f.fecha));
  const cerrado = o.fase === "cerrado";
  const atrasado = !cerrado && o.fecha_termino < d.hoy;
  const futuro = o.fecha_inicio > d.hoy;
  const listas = o.subtareas.filter((s) => s.hecha).length;
  const total = o.subtareas.length;
  const enCurso = o.fase === "curso";
  const faltan = total - listas;
  const atrasadas = o.subtareas.filter((s) => !s.hecha && s.fecha_termino < d.hoy).length;
  // Al pie de la tarjeta abierta: el botón si ya se puede avanzar; si no, qué falta para poder.
  const falta =
    o.fase === "plan"
      ? total === 0
        ? "Agrega al menos una subtarea para comenzar."
        : futuro
          ? `Podrás comenzar el ${fechaCorta(o.fecha_inicio)}.`
          : null
      : total === 0
        ? "Agrega al menos una subtarea para cerrar el objetivo."
        : faltan > 0
          ? `Para cerrar el objetivo ${faltan === 1 ? "falta 1 subtarea" : `faltan ${faltan} subtareas`}.`
          : null;

  const estado = cerrado
    ? { texto: "Entregado", clase: "bg-ok-fondo text-ok-tinta" }
    : atrasado
      ? { texto: "Atrasado", clase: "bg-atraso/15 text-error-tinta" }
      : futuro
        ? { texto: "Próximo", clase: "bg-suave text-tinta-2" }
        : o.fase === "plan"
          ? { texto: "Arma tu plan", clase: "bg-marca-suave text-marca-tinta" }
          : { texto: "En curso", clase: "bg-pastel-menta text-ok-tinta" };
  const tercera = cerrado
    ? { titulo: "Estado", valor: "Listo" }
    : atrasado
      ? { titulo: "Atraso", valor: plural(habilesEntre(o.fecha_termino, d.hoy, feriados), "día hábil", "días hábiles") }
      : futuro
        ? { titulo: "Parte en", valor: plural(diasInclusive(d.hoy, o.fecha_inicio) - 1, "día", "días") }
        : { titulo: diasInclusive(d.hoy, o.fecha_termino) === 1 ? "Queda" : "Quedan", valor: plural(diasInclusive(d.hoy, o.fecha_termino), "día", "días") };
  const pct = o.fase === "plan" || total === 0 ? 0 : Math.round((listas / total) * 100);

  return (
    <li ref={tarjeta} className="relative scroll-mt-3 rounded-3xl border border-linea bg-superficie">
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
            {o.compartido_con.length > 0 && (
              <span className="mt-0.5 block break-words text-xs text-tinta-2">Compartido con {o.compartido_con.join(", ")}</span>
            )}
          </span>
          <ChevronDown size={20} className={cx("mt-1 shrink-0 text-tinta-3 transition-transform", abierta && "rotate-180")} />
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
          <span className="mb-1 block text-xs text-tinta-2">{o.fase === "plan" ? plural(total, "subtarea", "subtareas") : `${listas} de ${plural(total, "subtarea lista", "subtareas listas")}`}{!cerrado && atrasadas > 0 && ` · ${plural(atrasadas, "atrasada", "atrasadas")}`}</span>
          <span className="block h-2 overflow-hidden rounded-full bg-suave">
            <span className={cx("block h-full rounded-full", atrasado ? "bg-atraso" : "bg-marca")} style={{ width: `${pct}%` }} />
          </span>
        </span>
      </button>

      {abierta && cerrado && (
        <div className="border-t border-linea p-4">
          <p role="status" className="m-0 rounded-2xl bg-ok-fondo px-4 py-3 text-sm text-ok-tinta">
            Objetivo cerrado. Tu jefatura ya lo ve como entregado.
          </p>
        </div>
      )}

      {abierta && !cerrado && (
        <div className="space-y-4 border-t border-linea p-4">
          <div className="rounded-2xl bg-marca-suave px-4 py-3 text-marca-tinta">
            <p className="m-0 text-sm font-bold">{enCurso ? "Paso 2 de 2: marca lo listo" : "Paso 1 de 2: arma tu plan"}</p>
            <p className="m-0 mt-0.5 text-[13px] leading-snug">
              {enCurso
                ? "Toca el círculo de cada subtarea cuando la termines. Con todas listas podrás cerrar el objetivo."
                : "Divide el objetivo en subtareas con fechas. Cuando el plan esté completo, comienza el objetivo."}
            </p>
          </div>

          <Subtareas o={o} hoy={d.hoy} feriados={d.feriados} plantilla={d.plantilla_informe} onRecargar={onRecargar} onToast={onToast} onBorrada={onBorrada} onHoja={onHoja} />

          {aviso && <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{aviso}</p>}
          {confirmando && (
            <ConfirmarEnLinea
              etiqueta={confirmando === "cerrar" ? "Cerrar objetivo" : "Comenzar"}
              ocupado={ocupado}
              disparador={botonPrincipal}
              onConfirmar={confirmando === "cerrar" ? cerrar : comenzar}
              onCancelar={() => setConfirmando(null)}
            >
              {confirmando === "cerrar" ? (
                <p className="m-0">¿Cerrar el objetivo? Tu jefatura lo verá como entregado y no se puede reabrir.</p>
              ) : (
                <>
                  {o.anterior_pendiente && (
                    <>
                      <p className="m-0 font-semibold">El objetivo anterior no está listo</p>
                      <p className="m-0 text-tinta-2">
                        «{o.anterior_pendiente.nombre}» todavía tiene {plural(o.anterior_pendiente.faltan, "subtarea pendiente", "subtareas pendientes")}.
                      </p>
                    </>
                  )}
                  <p className="m-0">¿Comenzar este objetivo? Tu jefatura verá este objetivo en curso.</p>
                </>
              )}
            </ConfirmarEnLinea>
          )}
          {falta ? (
            <p className="m-0 rounded-2xl bg-suave px-4 py-3 text-center text-sm text-tinta-2">{falta}</p>
          ) : (
            <button
              ref={botonPrincipal}
              type="button"
              className="boton-primario w-full"
              disabled={ocupado}
              onClick={() => setConfirmando((c) => (c ? null : enCurso ? "cerrar" : "comenzar"))}
            >
              {ocupado && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
              {enCurso ? "Cerrar objetivo" : "Comenzar objetivo"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Tarjeta de resumen: subtareas pendientes, próxima entrega y avance de los objetivos en curso. */
function Resumen({ r, hoy }: { r: ResumenObjetivos; hoy: string }) {
  const enCurso = r.desglose.length;
  return (
    <div className="tarjeta p-5">
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="m-0 text-lg font-semibold text-tinta">Resumen</h3>
        <p className="m-0 text-sm text-tinta-2">{fechaEnPalabras(hoy)}</p>
      </div>
      <div className={cx("grid gap-3", enCurso > 0 ? "grid-cols-2" : "grid-cols-1")}>
        <div className="rounded-3xl bg-marca-suave p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-superficie text-marca">
              <ListChecks size={20} aria-hidden="true" />
            </span>
            <span className="text-3xl font-bold text-tinta">{r.pendientes}</span>
          </div>
          <p className="m-0 text-sm font-bold text-tinta">{r.pendientes === 1 ? "Subtarea pendiente" : "Subtareas pendientes"}</p>
          {r.descripcion.map((t) => (
            <p key={t} className="m-0 mt-0.5 text-xs leading-snug text-marca-tinta">{t}</p>
          ))}
          {r.proxima && (
            <p className="m-0 mt-2.5 rounded-xl bg-superficie px-2.5 py-2 text-xs leading-snug text-tinta-2">
              <span className="block text-[11px] font-bold text-marca-tinta">Próxima entrega</span>
              <span className={cx("block text-sm font-bold", r.proxima.atrasada ? "text-error-tinta" : "text-tinta")}>
                {r.proxima.atrasada
                  ? `Atrasada · ${plural(diasEntre(r.proxima.fecha, hoy), "día", "días")}`
                  : r.proxima.fecha === hoy ? `Hoy, ${fechaCorta(r.proxima.fecha)}` : fechaCorta(r.proxima.fecha)}
              </span>
              {r.proxima.bloqueada && <span className="block font-semibold text-tinta">Bloqueada: no puedes avanzar</span>}
              <span className="block break-words">{r.proxima.nombre}</span>
            </p>
          )}
          {r.atrasadas > 0 && (
            <p className="m-0 mt-2 rounded-xl bg-error-fondo px-2.5 py-1.5 text-xs font-bold text-error-tinta">{plural(r.atrasadas, "atrasada", "atrasadas")}</p>
          )}
        </div>
        {enCurso > 0 && (
        <div className="flex flex-col items-center justify-center rounded-3xl bg-suave p-4 text-center">
          <Anillo valor={r.pct ?? 0} tamano={96} grosor={12} />
          <p className="m-0 mt-2.5 text-sm font-semibold text-tinta">{enCurso > 1 ? "Objetivos en curso" : "Objetivo en curso"}</p>
          <p className="m-0 text-xs text-tinta-2">{r.total ? `${r.listas} de ${r.total} subtareas listas` : "sin subtareas todavía"}</p>
        </div>
        )}
      </div>
      {enCurso > 1 && (
        <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0">
          {r.desglose.map((g, i) => (
            <li key={i} className="flex items-center justify-between gap-2.5 rounded-xl bg-suave px-3 py-2 text-[13px] text-tinta">
              <span className="min-w-0 truncate font-medium">{g.nombre}</span>
              <span className="shrink-0 font-bold text-marca-tinta">{g.pendientes ? plural(g.pendientes, "pendiente", "pendientes") : "Todo listo"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** «Mis objetivos»: los objetivos asignados a la persona, cada uno con su lista de subtareas. */
export default function MisObjetivos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [toasts, setToasts] = useState<AvisoToast[]>([]);
  const [enHoja, setEnHoja] = useState(false);
  const cerrarToast = useCallback(() => setToasts((l) => l.slice(1)), []);
  // Un aviso sin acción no reemplaza a uno con «Deshacer»: espera a que ese se cierre.
  const avisar = (a: AvisoToast) => setToasts(([actual]) => (actual?.accion && !a.accion ? [actual, a] : [a]));

  const recargar = () => api<Datos>("/api/objetivos").then(setDatos);
  useEffect(() => {
    recargar().catch((e: ErrorApi) => setError(e.message));
  }, []);

  // Eliminar una subtarea cuesta poco de deshacer: aviso de 5 s con «Deshacer», que la vuelve a crear igual.
  const subtareaBorrada = (fila: SubtareaBorrada) =>
    avisar({
      texto: "Subtarea eliminada",
      accion: {
        etiqueta: "Deshacer",
        alHacer: () => {
          api(`/api/objetivos/${fila.objetivo_id}/subtareas`, { method: "POST", json: cuerpoRestaurarSubtarea(fila) })
            .then(recargar)
            .catch((e: Error) => avisar({ texto: e.message || "No se pudo deshacer", tono: "error" }));
        },
      },
    });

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
            <Tarjeta key={o.id} o={o} d={datos} abierta={abierto === o.id} onAlternar={() => setAbierto(abierto === o.id ? null : o.id)} onRecargar={recargar} onToast={avisar} onBorrada={subtareaBorrada} onHoja={setEnHoja} />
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
          <Resumen r={datos.resumen} hoy={datos.hoy} />
          {grupo("Ahora", ahora)}
          {grupo("Lo que viene", luego)}
        </>
      )}
      <Toast aviso={toasts[0] ?? null} onCerrar={cerrarToast} enPausa={enHoja} />
    </section>
  );
}
