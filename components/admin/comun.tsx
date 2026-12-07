"use client";

import { LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Toast, { type AvisoToast } from "@/components/Toast";
import { ErrorApi, api, cx } from "@/lib/cliente";
import { fechaHoraSantiago, fechaNegocio } from "@/lib/tiempo";
import { conParametros } from "@/lib/urlAdmin";

export interface EmpresaPublica {
  clave: string;
  nombre: string;
  dominios: string[];
}

export interface Yo {
  id: string;
  nombre: string;
  email: string;
}

export type Alcance = "mios" | "todos";

export function conEmpresa(ruta: string, empresa: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ empresa, ...extra });
  return `${ruta}${ruta.includes("?") ? "&" : "?"}${q.toString()}`;
}

/** Carga JSON de la API y permite recargar. Cambiar `url` vuelve a cargar. */
export function useDatos<T>(url: string) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const recargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      setDatos(await api<T>(url));
    } catch (e) {
      setError((e as ErrorApi).message);
    } finally {
      setCargando(false);
    }
  }, [url]);
  useEffect(() => {
    recargar();
  }, [recargar]);
  return { datos, error, cargando, recargar };
}

export type AvisoTipo = { tipo: "ok" | "error"; texto: string } | null;

export function Aviso({ aviso }: { aviso: AvisoTipo }) {
  if (!aviso) return null;
  return (
    <p
      role="status"
      className={cx(
        "mb-4 rounded-2xl px-4 py-3 text-sm",
        aviso.tipo === "ok" ? "bg-ok-fondo text-ok-tinta" : "bg-error-fondo text-error-tinta",
      )}
    >
      {aviso.texto}
    </p>
  );
}

export function Cargando({ cargando, error }: { cargando: boolean; error: string | null }) {
  if (error) return <p className="rounded-2xl bg-error-fondo px-4 py-3 text-sm text-error-tinta">{error}</p>;
  if (!cargando) return null;
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-tinta-3">
      <LoaderCircle size={16} className="animate-spin" /> Cargando…
    </p>
  );
}

/** Mensaje de lista vacía dentro de una tarjeta. */
export function Vacio({ children }: { children: React.ReactNode }) {
  return <div className="tarjeta px-6 py-10 text-center text-sm text-tinta-3">{children}</div>;
}

/** Botón de un estado vacío: quita el filtro activo (o cambia de alcance) en un clic. */
export function AccionVacio({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="boton-suave mx-1 mt-4 min-h-11">
      {children}
    </button>
  );
}

/** Escribe parámetros en la URL actual sin recargar (null quita el parámetro). `replace` no suma entradas al historial; `push` sí. */
export function escribirUrl(cambios: Record<string, string | null | undefined>, modo: "replace" | "push" = "replace") {
  const q = conParametros(window.location.search, cambios);
  const nueva = window.location.pathname + (q ? `?${q}` : "");
  if (nueva === window.location.pathname + window.location.search) return;
  if (modo === "push") window.history.pushState(null, "", nueva);
  else window.history.replaceState(null, "", nueva);
}

/**
 * Ejecuta una acción con estado ocupado + aviso (banner). Con `filasEnToast`, el formulario de alta («nuevo») informa en un banner junto al
 * formulario; toda otra acción (de fila) informa en el toast fijo, visible a cualquier scroll.
 */
export function useAccion({ filasEnToast = false }: { filasEnToast?: boolean } = {}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<AvisoTipo>(null);
  const [toast, setToast] = useState<AvisoToast | null>(null);
  const cerrarToast = useCallback(() => setToast(null), []);
  const limpiarAviso = useCallback(() => setAviso(null), []);
  const ejecutar = useCallback(async (clave: string, fn: () => Promise<string | void>) => {
    const enFormulario = !filasEnToast || clave === "nuevo";
    setOcupado(clave);
    setAviso(null);
    setToast(null);
    try {
      const t = await fn();
      if (t) (enFormulario ? setAviso({ tipo: "ok", texto: t }) : setToast({ texto: t }));
      return true;
    } catch (e) {
      const texto = (e as ErrorApi).message;
      if (enFormulario) setAviso({ tipo: "error", texto });
      else setToast({ texto, tono: "error" });
      return false;
    } finally {
      setOcupado(null);
    }
  }, []);
  return { ocupado, aviso, setAviso, limpiarAviso, ejecutar, toast, cerrarToast };
}

export const fechaHora = fechaHoraSantiago;
export const fechaDia = fechaNegocio;

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function diaCorto(f: string) {
  const [y, m, d] = f.split("-").map(Number);
  return { dia: DIAS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()], num: d, mes: MESES[m - 1] };
}

/** Toast fijo de las acciones de fila de un panel; se alimenta de `useAccion`. */
export function AvisoFila({ toast, onCerrar }: { toast: AvisoToast | null; onCerrar: () => void }) {
  return <Toast aviso={toast} onCerrar={onCerrar} />;
}
