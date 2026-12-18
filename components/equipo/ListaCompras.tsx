"use client";

import { LoaderCircle, Pencil, Receipt, Repeat, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import FormGasto, { NOMBRE_TIPO_COSTO, textoFinRecurrente } from "@/components/FormGasto";
import { ESTADO_PAGO, SelectPago } from "@/components/EstadoPago";
import NotaDolares from "@/components/NotaDolares";
import { CodigosProyecto } from "@/components/SelectorProyectos";
import { Insignia, type Tono } from "@/components/ui";
import type { GastoResumen, ProyectoActivo } from "@/lib/dominio";
import type { EstadoPago } from "@/lib/esquemas";
import { primeraMayuscula } from "@/lib/texto";
import { ErrorApi, api, clp } from "@/lib/cliente";

const ESTADO: Record<GastoResumen["estado"], Tono> = { pendiente: "alerta", aprobado: "ok", rechazado: "error" };

const NOMBRE_ESTADO: Record<GastoResumen["estado"], string> = { pendiente: "Pendiente", aprobado: "Aprobado", rechazado: "Rechazado" };

const fmtFecha = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Santiago" });
const fmtFechaAnio = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" });
/** "lun, 6 oct" este año; "29 dic 2025" otros años. */
const fecha = (iso: string) => {
  const d = new Date(iso);
  return d.getFullYear() === new Date().getFullYear() ? fmtFecha.format(d) : fmtFechaAnio.format(d);
};

/**
 * Compras (propias o de otras personas de la empresa) con su estado de validación y de pago. Cualquiera del equipo las
 * edita; si una aprobada cambia, vuelve a pendiente. Solo las propias se pueden eliminar. El estado de pago se cambia aquí mismo (por enviar → esperando
 * pago → comprada); el resto de los campos con «Editar», en cualquier estado de validación (también aprobadas o
 * rechazadas: precio final, envío, impuesto de aduana…). La validación se conserva. «Eliminar» la borra (pide
 * confirmar).
 */
export default function ListaCompras({
  gastos,
  proyectos,
  conFecha = false,
  filtroPago = "todos",
  onCambio,
  onAviso,
}: {
  gastos: GastoResumen[];
  proyectos: ProyectoActivo[];
  conFecha?: boolean;
  /** Filtro de pago activo en la lista: si una compra sale de él, se avisa a dónde fue. */
  filtroPago?: EstadoPago | "todos";
  onCambio: () => void | Promise<void>;
  onAviso: (texto: string) => void;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; texto: string } | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const botonBorrar = useRef<HTMLButtonElement>(null);

  const cambiarPago = (g: GastoResumen, estado_pago: EstadoPago) => enviar(g, "PATCH", { estado_pago });

  async function enviar(g: GastoResumen, method: "PATCH" | "DELETE", json?: { estado_pago: EstadoPago }) {
    setOcupado(g.id);
    setError(null);
    try {
      await api(`/api/gastos/${g.id}`, { method, json });
      setConfirmar(null);
      if (method === "DELETE") onAviso("Compra eliminada");
      else if (json && filtroPago !== "todos" && json.estado_pago !== filtroPago) onAviso(`Movida a ${ESTADO_PAGO[json.estado_pago].nombre}`);
      await onCambio();
    } catch (e) {
      setError({ id: g.id, texto: e instanceof ErrorApi ? e.message : "No se pudo guardar. Revisa tu conexión." });
    } finally {
      setOcupado(null);
    }
  }

  return (
    <ul className="space-y-2">
      {gastos.map((g) =>
        editando === g.id ? (
          <li key={g.id}>
            <FormGasto
              proyectos={proyectos}
              inicial={g}
              avisoReabrir={g.estado === "aprobado"}
              onCancelar={() => setEditando(null)}
              onGuardado={async () => {
                setEditando(null);
                onAviso(g.estado === "aprobado" ? "Volvió a pendiente: tu jefatura la validará de nuevo" : "Cambios guardados");
                await onCambio();
              }}
            />
          </li>
        ) : (
          <li key={g.id} className="flex flex-wrap items-start gap-3 rounded-2xl bg-suave p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-superficie text-marca">
              <Receipt size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p title={g.item} className="line-clamp-2 font-medium leading-snug text-tinta [overflow-wrap:anywhere]">{g.item}</p>
              {!conFecha && g.descripcion && <p className="line-clamp-2 text-sm text-tinta-3 [overflow-wrap:anywhere]">{g.descripcion}</p>}
              {conFecha && (
                <p className="text-xs text-tinta-3">
                  <span>{primeraMayuscula(fecha(g.creado_en))}</span>
                  {!g.propia && ` · ${g.persona}`}
                </p>
              )}
              {!conFecha && !g.propia && <p className="text-xs text-tinta-3">{g.persona}</p>}
              {g.tipo_costo !== "unico" && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-marca-tinta">
                  <Repeat size={12} /> {NOMBRE_TIPO_COSTO[g.tipo_costo]}
          {g.recurrente_hasta && ` · ${textoFinRecurrente(g.recurrente_hasta)}`}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <SelectPago id={`pago-${g.id}`} item={g.item} valor={g.estado_pago} disabled={ocupado !== null} onCambio={(e) => cambiarPago(g, e)} />
                {ocupado === g.id && <LoaderCircle size={14} className="animate-spin text-tinta-3" />}
                {g.proyecto_refs.length <= 1 && <CodigosProyecto codigos={g.proyectos} />}
              </div>
              {g.proyecto_refs.length > 1 && (
                <p className="mt-1.5 text-xs text-tinta-3" aria-label="Lo que le toca a cada proyecto">
                  {g.proyecto_refs.map((p, i) => (
                    <span key={p.id} className="mr-1 inline-block whitespace-nowrap">
                      <span className="font-mono text-marca-tinta">{p.codigo}</span> <span className="tabular-nums text-tinta-2">{clp(p.monto_clp)}</span>
                      {i < g.proyecto_refs.length - 1 ? " ·" : ""}
                    </span>
                  ))}
                </p>
              )}
              {error?.id === g.id && <p className="mt-1 text-xs text-error-tinta">{error.texto}</p>}
              <NotaDolares g={g} className="mt-1" />
              {g.editado_por_nombre && g.editado_por_nombre !== g.persona && <p className="mt-1 text-[11px] text-tinta-3">Editada por {g.editado_por_nombre}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="font-semibold tabular-nums text-tinta">{clp(g.monto_clp)}</span>
              {g.envio_clp > 0 && <span className="whitespace-nowrap text-xs tabular-nums text-tinta-3">incl. envío {clp(g.envio_clp)}</span>}
              {g.impuesto_clp > 0 && <span className="whitespace-nowrap text-xs tabular-nums text-tinta-3">incl. impuesto {clp(g.impuesto_clp)}</span>}
              <Insignia tono={ESTADO[g.estado]}>{NOMBRE_ESTADO[g.estado]}</Insignia>
              <div className="mt-0.5 flex items-center gap-2">
                {g.propia && (
                  <button
                    ref={confirmar === g.id ? botonBorrar : undefined}
                    type="button"
                    disabled={ocupado !== null}
                    onClick={() => setConfirmar((c) => (c === g.id ? null : g.id))}
                    aria-label={`Eliminar compra: ${g.item}`}
                    aria-expanded={confirmar === g.id}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-tinta-3 hover:bg-error-fondo hover:text-error-tinta disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditando(g.id)}
                  aria-label={`Editar compra: ${g.item}`}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-base font-semibold text-marca-tinta hover:bg-superficie sm:text-xs"
                >
                  <Pencil size={12} /> Editar
                </button>
              </div>
            </div>
            {confirmar === g.id && (
              <div className="w-full">
                <ConfirmarEnLinea
                  etiqueta="Eliminar"
                  ocupado={ocupado === g.id}
                  disparador={botonBorrar}
                  onConfirmar={() => enviar(g, "DELETE")}
                  onCancelar={() => setConfirmar(null)}
                >
                  <p className="m-0">¿Eliminar «{g.item}»? No se puede deshacer.</p>
                </ConfirmarEnLinea>
              </div>
            )}
          </li>
        ),
      )}
    </ul>
  );
}
