"use client";

import { ArrowLeft, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Marca from "@/components/Marca";
import PinPad from "@/components/PinPad";
import { ErrorApi, api } from "@/lib/cliente";

export default function Login({ dominios }: { dominios: string[] }) {
  const [email, setEmail] = useState("");
  const [paso, setPaso] = useState<"email" | "pin">("email");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reinicio, setReinicio] = useState(0);
  // /login?portal=gerencia: portal gerencial · /login?portal=admin: «Acceso Administrador»
  const [portal, setPortal] = useState<"gerencia" | "admin" | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("portal");
    setPortal(p === "gerencia" || p === "admin" ? p : null);
  }, []);

  const enviarPin = useCallback(
    async (pin: string) => {
      setOcupado(true);
      setError(null);
      try {
        const r = await api<{ redirigir: string }>("/api/auth/login", { method: "POST", json: { email, pin } });
        let destino = r.redirigir;
        if (portal && destino !== "/cambiar-pin") {
          if (portal === "gerencia") destino = "/gerencia";
          else destino = destino === "/admin" ? "/admin?vista=chat" : "/gerencia?aviso=sin-admin";
        }
        window.location.href = destino;
      } catch (e) {
        const err = e as ErrorApi;
        setError(err.message);
        setReinicio((n) => n + 1);
        setOcupado(false);
      }
    },
    [email, portal],
  );

  return (
    <main className="flex min-h-dvh items-start justify-center px-4 pb-10 pt-[max(env(safe-area-inset-top),2.5rem)] [@media(max-height:700px)]:pb-4 [@media(max-height:700px)]:pt-4 sm:items-center sm:pt-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center [@media(max-height:700px)]:mb-3">
          <Marca empresa={portal === "gerencia" ? "Datasheq" : undefined} />
        </div>

        <div className="tarjeta px-6 py-8 sm:px-8 [@media(max-height:700px)]:py-4">
          {paso === "email" ? (
            <form
              className="animate-aparecer space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Ingresa un email válido");
                setEmail(email.trim().toLowerCase());
                setError(null);
                setPaso("pin");
              }}
            >
              <div>
                <h1 className="text-2xl font-semibold text-tinta">
                  {portal === "admin" ? "Acceso Administrador" : portal === "gerencia" ? "Portal gerencial" : "Ingresar"}
                </h1>
                <p className="mt-1 text-sm text-tinta-3">
                  {portal === "admin"
                    ? `Ingresa con tus credenciales de administrador para ver el historial, las salas y los Issues de GitHub.`
                    : portal
                      ? `Uso exclusivo para gerencia de Datasheq. Ingresa con tu email y tu código de 6 dígitos.`
                      : "Con tu email de trabajo y tu código de 6 dígitos."}
                </p>
              </div>
              <div>
                <label htmlFor="email" className="etiqueta">Email de trabajo</label>
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@datasheq.com"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "email-ayuda email-error" : "email-ayuda"}
                  className="campo"
                />
                <p id="email-ayuda" className="mt-1.5 text-sm text-tinta-3">
                  Usa tu email {dominios.map((d) => `@${d}`).join(" o ")}
                </p>
              </div>
              {error && <p id="email-error" role="alert" className="rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta">{error}</p>}
              <button type="submit" className="boton-primario">Continuar</button>
              <p className="text-center text-sm text-tinta-3">
                ¿Primer ingreso? Usa el código inicial que te entregó tu jefatura; se te pedirá cambiarlo.
              </p>
              {portal && (
                <p className="text-center text-sm">
                  <a href={portal === "admin" ? "/login?portal=gerencia" : "/login?portal=admin"} className="font-semibold text-marca-tinta hover:underline">
                    {portal === "admin" ? "Volver al ingreso del portal gerencial" : "Acceso Administrador"}
                  </a>
                </p>
              )}
            </form>
          ) : (
            <div className="animate-aparecer">
              <button
                type="button"
                onClick={() => {
                  setPaso("email");
                  setError(null);
                }}
                aria-label={`Cambiar email (${email})`}
                className="boton-texto -ml-3 mb-4 [@media(max-height:700px)]:mb-1"
              >
                <ArrowLeft size={16} /> {email}
              </button>
              <PinPad titulo="Ingresa tu código" subtitulo="6 dígitos" onCompleto={enviarPin} ocupado={ocupado} error={error} reinicio={reinicio} />
              {ocupado && (
                <p className="mt-6 flex items-center justify-center gap-2 text-sm text-tinta-3">
                  <LoaderCircle size={16} className="animate-spin" /> Verificando…
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
