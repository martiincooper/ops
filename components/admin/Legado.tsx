"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import ResumenLegado from "@/components/ResumenLegado";
import type { ProyectoLegado } from "@/lib/legado";
import { clp, cx, dia } from "@/lib/cliente";
import Compras from "./Compras";
import { Cargando, Vacio, conEmpresa, useDatos, type EmpresaPublica } from "./comun";

/**
 * Legado: proyectos entregados de la empresa, del más reciente al más antiguo. Cada uno muestra fechas, costo total
 * frente a la estimación BOM, lo que aportó cada persona y sus hitos; abierto, sus compras con las mismas acciones que
 * «Compras» (validar, editar, agregar, eliminar). Los datos del proyecto (nombre, fechas, BOM, etapas, hitos) se editan
 * en «Proyectos».
 */
export default function Legado({ empresa, irAProyectos }: { empresa: EmpresaPublica; irAProyectos: () => void }) {
  const { datos, error, cargando, recargar } = useDatos<{ proyectos: ProyectoLegado[] }>(conEmpresa("/api/admin/legado", empresa.clave));
  const [abierto, setAbierto] = useState<string | null>(null);
  const proyectos = datos?.proyectos ?? [];

  return (
    <div>
      <Cargando cargando={cargando && !datos} error={error} />
      {datos && proyectos.length === 0 && (
        <Vacio>Aún no hay proyectos entregados. Un proyecto pasa al legado al marcarlo «entregado» en Proyectos.</Vacio>
      )}
      <ul className="space-y-3">
        {proyectos.map((p) => {
          const esAbierto = abierto === p.id;
          const pct = p.estimado_clp > 0 ? Math.round((p.costo_clp / p.estimado_clp) * 100) : null;
          return (
            <li key={p.id} className="tarjeta overflow-hidden">
              <button
                type="button"
                aria-expanded={esAbierto}
                onClick={() => setAbierto(esAbierto ? null : p.id)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>{" "}
                  <span className="font-medium text-tinta">{p.nombre}</span>
                  <span className="block text-xs text-tinta-3">
                    {dia(p.fecha_inicio)} → {p.fecha_entregado ? dia(p.fecha_entregado) : "?"} · {p.aportes.length}{" "}
                    {p.aportes.length === 1 ? "persona" : "personas"}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold tabular-nums text-tinta">{clp(p.costo_clp)}</span>
                  <span className="block text-xs text-tinta-3">
                    {p.compras} {p.compras === 1 ? "compra" : "compras"}
                    {pct !== null && ` · ${pct}% BOM`}
                  </span>
                </span>
                <ChevronDown size={18} aria-hidden className={cx("shrink-0 text-tinta-3 transition", esAbierto && "rotate-180")} />
              </button>
              {esAbierto && (
                <div className="space-y-5 border-t border-linea bg-suave/60 px-5 py-5">
                  <div className="max-w-3xl">
                    <ResumenLegado p={p} />
                    <p className="mt-3 text-xs text-tinta-3">
                      Nombre, fechas, costo BOM, etapas e hitos se editan en{" "}
                      <button type="button" onClick={irAProyectos} className="font-semibold text-marca-tinta underline">
                        Proyectos
                      </button>
                      .
                    </p>
                  </div>
                  <section>
                    <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-tinta-3">Compras del proyecto</h4>
                    <Compras
                      empresa={empresa.clave}
                      alcance="todos"
                      proyecto={{ id: p.id, codigo: p.codigo, nombre: p.nombre }}
                      onCambio={recargar}
                    />
                  </section>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
