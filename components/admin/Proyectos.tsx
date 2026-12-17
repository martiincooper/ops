"use client";

import { AlertTriangle, Flag, History, LoaderCircle, Pencil, Trash2 } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { useBorrador } from "./borrador";
import { api, clp, cx } from "@/lib/cliente";
import { leerMonto, textoDeMonto } from "@/lib/montos";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import { Aviso, AvisoFila, Cargando, conEmpresa, fechaDia, useAccion, useDatos, type EmpresaPublica } from "./comun";

interface Etapa {
  id: number;
  estado: Proyecto["estado"];
  desde: string;
}

interface Proyecto {
  id: string;
  codigo: string;
  nombre: string;
  presupuesto_clp: number;
  /** Costo acumulado: compras aprobadas y por validar, sin las rechazadas. */
  gastado_clp: number;
  fecha_inicio: string;
  fecha_entrega_objetivo: string;
  estado: "concepto" | "prototipado" | "pruebas" | "entregado" | "pausado";
  /** 'indefinido' = un área (oficina, marketing…) que solo registra gastos: sin BOM, fechas, etapas ni hitos. */
  categoria: "proyecto" | "indefinido";
  etapas: Etapa[];
  hitos: Hito[];
  /** Lo que se borra con el proyecto: objetivos y compras registrados solo para él, y compras compartidas. */
  uso: { objetivos: number; compras: number; compartidas: number };
}

type EtapaHito = "concepto" | "prototipado" | "pruebas";
const ETAPAS_HITO: EtapaHito[] = ["concepto", "prototipado", "pruebas"];

interface Hito {
  id: number;
  etapa: EtapaHito;
  titulo: string;
  detalle: string | null;
  fecha: string;
  creado_por_nombre: string;
  editado_en: string | null;
}

const ESTADOS: Proyecto["estado"][] = ["concepto", "prototipado", "pruebas", "entregado", "pausado"];
const NOMBRE: Record<Proyecto["estado"], string> = {
  concepto: "Concepto",
  prototipado: "Prototipado",
  pruebas: "Pruebas",
  entregado: "Entregado",
  pausado: "En pausa",
};
/** Un área indefinida solo está activa o en pausa. */
const ESTADOS_AREA: Proyecto["estado"][] = ["concepto", "pausado"];
const NOMBRE_AREA: Partial<Record<Proyecto["estado"], string>> = { concepto: "Activa", pausado: "En pausa" };

