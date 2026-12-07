"use client";

import { LoaderCircle, Plus, Target, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ErrorApi, api, cx } from "@/lib/cliente";
import { Cargando, Vacio, conEmpresa, useDatos, type Alcance } from "./comun";

type Color = "cielo" | "mango" | "rosa" | "menta" | "violeta" | "lima";

interface Persona {
  id: string;
  nombre: string;
  color: Color;
}

interface Objetivo {
  id: string;
  nombre: string;
  fecha_inicio: string;
  fecha_termino: string;
  personas: string[];
  atraso_dias: number;
  subtareas: unknown[];
}

interface Datos {
  hoy: string;
  equipo: Persona[];
  objetivos: Objetivo[];
}

// Clases completas (Tailwind solo genera las que ve escritas)
const PUNTO: Record<Color, string> = {
  cielo: "bg-persona-cielo",
  mango: "bg-persona-mango",
  rosa: "bg-persona-rosa",
  menta: "bg-persona-menta",
  violeta: "bg-persona-violeta",
  lima: "bg-persona-lima",
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const corta = (f: string) => {
  const [, m, d] = f.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
};
const rango = (o: { fecha_inicio: string; fecha_termino: string }) => `${corta(o.fecha_inicio)} – ${corta(o.fecha_termino)}`;

function Punto({ color }: { color: Color }) {
  return <span aria-hidden="true" className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", PUNTO[color])} />;
}

export default function StandupGantt({ empresa }: { empresa: string; alcance: Alcance }) {
  const { datos, error, cargando, recargar } = useDatos<Datos>(conEmpresa("/api/admin/objetivos", empresa));
  // undefined = cerrado, null = nuevo, Objetivo = edición
  const [editando, setEditando] = useState<Objetivo | null | undefined>(undefined);

  const porId = new Map((datos?.equipo ?? []).map((p) => [p.id, p]));

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button type="button" onClick={() => setEditando(null)} className="boton-primario !w-auto !py-3 min-h-11">
          <Plus size={18} /> Nuevo objetivo
        </button>
      </div>

      <Cargando cargando={cargando && !datos} error={error} />

      {datos &&
        (datos.objetivos.length === 0 ? (
          <Vacio>Aún no hay objetivos. Crea el primero.</Vacio>
        ) : (
          <ul className="tarjeta divide-y divide-linea overflow-x-auto p-0">
            {datos.objetivos.map((o) => (
              <li key={o.id} className="flex items-stretch bg-suave/60">
                <div className="w-full shrink-0 px-4 py-3 lg:w-[380px]">
                  <p className="text-[15px] font-semibold text-tinta">{o.nombre}</p>
                  <p className="mt-0.5 text-xs text-tinta-2">
                    {rango(o)} · <Estado o={o} />
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {o.personas.map((id) => {
                      const p = porId.get(id);
                      return p ? (
                        <span key={id} className="flex items-center gap-1.5 text-xs font-semibold text-tinta">
                          <Punto color={p.color} />
                          {p.nombre}
                        </span>
                      ) : null;
                    })}
                    <button type="button" onClick={() => setEditando(o)} className="boton-suave min-h-11 !px-3 !py-1 text-xs">
                      Editar
                    </button>
                  </div>
                </div>
                {/* Aquí irá la pista del calendario (siguiente ticket) */}
              </li>
            ))}
          </ul>
        ))}

      {datos && editando !== undefined && (
        <DialogoObjetivo
          empresa={empresa}
          objetivo={editando}
          equipo={datos.equipo}
          hoy={datos.hoy}
          onCerrar={() => setEditando(undefined)}
          onGuardado={() => {
            setEditando(undefined);
            recargar();
          }}
        />
      )}
    </div>
  );
}

function Estado({ o }: { o: Objetivo }) {
  if (o.atraso_dias > 0)
    return (
      <span className="font-bold text-error-tinta">
        Atrasado {o.atraso_dias} {o.atraso_dias === 1 ? "día hábil" : "días hábiles"}
      </span>
    );
  if (o.subtareas.length === 0) return <span className="font-semibold text-tinta-2">Aún sin subtareas</span>;
  return <span className="font-semibold text-ok-tinta">En plazo</span>;
}

