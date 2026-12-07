"use client";

import { Ban, LoaderCircle, Lock, RotateCcw, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import { Avatar } from "@/components/ui";
import { api, cx } from "@/lib/cliente";
import { Aviso, AvisoFila, Cargando, fechaHora, useAccion, useDatos, type Yo } from "./comun";

interface Admin {
  id: string;
  nombre: string;
  email: string;
  activo: number;
  debe_cambiar_pin: number;
  ultimo_acceso: string | null;
  bloqueado_hasta: string | null;
  supervisados: number;
  exclusivos: { empresa: string; id: string; nombre: string }[];
}

function estado(a: Admin) {
  if (!a.activo) return { texto: "Desactivado", clase: "text-tinta-3 bg-suave" };
  if (a.bloqueado_hasta && new Date(a.bloqueado_hasta) > new Date()) return { texto: "Bloqueado", clase: "text-error-tinta bg-error-fondo" };
  if (a.debe_cambiar_pin) return { texto: "Sin primer ingreso", clase: "text-alerta-tinta bg-alerta-fondo" };
  return { texto: "Activo", clase: "text-ok-tinta bg-ok-fondo" };
}

export default function Administradores({ yo }: { yo: Yo }) {
  const { datos, error, cargando, recargar } = useDatos<{ admins: Admin[] }>("/api/admin/administradores");
  const { ocupado, aviso, limpiarAviso, ejecutar, toast, cerrarToast } = useAccion({ filasEnToast: true });
  const [email, setEmail] = useState("");
  const [nombre, setNombre] = useState("");
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [reemplazo, setReemplazo] = useState("");
  const [errorReemplazo, setErrorReemplazo] = useState(false);
  const disparador = useRef<HTMLButtonElement>(null);
  const admins = datos?.admins ?? [];

  const patch = (a: Admin, cambios: Record<string, unknown>, texto: string) =>
    ejecutar(a.id, async () => {
      await api(`/api/admin/administradores/${a.id}`, { method: "PATCH", json: cambios });
      await recargar();
      return texto;
    });

  return (
    <div>
      <p className="tarjeta mb-6 flex items-start gap-3 px-5 py-4 text-sm text-tinta-2">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-marca" />
        Los administradores (jefatura intermedia) usan este mismo tablero: cambian de empresa con el selector, gestionan
        cuentas y proyectos de ambas, validan compras y supervisan a los integrantes que se les asignen. El email puede ser de
        cualquier dominio.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar("nuevo", async () => {
            await api("/api/admin/administradores", { method: "POST", json: { email, nombre } });
            await recargar();
            const e2 = email.trim().toLowerCase();
            setEmail("");
            setNombre("");
            return `${e2} es administrador. Ingresa con el código inicial y deberá cambiarlo. Asígnale supervisados en Equipo.`;
          });
        }}
        onInvalidCapture={limpiarAviso}
        className="tarjeta mb-6 grid gap-3 p-5 md:grid-cols-[2fr_2fr_auto] md:items-end"
      >
        <div>
          <label htmlFor="a-email" className="etiqueta">Email (cualquier dominio)</label>
          <input id="a-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@dominio.com" className="campo text-sm" />
        </div>
        <div>
          <label htmlFor="a-nombre" className="etiqueta">Nombre</label>
          <input id="a-nombre" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre Apellido" className="campo text-sm" />
        </div>
        <button type="submit" disabled={ocupado !== null} className="boton h-[50px] px-5">
          {ocupado === "nuevo" ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Agregar administrador
        </button>
      </form>

      <Aviso aviso={aviso} />
      <Cargando cargando={cargando && !datos} error={error} />
      {admins.length > 0 && (
        <div className="tarjeta overflow-x-auto">
          <table className="tabla">
            <thead>
              <tr>
                <th>Administrador</th>
                <th>Estado</th>
                <th className="text-right">Supervisados</th>
                <th>Último acceso</th>
                <th className="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => {
                const est = estado(a);
                const soyYo = a.id === yo.id;
                return (
                  <Fragment key={a.id}>
                  <tr className={cx(!a.activo && "opacity-60")}>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <Avatar nombre={a.nombre} tamano={36} />
                        <span>
                          <span className="block font-semibold text-tinta">
                            {a.nombre}
                            {soyYo && <span className="ml-1 font-normal text-tinta-3">(tú)</span>}
                          </span>
                          <span className="block text-xs text-tinta-3">{a.email}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className={cx("chip", est.clase)}>
                        {est.texto === "Bloqueado" && <Lock size={10} />}
                        {est.texto}
                      </span>
                    </td>
                    <td className="text-right text-tinta-2">{a.supervisados}</td>
                    <td className="text-tinta-3">{fechaHora(a.ultimo_acceso)}</td>
                    <td>
                      {soyYo && <p className="text-right text-xs text-tinta-3">No puedes desactivarte ni eliminarte</p>}
                      {!soyYo && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {ocupado === a.id && <LoaderCircle size={14} className="mr-1 animate-spin text-tinta-3" />}
                          {a.activo ? (
                            <>
                              <button
                                type="button"
                                disabled={ocupado !== null}
                                onClick={() => patch(a, { resetear_pin: true }, `Código de ${a.email} reseteado.`)}
                                className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                              >
                                <RotateCcw size={13} /> Resetear código
                              </button>
                              <button
                                type="button"
                                disabled={ocupado !== null}
                                onClick={() => patch(a, { activo: false }, `${a.email} desactivado: ya no puede ingresar.`)}
                                title="Sin acceso; se puede reactivar"
                                className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                              >
                                <Ban size={13} /> Desactivar
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={ocupado !== null}
                              onClick={() => patch(a, { activo: true, resetear_pin: true }, `${a.email} reactivado con código inicial.`)}
                              className="min-h-11 rounded-full px-3 py-1 text-xs font-semibold text-marca-tinta hover:bg-marca-suave"
                            >
                              Reactivar
                            </button>
                          )}
                          <button
                            ref={confirmar === a.id ? disparador : undefined}
                            type="button"
                            disabled={ocupado !== null}
                            onClick={() => {
                              setReemplazo("");
                              setConfirmar(confirmar === a.id ? null : a.id);
                            }}
                            aria-expanded={confirmar === a.id}
                            className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-medium text-tinta-2 hover:bg-error-fondo hover:text-error-tinta"
                          >
                            <Trash2 size={13} /> Eliminar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                  {confirmar === a.id && !soyYo && (
                    <tr>
                      <td colSpan={5}>
                        <ConfirmarEnLinea
                          etiqueta="Eliminar definitivamente"
                          ocupado={ocupado === a.id}
                          disparador={disparador}
                          onCancelar={() => setConfirmar(null)}
                          onConfirmar={() => {
                            if (a.exclusivos.length > 0 && !reemplazo) {
                              limpiarAviso();
                              setErrorReemplazo(true);
                              return;
                            }
                            ejecutar(a.id, async () => {
                              await api(`/api/admin/administradores/${a.id}`, {
                                method: "DELETE",
                                ...(a.exclusivos.length > 0 ? { json: { reemplazo } } : {}),
                              });
                              setConfirmar(null);
                              await recargar();
                              const nuevo = admins.find((x) => x.id === reemplazo);
                              return `${a.email} eliminado definitivamente${nuevo ? `; ${nuevo.nombre} supervisa ahora a sus supervisados exclusivos` : "; sus supervisiones se quitaron"} (las validaciones que hizo conservan su nombre).`;
                            });
                          }}
                        >
                          <p className="font-semibold">¿Eliminar definitivamente a {a.nombre}?</p>
                          {a.exclusivos.length > 0 ? (
                            <>
                              <p>
                                {a.exclusivos.length === 1 ? "1 integrante quedará sin supervisor" : `${a.exclusivos.length} integrantes quedarán sin supervisor`}:{" "}
                                {a.exclusivos.map((x) => x.nombre).join(", ")}. Elige quién los supervisa.
                              </p>
                              <label htmlFor={`reemplazo-${a.id}`} className="etiqueta">Nuevo supervisor</label>
                              <select
                                id={`reemplazo-${a.id}`}
                                value={reemplazo}
                                onChange={(e) => {
                                  setReemplazo(e.target.value);
                                  setErrorReemplazo(false);
                                }}
                                aria-invalid={errorReemplazo && !reemplazo}
                                className="campo min-h-11 text-base sm:text-sm"
                              >
                                <option value="">Elegir administrador…</option>
                                {admins
                                  .filter((x) => x.id !== a.id && x.activo)
                                  .map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.nombre}{x.id === yo.id ? " (tú)" : ""}
                                    </option>
                                  ))}
                              </select>
                              {errorReemplazo && !reemplazo && <p className="text-error-tinta">Elige un administrador para continuar.</p>}
                            </>
                          ) : (
                            <p>Nadie quedará sin supervisor. Sus supervisiones se quitan; las validaciones que hizo conservan su nombre.</p>
                          )}
                        </ConfirmarEnLinea>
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
    </div>
  );
}
