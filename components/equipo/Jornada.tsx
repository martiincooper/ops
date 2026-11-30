"use client";

import { CircleCheck, ListChecks, Receipt, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import ModalNoDisponible from "@/components/ModalNoDisponible";
import type { EstadoDia } from "@/lib/dominio";
import { api, cx } from "@/lib/cliente";
import Cabecera from "./Cabecera";
import Compras from "./Compras";
import FormTermino from "./FormTermino";
import Tablero from "./Tablero";

const PESTANAS = [
  { clave: "jornada", nombre: "Jornada", Icono: ListChecks },
  { clave: "compras", nombre: "Compras", Icono: Receipt },
] as const;
type Pestana = (typeof PESTANAS)[number]["clave"];

/**
 * Inicio del integrante. Sin horario: siempre ve su tablero. Comenzar y terminar la jornada son eventos (botones,
 * una por día); los objetivos se agregan y editan en el tablero, también después de terminar, hasta comenzar la
 * próxima jornada. Nada se abre solo por la hora. Abajo, dos pestañas: «Jornada» (el tablero) y «Compras» (agregar
 * una compra y ver las propias).
 */
export default function Jornada({ inicial, nombre }: { inicial: EstadoDia; nombre: string }) {
  const [estado, setEstado] = useState(inicial);
  const [terminando, setTerminando] = useState(false);
  const [pestana, setPestana] = useState<Pestana>("jornada");
  const [modal, setModal] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    try {
      setEstado(await api<EstadoDia>("/api/jornada"));
    } catch {
      /* sin conexión: se reintenta al volver a la pestaña */
    }
  }, []);

  // Al volver a la app (otro día, u otra pestaña) se actualiza el estado.
  useEffect(() => {
    const alVolver = () => document.visibilityState === "visible" && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [recargar]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  const vista = terminando && estado.fase === "en_curso" ? "terminar" : pestana === "compras" ? "compras" : "tablero";

  const cerrarModal = useCallback(() => setModal(false), []);
  const volver = () => {
    setTerminando(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="mx-auto min-h-dvh max-w-lg px-4 pb-28 pt-[max(env(safe-area-inset-top),1rem)]">
      {vista !== "terminar" && <Cabecera estado={estado} nombre={nombre} onNoDisponible={() => setModal(true)} />}

      {aviso && (
        <div role="status" className="mb-4 flex animate-aparecer items-center gap-2 rounded-2xl bg-ok-fondo px-4 py-3 text-sm font-medium text-ok-tinta">
          <CircleCheck size={18} className="shrink-0" />
          <span className="flex-1">{aviso}</span>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className="rounded-full p-1 hover:bg-white/60">
            <X size={14} />
          </button>
        </div>
      )}

      {vista === "terminar" && (
        <FormTermino
          estado={estado}
          onCancelar={volver}
          onListo={(e) => {
            setEstado(e);
            volver();
            const comp = e.tareas.filter((t) => t.estado === "completado").length;
            const total = e.tareas.filter((t) => t.estado !== "postergado_ooo").length;
            setAviso(`Jornada terminada: ${comp} de ${total} objetivos logrados.`);
          }}
        />
      )}

      {vista === "tablero" && (
        <Tablero
          estado={estado}
          onCambio={setEstado}
          onTerminar={() => {
            setAviso(null);
            setTerminando(true);
            window.scrollTo({ top: 0 });
          }}
          onAviso={setAviso}
          onNoDisponible={() => setModal(true)}
        />
      )}

      {vista === "compras" && <Compras estado={estado} onCambio={setEstado} onAviso={setAviso} />}

      {vista !== "terminar" && (
        <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-20 border-t border-linea bg-superficie/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-lg">
            {PESTANAS.map(({ clave, nombre, Icono }) => (
              <button
                key={clave}
                type="button"
                aria-current={pestana === clave ? "page" : undefined}
                onClick={() => {
                  setPestana(clave);
                  window.scrollTo({ top: 0 });
                }}
                className={cx(
                  "flex flex-1 flex-col items-center gap-0.5 py-2.5 text-xs font-semibold transition",
                  pestana === clave ? "text-indigo-tinta" : "text-tinta-3 hover:text-tinta",
                )}
              >
                <span className={cx("flex h-8 w-14 items-center justify-center rounded-full transition", pestana === clave && "bg-indigo-suave")}>
                  <Icono size={20} aria-hidden />
                </span>
                {nombre}
              </button>
            ))}
          </div>
        </nav>
      )}

      {modal && <ModalNoDisponible hoy={estado.hoy} dias={estado.no_disponible} onCambio={setEstado} onCerrar={cerrarModal} />}
    </div>
  );
}