function DialogoObjetivo({
  empresa,
  objetivo,
  equipo,
  hoy,
  onCerrar,
  onGuardado,
}: {
  empresa: string;
  objetivo: Objetivo | null;
  equipo: Persona[];
  hoy: string;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [nombre, setNombre] = useState(objetivo?.nombre ?? "");
  const [inicio, setInicio] = useState(objetivo?.fecha_inicio ?? hoy);
  const [termino, setTermino] = useState(objetivo?.fecha_termino ?? hoy);
  const [personas, setPersonas] = useState(new Set(objetivo?.personas ?? []));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  async function enviar(fn: () => Promise<unknown>) {
    setOcupado(true);
    setError(null);
    try {
      await fn();
      onGuardado();
    } catch (e) {
      setError((e as ErrorApi).message);
      setConfirmando(false);
      setOcupado(false);
    }
  }

  const guardar = () =>
    enviar(() =>
      api(objetivo ? conEmpresa(`/api/admin/objetivos/${objetivo.id}`, empresa) : conEmpresa("/api/admin/objetivos", empresa), {
        method: objetivo ? "PUT" : "POST",
        json: { nombre, fecha_inicio: inicio, fecha_termino: termino, personas: [...personas] },
      }),
    );
  const eliminar = () => enviar(() => api(conEmpresa(`/api/admin/objetivos/${objetivo!.id}`, empresa), { method: "DELETE" }));

  function alternar(id: string) {
    setPersonas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/30 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onCerrar}
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-objetivo"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
        className="max-h-[92dvh] w-full max-w-lg animate-subir space-y-4 overflow-y-auto rounded-t-[2rem] bg-superficie p-6 shadow-tarjeta sm:rounded-[2rem]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pastel-azul text-indigo">
            <Target size={22} />
          </span>
          <h3 id="titulo-objetivo" className="flex-1 text-lg font-semibold text-tinta">
            {objetivo ? "Editar objetivo" : "Nuevo objetivo"}
          </h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="boton-icono h-11 w-11">
            <X size={18} />
          </button>
        </div>

        <div>
          <label htmlFor="obj-nombre" className="etiqueta">Nombre</label>
          <input id="obj-nombre" className="campo" maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="obj-inicio" className="etiqueta">Inicio</label>
            <input id="obj-inicio" type="date" className="campo" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </div>
          <div>
            <label htmlFor="obj-termino" className="etiqueta">Término</label>
            <input id="obj-termino" type="date" className="campo" value={termino} min={inicio} onChange={(e) => setTermino(e.target.value)} />
          </div>
        </div>

        <fieldset>
          <legend className="etiqueta">A quién afecta</legend>
          <div className="flex flex-wrap gap-2">
            {equipo.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={personas.has(p.id)}
                onClick={() => alternar(p.id)}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold text-tinta",
                  personas.has(p.id) ? "border-indigo bg-indigo-suave" : "border-linea bg-superficie",
                )}
              >
                <Punto color={p.color} />
                {p.nombre}
              </button>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={ocupado} className="boton-primario !w-auto min-h-11 !py-3">
            {ocupado && !confirmando && <LoaderCircle size={18} className="animate-spin" />}
            Guardar
          </button>
          <button type="button" onClick={onCerrar} disabled={ocupado} className="boton-suave min-h-11">
            Cancelar
          </button>
          {objetivo && !confirmando && (
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              disabled={ocupado}
              className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-error-tinta"
            >
              <Trash2 size={16} /> Eliminar objetivo
            </button>
          )}
        </div>

        {objetivo && confirmando && (
          <div className="space-y-2 rounded-2xl bg-error-fondo p-4">
            <p className="text-sm text-error-tinta">
              Se eliminará «{objetivo.nombre}» con todas sus subtareas. Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={eliminar} disabled={ocupado} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-error-tinta px-4 text-sm font-semibold text-white disabled:opacity-50">
                {ocupado && <LoaderCircle size={16} className="animate-spin" />}
                Sí, eliminar
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={ocupado} className="boton-suave min-h-11">
                No, conservar
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
