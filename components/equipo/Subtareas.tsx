"use client";

import { Check, ExternalLink, LoaderCircle, MessageCircle, Pencil, Plus, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { borradorCambio, borradorCompleto, ordenarPendientes, plazoSubtarea } from "@/lib/calendario";
import { api, cx } from "@/lib/cliente";
import type { ObjetivoPersona, SubtareaBorrada, SubtareaPersona } from "@/lib/gantt";
import { diasEntre, fechaCorta } from "@/lib/tiempo";
import { ConfirmarEnLinea } from "../ConfirmarEnLinea";
import Dialogo from "../Dialogo";
import HiloNotas from "../HiloNotas";
import type { AvisoToast } from "../Toast";
import { Insignia } from "../ui";
import CalendarioRango from "./CalendarioRango";

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar la acción");
/** Botón de acción de una fila: ícono y texto, con alto cómodo para el dedo. */
const ACCION = "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-linea bg-superficie px-3 text-[13px] font-semibold text-tinta hover:bg-suave disabled:opacity-50";

/** Sin marcar nada durante este tiempo (ms), las subtareas recién marcadas pasan a su grupo. */
const ESPERA_ORDEN = 2000;
/** Pausa (ms) del círculo tras un cambio: el segundo toque de un doble toque no cuenta. */
const PAUSA_TOQUE = 600;
/** Nombre para un aviso: corto, para que el aviso no pase de dos líneas. */
const corto = (nombre: string) => (nombre.length > 30 ? `${nombre.slice(0, 29).trimEnd()}…` : nombre);

function fechas(s: SubtareaPersona): string {
  const dias = plural(diasEntre(s.fecha_inicio, s.fecha_termino) + 1, "día", "días");
  return s.fecha_inicio === s.fecha_termino ? `${fechaCorta(s.fecha_inicio)} · ${dias}` : `${fechaCorta(s.fecha_inicio)} al ${fechaCorta(s.fecha_termino)} · ${dias}`;
}

/** «No puedo avanzar»: la persona escribe qué le impide avanzar y su jefatura lo ve en el Standup. */
function FormBloqueo({ s, onListo, onCancelar }: { s: SubtareaPersona; onListo: () => Promise<void>; onCancelar: () => void }) {
  const [texto, setTexto] = useState(s.bloqueo ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.focus(), []);
  // El campo crece con el texto (mínimo 3 líneas).
  useEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = "auto";
    a.style.height = `${a.scrollHeight}px`;
  }, [texto]);

  async function enviar() {
    if (ocupado || texto.trim() === "") return;
    setOcupado(true);
    setError(null);
    try {
      await api(`/api/subtareas/${s.id}`, { method: "PATCH", json: { bloqueo: texto.trim() } });
      await onListo();
    } catch (e) {
      setError(mensajeDe(e));
      setOcupado(false);
    }
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); enviar(); }}
      className="flex flex-col gap-2.5 rounded-2xl border border-persona-mango bg-persona-mango-fondo p-3 text-tinta"
    >
      <label htmlFor={`bloqueo-${s.id}`} className="text-sm font-bold">¿Qué te impide avanzar?</label>
      <textarea
        id={`bloqueo-${s.id}`}
        ref={area}
        rows={3}
        className="campo resize-none bg-superficie text-base sm:text-sm"
        value={texto}
        maxLength={280}
        placeholder="Ej.: no ha llegado el módulo LoRa"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            enviar();
          }
        }}
      />
      <p className="m-0 text-xs leading-snug">Tu jefatura lo verá en el Standup. La subtarea sigue pendiente.</p>
      {error && <p role="alert" className="m-0 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={ocupado || texto.trim() === ""} className="boton min-h-11 flex-1">
          {ocupado && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}Avisar a mi jefatura
        </button>
        <button type="button" disabled={ocupado} onClick={onCancelar} className={ACCION}>Cancelar</button>
      </div>
    </form>
  );
}