/** Historial de etapas: corrige la fecha en que el proyecto entró a cada etapa (p. ej. la entrega real). */
function EditorEtapas({ p, empresa, hoy, onGuardado, onEnviar, onCerrar }: { p: Proyecto; empresa: string; hoy: string; onGuardado: (texto: string) => void; onEnviar: () => void; onCerrar: () => void }) {
  const [fechas, setFechas] = useState(p.etapas.map((e) => e.desde));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    onEnviar();
    setError(null);
    setOcupado(true);
    try {
      await api(conEmpresa(`/api/admin/proyectos/${p.id}/etapas`, empresa), {
        method: "PUT",
        json: { etapas: p.etapas.map((e, i) => ({ id: e.id, desde: fechas[i] })) },
      });
      onGuardado(`${p.codigo}: fechas de etapas actualizadas.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="rounded-2xl bg-suave p-4">
      <p className="text-sm font-semibold text-tinta">Etapas de {p.codigo}</p>
      <p className="mt-0.5 text-xs text-tinta-3">
        Se registran solas al cambiar el estado. Corrige aquí la fecha en que empezó cada etapa (por ejemplo, la fecha real de entrega de un
        proyecto antiguo). La primera fecha es el inicio del proyecto.
      </p>
      {p.etapas.length === 0 ? (
        <p className="mt-3 text-sm text-tinta-3">Sin historial.</p>
      ) : (
        <ol className="mt-3 flex flex-wrap gap-3">
          {p.etapas.map((e, i) => (
            <li key={e.id} className="rounded-2xl bg-superficie p-3">
              <label htmlFor={`et-${e.id}`} className="mb-1 block text-xs font-semibold text-tinta-2">
                {i + 1}. {NOMBRE[e.estado]} desde
              </label>
              <input
                id={`et-${e.id}`}
                type="date"
                max={i === 0 ? undefined : hoy}
                value={fechas[i]}
                onChange={(ev) => setFechas((f) => f.map((x, j) => (j === i ? ev.target.value : x)))}
                className="campo py-2 text-base sm:text-sm"
              />
            </li>
          ))}
        </ol>
      )}
      {error && <p className="mt-3 rounded-2xl bg-error-fondo px-4 py-2 text-sm text-error-tinta">{error}</p>}
      <div className="mt-3 flex items-center gap-2">
        {p.etapas.length > 0 && (
          <button type="button" onClick={guardar} disabled={ocupado} className="boton max-sm:min-h-11">
            {ocupado && <LoaderCircle size={14} className="animate-spin" />} Guardar fechas
          </button>
        )}
        <button type="button" onClick={onCerrar} className="boton-texto max-sm:min-h-11">Cerrar</button>
      </div>
    </div>
  );
}

/** Hitos del proyecto: lo ya logrado en cada etapa, agrupado por etapa (el más reciente primero). */
function EditorHitos({ p, empresa, hoy, onCambio, onEnviar, onCerrar }: { p: Proyecto; empresa: string; hoy: string; onCambio: () => Promise<void>; onEnviar: () => void; onCerrar: () => void }) {
  const etapaActual = (ETAPAS_HITO as string[]).includes(p.estado) ? (p.estado as EtapaHito) : "";
  const [editando, setEditando] = useState<number | null>(null);
  const [titulo, setTitulo] = useState("");
  const [detalle, setDetalle] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [etapa, setEtapa] = useState<EtapaHito | "">(etapaActual);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<number | null>(null);

  function limpiar() {
    setEditando(null);
    setTitulo("");
    setDetalle("");
    setFecha(hoy);
    setEtapa(etapaActual);
  }

  function editar(h: Hito) {
    setEditando(h.id);
    setTitulo(h.titulo);
    setDetalle(h.detalle ?? "");
    setFecha(h.fecha);
    setEtapa(h.etapa);
    setError(null);
  }

  async function llamar(accion: () => Promise<unknown>) {
    onEnviar();
    setError(null);
    setOcupado(true);
    try {
      await accion();
      await onCambio();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const json = { titulo, detalle, fecha, etapa };
    const ruta = `/api/admin/proyectos/${p.id}/hitos`;
    const ok = await llamar(() =>
      editando === null
        ? api(conEmpresa(ruta, empresa), { method: "POST", json })
        : api(conEmpresa(`${ruta}/${editando}`, empresa), { method: "PUT", json }),
    );
    if (ok) limpiar();
  }

  const id = (c: string) => `hi-${p.id}-${c}`;
  return (
    <div className="rounded-2xl bg-suave p-4">
      <p className="text-sm font-semibold text-tinta">Hitos de {p.codigo}</p>
      <p className="mt-0.5 text-xs text-tinta-3">Registra lo ya logrado en cada etapa, con la fecha en que se logró. Gerencia lo ve en su tablero.</p>
      {p.hitos.length === 0 ? (
        <p className="mt-3 text-sm text-tinta-3">Sin hitos todavía.</p>
      ) : (
        <div className="mt-3 space-y-3">
          {ETAPAS_HITO.map((et) => {
            const lista = p.hitos.filter((h) => h.etapa === et).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
            if (lista.length === 0) return null;
            return (
              <div key={et}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-tinta-2">{NOMBRE[et]}</p>
                <ul className="space-y-2">
                  {lista.map((h) => (
                    <li key={h.id} className="flex items-start justify-between gap-3 rounded-2xl bg-superficie p-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-tinta">{h.titulo}</p>
                        {h.detalle && <p className="mt-0.5 whitespace-pre-line break-words text-xs text-tinta-2">{h.detalle}</p>}
                        <p className="mt-1 text-xs text-tinta-3">
                          {fechaDia(h.fecha)} · {h.creado_por_nombre}
                          {h.editado_en && " · editado"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center">
                        <button type="button" onClick={() => editar(h)} aria-label={`Editar hito ${h.titulo}`} className="rounded-full p-2 text-tinta-2 hover:bg-suave">
                          <Pencil size={13} />
                        </button>
                        {confirmar === h.id ? (
                          <button
                            type="button"
                            disabled={ocupado}
                            onClick={async () => {
                              if (await llamar(() => api(conEmpresa(`/api/admin/proyectos/${p.id}/hitos/${h.id}`, empresa), { method: "DELETE" }))) {
                                setConfirmar(null);
                                if (editando === h.id) limpiar();
                              }
                            }}
                            className="rounded-full bg-error px-3 py-1 text-xs font-semibold text-white"
                          >
                            ¿Eliminar?
                          </button>
                        ) : (
                          <button type="button" onClick={() => setConfirmar(h.id)} aria-label={`Eliminar hito ${h.titulo}`} className="rounded-full p-2 text-tinta-2 hover:bg-error-fondo hover:text-error-tinta">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      <form onSubmit={guardar} className="mt-4 grid gap-3 md:grid-cols-[2fr_1fr_1fr]">
        <p className="text-sm font-semibold text-tinta md:col-span-3">{editando === null ? "Agregar un hito" : "Editar hito"}</p>
        <div>
          <label htmlFor={id("titulo")} className="etiqueta">Título</label>
          <input id={id("titulo")} required maxLength={120} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Primer prototipo funcionando" className="campo bg-superficie text-base sm:text-sm" />
        </div>
        <div>
          <label htmlFor={id("fecha")} className="etiqueta">Fecha</label>
          <input id={id("fecha")} type="date" required min={p.fecha_inicio} max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} className="campo bg-superficie text-base sm:text-sm" />
        </div>
        <div>
          <label htmlFor={id("etapa")} className="etiqueta">Etapa</label>
          <select id={id("etapa")} required value={etapa} onChange={(e) => setEtapa(e.target.value as EtapaHito)} className="campo bg-superficie text-base sm:text-sm">
            {etapa === "" && <option value="">Elige una etapa</option>}
            {ETAPAS_HITO.map((et) => <option key={et} value={et}>{NOMBRE[et]}</option>)}
          </select>
        </div>
        <div className="md:col-span-3">
          <label htmlFor={id("detalle")} className="etiqueta">Detalle (opcional)</label>
          <textarea id={id("detalle")} rows={2} maxLength={1000} value={detalle} onChange={(e) => setDetalle(e.target.value)} className="campo bg-superficie text-base sm:text-sm" />
        </div>
        {error && <p className="rounded-2xl bg-error-fondo px-4 py-2 text-sm text-error-tinta md:col-span-3">{error}</p>}
        <div className="flex items-center gap-2 md:col-span-3">
          <button type="submit" disabled={ocupado || !titulo.trim() || !etapa} className="boton max-sm:min-h-11">
            {ocupado && <LoaderCircle size={14} className="animate-spin" />} {editando === null ? "Agregar hito" : "Guardar hito"}
          </button>
          {editando !== null && <button type="button" onClick={limpiar} className="boton-texto max-sm:min-h-11">Cancelar edición</button>}
          <button type="button" onClick={onCerrar} className="boton-texto max-sm:min-h-11">Cerrar</button>
        </div>
      </form>
    </div>
  );
}

/** Campo del costo BOM: lee el monto a la chilena, avisa lo descartado, el tope y el 0, y da formato al salir. */
function CampoBom({ id, valor, onCambio, placeholder, className }: { id: string; valor: string; onCambio: (v: string) => void; placeholder?: string; className: string }) {
  const r = leerMonto(valor, "CLP");
  const cero = r.valor === 0;
  const mensaje = r.error ?? r.nota ?? (cero ? "Sin BOM, el proyecto no entra al indicador de costo" : null);
  return (
    <>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        required
        value={valor}
        placeholder={placeholder}
        aria-invalid={r.error ? true : undefined}
        aria-describedby={mensaje ? `${id}-aviso` : undefined}
        onChange={(e) => onCambio(e.target.value)}
        onBlur={() => r.valor !== null && onCambio(textoDeMonto(r.valor, "CLP"))}
        className={className}
      />
      {mensaje && (
        <p id={`${id}-aviso`} role={r.error ? "alert" : "status"} className={cx("mt-1.5 text-xs", r.error ? "font-semibold text-error-tinta" : "text-alerta-tinta")}>
          {mensaje}
        </p>
      )}
    </>
  );
}

/** Monto del campo BOM listo para enviar; lanza el error de lectura si lo hay. */
function bomEnviable(texto: string): number {
  const r = leerMonto(texto, "CLP");
  if (r.error) throw new Error(r.error);
  return r.valor ?? 0;
}

/** Edición de los datos del proyecto. Solo se envían los campos que cambiaron. */
function EditorProyecto({ p, empresa, onGuardado, onEnviar, onCerrar }: { p: Proyecto; empresa: string; onGuardado: (texto: string) => void; onEnviar: () => void; onCerrar: () => void }) {
  const [codigo, setCodigo] = useState(p.codigo);
  const [nombre, setNombre] = useState(p.nombre);
  const [presupuesto, setPresupuesto] = useState(textoDeMonto(p.presupuesto_clp, "CLP"));
  const [inicio, setInicio] = useState(p.fecha_inicio);
  const [entrega, setEntrega] = useState(p.fecha_entrega_objetivo);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cambios: Record<string, string | number> = {};
  if (codigo.trim().toUpperCase() !== p.codigo) cambios.codigo = codigo;
  if (nombre.trim() !== p.nombre) cambios.nombre = nombre;
  const bom = leerMonto(presupuesto, "CLP");
  if ((bom.valor ?? 0) !== p.presupuesto_clp && !bom.error) cambios.presupuesto_clp = bom.valor ?? 0;
  if (inicio !== p.fecha_inicio) cambios.fecha_inicio = inicio;
  if (entrega !== p.fecha_entrega_objetivo) cambios.fecha_entrega_objetivo = entrega;
  const area = p.categoria === "indefinido";
  if (area) {
    delete cambios.presupuesto_clp;
    delete cambios.fecha_inicio;
    delete cambios.fecha_entrega_objetivo;
  }
  const hayCambios = Object.keys(cambios).length > 0;
  const id = (c: string) => `ed-${p.id}-${c}`;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (bom.error && !area) return setError(bom.error);
    if (!hayCambios) return onCerrar();
    onEnviar();
    setError(null);
    setOcupado(true);
    try {
      await api(conEmpresa(`/api/admin/proyectos/${p.id}`, empresa), { method: "PATCH", json: cambios });
      onGuardado(`${(cambios.codigo as string | undefined)?.trim().toUpperCase() ?? p.codigo}: datos actualizados.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={guardar} className="rounded-2xl bg-suave p-4">
      <p className="mb-3 text-sm font-semibold text-tinta">Editar {p.codigo}</p>
      <div className={cx("grid gap-3", area ? "md:grid-cols-[1fr_2fr]" : "md:grid-cols-3 xl:grid-cols-[1.2fr_2fr_1.2fr_1fr_1fr]")}>
        <div>
          <label htmlFor={id("codigo")} className="etiqueta">Código</label>
          <input id={id("codigo")} required value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} className="campo bg-superficie font-mono text-base sm:text-sm" />
        </div>
        <div>
          <label htmlFor={id("nombre")} className="etiqueta">Nombre</label>
          <input id={id("nombre")} required maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} className="campo bg-superficie text-base sm:text-sm" />
        </div>
        {!area && (
          <>
            <div>
              <label htmlFor={id("bom")} className="etiqueta">Costo estimado BOM (CLP)</label>
              <CampoBom id={id("bom")} valor={presupuesto} onCambio={setPresupuesto} className="campo bg-superficie text-base tabular-nums sm:text-sm" />
            </div>
            <div>
              <label htmlFor={id("inicio")} className="etiqueta">Inicio</label>
              <input id={id("inicio")} type="date" required max={entrega} value={inicio} onChange={(e) => setInicio(e.target.value)} className="campo bg-superficie text-base sm:text-sm" />
            </div>
            <div>
              <label htmlFor={id("entrega")} className="etiqueta">Entrega estimada</label>
              <input id={id("entrega")} type="date" required min={inicio} value={entrega} onChange={(e) => setEntrega(e.target.value)} className="campo bg-superficie text-base sm:text-sm" />
            </div>
          </>
        )}
      </div>
      {error && <p className="mt-3 rounded-2xl bg-error-fondo px-4 py-2 text-sm text-error-tinta">{error}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" disabled={ocupado || !hayCambios} className="boton max-sm:min-h-11">
          {ocupado && <LoaderCircle size={14} className="animate-spin" />} Guardar cambios
        </button>
        <button type="button" onClick={onCerrar} className="boton-texto max-sm:min-h-11">Cancelar</button>
      </div>
    </form>
  );
}

