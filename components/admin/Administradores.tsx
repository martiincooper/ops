"use client";

import { Ban, LoaderCircle, Lock, RotateCcw, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmarEnLinea } from "@/components/ConfirmarEnLinea";
import { Avatar } from "@/components/ui";
import { api, cx } from "@/lib/cliente";
import { NombreEditable } from "./NombreEditable";
import { instanteAlmacenado } from "@/lib/tiempo";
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
  if (a.bloqueado_hasta && instanteAlmacenado(a.bloqueado_hasta) > new Date()) return { texto: "Bloqueado", clase: "text-error-tinta bg-error-fondo" };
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
  const pendiente = admins.find((x) => x.id === confirmar && x.id !== yo.id);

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
            const r = await api<{ pin_inicial: string }>("/api/admin/administradores", { method: "POST", json: { email, nombre } });
            await recargar();
            const e2 = email.trim().toLowerCase();
            setEmail("");
            setNombre("");
            return `${e2} es administrador. Su código inicial es ${r.pin_inicial}; deberá cambiarlo al entrar. Asígnale supervisados en Equipo.`;
          });
        }}
        onInvalidCapture={limpiarAviso}
        className="tarjeta mb-6 grid gap-3 p-5 md:grid-cols-[2fr_2fr_auto] md:items-end"
      >
        <div>
          <label htmlFor="a-email" className="etiqueta">Email (cualquier dominio)</label>
          <input id="a-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@dominio.com" className="campo text-base sm:text-sm" />
        </div>
        <div>
          <label htmlFor="a-nombre" className="etiqueta">Nombre</label>
          <input id="a-nombre" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre Apellido" className="campo text-base sm:text-sm" />
        </div>
        <button type="submit" disabled={ocupado !== null} className="boton h-[50px] px-5">
          {ocupado === "nuevo" ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Agregar administrador
        </button>
      </form>

      <Aviso aviso={aviso} />
      <Cargando cargando={cargando && !datos} error={error} />
      {admins.length > 0 && (
        <div className="tarjeta relative overflow-x-auto @container">
          <table className="tabla tabla-tarjetas md:[&_td]:px-2.5 md:[&_th]:px-2.5 [&_th]:whitespace-nowrap">
            <thead>
              <tr>
                <th>Administrador</th>
                <th>Estado</th>
                <th className="text-right">Supervisados</th>
                <th>Último acceso</th>
                <th className="bg-superficie text-right md:sticky md:right-0">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => {
                const est = estado(a);
                const soyYo = a.id === yo.id;
                return (
                  <tr key={a.id} className={cx(!a.activo && "opacity-60")}>
                    <td>
                      <span className="flex items-start gap-2.5">
                        <Avatar nombre={a.nombre} tamano={36} />
                        <span>
                          <NombreEditable
                            nombre={a.nombre}
                            ocupado={ocupado === a.id}
                            deshabilitado={ocupado !== null}
                            onGuardar={(n) => patch(a, { nombre: n }, `Nombre cambiado a ${n.trim()}.`)}
                          >
                            {soyYo && <span className="ml-1 font-normal text-tinta-3">(tú)</span>}
                          </NombreEditable>
                          <span className="block text-xs text-tinta-3 [overflow-wrap:anywhere]">{a.email}</span>
                        </span>
                      </span>
                    </td>
                    <td data-etiqueta="Estado">
                      <span className={cx("chip", est.clase)}>
                        {est.texto === "Bloqueado" && <Lock size={10} />}
                        {est.texto}
                      </span>
                    </td>
                    <td data-etiqueta="Supervisados" className="text-tinta-2 md:text-right">{a.supervisados}</td>
                    <td data-etiqueta="Último acceso" className="whitespace-nowrap text-tinta-3">{fechaHora(a.ultimo_acceso)}</td>
                    <td className="bg-superficie md:sticky md:right-0 md:shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.12)]">
                      {soyYo && <p className="text-right text-xs text-tinta-3">No puedes desactivarte ni eliminarte</p>}
                      {!soyYo && (
                        <div className="flex flex-wrap items-center gap-2 md:max-w-36 md:justify-end">
                          {ocupado === a.id && <LoaderCircle size={14} className="mr-1 animate-spin text-tinta-3" />}
                          {a.activo ? (
                            <>
                              <button
                                type="button"
                                disabled={ocupado !== null}
                                aria-label={`Resetear código de ${a.nombre}`}
                                onClick={() => patch(a, { resetear_pin: true }, `Código de ${a.email} reseteado.`)}
                                className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                              >
                                <RotateCcw size={13} /> Resetear código
                              </button>
                              <button
                                type="button"
                                disabled={ocupado !== null}
                                onClick={() => patch(a, { activo: false }, `${a.email} desactivado: ya no puede ingresar.`)}
                                aria-label={`Desactivar ${a.nombre}`}
                                aria-describedby={`d-desact-${a.id}`}
                                className="boton-texto min-h-11 px-2.5 py-1 text-xs"
                              >
                                <Ban size={13} /> Desactivar
                              </button>
                              <span id={`d-desact-${a.id}`} className="sr-only">Sin acceso; se puede reactivar</span>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={ocupado !== null}
                              aria-label={`Reactivar ${a.nombre}`}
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
                            aria-label={`Eliminar ${a.nombre}`}
                            className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-medium text-tinta-2 hover:bg-error-fondo hover:text-error-tinta"
                          >
                            <Trash2 size={13} /> Eliminar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pendiente && (
        <div className="mt-4">
          <ConfirmarEnLinea
            key={pendiente.id}
            etiqueta="Eliminar definitivamente"
            ocupado={ocupado === pendiente.id}
            disparador={disparador}
            onCancelar={() => setConfirmar(null)}
            onConfirmar={() => {
              if (pendiente.exclusivos.length > 0 && !reemplazo) {
                limpiarAviso();
                setErrorReemplazo(true);
                return;
              }
              ejecutar(pendiente.id, async () => {
                await api(`/api/admin/administradores/${pendiente.id}`, {
                  method: "DELETE",
                  ...(pendiente.exclusivos.length > 0 ? { json: { reemplazo } } : {}),
                });
                setConfirmar(null);
                await recargar();
                const nuevo = admins.find((x) => x.id === reemplazo);
                return `${pendiente.email} eliminado definitivamente${nuevo ? `; ${nuevo.nombre} supervisa ahora a sus supervisados exclusivos` : "; sus supervisiones se quitaron"} (las validaciones que hizo conservan su nombre).`;
              });
            }}
          >
            <p className="font-semibold">¿Eliminar definitivamente a {pendiente.nombre}?</p>
            {pendiente.exclusivos.length > 0 ? (
              <>
                <p>
                  {pendiente.exclusivos.length === 1 ? "1 integrante quedará sin supervisor" : `${pendiente.exclusivos.length} integrantes quedarán sin supervisor`}:{" "}
                  {pendiente.exclusivos.map((x) => x.nombre).join(", ")}. Elige quién los supervisa.
                </p>
                <label htmlFor={`reemplazo-${pendiente.id}`} className="etiqueta">Nuevo supervisor</label>
                <select
                  id={`reemplazo-${pendiente.id}`}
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
                    .filter((x) => x.id !== pendiente.id && x.activo)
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
        </div>
      )}
      <AvisoFila toast={toast} onCerrar={cerrarToast} />
    </div>
  );
}
