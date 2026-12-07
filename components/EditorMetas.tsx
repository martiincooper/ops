"use client";

import { LoaderCircle, Target } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MENSAJE_TOLERANCIA, type Metas } from "@/lib/metas";
import { ErrorApi, api } from "@/lib/cliente";

/**
 * Meta editable de gerencia (solo administradores, por empresa): la tolerancia de costo. El plazo se mide contra la
 * fecha estimada de cada proyecto y el costo contra su estimación BOM, ambos registrados al crear el proyecto.
 */
export default function EditorMetas({ empresa, metas, defecto }: { empresa: string; metas: Metas; defecto: Metas }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [valores, setValores] = useState({ tolerancia_costo_pct: String(metas.tolerancia_costo_pct) });
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  async function guardar() {
    const texto = valores.tolerancia_costo_pct.trim();
    const n = Number(texto);
    if (texto === "" || !Number.isInteger(n) || n < 0 || n > 100) {
      setAviso({ ok: false, texto: MENSAJE_TOLERANCIA });
      return;
    }
    setOcupado(true);
    setAviso(null);
    try {
      await api(`/api/admin/metas?empresa=${encodeURIComponent(empresa)}`, { method: "PUT", json: { tolerancia_costo_pct: n } });
      setAviso({ ok: true, texto: "Tolerancia guardada." });
      router.refresh();
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof ErrorApi ? e.message : "No se pudo guardar." });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="rounded-2xl bg-suave px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Target size={20} aria-hidden className="shrink-0 text-marca-tinta" />
        <p className="min-w-0 flex-1 text-sm text-tinta-3">
          <span className="font-semibold text-tinta">Tolerancia de costo</span> · +{metas.tolerancia_costo_pct}% sobre el BOM · solo jefatura
        </p>
        <button type="button" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto} className="boton-suave min-h-11">
          {abierto ? "Cerrar" : "Editar tolerancia"}
        </button>
      </div>
      {abierto && (
        <div className="mt-3">
          <label htmlFor="meta-tolerancia_costo_pct" className="etiqueta">
            Tolerancia de costo sobre la estimación BOM
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="meta-tolerancia_costo_pct"
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              max={100}
              value={valores.tolerancia_costo_pct}
              onChange={(e) => setValores({ tolerancia_costo_pct: e.target.value })}
              className="campo w-28 bg-superficie text-base sm:text-sm"
            />
            <span className="text-sm text-tinta-3">% · por defecto {defecto.tolerancia_costo_pct}</span>
            <button type="button" onClick={guardar} disabled={ocupado} className="boton min-h-11 px-6 py-2.5">
              {ocupado && <LoaderCircle size={16} className="animate-spin" />} Guardar
            </button>
          </div>
          <div aria-live="polite" className="mt-3 empty:hidden">
            {aviso && <p className={`rounded-2xl px-4 py-2 text-sm ${aviso.ok ? "bg-ok-fondo text-ok-tinta" : "bg-error-fondo text-error-tinta"}`}>{aviso.texto}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
