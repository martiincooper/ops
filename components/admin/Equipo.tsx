"use client";

import { Ban, Check, LoaderCircle, Lock, Pencil, RotateCcw, Trash2, UserPlus } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { useBorrador } from "./borrador";
import { Avatar } from "@/components/ui";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import { api, cx } from "@/lib/cliente";
import { NombreEditable } from "./NombreEditable";
import { instanteAlmacenado } from "@/lib/tiempo";
import { AREA_POR_DEFECTO, AREAS_GERENCIA, NOMBRE_AREA, type AreaGerencia } from "@/lib/area-gerencia";
import { Aviso, AvisoFila, Cargando, conEmpresa, fechaHora, useAccion, useDatos, type EmpresaPublica, type Yo } from "./comun";

interface Cuenta {
  id: string;
  nombre: string;
  email: string;
  rol: "team" | "executive";
  area: AreaGerencia | null;
  activo: number;
  debe_cambiar_pin: number;
  ultimo_acceso: string | null;
  bloqueado_hasta: string | null;
  objetivos: number;
  subtareas: number;
  con_jornadas: number;
  compras: number;
  supervisores: { id: string; nombre: string }[];
}

interface AdminLista {
  id: string;
  nombre: string;
  email: string;
  activo: number;
}

const ROLES = { team: "Equipo", executive: "Gerencia" } as const;

function estadoCuenta(u: Cuenta) {
  if (!u.activo) return { texto: "Desactivada", clase: "text-tinta-3 bg-suave" };
  if (u.bloqueado_hasta && instanteAlmacenado(u.bloqueado_hasta) > new Date()) return { texto: "Bloqueada", clase: "text-error-tinta bg-error-fondo" };
  if (u.debe_cambiar_pin) return { texto: "Sin primer ingreso", clase: "text-alerta-tinta bg-alerta-fondo" };
  return { texto: "Activa", clase: "text-ok-tinta bg-ok-fondo" };
}

function SelectorSupervisores({
  admins,
  yoId,
  valor,
  onCambio,
}: {
  admins: AdminLista[];
  yoId: string;
  valor: string[];
  onCambio: (v: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {admins
        .filter((a) => a.activo || valor.includes(a.id))
        .map((a) => {
          const on = valor.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={on}
              onClick={() => onCambio(on ? valor.filter((x) => x !== a.id) : [...valor, a.id])}
              className={cx(
                "flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition max-sm:min-h-11",
                on ? "bg-marca text-white" : "bg-superficie text-tinta-2 ring-1 ring-linea hover:ring-marca/40",
              )}
            >
              {on && <Check size={11} />} {a.id === yoId ? "Yo" : a.nombre}
            </button>
          );
        })}
    </div>
  );
}

const cuenta = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que pasa al administrador: «Su compra», «Sus 3 compras» o «1 objetivo · 1 subtarea · 1 compra». */
function listaDeRegistros(r: { objetivos: number; subtareas: number; compras: number }): { texto: string; uno: boolean } {
  const partes = [
    r.objetivos ? cuenta(r.objetivos, "objetivo", "objetivos") : null,
    r.subtareas ? cuenta(r.subtareas, "subtarea", "subtareas") : null,
    r.compras ? cuenta(r.compras, "compra", "compras") : null,
  ].filter(Boolean) as string[];
  const total = r.objetivos + r.subtareas + r.compras;
  if (!partes.length) return { texto: "Sus registros antiguos", uno: false };
  if (partes.length > 1) return { texto: partes.join(" · "), uno: false };
  if (total === 1) return { texto: `Su ${partes[0].slice(2)}`, uno: true };
  return { texto: `Sus ${partes[0]}`, uno: false };
}

