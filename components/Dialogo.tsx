"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCO = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Fondo + contenedor de un diálogo modal: `role="dialog" aria-modal="true"`, Escape y clic fuera lo cierran, Tab no sale
 * de él, lo de atrás queda `inert` (fuera del árbol de accesibilidad) y al cerrar el foco vuelve a quien lo abrió.
 */
export default function Dialogo({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  const raiz = useRef<HTMLDivElement>(null);
  // Se lee en el primer render: el autoFocus del campo ya habrá movido el foco cuando corran los efectos.
  const [abridor] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;

  useEffect(() => {
    const fuera = [...document.body.children].filter((el) => !el.hasAttribute("data-dialogo")) as HTMLElement[];
    const previos = fuera.map((el) => el.inert);
    fuera.forEach((el) => (el.inert = true));
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") return cerrar.current();
      if (e.key !== "Tab" || !raiz.current) return;
      const f = [...raiz.current.querySelectorAll<HTMLElement>(FOCO)];
      if (f.length === 0) return;
      const dentro = raiz.current.contains(document.activeElement);
      if (e.shiftKey && (!dentro || document.activeElement === f[0])) (e.preventDefault(), f[f.length - 1].focus());
      else if (!e.shiftKey && (!dentro || document.activeElement === f[f.length - 1])) (e.preventDefault(), f[0].focus());
    };
    window.addEventListener("keydown", h);
    return () => {
      window.removeEventListener("keydown", h);
      fuera.forEach((el, i) => (el.inert = previos[i]));
      if (abridor?.isConnected) abridor.focus();
    };
  }, [abridor]);

  return createPortal(
    <div
      ref={raiz}
      data-dialogo
      className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/30 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onCerrar}
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
    >
      {children}
    </div>,
    document.body,
  );
}
