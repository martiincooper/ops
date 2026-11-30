"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import FormGasto from "@/components/FormGasto";
import type { EstadoDia } from "@/lib/dominio";
import { api, cx } from "@/lib/cliente";
import HistorialCompras from "./HistorialCompras";

/**
 * Pestaña «Compras» del integrante: un botón grande para agregar una compra y, debajo, las compras de toda la empresa
 * («Del equipo») o solo las propias («Mías»), para editarlas o mover su estado de pago. Al agregar, el formulario
 * ocupa la pestaña.
 */
export default function Compras({
  estado,
  onCambio,
  onAviso,
}: {
  estado: EstadoDia;
  onCambio: (e: EstadoDia) => void;
  onAviso: (texto: string) => void;
}) {
  const [agregando, setAgregando] = useState(false);
  const [vista, setVista] = useState<"todas" | "mias">("todas");
  // `version` recarga el historial después de agregar una compra.
  const [version, setVersion] = useState(0);
  const sinProyectos = estado.proyectos.length === 0;

  if (agregando)
    return (
      <FormGasto
        titulo="Agregar compra"
        proyectos={estado.proyectos}
        proyectosIniciales={
          estado.tareas.length
            ? [...new Set(estado.tareas.flatMap((t) => t.proyectos.map((p) => p.id)))].slice(0, 1)
            : estado.ultimo_proyecto_id
              ? [estado.ultimo_proyecto_id]
              : undefined
        }
        onCancelar={() => {
          setAgregando(false);
          window.scrollTo({ top: 0 });
        }}
        onGuardado={async () => {
          setAgregando(false);
          setVersion((v) => v + 1);
          window.scrollTo({ top: 0 });
          onAviso("Compra guardada. Queda pendiente de validación.");
          onCambio(await api<EstadoDia>("/api/jornada"));
        }}
      />
    );

  return (
    <div className="space-y-4">
      <section className="tarjeta p-5">
        <button type="button" onClick={() => setAgregando(true)} disabled={sinProyectos} className="boton-primario">
          <Plus size={20} /> Agregar compra
        </button>
        <p className="mt-2 text-center text-xs text-tinta-3">
          {sinProyectos
            ? "No hay proyectos activos. Pide a tu jefatura que cree uno."
            : "Si es para varios proyectos, indicas cuánto va a cada uno."}
        </p>
      </section>

      <section className="tarjeta p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="titulo-seccion whitespace-nowrap">Compras</h2>
          <div className="segmentos" role="group" aria-label="Qué compras ver">
            {(["todas", "mias"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={vista === v}
                onClick={() => setVista(v)}
                className={cx("segmento", vista === v && "segmento-activo bg-superficie text-indigo-tinta shadow-sm")}
              >
                {v === "todas" ? "Del equipo" : "Mías"}
              </button>
            ))}
          </div>
        </div>
        <HistorialCompras key={`${vista}-${version}`} proyectos={estado.proyectos} alcance={vista} />
      </section>
    </div>
  );
}
