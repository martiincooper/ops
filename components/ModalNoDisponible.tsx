"use client";

import { primeraMayuscula } from "@/lib/texto";
import { CalendarOff, Info, LoaderCircle, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Toast, { type AvisoToast } from "@/components/Toast";
import type { Ausencia, EstadoDia } from "@/lib/dominio";
import { ErrorApi, api } from "@/lib/cliente";
import { avisoDiaNoHabil, fechaCortaAnio, sumarDias } from "@/lib/tiempo";

const MAX_MOTIVO = 200;
const FOCO = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

interface Props {
  hoy: string;
  dias: Ausencia[];
  feriados: { fecha: string; nombre: string }[];
  onCambio: (e: EstadoDia) => void;
  onCerrar: () => void;
}

/** Días completos en que la persona no estará disponible (para la planificación de la jefatura). */
export default function ModalNoDisponible({ hoy, dias, feriados, onCambio, onCerrar }: Props) {
  const [fecha, setFecha] = useState(hoy);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [aviso, setAviso] = useState<AvisoToast | null>(null);
  const [montado, setMontado] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const cerrarAviso = useCallback(() => setAviso(null), []);
  const etiqueta = (f: string) => (f === hoy ? "hoy" : fechaCortaAnio(f, hoy));
  const avisoNoHabil = fecha ? avisoDiaNoHabil(fecha, feriados) : null;

  useEffect(() => setMontado(true), []);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // Lo de atrás queda fuera del árbol de accesibilidad y del foco mientras el diálogo está abierto.
    const fuera = [...document.body.children].filter((el) => !el.hasAttribute("data-nd-portal")) as HTMLElement[];
    const previos = fuera.map((el) => el.inert);
    fuera.forEach((el) => (el.inert = true));
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onCerrar();
      if (e.key !== "Tab" || !raiz.current) return;
      const f = [...raiz.current.querySelectorAll<HTMLElement>(FOCO)];
      if (f.length === 0) return;
      const dentro = raiz.current.contains(document.activeElement);
      if (e.shiftKey && (!dentro || document.activeElement === f[0])) (e.preventDefault(), f[f.length - 1].focus());
      else if (!e.shiftKey && (!dentro || document.activeElement === f[f.length - 1])) (e.preventDefault(), f[0].focus());
    };
    window.addEventListener("keydown", h);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", h);
      document.body.style.overflow = "";
      fuera.forEach((el, i) => (el.inert = previos[i]));
      opener?.focus();
    };
  }, [onCerrar]);

  useEffect(() => {
    if (montado) document.getElementById("nd-fecha")?.focus();
  }, [montado]);

  async function crear(f: string, m: string | null) {
    return api<EstadoDia>("/api/no-disponible", { method: "POST", json: { fecha: f, motivo: m } });
  }

  async function marcar(e: React.FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    setOk(null);
    // Mismos mensajes que el servidor (que sigue validando); sin la burbuja nativa del navegador.
    if (!fecha) return setError("Elige un día");
    if (fecha < hoy) return setError("La fecha no puede ser pasada");
    if (fecha > sumarDias(hoy, 365)) return setError("Máximo un año hacia adelante");
    setOcupado("nuevo");
    setError(null);
    try {
      onCambio(await crear(fecha, motivo.trim() || null));
      setMotivo("");
      setOk(`Marcado: ${fecha === hoy ? "hoy" : fechaCortaAnio(fecha, hoy)}`);
    } catch (err) {
      setError((err as ErrorApi).message);
    } finally {
      setOcupado(null);
    }
  }

  async function deshacer(f: string, m: string | null) {
    setError(null);
    try {
      onCambio(await crear(f, m));
    } catch (err) {
      setError((err as ErrorApi).message);
    }
  }

  async function quitar(a: Ausencia) {
    setOcupado(a.id);
    setError(null);
    setOk(null);
    try {
      onCambio(await api<EstadoDia>(`/api/no-disponible/${a.id}`, { method: "DELETE" }));
      setAviso({ texto: "Día eliminado", accion: { etiqueta: "Deshacer", alHacer: () => void deshacer(a.fecha, a.motivo) } });
    } catch (err) {
      setError((err as ErrorApi).message);
    } finally {
      setOcupado(null);
    }
  }

  if (!montado) return null;
  return createPortal(
    <div
      ref={raiz}
      data-nd-portal
      className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/30 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onCerrar()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-nd"
    >
      <form
        onSubmit={marcar}
        noValidate
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-md animate-subir space-y-4 overflow-y-auto rounded-t-[2rem] bg-superficie p-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] shadow-tarjeta sm:rounded-[2rem]"
      >
        <div className="mx-auto -mt-2 mb-1 h-1.5 w-12 rounded-full bg-linea sm:hidden" />
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pastel-azul text-pastel-azul-tinta">
            <CalendarOff size={22} />
          </span>
          <h3 id="titulo-nd" className="flex-1 text-lg font-semibold text-tinta">
            Días no disponibles
          </h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="boton-icono h-10 w-10">
            <X size={18} />
          </button>
        </div>
        <p className="text-sm text-tinta-3">Avisa qué días no vas a trabajar para que tu jefatura pueda planificar.</p>

        <div>
          <label htmlFor="nd-fecha" className="etiqueta">Día</label>
          <input
            id="nd-fecha"
            type="date"
            value={fecha}
            min={hoy}
            max={sumarDias(hoy, 365)}
            onChange={(e) => {
              setFecha(e.target.value);
              setError(null);
            }}
            className="campo"
          />
          {avisoNoHabil && (
            <p className="mt-1.5 flex items-start gap-1.5 text-xs text-tinta-2">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden /> {avisoNoHabil}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="nd-motivo" className="etiqueta">Motivo (opcional)</label>
          <input
            id="nd-motivo"
            type="text"
            maxLength={MAX_MOTIVO}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setError(null);
            }}
            placeholder="Ej: Viaje, trámite, otro proyecto"
            className="campo"
          />
          <p className="mt-1 text-right text-xs text-tinta-3" aria-live="off">
            {motivo.length}/{MAX_MOTIVO}
          </p>
        </div>

        {error && <p className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
        {ok && <p className="rounded-2xl bg-ok-fondo px-4 py-2.5 text-sm text-ok-tinta">{ok}</p>}

        <button type="submit" disabled={ocupado !== null} className="boton-primario">
          {ocupado === "nuevo" && <LoaderCircle size={18} className="animate-spin" />}
          Marcar no disponible
        </button>

        {dias.length > 0 && (
          <div className="pt-2">
            <p className="mb-2 text-sm font-semibold text-tinta">Próximos días no disponibles</p>
            <ul className="space-y-2">
              {dias.map((a) => (
                <li key={a.id} className="flex items-center justify-between rounded-2xl bg-suave px-4 py-2.5 text-sm">
                  <div>
                    <span className="font-semibold text-tinta">{a.fecha === hoy ? "Hoy" : primeraMayuscula(fechaCortaAnio(a.fecha, hoy))}</span>
                    {a.motivo && <p className="text-xs text-tinta-3">{a.motivo}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => quitar(a)}
                    disabled={ocupado !== null}
                    aria-label={`Quitar ${etiqueta(a.fecha)}`}
                    className="-my-1 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-tinta-3 hover:bg-error-fondo hover:text-error-tinta disabled:opacity-40"
                  >
                    {ocupado === a.id ? <LoaderCircle size={16} className="animate-spin" /> : <Trash2 size={16} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
      <Toast aviso={aviso} onCerrar={cerrarAviso} />
    </div>,
    document.body,
  );
}
