"use client";

import { Archive, ListChecks, Receipt } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Toast, { type AvisoToast } from "@/components/Toast";
import ModalNoDisponible from "@/components/ModalNoDisponible";
import type { EstadoDia } from "@/lib/dominio";
import { api, cx } from "@/lib/cliente";
import Cabecera from "./Cabecera";
import Compras from "./Compras";
import Legado from "./Legado";
import Tablero from "./Tablero";

const PESTANAS = [
  { clave: "objetivos", nombre: "Objetivos", Icono: ListChecks },
  { clave: "compras", nombre: "Compras", Icono: Receipt },
  { clave: "legado", nombre: "Legado", Icono: Archive },
] as const;
type Pestana = (typeof PESTANAS)[number]["clave"];

/**
 * Inicio del integrante: «Mis objetivos» es todo el tablero. Abajo, tres pestañas: «Objetivos», «Compras» (agregar una
 * compra y ver las propias) y «Legado» (proyectos entregados, con lo que hizo cada persona y sus compras editables).
 */
export default function Jornada({ inicial, nombre }: { inicial: EstadoDia; nombre: string }) {
  const [estado, setEstado] = useState(inicial);
  const [pestana, setPestana] = useState<Pestana>("objetivos");
  const [modal, setModal] = useState(false);
  const [aviso, setAviso] = useState<AvisoToast | null>(null);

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

  const cerrarAviso = useCallback(() => setAviso(null), []);
  const cerrarModal = useCallback(() => setModal(false), []);

  return (
    <div className="mx-auto min-h-dvh max-w-lg px-4 pb-28 pt-[max(env(safe-area-inset-top),1rem)]">
      <Cabecera estado={estado} nombre={nombre} onNoDisponible={() => setModal(true)} />

      {pestana === "objetivos" && <Tablero />}

      {pestana === "compras" && <Compras estado={estado} onCambio={setEstado} onAviso={(texto) => setAviso({ texto })} />}

      {pestana === "legado" && <Legado onAviso={(texto) => setAviso({ texto })} />}

      <Toast aviso={aviso} onCerrar={cerrarAviso} />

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
                  pestana === clave ? "text-marca-tinta" : "text-tinta-3 hover:text-tinta",
                )}
              >
                <span className={cx("flex h-8 w-14 items-center justify-center rounded-full transition", pestana === clave && "bg-marca-suave")}>
                  <Icono size={20} aria-hidden />
                </span>
                {nombre}
              </button>
            ))}
          </div>
        </nav>

      {modal && <ModalNoDisponible hoy={estado.hoy} dias={estado.no_disponible} feriados={estado.feriados} onCambio={setEstado} onCerrar={cerrarModal} />}
    </div>
  );
}