export default function Proyectos({ empresa, hoy }: { empresa: EmpresaPublica; hoy: string }) {
  const { datos, error, cargando, recargar } = useDatos<{ proyectos: Proyecto[] }>(conEmpresa("/api/admin/proyectos", empresa.clave));
  const { ocupado, aviso, limpiarAviso, ejecutar, toast, cerrarToast } = useAccion({ filasEnToast: true });
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const botonBorrar = useRef<HTMLButtonElement>(null);
  const [abierto, setAbierto] = useState<{ id: string; modo: "editar" | "etapas" | "hitos" } | null>(null);
  const alternar = (id: string, modo: "editar" | "etapas" | "hitos") => {
    limpiarAviso();
    setAbierto(abierto?.id === id && abierto.modo === modo ? null : { id, modo });
  };
  const [codigo, setCodigo] = useBorrador(`proyectos:${empresa.clave}:codigo`, "");
  const [nombre, setNombre] = useBorrador(`proyectos:${empresa.clave}:nombre`, "");
  const [presupuesto, setPresupuesto] = useBorrador(`proyectos:${empresa.clave}:presupuesto`, "");
  const [inicio, setInicio] = useBorrador(`proyectos:${empresa.clave}:inicio`, hoy);
  const [entrega, setEntrega] = useBorrador(`proyectos:${empresa.clave}:entrega`, "");
  const [categoria, setCategoria] = useBorrador<Proyecto["categoria"]>(`proyectos:${empresa.clave}:categoria`, "proyecto");
  const esArea = categoria === "indefinido";
  const proyectos = datos?.proyectos ?? [];

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar("nuevo", async () => {
            await api(conEmpresa("/api/admin/proyectos", empresa.clave), {
              method: "POST",
              json: esArea
                ? { categoria, codigo, nombre }
                : {
                    categoria,
                    codigo,
                    nombre,
                    presupuesto_clp: bomEnviable(presupuesto),
                    fecha_inicio: inicio,
                    fecha_entrega_objetivo: entrega,
                  },
            });
            await recargar();
            const codigoCreado = codigo.trim().toUpperCase();
            setCodigo("");
            setNombre("");
            setPresupuesto("");
            setEntrega("");
            return esArea ? `Área ${codigoCreado} (indefinido) creada.` : `Proyecto ${codigoCreado} creado.`;
          });
        }}
        onInvalidCapture={limpiarAviso}
        className={cx(
          "tarjeta mb-6 grid gap-3 p-5 xl:items-end",
          esArea ? "md:grid-cols-[1fr_1fr_2fr_auto]" : "md:grid-cols-3 xl:grid-cols-[1fr_1.2fr_2fr_1.2fr_1fr_1fr_auto]",
        )}
      >
        <div>
          <label htmlFor="p-categoria" className="etiqueta">Categoría</label>
          <select
            id="p-categoria"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value as Proyecto["categoria"])}
            className="campo text-base sm:text-sm"
            aria-describedby={esArea ? "p-categoria-ayuda" : undefined}
          >
            <option value="proyecto">Proyecto</option>
            <option value="indefinido">Indefinido (área)</option>
          </select>
          {esArea && (
            <p id="p-categoria-ayuda" className="mt-1 text-xs text-tinta-3">
              Para gastos de un área, no de un proyecto. Sin BOM ni fechas; gerencia lo ve aparte.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="p-codigo" className="etiqueta">Código</label>
          <input id="p-codigo" required value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} placeholder={esArea ? "OFICINA" : "AET-SEN-01"} className="campo font-mono text-base sm:text-sm" />
        </div>
        <div>
          <label htmlFor="p-nombre" className="etiqueta">Nombre</label>
          <input id="p-nombre" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={esArea ? "Oficina y administración" : "Sensor IoT v2.1"} className="campo text-base sm:text-sm" />
        </div>
        {!esArea && (
          <>
            <div>
              <label htmlFor="p-presupuesto" className="etiqueta">Costo estimado BOM (CLP)</label>
              <CampoBom id="p-presupuesto" valor={presupuesto} onCambio={setPresupuesto} placeholder="5.000.000" className="campo text-base tabular-nums sm:text-sm" />
            </div>
            <div>
              <label htmlFor="p-inicio" className="etiqueta">Inicio</label>
              <input id="p-inicio" type="date" required value={inicio} onChange={(e) => setInicio(e.target.value)} className="campo text-base sm:text-sm" />
            </div>
            <div>
              <label htmlFor="p-entrega" className="etiqueta">Entrega estimada</label>
              <input id="p-entrega" type="date" required min={inicio} value={entrega} onChange={(e) => setEntrega(e.target.value)} className="campo text-base sm:text-sm" />
            </div>
          </>
        )}
        <button type="submit" disabled={ocupado !== null} className="boton h-[50px] px-5">
          {ocupado === "nuevo" && <LoaderCircle size={14} className="animate-spin" />} Crear
        </button>
      </form>

      <Aviso aviso={aviso} />
      <Cargando cargando={cargando && !datos} error={error} />
      {datos && (
        <div className="tarjeta relative overflow-x-auto @container">
          <table className="tabla tabla-tarjetas md:[&_td]:px-2.5 md:[&_th]:px-2.5 [&_th]:whitespace-nowrap">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th className="text-right">Costo estimado BOM</th>
                <th>Inicio</th>
                <th>Entrega estimada</th>
                <th>Categoría</th>
                <th>Estado</th>
                <th className="bg-superficie md:sticky md:right-0"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {proyectos.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-tinta-3">
                    Sin proyectos. El equipo de {empresa.nombre} necesita al menos uno activo para registrar objetivos.
                  </td>
                </tr>
              )}
              {proyectos.map((p) => (
                <Fragment key={p.id}>
                <tr>
                  <td className="whitespace-nowrap font-mono font-semibold text-marca-tinta">{p.codigo}</td>
                  <td className="font-medium text-tinta">
                    {p.nombre}
                  </td>
                  <td data-etiqueta="Costo estimado BOM" className="whitespace-nowrap text-tinta-2 md:text-right">
                    {p.categoria === "indefinido" ? <span className="text-tinta-3">—</span> : clp(p.presupuesto_clp)}
                    <span className="mt-1 block text-xs text-tinta-3">Gastado <span className="font-semibold text-tinta">{clp(p.gastado_clp)}</span></span>
                  </td>
                  <td data-etiqueta="Inicio" className="whitespace-nowrap text-tinta-3">{p.categoria === "indefinido" ? "—" : fechaDia(p.fecha_inicio)}</td>
                  <td data-etiqueta="Entrega estimada">
                    {p.categoria === "indefinido" ? (
                      <span className="text-tinta-3">—</span>
                    ) : p.fecha_entrega_objetivo < hoy && !["entregado", "pausado"].includes(p.estado) ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-error-tinta">
                        <AlertTriangle size={14} aria-hidden /> {fechaDia(p.fecha_entrega_objetivo)}
                        <span className="text-xs font-medium">vencida</span>
                      </span>
                    ) : (
                      <span className="text-tinta-3">{fechaDia(p.fecha_entrega_objetivo)}</span>
                    )}
                  </td>
                  <td data-etiqueta="Categoría">
                    <select
                      aria-label={`Categoría de ${p.codigo}`}
                      value={p.categoria}
                      disabled={ocupado !== null}
                      onChange={(e) => {
                        const nueva = e.target.value as Proyecto["categoria"];
                        ejecutar(p.id, async () => {
                          await api(conEmpresa(`/api/admin/proyectos/${p.id}`, empresa.clave), { method: "PATCH", json: { categoria: nueva } });
                          await recargar();
                          return nueva === "indefinido"
                            ? `${p.codigo}: Indefinido (área). Sus compras salen de los indicadores de proyectos.`
                            : `${p.codigo}: Proyecto.`;
                        });
                      }}
                      className="min-h-11 rounded-full border-0 bg-suave px-3 py-1.5 text-base text-tinta sm:min-h-0 sm:text-sm"
                    >
                      <option value="proyecto">Proyecto</option>
                      <option value="indefinido">Indefinido</option>
                    </select>
                  </td>
                  <td data-etiqueta="Estado">
                    <select
                      aria-label={`Estado de ${p.codigo}`}
                      value={p.estado}
                      disabled={ocupado !== null}
                      onChange={(e) => {
                        const nuevo = e.target.value as Proyecto["estado"];
                        ejecutar(p.id, async () => {
                          await api(conEmpresa(`/api/admin/proyectos/${p.id}`, empresa.clave), { method: "PATCH", json: { estado: nuevo } });
                          await recargar();
                          return `${p.codigo}: ${(p.categoria === "indefinido" && NOMBRE_AREA[nuevo]) || NOMBRE[nuevo]}.`;
                        });
                      }}
                      className="min-h-11 rounded-full border-0 bg-suave px-3 py-1.5 text-base text-tinta sm:min-h-0 sm:text-sm"
                    >
                      {p.categoria === "indefinido"
                        ? ESTADOS_AREA.map((s) => <option key={s} value={s}>{NOMBRE_AREA[s]}</option>)
                        : ESTADOS.map((s) => <option key={s} value={s}>{NOMBRE[s]}</option>)}
                    </select>
                    {p.categoria !== "indefinido" && p.etapas.length > 0 && (
                      <span className="mt-1 block whitespace-nowrap pl-3 text-xs text-tinta-3">desde {fechaDia(p.etapas[p.etapas.length - 1].desde)}</span>
                    )}
                  </td>
                  <td className="bg-superficie md:sticky md:right-0 md:max-w-56 md:text-right md:shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.12)]">
                    {(p.categoria === "indefinido" ? (["editar"] as const) : (["editar", "etapas", "hitos"] as const)).map((modo) => {
                      const activo = abierto?.id === p.id && abierto.modo === modo;
                      const Icono = modo === "editar" ? Pencil : modo === "etapas" ? History : Flag;
                      const nombre = modo === "editar" ? "Editar" : modo === "etapas" ? "Etapas" : "Hitos";
                      return (
                        <button
                          key={modo}
                          type="button"
                          aria-expanded={activo}
                          aria-label={modo === "editar" ? `Editar ${p.codigo}` : `${nombre}${modo === "hitos" && p.hitos.length > 0 ? ` (${p.hitos.length})` : ""} de ${p.codigo}`}
                          title={modo === "editar" ? "Editar datos del proyecto" : modo === "etapas" ? "Historial de etapas" : "Hitos logrados"}
                          onClick={() => alternar(p.id, modo)}
                          className={cx(
                            "mr-1 inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium md:min-h-0",
                            activo ? "bg-marca-suave text-marca-tinta" : "text-tinta-2 hover:bg-suave",
                          )}
                        >
                          <Icono size={13} /> {nombre}{modo === "hitos" && p.hitos.length > 0 && ` (${p.hitos.length})`}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      ref={confirmar === p.id ? botonBorrar : undefined}
                      disabled={ocupado !== null}
                      onClick={() => setConfirmar(confirmar === p.id ? null : p.id)}
                      aria-expanded={confirmar === p.id}
                      aria-label={`Eliminar ${p.codigo}`}
                      className="ml-2 inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-tinta-2 hover:bg-error-fondo hover:text-error-tinta disabled:opacity-50"
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
                {confirmar === p.id && (
                  <tr>
                    <td colSpan={8}>
                      <div className="md:sticky md:left-0 md:w-[calc(100cqw-1.25rem)] md:max-w-full">
                      <ConfirmarEnLinea
                        etiqueta="Eliminar"
                        ocupado={ocupado === p.id}
                        disparador={botonBorrar}
                        onCancelar={() => setConfirmar(null)}
                        onConfirmar={() =>
                          ejecutar(p.id, async () => {
                            const r = await api<{ objetivos: number; compras: number; compras_reasignadas: number }>(
                              conEmpresa(`/api/admin/proyectos/${p.id}`, empresa.clave),
                              { method: "DELETE" },
                            );
                            setConfirmar(null);
                            await recargar();
                            return `${p.codigo} eliminado: ${r.objetivos} ${r.objetivos === 1 ? "objetivo" : "objetivos"} y ${r.compras} ${r.compras === 1 ? "compra" : "compras"} borrados` +
                              (r.compras_reasignadas ? `; ${r.compras_reasignadas} ${r.compras_reasignadas === 1 ? "compra compartida repartida" : "compras compartidas repartidas"} entre sus otros proyectos.` : ".");
                          })
                        }
                      >
                        <p className="m-0 font-semibold">¿Eliminar {p.codigo}? No se puede deshacer.</p>
                        <p className="m-0">
                          Se borrarán {p.uso.objetivos} {p.uso.objetivos === 1 ? "objetivo" : "objetivos"} y {p.uso.compras} {p.uso.compras === 1 ? "compra" : "compras"} registrados solo para este proyecto. Las compras compartidas pasan completas a los otros proyectos.
                        </p>
                      </ConfirmarEnLinea>
                      </div>
                    </td>
                  </tr>
                )}
                {abierto?.id === p.id && (p.categoria !== "indefinido" || abierto.modo === "editar") && (
                  <tr>
                    <td colSpan={8}>
                      <div className="md:sticky md:left-0 md:w-[calc(100cqw-1.25rem)] md:max-w-full">
                      {abierto.modo === "etapas" ? (
                        <EditorEtapas
                          key={p.etapas.map((e) => e.id + e.desde).join()}
                          p={p}
                          empresa={empresa.clave}
                          hoy={hoy}
                          onEnviar={limpiarAviso}
                          onCerrar={() => setAbierto(null)}
                          onGuardado={async (texto) => {
                            await ejecutar(p.id, async () => {
                              await recargar();
                              return texto;
                            });
                          }}
                        />
                      ) : abierto.modo === "hitos" ? (
                        <EditorHitos p={p} empresa={empresa.clave} hoy={hoy} onCambio={recargar} onEnviar={limpiarAviso} onCerrar={() => setAbierto(null)} />
                      ) : (
                        <EditorProyecto
                          p={p}
                          empresa={empresa.clave}
                          onEnviar={limpiarAviso}
                          onCerrar={() => setAbierto(null)}
                          onGuardado={async (texto) => {
                            setAbierto(null);
                            await ejecutar(p.id, async () => {
                              await recargar();
                              return texto;
                            });
                          }}
                        />
                      )}
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AvisoFila toast={toast} onCerrar={cerrarToast} />
    </div>
  );
}