/** Una subtarea: qué es, cuándo vence y, con botones a la vista, qué se puede hacer con ella. */
function Fila({ s, enListas, fija, numero, hoy, enCurso, plantilla, onMarcar, onEditar, onRecargar, onToast }: {
  s: SubtareaPersona;
  /** Se muestra en «Listas». Recién marcada puede no coincidir con `s.hecha`: aún no cambia de grupo. */
  enListas: boolean;
  /** Recién marcada: conserva su lugar y su alto. */
  fija: boolean;
  /** Posición en el plan; se muestra mientras no hay nada que marcar. */
  numero: number;
  hoy: string;
  enCurso: boolean;
  plantilla: string | null;
  /** Ejecuta el cambio sin mover la fila; no hace nada si la lista acaba de reordenarse. */
  onMarcar: (cambio: () => Promise<void>) => Promise<void>;
  onEditar: () => void;
  onRecargar: () => Promise<void>;
  onToast: (a: AvisoToast) => void;
}) {
  const [bloqueando, setBloqueando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sin respuesta de la persona, el hilo parte abierto para que la nota no pase inadvertida.
  const sinResponder = s.mensajes.at(-1)?.de_jefatura === true;
  const [verNotas, setVerNotas] = useState<boolean | null>(null);
  // Pendiente y ya en su grupo: solo entonces muestra plazo y botones, para no cambiar de alto antes de moverse.
  const pendiente = !s.hecha && !enListas;
  const notasAbiertas = verNotas ?? (sinResponder && pendiente);
  const plazo = plazoSubtarea(s, hoy);
  const bloqueada = s.bloqueo !== null && !s.hecha;
  const fila = useRef<HTMLLIElement>(null);
  const [alto, setAlto] = useState<number>();
  const cambiadaEn = useRef(0);

  async function cambiar(json: { hecha: boolean } | { bloqueo: null }, alTerminar?: () => void) {
    setOcupado(true);
    setError(null);
    try {
      await api(`/api/subtareas/${s.id}`, { method: "PATCH", json });
      await onRecargar();
      alTerminar?.();
    } catch (e) {
      setError(mensajeDe(e));
    }
    setOcupado(false);
  }
  const marcar = () =>
    onMarcar(async () => {
      setAlto(fila.current?.getBoundingClientRect().height);
      setConfirmando(false);
      await cambiar({ hecha: !s.hecha }, () => onToast({ texto: s.hecha ? `«${corto(s.nombre)}» volvió a pendientes` : `«${corto(s.nombre)}» quedó lista` }));
      cambiadaEn.current = Date.now();
    });
  const tocarCirculo = () => {
    if (Date.now() - cambiadaEn.current < PAUSA_TOQUE) return;
    if (bloqueada) setConfirmando(true);
    else marcar();
  };

  return (
    <li ref={fila} style={fija ? { minHeight: alto } : undefined} className={cx("rounded-2xl border p-3", s.hecha ? "border-transparent bg-suave" : bloqueada ? "border-persona-mango bg-superficie" : "border-linea bg-superficie")}>
      <div className="flex items-start gap-3">
        {enCurso ? (
          <button
            type="button"
            onClick={tocarCirculo}
            disabled={ocupado}
            aria-pressed={s.hecha}
            aria-label={s.hecha ? `Desmarcar «${s.nombre}»` : `Marcar «${s.nombre}» como lista`}
            className={cx(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 transition disabled:opacity-60",
              s.hecha ? "border-ok bg-ok text-white" : "border-marca bg-superficie text-marca/30 hover:bg-marca-suave hover:text-marca",
            )}
          >
            {ocupado ? <LoaderCircle size={20} className="animate-spin" aria-hidden="true" /> : <Check size={20} aria-hidden="true" />}
          </button>
        ) : (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-marca-suave text-xs font-bold text-marca-tinta" aria-hidden="true">{numero}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className={cx("m-0 break-words text-[15px] font-semibold leading-snug", s.hecha ? "text-tinta-2" : "text-tinta")}>{s.nombre}</p>
          <p className="m-0 mt-0.5 text-xs text-tinta-2">{fechas(s)}</p>
          {s.de_jefatura && <p className="m-0 mt-0.5 text-xs text-tinta-2">La agregó {s.creado_por_nombre}</p>}
          {pendiente && (bloqueada || enCurso || plazo.tono === "error") && (
            <p className="m-0 mt-1.5 flex flex-wrap gap-1.5">
              {(enCurso || plazo.tono === "error") && <Insignia tono={plazo.tono} icono={plazo.tono !== "neutro"}>{plazo.texto}</Insignia>}
              {bloqueada && <Insignia tono="alerta" icono>Bloqueada</Insignia>}
            </p>
          )}
        </div>
      </div>

      {s.informe && pendiente && (
        <p className="m-0 mt-2.5 text-xs leading-snug text-tinta-2">
          Es obligatorio para cerrar el objetivo. Haz una copia de la plantilla en Overleaf y escribe en tu copia qué hiciste.
        </p>
      )}

      {bloqueada && !bloqueando && (
        <div className="mt-2.5 rounded-2xl bg-persona-mango-fondo p-3 text-tinta">
          <p className="m-0 text-xs font-bold">No puedes avanzar:</p>
          <p className="m-0 whitespace-pre-line break-words text-sm">{s.bloqueo}</p>
          <p className="m-0 mt-1 text-xs">Tu jefatura ya lo ve en el Standup.</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" disabled={ocupado} onClick={() => cambiar({ bloqueo: null }, () => onToast({ texto: "Aviso de bloqueo quitado" }))} className={ACCION}>Ya puedo avanzar</button>
            <button type="button" disabled={ocupado} onClick={() => setBloqueando(true)} className={ACCION}>Cambiar motivo</button>
          </div>
        </div>
      )}
      {bloqueando && !s.hecha && (
        <div className="mt-2.5">
          <FormBloqueo
            s={s}
            onListo={async () => {
              await onRecargar();
              setBloqueando(false);
              onToast({ texto: "Tu jefatura ya ve el aviso" });
            }}
            onCancelar={() => setBloqueando(false)}
          />
        </div>
      )}
      {confirmando && (
        <div className="mt-2.5">
          <ConfirmarEnLinea etiqueta="Marcar como lista" ocupado={ocupado} onConfirmar={marcar} onCancelar={() => setConfirmando(false)}>
            <p className="m-0">Al marcarla lista se quita el aviso de bloqueo.</p>
          </ConfirmarEnLinea>
        </div>
      )}
      {error && <p role="alert" className="m-0 mt-2.5 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}

      {(pendiente || s.mensajes.length > 0 || !enCurso) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {s.informe && pendiente && plantilla && (
            <a href={plantilla} target="_blank" rel="noopener noreferrer" className={ACCION}>
              <ExternalLink size={15} aria-hidden="true" />Abrir plantilla
            </a>
          )}
          {!s.informe && (pendiente || !enCurso) && (
            <button type="button" onClick={onEditar} aria-label={`Editar «${s.nombre}»`} className={ACCION}>
              <Pencil size={15} aria-hidden="true" />Editar
            </button>
          )}
          {pendiente && !bloqueada && !bloqueando && (
            <button type="button" onClick={() => setBloqueando(true)} aria-label={`No puedo avanzar con «${s.nombre}»`} className={ACCION}>
              <TriangleAlert size={15} aria-hidden="true" />No puedo avanzar
            </button>
          )}
          {s.mensajes.length > 0 && (
            <button type="button" onClick={() => setVerNotas(!notasAbiertas)} aria-expanded={notasAbiertas} className={ACCION}>
              <MessageCircle size={15} aria-hidden="true" />{notasAbiertas ? "Ocultar notas" : `Ver notas (${s.mensajes.length})`}
            </button>
          )}
        </div>
      )}

      {notasAbiertas && s.mensajes.length > 0 && (
        <section aria-label={`Notas de «${s.nombre}»`} className="mt-2.5 rounded-2xl bg-suave p-3">
          <p className="m-0 mb-2 text-xs font-semibold text-marca-tinta">Notas con tu jefatura</p>
          <HiloNotas
            mensajes={s.mensajes}
            url={`/api/subtareas/${s.id}/mensajes`}
            soyJefatura={false}
            idCampo={`respuesta-${s.id}`}
            etiqueta="Tu respuesta"
            enviar="Responder"
            onEnviado={() => {
              setVerNotas(true);
              onRecargar();
            }}
          />
        </section>
      )}
    </li>
  );
}

/** Hoja para crear o editar una subtarea. Es un borrador: nada llega al servidor hasta pulsar el botón. */
function HojaSubtarea({ o, original, feriados, hoy, onRecargar, onCerrar, onToast, onBorrada, onHoja }: {
  o: ObjetivoPersona;
  /** Subtarea que se edita; null si es nueva. */
  original: SubtareaPersona | null;
  feriados: { fecha: string; nombre: string }[];
  hoy: string;
  onRecargar: () => Promise<void>;
  onCerrar: () => void;
  onToast: (a: AvisoToast) => void;
  onBorrada: (fila: SubtareaBorrada) => void;
  onHoja: (abierta: boolean) => void;
}) {
  useEffect(() => {
    onHoja(true);
    return () => onHoja(false);
  }, [onHoja]);
  const [inicial] = useState(() => ({ nombre: original?.nombre ?? "", inicio: original?.fecha_inicio ?? null, fin: original?.fecha_termino ?? null }));
  const [b, setB] = useState<{ nombre: string; inicio: string | null; fin: string | null }>(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const titulo = original ? "Editar subtarea" : "Nueva subtarea";
  const cambio = borradorCambio(b, inicial);
  const completo = borradorCompleto(b);
  const falta = b.nombre.trim() === "" ? "Falta el nombre." : !b.inicio ? "Falta el día de inicio." : !b.fin ? "Falta el día de término." : null;

  // Con cambios sin guardar se pregunta antes de salir.
  const salir = () => {
    if (ocupado) return;
    if (cambio) setSaliendo(true);
    else onCerrar();
  };

  async function ejecutar(accion: () => Promise<() => void>) {
    setOcupado(true);
    setError(null);
    try {
      const alTerminar = await accion();
      alTerminar();
    } catch (e) {
      setError(mensajeDe(e));
      setOcupado(false);
      return;
    }
    // El cambio ya está guardado: si falla la recarga, la hoja igual se cierra para que no se repita.
    await onRecargar().catch(() => onToast({ texto: "El cambio se guardó, pero la lista no se actualizó. Recarga la página.", tono: "error" }));
    onCerrar();
  }
  function guardar() {
    if (!completo || !cambio || ocupado) return;
    const json = { nombre: b.nombre.trim(), fecha_inicio: b.inicio, fecha_termino: b.fin };
    ejecutar(async () => {
      await (original ? api(`/api/subtareas/${original.id}`, { method: "PUT", json }) : api(`/api/objetivos/${o.id}/subtareas`, { method: "POST", json }));
      return () => onToast({ texto: original ? "Cambios guardados" : "Subtarea creada" });
    });
  }
  const eliminar = () =>
    ejecutar(async () => {
      const { subtarea } = await api<{ subtarea: SubtareaBorrada }>(`/api/subtareas/${original!.id}`, { method: "DELETE" });
      return () => onBorrada(subtarea);
    });

  return (
    <Dialogo titulo={titulo} onCerrar={salir}>
      <form
        onSubmit={(e) => { e.preventDefault(); guardar(); }}
        onClick={(e) => e.stopPropagation()}
        noValidate
        className="flex max-h-[92dvh] w-full max-w-md animate-subir flex-col rounded-t-[2rem] bg-superficie shadow-tarjeta sm:rounded-[2rem]"
      >
        <div className="flex items-center gap-3 px-5 pb-3 pt-5">
          <div className="min-w-0 flex-1">
            <h3 className="m-0 text-lg font-semibold text-tinta">{titulo}</h3>
            <p className="m-0 truncate text-xs text-tinta-2">{o.nombre}</p>
          </div>
          <button type="button" onClick={salir} aria-label="Cerrar" className="boton-icono"><X size={18} aria-hidden="true" /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
          <div>
            <label htmlFor="subtarea-nombre" className="mb-1.5 block text-sm font-semibold text-tinta">¿Qué vas a hacer?</label>
            <input
              id="subtarea-nombre"
              className="campo border-linea"
              value={b.nombre}
              maxLength={120}
              autoFocus={!original}
              placeholder="Ej.: medir el consumo en reposo"
              onChange={(e) => setB({ ...b, nombre: e.target.value })}
            />
          </div>
          <div>
            <p className="m-0 mb-1.5 text-sm font-semibold text-tinta">¿Cuándo?</p>
            <div className="-mx-2">
              <CalendarioRango desde={o.fecha_inicio} hasta={o.fecha_termino} feriados={feriados} hoy={hoy} inicio={b.inicio} fin={b.fin} onChange={(r) => setB({ ...b, ...r })} />
            </div>
          </div>
          {original && (
            <button type="button" disabled={ocupado} onClick={eliminar} className="min-h-11 w-full rounded-full text-sm font-semibold text-error-tinta hover:bg-error-fondo disabled:opacity-50">
              Eliminar subtarea
            </button>
          )}
        </div>

        <div className="space-y-2 border-t border-linea px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3">
          {error && <p role="alert" className="m-0 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
          {saliendo ? (
            <ConfirmarEnLinea etiqueta="Salir sin guardar" onConfirmar={onCerrar} onCancelar={() => setSaliendo(false)}>
              <p className="m-0">{original ? "Los cambios no se guardarán." : "La subtarea no se creará."}</p>
            </ConfirmarEnLinea>
          ) : (
            <>
              <button type="submit" className="boton-primario" disabled={!completo || !cambio || ocupado}>
                {ocupado && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
                {original ? "Guardar cambios" : "Crear subtarea"}
              </button>
              {(falta || !cambio) && <p className="m-0 text-center text-xs text-tinta-2">{falta ?? "Aún no cambias nada."}</p>}
            </>
          )}
        </div>
      </form>
    </Dialogo>
  );
}

/** Subtareas de un objetivo abierto: primero lo pendiente (lo que vence antes, arriba) y después lo listo. */
export default function Subtareas({ o, hoy, feriados, plantilla, onRecargar, onToast, onBorrada, onHoja }: {
  o: ObjetivoPersona;
  hoy: string;
  feriados: { fecha: string; nombre: string }[];
  /** Plantilla del «Informe Objetivo» en Overleaf; null si no está configurada. */
  plantilla: string | null;
  onRecargar: () => Promise<void>;
  onToast: (a: AvisoToast) => void;
  onBorrada: (fila: SubtareaBorrada) => void;
  /** Avisa si la hoja de crear o editar está abierta. */
  onHoja: (abierta: boolean) => void;
}) {
  const [hoja, setHoja] = useState<{ original: SubtareaPersona | null } | null>(null);
  const enCurso = o.fase === "curso";
  // En el plan se conserva el orden por fecha de inicio: es una secuencia, aún no hay nada que marcar.
  // Si la lista se reordenara al marcar, el toque siguiente caería en otra subtarea: cada fila marcada se queda en el
  // grupo donde estaba (id → ¿en «Listas»?) hasta que pasa un momento sin marcar nada.
  const [fijas, setFijas] = useState<Record<string, boolean>>({});
  const enVuelo = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const reordenadaEn = useRef(0);
  useEffect(() => () => clearTimeout(espera.current), []);
  async function marcarEnSuSitio(s: SubtareaPersona, cambio: () => Promise<void>) {
    if (Date.now() - reordenadaEn.current < PAUSA_TOQUE) return;
    clearTimeout(espera.current);
    enVuelo.current++;
    setFijas((f) => ({ [s.id]: s.hecha, ...f }));
    await cambio();
    if (--enVuelo.current > 0) return;
    espera.current = setTimeout(() => {
      reordenadaEn.current = Date.now();
      setFijas({});
    }, ESPERA_ORDEN);
  }
  const hechas = o.subtareas.filter((s) => s.hecha).length;
  // Con todo listo no queda qué marcar: se ordena de inmediato, para que «Cerrar objetivo» no se mueva después.
  const todas = hechas === o.subtareas.length;
  useEffect(() => {
    if (todas) reordenadaEn.current = Date.now();
  }, [todas]);
  const enListas = (s: SubtareaPersona) => todas || (fijas[s.id] ?? s.hecha);
  const pendientes = enCurso ? ordenarPendientes(o.subtareas.filter((s) => !enListas(s))) : o.subtareas;
  const listas = enCurso ? o.subtareas.filter(enListas) : [];
  const lista = (filas: SubtareaPersona[]) => (
    <ol className="m-0 list-none space-y-2.5 p-0">
      {filas.map((s, i) => (
        <Fila key={s.id} s={s} enListas={enListas(s)} fija={!todas && s.id in fijas} onMarcar={(cambio) => marcarEnSuSitio(s, cambio)} numero={i + 1} hoy={hoy} enCurso={enCurso} plantilla={plantilla} onEditar={() => setHoja({ original: s })} onRecargar={onRecargar} onToast={onToast} />
      ))}
    </ol>
  );
  const titulo = (texto: string, n: number) => <h4 className="m-0 mb-2 text-sm font-bold text-tinta">{texto} <span className="font-semibold text-tinta-2">({n})</span></h4>;

  return (
    <div className="space-y-4">
      {pendientes.length > 0 && (
        <div>
          {titulo(enCurso ? "Por hacer" : "Subtareas", enCurso ? o.subtareas.length - hechas : pendientes.length)}
          {lista(pendientes)}
        </div>
      )}
      <button
        type="button"
        onClick={() => setHoja({ original: null })}
        className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-emerald-300 text-[15px] font-semibold text-marca-tinta hover:bg-suave"
      >
        <Plus size={18} aria-hidden="true" />Agregar subtarea
      </button>
      {listas.length > 0 && (
        <div>
          {titulo("Listas", hechas)}
          {lista(listas)}
        </div>
      )}
      {hoja && <HojaSubtarea o={o} original={hoja.original} feriados={feriados} hoy={hoy} onRecargar={onRecargar} onCerrar={() => setHoja(null)} onToast={onToast} onBorrada={onBorrada} onHoja={onHoja} />}
    </div>
  );
}
