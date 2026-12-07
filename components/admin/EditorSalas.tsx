"use client";

import { Archive, ArchiveRestore, MessageSquareOff, Pencil, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import { slugSala } from "@/lib/chat/catalogo";
import type { Autonomia, Modulo } from "@/lib/chat/modulos";
import type { EstadoSala } from "@/lib/chat/salas";
import { ErrorApi, api } from "@/lib/cliente";
import { Aviso, fechaHora, useAccion } from "./comun";

interface Borrador {
  /** null: sala nueva. */
  clave: string | null;
  /** Nombre de la sala al abrir el editor (el encabezado no cambia mientras se escribe). */
  titulo: string;
  nombre: string;
  area: string;
  descripcion: string;
  color: string;
  orden: string;
  repo: string;
  autonomia: Autonomia;
}

const NUEVA: Borrador = { clave: null, titulo: "", nombre: "", area: "", descripcion: "", color: "#5b4fd6", orden: "", repo: "", autonomia: "revisar" };

const deSala = (s: EstadoSala | Modulo): Borrador => ({
  clave: s.clave,
  titulo: s.nombre,
  nombre: s.nombre,
  area: s.area,
  descripcion: s.descripcion,
  color: `#${s.color}`,
  orden: String(s.orden),
  repo: s.repo ?? "",
  autonomia: ("autonomia" in s && s.autonomia) || "revisar",
});

/** Editor de salas del portal (solo administradores): crear, editar, archivar y restaurar. */
export default function EditorSalas({
  salas,
  archivadas,
  recargar,
}: {
  salas: EstadoSala[];
  archivadas: Modulo[];
  recargar: () => Promise<void>;
}) {
  const { ocupado, aviso, ejecutar } = useAccion();
  const [b, setB] = useState<Borrador | null>(null);
  const [errorRepo, setErrorRepo] = useState<string | null>(null);
  const [errorColor, setErrorColor] = useState<string | null>(null);
  /** Error de una acción de fila (archivar, cerrar), mostrado junto a su fila. */
  const [errorFila, setErrorFila] = useState<{ clave: string; texto: string } | null>(null);
  const [cerrando, setCerrando] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const formulario = useRef<HTMLFormElement>(null);
  const botonCerrar = useRef<HTMLButtonElement>(null);
  const poner = (c: Partial<Borrador>) => setB((x) => (x ? { ...x, ...c } : x));

  const abrir = (nuevo: Borrador) => {
    setErrorRepo(null);
    setErrorColor(null);
    setB(nuevo);
    setVez((v) => v + 1);
  };

  // al abrir el editor (sobre todo «Editar» en una sala de más abajo) la vista va al formulario y el foco entra en él
  useEffect(() => {
    if (!vez) return;
    formulario.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    formulario.current?.focus({ preventScroll: true });
  }, [vez]);

  const guardar = async () => {
    if (!b) return;
    const cuerpo = {
      nombre: b.nombre,
      area: b.area,
      descripcion: b.descripcion,
      color: b.color,
      autonomia: b.autonomia,
      repo: b.repo.trim(),
      ...(b.orden.trim() !== "" ? { orden: Number(b.orden) } : {}),
    };
    setErrorRepo(null);
    setErrorColor(null);
    let fallo: string | null = null;
    let enCampo = false;
    const ok = await ejecutar("guardar", async () => {
      let r: { error_repo?: string };
      try {
        r = b.clave
          ? await api<{ error_repo?: string }>(`/api/admin/chat/salas/${b.clave}`, { method: "PATCH", json: cuerpo })
          : await api<{ error_repo?: string }>("/api/admin/chat/salas", { method: "POST", json: cuerpo });
      } catch (e) {
        // los errores de color y de repositorio se muestran junto a su campo, no en el aviso de arriba
        const texto = (e as ErrorApi).message ?? "";
        if (/color/i.test(texto)) setErrorColor(texto);
        else if (/repositorio|conversaci/i.test(texto)) setErrorRepo(texto);
        else throw e;
        enCampo = true;
        return;
      }
      await recargar();
      fallo = r.error_repo ?? null;
      const nombre = b.nombre.trim();
      if (fallo) return `Sala «${nombre}» guardada, pero sin verificar: aparece como «Próximamente»`;
      return b.clave ? `Sala «${nombre}» guardada` : `Sala «${nombre}» creada`;
    });
    if (!ok || enCampo) return;
    if (fallo) {
      // la sala ya existe: el editor sigue abierto sobre ella para corregir el repositorio
      setErrorRepo(fallo);
      setB((x) => (x && !x.clave ? { ...x, clave: slugSala(x.nombre) } : x));
    } else setB(null);
  };

  /** Acción de fila: su error aparece bajo la fila y no arriba de la página. */
  const deFila = async (clave: string, fn: () => Promise<string>) => {
    setErrorFila(null);
    let texto: string | null = null;
    const ok = await ejecutar(clave, async () => {
      try {
        return await fn();
      } catch (e) {
        texto = (e as ErrorApi).message;
      }
    });
    if (ok && texto) setErrorFila({ clave, texto });
  };

  const cerrarConversacion = (clave: string, nombre: string) =>
    deFila(clave, async () => {
      await api(`/api/admin/chat/salas/${clave}/cerrar`, { method: "POST" });
      setCerrando(null);
      await recargar();
      return `Conversación de «${nombre}» cerrada sin enviar`;
    });

  const reintentarTurno = (clave: string, nombre: string) =>
    ejecutar(clave, async () => {
      await api(`/api/admin/chat/salas/${clave}/reintentar-turno`, { method: "POST" });
      await recargar();
      return `Turno del asistente de «${nombre}» en marcha`;
    });

  const archivar = (clave: string, nombre: string, archivar: boolean) =>
    deFila(clave, async () => {
      await api(`/api/admin/chat/salas/${clave}/archivo`, { method: "POST", json: { archivar } });
      await recargar();
      return archivar ? `Sala «${nombre}» archivada` : `Sala «${nombre}» restaurada`;
    });

  return (
    <section aria-labelledby="titulo-salas" data-editor-salas>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="titulo-salas" className="titulo-seccion">Salas</h2>
        <button type="button" onClick={() => abrir({ ...NUEVA })} className="boton min-h-11">
          <Plus size={15} aria-hidden /> Nueva sala
        </button>
      </div>
      <Aviso aviso={aviso} />

      {b && (
        <form
          ref={formulario}
          tabIndex={-1}
          aria-labelledby="titulo-editor-sala"
          className="tarjeta mb-4 grid scroll-mt-4 gap-3 p-4 outline-none sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            guardar();
          }}
        >
          <div className="flex items-center justify-between sm:col-span-2">
            <h3 id="titulo-editor-sala" className="font-semibold text-tinta">{b.clave ? `Editar «${b.titulo || b.nombre}»` : "Nueva sala"}</h3>
            <button type="button" onClick={() => setB(null)} className="boton-texto min-h-11" aria-label="Cancelar">
              <X size={15} aria-hidden /> Cancelar
            </button>
          </div>
          <label className="etiqueta">
            Nombre
            <input className="campo text-base sm:text-sm" value={b.nombre} maxLength={60} required onChange={(e) => poner({ nombre: e.target.value })} />
          </label>
          <label className="etiqueta">
            Área
            <input className="campo text-base sm:text-sm" value={b.area} maxLength={80} onChange={(e) => poner({ area: e.target.value })} />
          </label>
          <label className="etiqueta sm:col-span-2">
            Descripción
            <textarea className="campo text-base sm:text-sm" rows={2} value={b.descripcion} maxLength={500} onChange={(e) => poner({ descripcion: e.target.value })} />
          </label>
          <label className="etiqueta">
            Color (hex)
            <input
              className="campo text-base sm:text-sm"
              value={b.color}
              placeholder="#5b4fd6"
              aria-invalid={!!errorColor}
              aria-describedby={errorColor ? "error-color" : undefined}
              onChange={(e) => {
                poner({ color: e.target.value });
                setErrorColor(null);
              }}
            />
            {errorColor && (
              <span id="error-color" role="alert" data-error-color className="mt-1 block text-sm font-medium text-alerta-tinta">
                {errorColor}
              </span>
            )}
          </label>
          <label className="etiqueta">
            Orden
            <input className="campo text-base sm:text-sm" type="number" min={0} max={9999} value={b.orden} placeholder="Al final" onChange={(e) => poner({ orden: e.target.value })} />
          </label>
          <label className="etiqueta sm:col-span-2">
            Repositorio de GitHub
            <input
              className="campo text-base sm:text-sm"
              value={b.repo}
              placeholder="https://github.com/dueno/repo o dueno/repo"
              aria-invalid={!!errorRepo}
              aria-describedby={errorRepo ? "error-repo" : undefined}
              onChange={(e) => {
                poner({ repo: e.target.value });
                setErrorRepo(null);
              }}
            />
            <span className="mt-1 block text-xs font-normal text-tinta-3">
              Se verifica al guardar con datasheq-creator (escritura e Issues activados). Sin repositorio verificado la sala aparece como «Próximamente».
            </span>
            {errorRepo && (
              <span id="error-repo" role="alert" data-error-repo className="mt-1 block text-sm font-medium text-alerta-tinta">
                {errorRepo}
              </span>
            )}
          </label>
          <label className="etiqueta">
            Autonomía
            <select className="campo text-base sm:text-sm" value={b.autonomia} onChange={(e) => poner({ autonomia: e.target.value as Autonomia })}>
              <option value="revisar">Revisar</option>
              <option value="automatico">Automático</option>
            </select>
            <span className="mt-1 block text-xs font-normal text-tinta-3">Sin efecto aún: por ahora no cambia el comportamiento de la sala.</span>
          </label>
          <p className="text-sm text-tinta-3">
            Clave: <code>{b.clave ?? (slugSala(b.nombre) || "—")}</code>
            {b.clave ? " (no se puede cambiar)" : " (se genera del nombre y no se podrá cambiar)"}
          </p>
          <div className="sm:col-span-2">
            <button type="submit" disabled={ocupado === "guardar"} className="boton min-h-11">
              {b.clave ? "Guardar cambios" : "Crear sala"}
            </button>
          </div>
        </form>
      )}

      {salas.length === 0 ? (
        <p className="tarjeta px-6 py-6 text-center text-sm text-tinta-3">Aún no hay salas: crea la primera con «Nueva sala».</p>
      ) : (
        <ul className="tarjeta divide-y divide-linea">
          {salas.map((s) => (
            <li key={s.clave} data-sala={s.clave} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: `#${s.color}` }} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-tinta">
                  {s.nombre} <span className="font-normal text-tinta-3">· {s.clave} · orden {s.orden}</span>
                </p>
                <p className="truncate text-xs text-tinta-3" data-estado-modulo={s.estado_modulo}>
                  {s.estado_modulo === "propuesto" ? `Propuesto${s.creado_por ? ` por ${s.creado_por}` : ""}` : "Activo"}
                </p>
                <p className="truncate text-xs text-tinta-3" data-repo>
                  {s.repo ? `${s.repo} · ${s.disponible ? "verificado" : "sin verificar: aparece como «Próximamente»"}` : s.estado_modulo === "propuesto" ? "Sin repositorio (módulo propuesto, abierto)" : "Sin repositorio: aparece como «Próximamente»"}
                </p>
                <p className="truncate text-xs text-tinta-3">{s.area || "Sin área"} · autonomía {s.autonomia === "automatico" ? "automático" : "revisar"}</p>
              </div>
              <button type="button" onClick={() => abrir(deSala(s))} className="boton-suave min-h-11" aria-label={`Editar ${s.nombre}`}>
                <Pencil size={13} aria-hidden /> Editar
              </button>
              {s.asistente && s.asistente.estado !== "idle" && (
                <span data-asistente={s.asistente.estado} className="flex max-w-[16rem] items-center gap-2 text-xs text-tinta-3">
                  {s.asistente.estado === "pensando"
                    ? "El asistente está pensando…"
                    : `Turno trabado${s.asistente.error ? `: ${s.asistente.error}` : ""}${s.asistente.proximo_intento ? ` · reintento automático ${fechaHora(s.asistente.proximo_intento)}` : ""}`}
                </span>
              )}
              {s.asistente && s.asistente.estado !== "idle" && (
                <button type="button" disabled={ocupado === s.clave} onClick={() => reintentarTurno(s.clave, s.nombre)} className="boton-suave min-h-11" aria-label={`Reintentar el turno del asistente de ${s.nombre}`}>
                  <RefreshCw size={13} aria-hidden /> Reintentar
                </button>
              )}
              {s.abierta && (
                <button
                  ref={cerrando === s.clave ? botonCerrar : undefined}
                  type="button"
                  disabled={ocupado === s.clave}
                  onClick={() => setCerrando(cerrando === s.clave ? null : s.clave)}
                  aria-expanded={cerrando === s.clave}
                  className="boton-texto min-h-11"
                  aria-label={`Cerrar conversación de ${s.nombre}`}
                >
                  <MessageSquareOff size={13} aria-hidden /> Cerrar conversación
                </button>
              )}
              <button type="button" disabled={ocupado === s.clave} onClick={() => archivar(s.clave, s.nombre, true)} className="boton-texto min-h-11" aria-label={`Archivar ${s.nombre}`}>
                <Archive size={13} aria-hidden /> Archivar
              </button>
              {cerrando === s.clave && (
                <div className="w-full">
                  <ConfirmarEnLinea
                    etiqueta="Cerrar conversación"
                    ocupado={ocupado === s.clave}
                    disparador={botonCerrar}
                    onConfirmar={() => cerrarConversacion(s.clave, s.nombre)}
                    onCancelar={() => setCerrando(null)}
                  >
                    <p className="m-0">La conversación de «{s.nombre}» se cerrará sin enviarse a GitHub. No se puede deshacer.</p>
                  </ConfirmarEnLinea>
                </div>
              )}
              {errorFila?.clave === s.clave && (
                <p role="alert" data-error-fila className="w-full text-sm font-medium text-alerta-tinta">
                  {errorFila.texto}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-2 mt-5 text-sm font-semibold text-tinta-2">Archivadas</h3>
      {archivadas.length === 0 ? (
        <p className="text-sm text-tinta-3">No hay salas archivadas.</p>
      ) : (
        <ul className="tarjeta divide-y divide-linea" data-archivadas>
          {archivadas.map((m) => (
            <li key={m.clave} data-sala={m.clave} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-tinta-2">
                  {m.nombre} <span className="font-normal text-tinta-3">· {m.clave}</span>
                </p>
              </div>
              <button type="button" disabled={ocupado === m.clave} onClick={() => archivar(m.clave, m.nombre, false)} className="boton-suave min-h-11" aria-label={`Restaurar ${m.nombre}`}>
                <ArchiveRestore size={13} aria-hidden /> Restaurar
              </button>
              {errorFila?.clave === m.clave && (
                <p role="alert" data-error-fila className="w-full text-sm font-medium text-alerta-tinta">
                  {errorFila.texto}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
