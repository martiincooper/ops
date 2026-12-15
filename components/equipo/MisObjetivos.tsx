"use client";

import { Check, ChevronDown, ExternalLink, ListChecks, LoaderCircle, StickyNote, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { borradorCambio, borradorCompleto, etiquetaDia, INICIAL_DIA } from "@/lib/calendario";
import CalendarioRango from "./CalendarioRango";
import { ErrorApi, api, cuerpoRestaurarSubtarea, cx } from "@/lib/cliente";
import Toast, { type AvisoToast } from "../Toast";
import Anillo from "../Anillo";
import HiloNotas from "../HiloNotas";
import { ConfirmarEnLinea } from "../ConfirmarEnLinea";
import type { ColorPersona, SubtareaBorrada, ObjetivoPersona, ResumenObjetivos, SubtareaPersona } from "@/lib/gantt";
import { diaSemana, diasEntre, esFinDeSemana, fechaCorta, fechaEnPalabras, sumarDias } from "@/lib/tiempo";

interface Datos {
  hoy: string;
  color: ColorPersona;
  feriados: { fecha: string; nombre: string }[];
  objetivos: ObjetivoPersona[];
  resumen: ResumenObjetivos;
  /** Enlace a la plantilla del «Informe Objetivo» en Overleaf; null si no está configurada. */
  plantilla_informe: string | null;
}

// Clases completas para que Tailwind las vea.
const BARRA: Record<ColorPersona, string> = {
  cielo: "border-persona-cielo bg-persona-cielo/45",
  mango: "border-persona-mango bg-persona-mango/45",
  rosa: "border-persona-rosa bg-persona-rosa/45",
  menta: "border-persona-menta bg-persona-menta/45",
  violeta: "border-persona-violeta bg-persona-violeta/45",
  lima: "border-persona-lima bg-persona-lima/45",
  coral: "border-persona-coral bg-persona-coral/45",
  turquesa: "border-persona-turquesa bg-persona-turquesa/45",
  ambar: "border-persona-ambar bg-persona-ambar/45",
  indigo: "border-persona-indigo bg-persona-indigo/45",
  uva: "border-persona-uva bg-persona-uva/45",
  oliva: "border-persona-oliva bg-persona-oliva/45",
};
const SOLIDA: Record<ColorPersona, string> = {
  cielo: "border-persona-cielo bg-persona-cielo",
  mango: "border-persona-mango bg-persona-mango",
  rosa: "border-persona-rosa bg-persona-rosa",
  menta: "border-persona-menta bg-persona-menta",
  violeta: "border-persona-violeta bg-persona-violeta",
  lima: "border-persona-lima bg-persona-lima",
  coral: "border-persona-coral bg-persona-coral",
  turquesa: "border-persona-turquesa bg-persona-turquesa",
  ambar: "border-persona-ambar bg-persona-ambar",
  indigo: "border-persona-indigo bg-persona-indigo",
  uva: "border-persona-uva bg-persona-uva",
  oliva: "border-persona-oliva bg-persona-oliva",
};
const SECUNDARIO = "flex min-h-11 items-center justify-center gap-2 rounded-full border-2 border-persona-mango bg-superficie px-4 text-sm font-bold text-tinta disabled:opacity-50";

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

interface Borrador {
  /** id de la subtarea que se edita; null = subtarea nueva */
  id: string | null;
  nombre: string;
  inicio: string | null;
  fin: string | null;
}

/** Editor de una subtarea sobre un borrador del cliente: nada llega al servidor hasta pulsar el botón. */
/** «No puedo avanzar»: la persona avisa a su jefatura qué le impide avanzar. Guarda al instante, sin «Guardar cambios». */
function BloqueoSubtarea({ id, bloqueo, onRecargar }: { id: string; bloqueo: string | null; onRecargar: () => Promise<void> }) {
  const [escribiendo, setEscribiendo] = useState(false);
  const [texto, setTexto] = useState(bloqueo ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // El campo crece con el texto (mínimo 3 líneas).
  useEffect(() => {
    const a = areaRef.current;
    if (!a) return;
    a.style.height = "auto";
    a.style.height = `${a.scrollHeight}px`;
  }, [texto, escribiendo]);
  const icono = (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-persona-mango text-tinta">
      <TriangleAlert size={18} aria-hidden="true" />
    </span>
  );
  async function guardar(valor: string | null) {
    setOcupado(true);
    setError(null);
    try {
      await api(`/api/subtareas/${id}`, { method: "PATCH", json: { bloqueo: valor } });
      await onRecargar();
      setEscribiendo(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción");
    }
    setOcupado(false);
  }
  const aviso = error && <p role="alert" className="m-0 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>;

  if (escribiendo)
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); if (!ocupado && texto.trim() !== "") guardar(texto.trim()); }}
        className="flex flex-col gap-2.5 rounded-2xl border border-persona-mango bg-persona-mango-fondo p-3 text-tinta"
      >
        <label htmlFor={`bloqueo-${id}`} className="flex items-center gap-2 text-sm font-bold">
          {icono}¿Qué te impide avanzar?
        </label>
        <textarea
          id={`bloqueo-${id}`}
          ref={areaRef}
          rows={3}
          className="campo resize-none bg-superficie text-base sm:text-sm"
          value={texto}
          maxLength={280}
          placeholder="Ej.: no ha llegado el módulo LoRa"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <p className="m-0 text-xs leading-snug">Tu jefatura lo verá en el Standup. La subtarea sigue en tu plan. Enter envía; Shift+Enter agrega una línea.</p>
        {aviso}
        <button type="submit" disabled={ocupado || texto.trim() === ""} className={SECUNDARIO}>
          {ocupado && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}Avisar a mi jefatura
        </button>
        <button type="button" disabled={ocupado} onClick={() => { setEscribiendo(false); setError(null); }} className="min-h-11 rounded-full text-sm font-semibold">
          Cancelar
        </button>
      </form>
    );

  if (bloqueo)
    return (
      <div className="flex flex-col gap-2.5 rounded-2xl border border-persona-mango bg-persona-mango-fondo p-3 text-tinta">
        <div className="flex items-start gap-2.5">
          {icono}
          <div className="min-w-0">
            <p className="m-0 text-sm font-bold">Avisaste que no puedes avanzar</p>
            <p className="m-0 whitespace-pre-line break-words text-sm">{bloqueo}</p>
            <p className="m-0 mt-1 text-xs">Tu jefatura ya lo ve en el Standup.</p>
          </div>
        </div>
        {aviso}
        <button
          type="button"
          disabled={ocupado}
          onClick={() => guardar(null)}
          className={SECUNDARIO}
        >
          {ocupado && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}Ya puedo avanzar
        </button>
        <button type="button" disabled={ocupado} onClick={() => { setTexto(bloqueo); setEscribiendo(true); }} className="min-h-11 rounded-full text-sm font-semibold">
          Editar el motivo
        </button>
      </div>
    );

  return (
    <button
      type="button"
      onClick={() => { setTexto(""); setEscribiendo(true); }}
      className="flex min-h-11 w-full items-center gap-2.5 rounded-2xl border border-persona-mango bg-persona-mango-fondo p-3 text-left text-tinta"
    >
      {icono}
      <span>
        <span className="block text-sm font-bold">No puedo avanzar</span>
        <span className="block text-xs">Avísale a tu jefatura qué te lo impide</span>
      </span>
    </button>
  );
}

