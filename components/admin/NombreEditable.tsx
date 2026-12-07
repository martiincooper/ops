"use client";

import { LoaderCircle, Pencil } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

/** Nombre de una cuenta con «Editar nombre» en línea. `onGuardar` devuelve true si se guardó. */
export function NombreEditable({
  nombre,
  ocupado,
  deshabilitado,
  onGuardar,
  children,
}: {
  nombre: string;
  ocupado: boolean;
  deshabilitado: boolean;
  onGuardar: (nuevo: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [valor, setValor] = useState<string | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const cerrar = () => {
    setValor(null);
    requestAnimationFrame(() => boton.current?.focus());
  };

  if (valor === null) {
    return (
      <span className="block">
        <span className="block font-semibold text-tinta">
          {nombre}
          {children}
        </span>
        <button
          ref={boton}
          type="button"
          disabled={deshabilitado}
          aria-label={`Editar nombre de ${nombre}`}
          onClick={() => setValor(nombre)}
          className="boton-texto -ml-2.5 min-h-11 px-2.5 py-1 text-xs"
        >
          <Pencil size={13} /> Editar nombre
        </button>
      </span>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onGuardar(valor)) cerrar();
      }}
      onKeyDown={(e) => e.key === "Escape" && cerrar()}
    >
      <label className="etiqueta" htmlFor={`nombre-${nombre}`}>Nombre de {nombre}</label>
      <input
        id={`nombre-${nombre}`}
        autoFocus
        required
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        className="campo min-h-11 text-base sm:text-sm"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={ocupado} className="min-h-11 rounded-full bg-marca px-4 text-xs font-semibold text-white">
          {ocupado && <LoaderCircle size={13} className="mr-1 inline animate-spin" />}Guardar
        </button>
        <button type="button" onClick={cerrar} className="boton-texto min-h-11 px-3 text-xs">Cancelar</button>
      </div>
    </form>
  );
}
