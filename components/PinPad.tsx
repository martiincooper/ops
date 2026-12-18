"use client";

import { Delete } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cx } from "@/lib/cliente";

interface Props {
  titulo: string;
  subtitulo?: string;
  /** Se llama al completar 6 dígitos. */
  onCompleto: (pin: string) => void;
  ocupado?: boolean;
  error?: string | null;
  /** Cambiar este valor limpia el teclado y dispara la animación de error. */
  reinicio?: number;
  /** «current-password» para el código existente, «new-password» al crear uno. */
  autoComplete?: "current-password" | "new-password";
}

const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "borrar"];

export default function PinPad({ titulo, subtitulo, onCompleto, ocupado, error, reinicio = 0, autoComplete = "current-password" }: Props) {
  const [pin, setPin] = useState("");
  const [temblor, setTemblor] = useState(false);

  useEffect(() => {
    setPin("");
    if (reinicio > 0 && error) {
      setTemblor(true);
      const t = setTimeout(() => setTemblor(false), 400);
      return () => clearTimeout(t);
    }
  }, [reinicio, error]);

  const pulsar = useCallback(
    (tecla: string) => {
      if (ocupado) return;
      if (tecla === "borrar") return setPin((p) => p.slice(0, -1));
      setPin((p) => (p.length >= 6 ? p : p + tecla));
    },
    [ocupado],
  );

  // Envía una sola vez por código completo, aunque el padre se vuelva a renderizar.
  const onCompletoRef = useRef(onCompleto);
  onCompletoRef.current = onCompleto;
  const enviado = useRef(false);
  useEffect(() => {
    if (pin.length !== 6) {
      enviado.current = false;
      return;
    }
    if (enviado.current) return;
    const t = setTimeout(() => {
      enviado.current = true;
      onCompletoRef.current(pin);
    }, 120); // deja ver el sexto punto antes de enviar
    return () => clearTimeout(t);
  }, [pin]);

  const entrada = useRef<HTMLInputElement>(null);
  const llenar = useCallback(
    (texto: string) => {
      if (ocupado) return;
      setPin(texto.replace(/\D/g, "").slice(0, 6));
    },
    [ocupado],
  );

  // Foco en el campo oculto (en táctil no, para no tapar el teclado propio con el del sistema)
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) entrada.current?.focus({ preventScroll: true });
  }, [reinicio]);

  // Teclado físico (escritorio) cuando el campo oculto no tiene el foco, y pegado de respaldo
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.target === entrada.current) return;
      if (/^\d$/.test(e.key)) pulsar(e.key);
      else if (e.key === "Backspace") pulsar("borrar");
    };
    const pegar = (e: ClipboardEvent) => {
      if (e.target === entrada.current) return;
      const texto = e.clipboardData?.getData("text") ?? "";
      if (/\d/.test(texto)) llenar(texto);
    };
    window.addEventListener("keydown", h);
    window.addEventListener("paste", pegar);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener("paste", pegar);
    };
  }, [pulsar, llenar]);

  return (
    <div className="flex flex-col items-center">
      <input
        ref={entrada}
        type="text"
        inputMode="numeric"
        autoComplete={autoComplete}
        maxLength={6}
        value={pin}
        readOnly={ocupado}
        onChange={(e) => llenar(e.target.value)}
        onPaste={(e) => {
          e.preventDefault();
          llenar(e.clipboardData.getData("text"));
        }}
        aria-label="Código de 6 dígitos"
        className="sr-only"
      />
      <p className="text-xl font-semibold text-tinta">{titulo}</p>
      {subtitulo && <p className="mt-1 text-center text-sm text-tinta-3">{subtitulo}</p>}

      <div
        className={cx("mt-7 flex gap-3.5 [@media(max-height:700px)]:mt-4", temblor && "animate-temblor")}
        role="status"
        aria-label={`${pin.length} de 6 dígitos ingresados`}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            className={cx(
              "h-3.5 w-3.5 rounded-full transition-all duration-150",
              i < pin.length ? (error && temblor ? "scale-110 bg-error" : "scale-110 bg-marca") : "bg-linea",
            )}
          />
        ))}
      </div>

      <p role="alert" className={cx("mt-4 min-h-5 text-center text-sm [@media(max-height:700px)]:mt-2", error ? "text-error-tinta" : "text-transparent")}>{error || "·"}</p>

      <div className="mt-4 grid grid-cols-3 gap-x-6 gap-y-4 [@media(max-height:700px)]:gap-x-4 [@media(max-height:700px)]:gap-y-2">
        {TECLAS.map((t, i) =>
          t === "" ? (
            <span key={i} />
          ) : (
            <button
              key={i}
              type="button"
              disabled={ocupado}
              onClick={() => pulsar(t)}
              aria-label={t === "borrar" ? "Borrar" : t}
              className={cx(
                "flex h-[72px] w-[72px] [@media(max-height:700px)]:h-16 [@media(max-height:700px)]:w-16 select-none items-center justify-center rounded-full text-2xl font-medium transition active:scale-95 disabled:opacity-40",
                t === "borrar"
                  ? "text-tinta-3 hover:bg-superficie/60"
                  : "bg-superficie text-tinta shadow-tarjeta hover:bg-marca-suave active:bg-marca-suave",
              )}
            >
              {t === "borrar" ? <Delete size={24} /> : t}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