function EditorSubtarea({ o, d, b, original, bloqueo, onBorrador, onRecargar, onCerrar, onBorrada }: {
  o: ObjetivoPersona;
  d: Datos;
  b: Borrador;
  /** Subtarea guardada que se edita; null si es nueva. */
  original: Borrador | null;
  /** Bloqueo actual de la subtarea que se edita; null si no hay o si es una subtarea nueva. */
  bloqueo: string | null;
  onBorrador: (b: Borrador) => void;
  onRecargar: () => Promise<void>;
  onCerrar: () => void;
  onBorrada: (fila: SubtareaBorrada) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const nueva = b.id === null;
  const completo = borradorCompleto(b);
  const puedeGuardar = completo && (nueva || !original || borradorCambio(b, original));
  const formId = `subtarea-${b.id ?? "nueva"}`;

  async function ejecutar(accion: () => Promise<unknown>) {
    setOcupado(true);
    setError(null);
    try {
      await accion();
      await onRecargar();
      onCerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción");
      setOcupado(false);
    }
  }
  const cuerpo = { nombre: b.nombre.trim(), fecha_inicio: b.inicio, fecha_termino: b.fin };
  const guardar = () =>
    puedeGuardar && !ocupado &&
    ejecutar(() =>
      nueva
        ? api(`/api/objetivos/${o.id}/subtareas`, { method: "POST", json: cuerpo })
        : api(`/api/subtareas/${b.id}`, { method: "PUT", json: cuerpo }),
    );
  const quitar = () => (nueva ? onCerrar() : ejecutar(async () => onBorrada((await api<{ subtarea: SubtareaBorrada }>(`/api/subtareas/${b.id}`, { method: "DELETE" })).subtarea)));

  return (
    <div className="-mx-4 mt-2 flex flex-col gap-3 bg-suave py-3 sm:mx-0 sm:rounded-2xl sm:p-3 max-sm:[&>*:not(form)]:mx-3">
      <form id={formId} onSubmit={(e) => { e.preventDefault(); guardar(); }} className="flex flex-col gap-3">
        <input
          aria-label="Nombre de la subtarea"
          className="campo mx-3 w-auto text-base sm:mx-0 sm:w-full"
          value={b.nombre}
          maxLength={120}
          placeholder="Nombre de la subtarea"
          onChange={(e) => onBorrador({ ...b, nombre: e.target.value })}
        />
        <CalendarioRango
          desde={o.fecha_inicio}
          hasta={o.fecha_termino}
          feriados={d.feriados}
          hoy={d.hoy}
          inicio={b.inicio}
          fin={b.fin}
          onChange={(r) => onBorrador({ ...b, ...r })}
        />
      </form>
      {!nueva && <BloqueoSubtarea id={b.id!} bloqueo={bloqueo} onRecargar={onRecargar} />}
      {error && <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
      <button type="submit" form={formId} className="boton-primario" disabled={!puedeGuardar || ocupado}>
        {ocupado && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
        {nueva ? "Crear subtarea" : "Guardar cambios"}
      </button>
      {!completo ? (
        <p className="m-0 text-center text-xs leading-snug text-tinta-2">
          Completa el nombre y las dos fechas. {nueva ? "Si sales sin crearla, se descarta." : "Si sales sin guardar, la subtarea queda como estaba."}
        </p>
      ) : !puedeGuardar ? (
        <p className="m-0 text-center text-xs leading-snug text-tinta-2">Cambia el nombre o las fechas para guardar.</p>
      ) : null}
      <button type="button" disabled={ocupado} onClick={quitar} className="min-h-11 rounded-full text-sm font-semibold text-error-tinta disabled:opacity-50">
        {nueva ? "Descartar" : "Eliminar subtarea"}
      </button>
    </div>
  );
}

function Tarjeta({ o, d, abierta, onAlternar, onRecargar, onBorrada }: { o: ObjetivoPersona; d: Datos; abierta: boolean; onAlternar: () => void; onRecargar: () => Promise<void>; onBorrada: (fila: SubtareaBorrada) => void }) {
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState<"comenzar" | "cerrar" | null>(null);
  // Marcar lista una subtarea bloqueada quita el aviso: se avisa antes.
  const [confirmandoMarca, setConfirmandoMarca] = useState<string | null>(null);
  const botonPrincipal = useRef<HTMLButtonElement>(null);
  // Cerrar la tarjeta (o abrir otra) descarta el borrador.
  useEffect(() => {
    if (!abierta) setBorrador(null);
  }, [abierta]);
  const abrir = (s: SubtareaPersona) =>
    setBorrador(borrador?.id === s.id ? null : { id: s.id, nombre: s.nombre, inicio: s.fecha_inicio, fin: s.fecha_termino });
  async function accion(f: () => Promise<unknown>, alTerminar?: () => void) {
    setOcupado(true);
    setAviso(null);
    try {
      await f();
      await onRecargar();
      alTerminar?.();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo completar la acción");
    }
    setOcupado(false);
  }
  const marcar = (s: SubtareaPersona) => {
    setConfirmandoMarca(null);
    return accion(() => api(`/api/subtareas/${s.id}`, { method: "PATCH", json: { hecha: !s.hecha } }));
  };
  const comenzar = () => {
    setConfirmando(null);
    return accion(() => api(`/api/objetivos/${o.id}/comenzar`, { method: "POST" }));
  };
  const cerrar = () => {
    setConfirmando(null);
    return accion(() => api(`/api/objetivos/${o.id}/cerrar`, { method: "POST" }));
  };
  const nombresFeriado = new Map(d.feriados.map((f) => [f.fecha, f.nombre]));
  const feriados = new Set(nombresFeriado.keys());
  const cerrado = o.fase === "cerrado";
  const atrasado = !cerrado && o.fecha_termino < d.hoy;
  const futuro = o.fecha_inicio > d.hoy;
  const listas = o.subtareas.filter((s) => s.hecha).length;
  const total = o.subtareas.length;
  const enCurso = o.fase === "curso";
  const faltan = total - listas;
  const atrasadas = o.subtareas.filter((s) => !s.hecha && s.fecha_termino < d.hoy).length;
  // Botón principal al pie de la tarjeta abierta.
  const principal =
    o.fase === "plan"
      ? futuro
        ? { texto: `Podrás comenzar el ${fechaCorta(o.fecha_inicio)}`, activo: false }
        : total === 0
          ? { texto: "Agrega una subtarea para comenzar", activo: false }
          : { texto: "Comenzar", activo: true }
      : total === 0
        ? { texto: "Agrega una subtarea para cerrar", activo: false }
        : faltan > 0
          ? { texto: faltan === 1 ? "Falta 1 subtarea para cerrar" : `Faltan ${faltan} subtareas para cerrar`, activo: false }
          : { texto: "Cerrar objetivo", activo: true };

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
        ? { titulo: "Inicia", valor: `Parte en ${plural(diasInclusive(d.hoy, o.fecha_inicio) - 1, "día", "días")}` }
        : { titulo: "Plazo", valor: `Quedan ${plural(diasInclusive(d.hoy, o.fecha_termino), "día", "días")}` };
  const pct = o.fase === "plan" || total === 0 ? 0 : Math.round((listas / total) * 100);
  const dias = rango(o.fecha_inicio, o.fecha_termino);
  const columnas = { gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` };

  return (
    <li className="relative rounded-3xl border border-linea bg-superficie">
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
          <span className="mb-1 block text-xs text-tinta-2">{o.fase === "plan" ? plural(total, "subtarea", "subtareas") : `${listas} de ${total} listas`}{!cerrado && atrasadas > 0 && ` · ${plural(atrasadas, "atrasada", "atrasadas")}`}</span>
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
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className={cx("rounded-full px-3 py-1", o.fase === "plan" ? "bg-marca text-white" : "bg-suave text-tinta-2")}>1 Arma tu plan</span>
            <span className={cx("rounded-full px-3 py-1", o.fase === "curso" ? "bg-marca text-white" : "bg-suave text-tinta-2")}>2 Marca lo listo</span>
          </div>

          {/* La sangría iguala la del círculo de cada subtarea: así las columnas de días calzan con las pistas de abajo */}
          <div className={cx("grid text-center text-[10px] font-semibold text-tinta-3", enCurso ? "pl-14" : "pl-9")} style={columnas} aria-hidden="true">
            {dias.map((f) => (
              <span key={f} title={etiquetaDia(f, nombresFeriado.get(f))} className={cx("py-0.5", f === d.hoy ? "rounded-sm bg-marca text-white" : fondoDia(f, feriados))}>{INICIAL_DIA[diaSemana(f)]}</span>
            ))}
          </div>

          {total === 0 ? (
            <p className="text-sm text-tinta-2">Aún no tienes subtareas aquí. Agrega la primera para armar tu plan.</p>
          ) : (
            <ol className="space-y-4">
              {o.subtareas.map((s, i) => (
                // Rejilla de dos columnas: el círculo (o el número) comparte fila con la pista de días, centrado en ella
                <li key={s.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
                  <div className={cx("col-start-2 row-start-1", s.bloqueo && !s.hecha && "rounded-2xl border border-persona-mango bg-persona-mango-fondo p-2")}>
                    <button
                      type="button"
                      onClick={() => abrir(s)}
                      disabled={enCurso && s.hecha}
                      aria-expanded={borrador?.id === s.id}
                      className="block min-h-11 w-full text-left disabled:cursor-default"
                    >
                      <span className={cx("flex items-center gap-1.5 break-words text-sm font-semibold", s.hecha ? "text-tinta-2 line-through" : "text-tinta")}>
                        {s.nombre}
                      </span>
                      <span className="block text-xs text-tinta-3">
                        {fechaCorta(s.fecha_inicio)} al {fechaCorta(s.fecha_termino)} · {plural(diasInclusive(s.fecha_inicio, s.fecha_termino), "día", "días")}
                        {s.de_jefatura && ` · Agregada por ${s.creado_por_nombre}`}
                      </span>
                      {!s.hecha && s.fecha_termino < d.hoy && (
                        <span className="mt-0.5 block text-xs font-bold text-error-tinta">Atrasada · {plural(diasEntre(s.fecha_termino, d.hoy), "día", "días")}</span>
                      )}
                      {s.bloqueo && !s.hecha && <span className="mt-1 block whitespace-pre-line break-words text-xs font-semibold text-tinta">No puedes avanzar: {s.bloqueo}</span>}
                    </button>
                  </div>
                  {enCurso ? (
                    <button
                      type="button"
                      onClick={() => (!s.hecha && s.bloqueo ? setConfirmandoMarca(s.id) : marcar(s))}
                      disabled={ocupado}
                      aria-pressed={s.hecha}
                      aria-label={s.hecha ? `Desmarcar «${s.nombre}»` : `Marcar «${s.nombre}» como lista`}
                      className={cx(
                        "col-start-1 row-start-2 flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full border-2 disabled:opacity-60",
                        s.hecha ? "border-ok bg-ok text-white" : "border-marca bg-superficie text-transparent",
                      )}
                    >
                      <Check size={20} aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="col-start-1 row-start-2 flex h-6 w-6 shrink-0 items-center justify-center self-center rounded-full bg-marca-suave text-xs font-bold text-marca-tinta">{i + 1}</span>
                  )}
                  {/* La pista es decorativa (aria-hidden): con teclado se abre desde el nombre */}
                  <div
                    className={cx("col-start-2 row-start-2 flex items-center py-1", !(enCurso && s.hecha) && "cursor-pointer")}
                    onClick={enCurso && s.hecha ? undefined : () => abrir(s)}
                    aria-hidden="true"
                  >
                      <span className="relative grid h-6 w-full overflow-hidden rounded-lg bg-suave" style={columnas}>
                        {dias.map((f) => (
                          <span key={f} className={cx(fondoDia(f, feriados), f === d.hoy && "shadow-[inset_2px_0_0_var(--color-marca)]")} />
                        ))}
                        <span
                          className={cx("absolute inset-y-1 rounded-md border", s.hecha ? SOLIDA[d.color] : BARRA[d.color])}
                          style={{
                            left: `${((diasInclusive(o.fecha_inicio, s.fecha_inicio) - 1) / dias.length) * 100}%`,
                            width: `${(diasInclusive(s.fecha_inicio, s.fecha_termino) / dias.length) * 100}%`,
                          }}
                        />
                      </span>
                  </div>
                  <div className="col-start-2 row-start-3">
                    {s.informe && !s.hecha && (
                      <div className="mt-1 space-y-2">
                        <p className="m-0 text-xs text-tinta-2">Redacta qué hiciste en este objetivo. Haz una copia de la plantilla en Overleaf y escribe en tu copia.</p>
                        {d.plantilla_informe && (
                          <a href={d.plantilla_informe} target="_blank" rel="noopener noreferrer" className="boton-suave min-h-11">
                            <ExternalLink size={18} aria-hidden="true" />
                            Abrir plantilla en Overleaf
                          </a>
                        )}
                      </div>
                    )}
                    {s.mensajes.length > 0 && (
                      <section aria-label={`Notas de «${s.nombre}»`} className="mt-1 space-y-2 rounded-2xl bg-suave px-3 py-2">
                        <p className="m-0 flex items-center gap-1 text-xs font-semibold text-marca-tinta"><StickyNote size={14} aria-hidden="true" />Notas de tu jefatura</p>
                        <HiloNotas
                          mensajes={s.mensajes}
                          url={`/api/subtareas/${s.id}/mensajes`}
                          soyJefatura={false}
                          idCampo={`respuesta-${s.id}`}
                          etiqueta="Tu respuesta"
                          enviar="Responder"
                          onEnviado={onRecargar}
                        />
                      </section>
                    )}
                    {confirmandoMarca === s.id && (
                      <ConfirmarEnLinea etiqueta="Marcar como lista" ocupado={ocupado} onConfirmar={() => marcar(s)} onCancelar={() => setConfirmandoMarca(null)}>
                        <p className="m-0">Al marcarla lista se quita el aviso de bloqueo.</p>
                      </ConfirmarEnLinea>
                    )}
                  </div>
                  <div className="col-span-2 col-start-1 row-start-4">
                  {borrador?.id === s.id && s.informe && <BloqueoSubtarea id={s.id} bloqueo={s.bloqueo} onRecargar={onRecargar} />}
                  {borrador?.id === s.id && !s.informe && (
                    <EditorSubtarea key={s.id} o={o} d={d} b={borrador} original={{ id: s.id, nombre: s.nombre, inicio: s.fecha_inicio, fin: s.fecha_termino }} bloqueo={s.bloqueo} onBorrador={setBorrador} onRecargar={onRecargar} onCerrar={() => setBorrador(null)} onBorrada={onBorrada} />
                  )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          <p className={cx("m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-tinta-2", enCurso ? "pl-14" : "pl-9")}>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-linea" aria-hidden="true" />Fin de semana</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-alerta-fondo" aria-hidden="true" />Feriado</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-marca" aria-hidden="true" />Hoy</span>
          </p>

          {borrador?.id === null && (
            <div>
              <p className="m-0 text-sm font-semibold text-tinta">Subtarea nueva</p>
              <p className="m-0 text-xs text-tinta-3">Completa el nombre y las fechas para crearla</p>
              <EditorSubtarea key="nueva" o={o} d={d} b={borrador} original={null} bloqueo={null} onBorrador={setBorrador} onRecargar={onRecargar} onCerrar={() => setBorrador(null)} onBorrada={onBorrada} />
            </div>
          )}
          {borrador?.id !== null && (
            <button
              type="button"
              onClick={() => setBorrador({ id: null, nombre: "", inicio: null, fin: null })}
              className="min-h-12 w-full rounded-2xl border-2 border-dashed border-emerald-300 text-[15px] font-semibold text-marca-tinta"
            >
              + Agregar subtarea
            </button>
          )}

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
          <button
            ref={botonPrincipal}
            type="button"
            className="boton-primario w-full"
            disabled={!principal.activo || ocupado || borrador?.id === null}
            onClick={() => setConfirmando((c) => (c ? null : enCurso ? "cerrar" : "comenzar"))}
          >
            {ocupado && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
            {principal.texto}
          </button>
          {borrador?.id === null && principal.activo && (
            <p className="m-0 text-center text-xs leading-snug text-tinta-2">Crea o descarta la subtarea nueva para {enCurso ? "cerrar" : "comenzar"}.</p>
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

/** «Mis objetivos»: los objetivos asignados a la persona, con sus subtareas sobre una pista de días. Las subtareas se arman y editan con un borrador en el cliente. */
export default function MisObjetivos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [toast, setToast] = useState<AvisoToast | null>(null);
  const cerrarToast = useCallback(() => setToast(null), []);

  const recargar = () => api<Datos>("/api/objetivos").then(setDatos);
  useEffect(() => {
    recargar().catch((e: ErrorApi) => setError(e.message));
  }, []);

  // Eliminar una subtarea cuesta poco de deshacer: aviso de 5 s con «Deshacer», que la vuelve a crear igual.
  const subtareaBorrada = (fila: SubtareaBorrada) =>
    setToast({
      texto: "Subtarea eliminada",
      accion: {
        etiqueta: "Deshacer",
        alHacer: () => {
          api(`/api/objetivos/${fila.objetivo_id}/subtareas`, { method: "POST", json: cuerpoRestaurarSubtarea(fila) })
            .then(recargar)
            .catch((e: Error) => setToast({ texto: e.message || "No se pudo deshacer", tono: "error" }));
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
            <Tarjeta key={o.id} o={o} d={datos} abierta={abierto === o.id} onAlternar={() => setAbierto(abierto === o.id ? null : o.id)} onRecargar={recargar} onBorrada={subtareaBorrada} />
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
      <Toast aviso={toast} onCerrar={cerrarToast} />
    </section>
  );
}