/** Confirmación de eliminación definitiva; si hay registros, elige a qué administrador pasan. */
function ConfirmarEliminacion({
  u,
  admins,
  yo,
  ocupado,
  onEliminar,
  onCancelar,
}: {
  u: Cuenta;
  admins: AdminLista[];
  yo: Yo;
  ocupado: boolean;
  onEliminar: (asignarA: string | null) => void;
  onCancelar: () => void;
}) {
  const activos = admins.filter((a) => a.activo);
  const supervisor = u.supervisores.find((s) => activos.some((a) => a.id === s.id));
  const [destino, setDestino] = useState(supervisor?.id ?? yo.id);
  const lista = listaDeRegistros(u);
  const conRegistros = u.objetivos + u.subtareas + u.compras + u.con_jornadas > 0;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-error-fondo/70 p-4 text-sm">
      <Trash2 size={18} className="shrink-0 text-error-tinta" aria-hidden />
      <p className="min-w-0 flex-1 basis-64 text-tinta">
        <b className="font-semibold">Eliminar a {u.nombre} definitivamente.</b> No se puede deshacer.
        {conRegistros ? (
          <span className="mt-1 flex flex-wrap items-center gap-2 text-tinta-2">
            <label htmlFor={`dest-${u.id}`}>
              {lista.texto} {lista.uno ? "pasa" : "pasan"} a
            </label>
            <select
              id={`dest-${u.id}`}
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
              className="min-h-11 rounded-full border-0 bg-superficie px-3 py-1.5 text-base text-tinta sm:text-sm"
            >
              {activos.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                  {u.supervisores.some((s) => s.id === a.id) ? " (supervisa)" : a.id === yo.id ? " (tú)" : ""}
                </option>
              ))}
            </select>
          </span>
        ) : (
          <span className="block text-tinta-2">No tiene objetivos, subtareas ni compras.</span>
        )}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={ocupado}
          onClick={() => onEliminar(conRegistros ? destino : null)}
          className="inline-flex items-center gap-1.5 rounded-full bg-error px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 max-sm:min-h-11"
        >
          {ocupado && <LoaderCircle size={14} className="animate-spin" />} Eliminar definitivamente
        </button>
        <button type="button" onClick={onCancelar} className="boton-texto max-sm:min-h-11">Cancelar</button>
      </div>
    </div>
  );
}

