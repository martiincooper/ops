"use client";

import { Archive, ChevronDown, LoaderCircle, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import FormGasto from "@/components/FormGasto";
import ResumenLegado from "@/components/ResumenLegado";
import type { ProyectoActivo } from "@/lib/dominio";
import type { ProyectoLegado } from "@/lib/legado";
import { ErrorApi, api, clp, cx, dia } from "@/lib/cliente";
import HistorialCompras from "./HistorialCompras";

interface Datos {
  proyectos: ProyectoLegado[];
  activos: ProyectoActivo[];
}

/**
 * Pestaña «Legado» del integrante: los proyectos entregados. Cada uno muestra sus fechas, su costo total, lo que aportó
 * cada persona del equipo y sus hitos; debajo, todas sus compras (de cualquiera del equipo) para editarlas, y un botón
 * para agregar una compra que llegó después de la entrega. Como en «Compras», lo que agrega o cambia el equipo queda
 * pendiente de validación de la jefatura.
 */
export default function Legado({ onAviso }: { onAviso: (texto: string) => void }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [agregando, setAgregando] = useState<string | null>(null);
  // `version` recarga las compras del proyecto abierto después de agregar una.
  const [version, setVersion] = useState(0);

  const cargar = useCallback(async () => {
    try {
      setDatos(await api<Datos>("/api/legado"));
      setError(null);
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : "No se pudo cargar el legado. Revisa tu conexión.");
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const proyectoDe = (p: ProyectoLegado): ProyectoActivo => ({ id: p.id, codigo: p.codigo, nombre: p.nombre });
  // Una compra de un proyecto entregado puede repartirse también entre los activos.
  const opciones = (p: ProyectoLegado) => [proyectoDe(p), ...(datos?.activos ?? [])];

  const enFormulario = datos?.proyectos.find((p) => p.id === agregando);
  if (enFormulario)
    return (
      <FormGasto
        titulo={`Agregar compra a ${enFormulario.codigo}`}
        proyectos={opciones(enFormulario)}
        proyectosIniciales={[enFormulario.id]}
        onCancelar={() => {
          setAgregando(null);
          window.scrollTo({ top: 0 });
        }}
        onGuardado={async () => {
          setAgregando(null);
          setVersion((v) => v + 1);
          window.scrollTo({ top: 0 });
          onAviso("Compra guardada. Queda pendiente de validación.");
          await cargar();
        }}
      />
    );

  return (
    <div className="space-y-4">
      <section className="tarjeta p-5">
        <h2 className="titulo-seccion flex items-center gap-2">
          <Archive size={18} aria-hidden /> Legado
        </h2>
        <p className="mt-1 text-sm text-tinta-3">
          Proyectos entregados: lo que hiciste tú y lo que hizo el equipo. Puedes agregar o corregir sus compras; los cambios
          quedan pendientes de validación.
        </p>
      </section>

      {error && <p className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
      {datos === null ? (
        !error && <LoaderCircle size={18} className="mx-auto my-6 animate-spin text-tinta-3" />
      ) : datos.proyectos.length === 0 ? (
        <p className="tarjeta px-5 py-8 text-center text-sm text-tinta-3">Aún no hay proyectos entregados.</p>
      ) : (
        <ul className="space-y-3">
          {datos.proyectos.map((p) => {
            const esAbierto = abierto === p.id;
            return (
              <li key={p.id} className="tarjeta overflow-hidden">
                <button
                  type="button"
                  aria-expanded={esAbierto}
                  onClick={() => setAbierto(esAbierto ? null : p.id)}
                  className="flex w-full items-center gap-3 px-5 py-4 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs font-semibold text-marca-tinta">{p.codigo}</span>
                    <span className="block truncate font-medium text-tinta">{p.nombre}</span>
                    <span className="block text-xs text-tinta-3">
                      {dia(p.fecha_inicio)} → {p.fecha_entregado ? dia(p.fecha_entregado) : "?"}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums text-tinta">{clp(p.costo_clp)}</span>
                    <span className="block text-xs text-tinta-3">
                      {p.compras} {p.compras === 1 ? "compra" : "compras"}
                    </span>
                  </span>
                  <ChevronDown size={18} aria-hidden className={cx("shrink-0 text-tinta-3 transition", esAbierto && "rotate-180")} />
                </button>
                {esAbierto && (
                  <div className="space-y-4 border-t border-linea bg-suave/60 px-4 py-4">
                    <ResumenLegado p={p} />
                    <button type="button" onClick={() => setAgregando(p.id)} className="boton w-full justify-center">
                      <Plus size={16} /> Agregar compra a {p.codigo}
                    </button>
                    <section>
                      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-tinta-3">Compras del proyecto</h4>
                      <HistorialCompras key={`${p.id}-${version}`} alcance="todas" proyectoId={p.id} proyectos={opciones(p)} onCambio={cargar} />
                    </section>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
