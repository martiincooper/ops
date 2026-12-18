"use client";

import { useEffect, useRef } from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";

/**
 * Confirmación en línea para acciones que destruyen o no se pueden deshacer: dice la consecuencia y ofrece
 * la acción y «Cancelar». Escape y sacar el foco del panel cancelan; el foco entra en «Cancelar» al abrir
 * y vuelve al disparador al cancelar con Escape o «Cancelar».
 */
export function ConfirmarEnLinea({
  children,
  etiqueta,
  ocupado = false,
  onConfirmar,
  onCancelar,
  disparador,
}: {
  children: React.ReactNode;
  /** Texto del botón destructivo. */
  etiqueta: string;
  ocupado?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
  /** Elemento al que vuelve el foco; si falta, el que tenía el foco al abrir. */
  disparador?: React.RefObject<HTMLElement | null>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const previo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Se desplaza solo si hace falta: `scroll-mb` deja libre el alto de la barra inferior del celular y del aviso flotante.
    cancelar.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);

  function cerrarConFoco() {
    onCancelar();
    (disparador?.current ?? previo.current)?.focus();
  }

  return (
    <div
      ref={panel}
      role="group"
      tabIndex={-1}
      aria-label="Confirmación"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          cerrarConFoco();
        }
      }}
      onBlur={(e) => {
        const destino = e.relatedTarget as Node | null;
        if (destino && panel.current?.contains(destino)) return;
        // Ir al disparador no cancela aquí: su clic alterna el panel.
        if (destino && destino === disparador?.current) return;
        // Sin destino (clic en una zona sin foco): cancela salvo que la ventana misma haya perdido el foco.
        if (destino || document.hasFocus()) onCancelar();
      }}
      className="flex scroll-mb-44 scroll-mt-4 flex-wrap items-center gap-3 rounded-2xl bg-error-fondo/70 p-4 text-sm outline-none"
    >
      <TriangleAlert size={18} className="shrink-0 text-error-tinta" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-56 space-y-1 text-tinta">{children}</div>
      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        <button
          type="button"
          disabled={ocupado}
          onClick={onConfirmar}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-error px-4 text-sm font-semibold text-white disabled:opacity-50"
        >
          {ocupado && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />} {etiqueta}
        </button>
        <button ref={cancelar} type="button" onClick={cerrarConFoco} className="boton-suave min-h-11 flex-1">
          Cancelar
        </button>
      </div>
    </div>
  );
}