export default function Equipo({ empresa, yo }: { empresa: EmpresaPublica; yo: Yo }) {
  const { datos, error, cargando, recargar } = useDatos<{ usuarios: Cuenta[] }>(conEmpresa("/api/admin/usuarios", empresa.clave));
  const { datos: dAdmins } = useDatos<{ admins: AdminLista[] }>("/api/admin/administradores");
  const admins = dAdmins?.admins ?? [];
  const { ocupado, aviso, limpiarAviso, setAviso, ejecutar, toast, cerrarToast } = useAccion({ filasEnToast: true });
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<{ id: string; tipo: "rol" | "desactivar"; rol?: Cuenta["rol"] } | null>(null);
  const disparador = useRef<HTMLElement | null>(null);
  const [editando, setEditando] = useState<{ id: string; sup: string[] } | null>(null);

  const [email, setEmail] = useBorrador(`equipo:${empresa.clave}:email`, "");
  const [nombre, setNombre] = useBorrador(`equipo:${empresa.clave}:nombre`, "");
  const [rol, setRol] = useBorrador<Cuenta["rol"]>(`equipo:${empresa.clave}:rol`, "team");
  const [sup, setSup] = useBorrador<string[]>(`equipo:${empresa.clave}:sup`, [yo.id]);
  const [area, setArea] = useBorrador<AreaGerencia>(`equipo:${empresa.clave}:area`, AREA_POR_DEFECTO);

  const usuarios = datos?.usuarios ?? [];
  const url = (id: string) => conEmpresa(`/api/admin/usuarios/${id}`, empresa.clave);

  const patch = (u: Cuenta, cambios: Record<string, unknown>, texto: string) =>
    ejecutar(u.id, async () => {
      await api(url(u.id), { method: "PATCH", json: cambios });
      await recargar();
      return texto;
    });

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (rol === "team" && sup.length === 0) {
            setAviso({ tipo: "error", texto: "Elige al menos un supervisor" });
            return;
          }
          ejecutar("nuevo", async () => {
            const r = await api<{ pin_inicial: string }>(conEmpresa("/api/admin/usuarios", empresa.clave), {
              method: "POST",
              json: { email, nombre, rol, ...(rol === "team" ? { supervisores: sup } : { area }) },
            });
            await recargar();
            const e2 = email.trim().toLowerCase();
            setEmail("");
            setNombre("");
            setSup([yo.id]);
            return `${e2} agregado a ${empresa.nombre}. Su código inicial es ${r.pin_inicial}; deberá cambiarlo al entrar.`;
          });
        }}
        onInvalidCapture={limpiarAviso}
        className="tarjeta mb-6 space-y-4 p-5"
      >
        <div className="grid gap-3 md:grid-cols-[2fr_2fr_1.2fr_auto] md:items-end">
          <div>
            <label htmlFor="n-email" className="etiqueta">Email ({empresa.dominios.map((d) => "@" + d).join(", ")})</label>
            <input id="n-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`nombre@${empresa.dominios[0]}`} className="campo text-base sm:text-sm" />
          </div>
          <div>
            <label htmlFor="n-nombre" className="etiqueta">Nombre</label>
            <input id="n-nombre" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre Apellido" className="campo text-base sm:text-sm" />
          </div>
          <div>
            <label htmlFor="n-rol" className="etiqueta">Rol</label>
            <select id="n-rol" value={rol} onChange={(e) => setRol(e.target.value as Cuenta["rol"])} className="campo text-base sm:text-sm">
              <option value="team">Equipo</option>
              <option value="executive">Gerencia</option>
            </select>
          </div>
          <button type="submit" disabled={ocupado !== null} className="boton h-[50px] px-5">
            {ocupado === "nuevo" ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Agregar
          </button>
        </div>
        {rol === "team" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="etiqueta mb-0 shrink-0">Supervisado por</span>
            <SelectorSupervisores yoId={yo.id} admins={admins} valor={sup} onCambio={setSup} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="n-area" className="etiqueta mb-0 shrink-0">Área</label>
            <select id="n-area" value={area} onChange={(e) => setArea(e.target.value as AreaGerencia)} className="campo w-auto text-base sm:text-sm">
              {AREAS_GERENCIA.map((a) => <option key={a} value={a}>{NOMBRE_AREA[a]}</option>)}
            </select>
            <p className="text-sm text-tinta-3">
              Gerencia ve el tablero de {empresa.nombre} completo; no tiene supervisores. Finanzas abre con el estado de pago de las compras;
              Administración, con Concepto → cliente.
            </p>
          </div>
        )}
      </form>

      <Aviso aviso={aviso} />
      <Cargando cargando={cargando && !datos} error={error} />

      {usuarios.length > 0 && (
        <div className="tarjeta relative overflow-x-auto @container">
          <table className="tabla tabla-tarjetas md:[&_td]:px-2.5 md:[&_th]:px-2.5 [&_th]:whitespace-nowrap">
            <thead>
              <tr>
                <th>Persona</th>
                <th>Rol</th>
                <th>Supervisado por</th>
                <th>Estado</th>
                <th>Último acceso</th>
                <th className="bg-superficie text-right md:sticky md:right-0">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => {
                const est = estadoCuenta(u);
                const enEdicion = editando?.id === u.id;
                return (
                  <Fragment key={u.id}>
                  <tr className={cx(!u.activo && confirmar !== u.id && "opacity-60")}>
                    <td>
                      <span className="flex items-start gap-2.5">
                        <Avatar nombre={u.nombre} tamano={36} />
                        <span>
                          <NombreEditable
                            nombre={u.nombre}
                            ocupado={ocupado === u.id}
                            deshabilitado={ocupado !== null}
                            onGuardar={(n) => patch(u, { nombre: n }, `Nombre cambiado a ${n.trim()}.`)}
                          />
                          <span className="block text-xs text-tinta-3 [overflow-wrap:anywhere]">{u.email}</span>
                        </span>
                      </span>
                    </td>
                    <td data-etiqueta="Rol">
                      <select
                        aria-label={`Rol de ${u.nombre}`}
                        value={u.rol}
                        disabled={!u.activo || ocupado !== null}
                        onChange={(e) => {
                          limpiarAviso();
                          disparador.current = e.target;
                          setPendiente({ id: u.id, tipo: "rol", rol: e.target.value as Cuenta["rol"] });
                        }}
                        className="min-h-11 rounded-full border-0 bg-suave px-3 py-1.5 text-base text-tinta sm:text-sm"
                      >
                        {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      {u.rol === "executive" && (
                        <select
                          aria-label={`Área de ${u.nombre}`}
                          value={u.area ?? AREA_POR_DEFECTO}
                          disabled={!u.activo || ocupado !== null}
                          onChange={(e) => {
                            limpiarAviso();
                            const a = e.target.value as AreaGerencia;
                            patch(u, { area: a }, `${u.nombre} ahora es de ${NOMBRE_AREA[a]}.`);
                          }}
                          className="mt-1.5 block min-h-11 rounded-full border-0 bg-suave px-3 py-1.5 text-base text-tinta sm:text-sm"
                        >
                          {AREAS_GERENCIA.map((a) => <option key={a} value={a}>{NOMBRE_AREA[a]}</option>)}
                        </select>
                      )}
                    </td>
                    <td data-etiqueta="Supervisado por">
                      {u.rol !== "team" ? (
                        <span className="text-tinta-3">—</span>
                      ) : enEdicion ? (
                        <div className="space-y-2">
                          <SelectorSupervisores yoId={yo.id} admins={admins} valor={editando.sup} onCambio={(v) => setEditando({ id: u.id, sup: v })} />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await patch(u, { supervisores: editando.sup }, `Supervisión de ${u.nombre} actualizada.`);
                                if (ok) setEditando(null);
                              }}
                              className="rounded-full bg-marca px-3 py-1 text-xs font-semibold text-white max-sm:min-h-11"
                            >
                              Guardar
                            </button>
                            <button type="button" onClick={() => setEditando(null)} className="boton-texto px-2.5 py-1 text-xs max-sm:min-h-11">Cancelar</button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!u.activo}
                          onClick={() => {
                            limpiarAviso();
                            setEditando({ id: u.id, sup: u.supervisores.map((s) => s.id) });
                          }}
                          className="group flex flex-wrap items-center gap-1 text-left max-sm:min-h-11"
                        >
                          {u.supervisores.length === 0 ? (
                            <span className="text-alerta-tinta">Sin supervisor</span>
                          ) : (
                            u.supervisores.map((s) => (
                              <span key={s.id} className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium", s.id === yo.id ? "bg-marca-suave text-marca-tinta" : "bg-suave text-tinta-2")}>
                                {s.id === yo.id ? "Yo" : s.nombre}
                              </span>
                            ))
                          )}
                          {u.activo ? <Pencil size={13} className="text-tinta-3 group-hover:text-marca" /> : null}
                        </button>
                      )}
                    </td>
                    <td data-etiqueta="Estado">
                      <span className={cx("chip", est.clase)}>
                        {est.texto === "Bloqueada" && <Lock size={10} />}
                        {est.texto}
                      </span>
                    </td>
                    <td data-etiqueta="Último acceso" className="whitespace-nowrap text-tinta-3">{fechaHora(u.ultimo_acceso)}</td>
                    <td className="bg-superficie md:sticky md:right-0 md:shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.12)]">
                      <div className="flex flex-wrap items-center gap-2 md:max-w-36 md:justify-end">
                        {ocupado === u.id && <LoaderCircle size={14} className="mr-1 animate-spin text-tinta-3" />}
                        {u.activo ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Resetear código de ${u.nombre}`}
                              aria-describedby={`d-reset-${u.id}`}
                              disabled={ocupado !== null}
                              onClick={() => patch(u, { resetear_pin: true }, `Código de ${u.email} reseteado; deberá cambiarlo al ingresar.`)}
                              className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                            >
                              <RotateCcw size={13} /> Resetear código
                            </button>
                            <span id={`d-reset-${u.id}`} className="sr-only">Vuelve al código inicial y cierra sus sesiones</span>
                            <button
                              type="button"
                              aria-label={`Desactivar ${u.nombre}`}
                              aria-describedby={`d-desact-${u.id}`}
                              disabled={ocupado !== null}
                              onClick={(e) => {
                                limpiarAviso();
                                disparador.current = e.currentTarget;
                                setPendiente({ id: u.id, tipo: "desactivar" });
                              }}
                              className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                            >
                              <Ban size={13} /> Desactivar
                            </button>
                            <span id={`d-desact-${u.id}`} className="sr-only">Sin acceso, conserva todo; se puede reactivar</span>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={ocupado !== null}
                            aria-label={`Reactivar ${u.nombre}`}
                            onClick={() => patch(u, { activo: true, resetear_pin: true }, `${u.email} reactivada con código inicial.`)}
                            className="min-h-11 rounded-full px-3 py-1 text-xs font-semibold text-marca-tinta hover:bg-marca-suave"
                          >
                            Reactivar
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={ocupado !== null}
                          aria-expanded={confirmar === u.id}
                          aria-label={`Eliminar ${u.nombre}`}
                          onClick={() => setConfirmar(confirmar === u.id ? null : u.id)}
                          className={cx(
                            "inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium",
                            confirmar === u.id ? "bg-error-fondo text-error-tinta" : "text-tinta-2 hover:bg-error-fondo hover:text-error-tinta",
                          )}
                        >
                          <Trash2 size={13} /> Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                  {pendiente?.id === u.id && (
                    <tr>
                      <td colSpan={6}>
                        <div className="md:sticky md:left-0 md:w-[calc(100cqw-1.25rem)] md:max-w-full">
                        <ConfirmarEnLinea
                          etiqueta={pendiente.tipo === "rol" ? `Cambiar a ${ROLES[pendiente.rol!]}` : "Desactivar"}
                          ocupado={ocupado === u.id}
                          disparador={disparador}
                          onCancelar={() => setPendiente(null)}
                          onConfirmar={async () => {
                            const p = pendiente;
                            const ok =
                              p.tipo === "rol"
                                ? await patch(u, { rol: p.rol }, `Rol de ${u.email} actualizado. Sus sesiones abiertas se cerraron.`)
                                : await patch(u, { activo: false }, `${u.email} desactivada: ya no puede ingresar. Sus registros se conservan.`);
                            if (ok) setPendiente(null);
                          }}
                        >
                          {pendiente.tipo === "rol" ? (
                            <p>
                              <b className="font-semibold">Pasar a {u.nombre} a {ROLES[pendiente.rol!]}.</b> Cerrará sus sesiones y quitará sus supervisores
                              {pendiente.rol === "team" ? "; tú pasarás a supervisarla." : "."}
                            </p>
                          ) : (
                            <p>
                              <b className="font-semibold">Desactivar a {u.nombre}.</b> Perderá el acceso; al reactivarla tendrá que usar el código inicial.
                            </p>
                          )}
                        </ConfirmarEnLinea>
                        </div>
                      </td>
                    </tr>
                  )}
                  {confirmar === u.id && (
                    <tr>
                      <td colSpan={6}>
                        <div className="md:sticky md:left-0 md:w-[calc(100cqw-1.25rem)] md:max-w-full">
                        <ConfirmarEliminacion
                          u={u}
                          admins={admins}
                          yo={yo}
                          ocupado={ocupado === u.id}
                          onCancelar={() => setConfirmar(null)}
                          onEliminar={(asignarA) =>
                            ejecutar(u.id, async () => {
                              const r = await api<{ objetivos: number; subtareas: number; compras: number; asignado_a: string | null }>(
                                conEmpresa(`/api/admin/usuarios/${u.id}`, empresa.clave, asignarA ? { asignar_a: asignarA } : {}),
                                { method: "DELETE" },
                              );
                              setConfirmar(null);
                              await recargar();
                              const l = listaDeRegistros(r);
                              return r.asignado_a
                                ? `${u.email} eliminada. ${l.texto} ${l.uno ? "quedó" : "quedaron"} a nombre de ${r.asignado_a}.`
                                : `${u.email} eliminada.`;
                            })
                          }
                        />
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <AvisoFila toast={toast} onCerrar={cerrarToast} />
      {datos && usuarios.length === 0 && (
        <p className="tarjeta px-6 py-10 text-center text-sm text-tinta-3">{empresa.nombre} aún no tiene cuentas. Agrega la primera arriba.</p>
      )}
    </div>
  );
}
