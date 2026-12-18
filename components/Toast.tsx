"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useEffect } from "react";
import { cx } from "@/lib/cliente";

export type AvisoToast = {
  texto: string;
  /** «exito» se cierra solo a los ~5 s; «error» se queda hasta que se cierre o se actúe. */
  tono?: "exito" | "error";
  accion?: { etiqueta: string; alHacer: () => void };
};

/**
 * Aviso flotante (`position: fixed`): nunca empuja el contenido. Éxito: `role="status"` y se cierra solo. Error:
 * `role="alert"` y queda hasta cerrarlo. Va sobre la barra inferior del celular, sin taparla.
 */
export default function Toast({ aviso, onCerrar, enPausa = false }: {
  aviso: AvisoToast | null;
  onCerrar: () => void;
  /** Con una hoja encima no se puede tocar: los 5 s vuelven a empezar al quitar la pausa. */
  enPausa?: boolean;
}) {
  const exito = aviso?.tono !== "error";

  useEffect(() => {
    if (!aviso || !exito || enPausa) return;
    const t = setTimeout(onCerrar, 5000);
    return () => clearTimeout(t);
  }, [aviso, exito, enPausa, onCerrar]);

  if (!aviso) return null;
  const Icono = exito ? CircleCheck : CircleAlert;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4">
      <div
        role={exito ? "status" : "alert"}
        className={cx(
          "pointer-events-auto flex w-full max-w-lg animate-aparecer items-center gap-2 rounded-2xl py-1.5 pl-4 pr-1.5 text-sm font-medium shadow-lg",
          exito ? "bg-ok-fondo text-ok-tinta" : "bg-error-fondo text-error-tinta",
        )}
      >
        <Icono size={18} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 break-words py-1.5">{aviso.texto}</span>
        {aviso.accion && (
          <button
            type="button"
            onClick={() => {
              aviso.accion?.alHacer();
              onCerrar();
            }}
            className="min-h-11 shrink-0 rounded-full px-3 font-semibold underline"
          >
            {aviso.accion.etiqueta}
          </button>
        )}
        <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-white/60">
          <X size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
