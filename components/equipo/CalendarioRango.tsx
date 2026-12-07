"use client";

import { mesesDelRango, tocarDia } from "@/lib/calendario";
import { cx } from "@/lib/cliente";
import { diaSemana, esFinDeSemana, fechaCorta, fechaLarga } from "@/lib/tiempo";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

interface Props {
  /** Rango del objetivo: solo se pueden elegir días dentro de él. */
  desde: string;
  hasta: string;
  feriados: { fecha: string; nombre: string }[];
  hoy: string;
  inicio: string | null;
  fin: string | null;
  onChange: (r: { inicio: string | null; fin: string | null }) => void;
}

const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;

/** Una celda por día del mes (null = hueco), con el lunes como primera columna. */
function celdasDelMes(ym: string): (string | null)[] {
  const [a, m] = ym.split("-").map(Number);
  const primero = `${ym}-01`;
  const total = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const huecos = (diaSemana(primero) + 6) % 7;
  const celdas: (string | null)[] = Array(huecos).fill(null);
  for (let d = 1; d <= total; d++) celdas.push(`${ym}-${String(d).padStart(2, "0")}`);
  return celdas;
}

/** Calendario de rango estilo Airbnb: un mes por cada mes que abarca el objetivo. */
export default function CalendarioRango({ desde, hasta, feriados, hoy, inicio, fin, onChange }: Props) {
  const fer = new Map(feriados.filter((f) => f.fecha >= desde && f.fecha <= hasta).map((f) => [f.fecha, f.nombre]));
  const guia = !inicio
    ? { clase: "guia-1", n: "1", texto: "Elige en el calendario el día de inicio" }
    : !fin
      ? { clase: "guia-2", n: "2", texto: "Ahora elige el día de término" }
      : { clase: "guia-ok", n: "✓", texto: `${diasEntre(inicio, fin)} ${diasEntre(inicio, fin) === 1 ? "día" : "días"}. Elige otro día para cambiar las fechas` };

  return (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-superficie px-1 py-3">
      <div className="flex gap-2 px-2">
        <button type="button" onClick={() => onChange({ inicio: null, fin: null })} className={cx("fbox", !fin && "fbox-on")}>
          <span className="block text-[11px] font-bold uppercase tracking-wide text-tinta-2">Inicio</span>
          <span className={cx("mt-0.5 block text-[15px]", inicio ? "font-semibold" : "font-medium text-tinta-3")}>{inicio ? fechaCorta(inicio) : "Elige el día"}</span>
        </button>
        <div className={cx("fbox", inicio && !fin && "fbox-on")}>
          <span className="block text-[11px] font-bold uppercase tracking-wide text-tinta-2">Término</span>
          <span className={cx("mt-0.5 block text-[15px]", fin ? "font-semibold" : "font-medium text-tinta-3")}>{fin ? fechaCorta(fin) : "Elige el día"}</span>
        </div>
      </div>
      <p className={cx("guia mx-2", guia.clase)}>
        <span className="guia-n" aria-hidden="true">{guia.n}</span>
        {guia.texto}
      </p>

      {mesesDelRango(desde, hasta).map((ym) => {
        const [a, m] = ym.split("-").map(Number);
        return (
          <div key={ym} className="flex flex-col gap-1.5">
            <p className="m-0 px-2 text-sm font-bold capitalize text-tinta">{MESES[m - 1]} {a}</p>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-semibold text-tinta-3" aria-hidden="true">
              {["L", "M", "X", "J", "V", "S", "D"].map((l, i) => <span key={i}>{l}</span>)}
            </div>
            <div className="cal">
              {celdasDelMes(ym).map((f, i) => {
                if (!f) return <span key={`h${i}`} />;
                const n = Number(f.slice(8));
                if (f < desde || f > hasta) return <span key={f} className="cd cd-off" aria-hidden="true">{n}</span>;
                const ini = f === inicio;
                const ultimo = f === fin;
                const dentro = !!inicio && !!fin && f > inicio && f < fin;
                const forma = ini && ultimo ? "cd-solo" : ini ? (fin ? "cd-ini" : "cd-solo") : ultimo ? "cd-fin" : dentro ? "cd-in" : "";
                return (
                  <button
                    key={f}
                    type="button"
                    aria-label={`${fechaLarga(f)} de ${a}`}
                    aria-pressed={ini || ultimo || dentro}
                    onClick={() => onChange(tocarDia({ inicio, fin }, f))}
                    className={cx("cd", esFinDeSemana(f) && "cd-finde", fer.has(f) && "cd-fer", f === hoy && "cd-hoy", forma)}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      <p className="m-0 px-2 text-xs leading-snug text-tinta-2">
        Solo puedes elegir días dentro del objetivo ({fechaCorta(desde)} al {fechaCorta(hasta)}). Los fines de semana tienen fondo suave y los feriados una línea naranja; también se pueden elegir.
      </p>
      {fer.size > 0 && (
        <p className="m-0 mx-2 rounded-[10px] bg-persona-mango-fondo px-2.5 py-1.5 text-xs font-semibold text-persona-mango-tinta">
          Feriado: {[...fer].map(([f, nombre]) => `${fechaCorta(f).split(" ").slice(0, 2).join(" ")}, ${nombre}`).join("; ")}
        </p>
      )}
    </div>
  );
}
