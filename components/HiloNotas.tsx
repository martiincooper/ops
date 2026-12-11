"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { ErrorApi, api, cx } from "@/lib/cliente";
import type { MensajeSubtarea } from "@/lib/gantt";
import { fechaHoraSantiago } from "@/lib/tiempo";

/** Largo máximo de un mensaje (igual que MAX_MENSAJE en lib/gantt, que no se importa aquí porque arrastra módulos de servidor). */
const MAX = 500;

/**
 * Hilo de notas de una subtarea: la jefatura escribe y la persona asignada responde.
 * Los mensajes del lado de quien mira van a la derecha. `url` recibe el POST { texto } del mensaje nuevo.
 */
export default function HiloNotas({
  mensajes,
  url,
  soyJefatura,
  idCampo,
  etiqueta,
  ayuda,
  enviar = "Enviar",
  onEnviado,
}: {
  mensajes: MensajeSubtarea[];
  url: string;
  soyJefatura: boolean;
  idCampo: string;
  etiqueta: string;
  ayuda?: string;
  enviar?: string;
  onEnviado: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="space-y-2">
      {mensajes.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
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
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          mandar();
        }}
      >
        <label htmlFor={idCampo} className="block text-sm font-semibold text-tinta">
          {etiqueta}
        </label>
        {ayuda && <p className="m-0 text-xs text-tinta-2">{ayuda}</p>}
        <textarea
          id={idCampo}
          rows={2}
          maxLength={MAX}
          className="campo resize-y border-linea bg-superficie focus:border-marca"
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
        {error && (
          <p role="alert" className="m-0 rounded-2xl bg-error-fondo px-4 py-2 text-sm text-error-tinta">
            {error}
          </p>
        )}
        <button type="submit" disabled={ocupado || !texto.trim()} className="boton-primario !w-auto min-h-11 !py-2">
          <Send size={16} aria-hidden="true" /> {enviar}
        </button>
      </form>
    </div>
  );
}
