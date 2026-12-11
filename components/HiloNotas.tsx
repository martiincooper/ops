"use client";

import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ErrorApi, api, cx } from "@/lib/cliente";
import type { MensajeSubtarea } from "@/lib/gantt";
import { fechaHoraSantiago } from "@/lib/tiempo";

/** Largo máximo de un mensaje (igual que MAX_MENSAJE en lib/gantt, que no se importa aquí porque arrastra módulos de servidor). */
const MAX = 500;

/**
 * Hilo de notas de una subtarea, como chat: la jefatura escribe y la persona asignada responde.
 * Los mensajes del lado de quien mira van a la derecha. `url` recibe el POST { texto } del mensaje nuevo.
 * Dentro de un contenedor con alto fijo, la lista se desplaza y el campo queda abajo.
 */
export default function HiloNotas({
  mensajes,
  url,
  soyJefatura,
  idCampo,
  etiqueta,
  vacio,
  enviar = "Enviar",
  autoFocus = false,
  onEnviado,
}: {
  mensajes: MensajeSubtarea[];
  url: string;
  soyJefatura: boolean;
  idCampo: string;
  /** Nombre accesible del campo; se muestra como texto de ayuda dentro de él. */
  etiqueta: string;
  /** Texto cuando aún no hay mensajes. */
  vacio?: string;
  enviar?: string;
  autoFocus?: boolean;
  onEnviado: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lista = useRef<HTMLOListElement>(null);

  // Como en un chat: al abrir y con cada mensaje nuevo se ve el último.
  useEffect(() => {
    const l = lista.current;
    if (l) l.scrollTop = l.scrollHeight;
  }, [mensajes.length]);

  async function mandar() {
    if (!texto.trim() || ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await api(url, { method: "POST", json: { texto } });
      setTexto("");
      onEnviado();
    } catch (e) {
      setError((e as ErrorApi).message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {mensajes.length > 0 ? (
        <ol ref={lista} aria-label="Mensajes" className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-0">
          {mensajes.map((m) => {
            const mio = m.de_jefatura === soyJefatura;
            return (
              <li
                key={m.id}
                className={cx(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                  mio ? "self-end rounded-br-md bg-marca-suave text-marca-tinta" : "self-start rounded-bl-md border border-linea bg-superficie text-tinta",
                )}
              >
                <span className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-semibold">{m.autor_nombre}</span>
                  <span className={mio ? "text-marca-tinta/80" : "text-tinta-2"}>{fechaHoraSantiago(m.creado_en)}</span>
                </span>
                <span className="block whitespace-pre-line break-words">{m.texto}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        vacio && <p className="m-0 flex flex-1 items-center justify-center px-6 text-center text-sm text-tinta-2">{vacio}</p>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-2xl bg-error-fondo px-4 py-2 text-sm text-error-tinta">
          {error}
        </p>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          mandar();
        }}
      >
        <label htmlFor={idCampo} className="sr-only">
          {etiqueta}
        </label>
        <textarea
          id={idCampo}
          rows={2}
          maxLength={MAX}
          placeholder={etiqueta}
          autoFocus={autoFocus}
          className="campo min-h-12 flex-1 resize-none border-linea bg-superficie focus:border-marca"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl/⌘ + Enter envía; Enter solo hace salto de línea.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              mandar();
            }
          }}
        />
        <button
          type="submit"
          disabled={ocupado || !texto.trim()}
          aria-label={enviar}
          title={`${enviar} (Ctrl/⌘ + Enter)`}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-marca text-white shadow-boton transition hover:bg-marca-hondo disabled:opacity-50 disabled:shadow-none"
        >
          <Send size={18} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
