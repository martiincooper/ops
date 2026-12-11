"use client";

import { CalendarCheck, CalendarDays, Flag, Wallet } from "lucide-react";
import { Avatar } from "@/components/ui";
import type { ProyectoLegado } from "@/lib/legado";
import { clp, dia } from "@/lib/cliente";

const ETAPA: Record<ProyectoLegado["hitos"][number]["etapa"], string> = {
  concepto: "Concepto",
  prototipado: "Prototipado",
  pruebas: "Pruebas",
};

/** Cifras de un proyecto entregado: fechas, costo total frente a la estimación BOM, aporte de cada persona e hitos. */
export default function ResumenLegado({ p }: { p: ProyectoLegado }) {
  const pct = p.estimado_clp > 0 ? Math.round((p.costo_clp / p.estimado_clp) * 100) : null;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-2xl bg-superficie p-3">
          <dt className="flex items-center gap-1.5 text-xs text-tinta-3"><CalendarDays size={13} aria-hidden /> Inicio</dt>
          <dd className="mt-0.5 font-semibold text-tinta">{dia(p.fecha_inicio)}</dd>
        </div>
        <div className="rounded-2xl bg-superficie p-3">
          <dt className="flex items-center gap-1.5 text-xs text-tinta-3"><CalendarCheck size={13} aria-hidden /> Entregado</dt>
          <dd className="mt-0.5 font-semibold text-tinta">{p.fecha_entregado ? dia(p.fecha_entregado) : "Sin fecha"}</dd>
          <dd className="text-[11px] text-tinta-3">estimada {dia(p.fecha_entrega_estimada)}</dd>
        </div>
        <div className="col-span-2 rounded-2xl bg-superficie p-3 sm:col-span-1">
          <dt className="flex items-center gap-1.5 text-xs text-tinta-3"><Wallet size={13} aria-hidden /> Costo total</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{clp(p.costo_clp)}</dd>
          <dd className="text-[11px] text-tinta-3">
            {pct === null ? "sin estimación BOM" : `${pct}% de ${clp(p.estimado_clp)} BOM`}
            {p.por_validar_clp > 0 && ` · ${clp(p.por_validar_clp)} por validar`}
          </dd>
        </div>
      </dl>

      <section>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-tinta-3">Quién aportó ({p.compras} {p.compras === 1 ? "compra" : "compras"})</h4>
        {p.aportes.length === 0 ? (
          <p className="text-sm text-tinta-3">Sin compras registradas.</p>
        ) : (
          <ul className="space-y-1.5">
            {p.aportes.map((a) => (
              <li key={a.persona} className="flex items-center gap-2.5 rounded-2xl bg-superficie px-3 py-2">
                <Avatar nombre={a.persona} tamano={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-tinta">{a.persona}</span>
                  <span className="block text-xs text-tinta-3">
                    {a.compras} {a.compras === 1 ? "compra" : "compras"}
                    {a.por_validar_clp > 0 && ` · ${clp(a.por_validar_clp)} por validar`}
                  </span>
                </span>
                <span className="font-semibold tabular-nums text-tinta">{clp(a.total_clp)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.hitos.length > 0 && (
        <section>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-tinta-3">Hitos logrados ({p.hitos.length})</h4>
          <ul className="space-y-1.5">
            {p.hitos.map((h) => (
              <li key={h.id} className="flex items-start gap-2.5 rounded-2xl bg-superficie px-3 py-2">
                <Flag size={14} className="mt-0.5 shrink-0 text-marca-tinta" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-tinta">{h.titulo}</span>
                  {h.detalle && <span className="block text-xs text-tinta-2">{h.detalle}</span>}
                  <span className="block text-xs text-tinta-3">
                    {ETAPA[h.etapa]} · {dia(h.fecha)} · {h.creado_por_nombre}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
