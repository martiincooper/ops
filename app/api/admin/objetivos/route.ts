import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaObjetivoGantt } from "@/lib/esquemas";
import { ErrorGantt, cartaStandup, crearObjetivo, feriadosEntre, ventana } from "@/lib/gantt";
import { leerJson, manejar, HttpError } from "@/lib/http";
import { supervisadosDe } from "@/lib/supervision";
import { hoyLocal } from "@/lib/tiempo";

/** Carta Gantt en una ventana de 28 días (`?desde=` lunes): feriados, objetivos con sus personas y el equipo activo con su color. `alcance=mios|todos` (como el standup) limita personas, subtareas y objetivos; con KPIs y totales por persona; `persona=<id>` hace que los KPIs cuenten solo a esa persona. */
export const GET = manejar(async (req: NextRequest) => {
  const { u, empresa, db } = await contexto(req, ["admin"]);
  const hoy = hoyLocal();
  const { desde, hasta } = ventana(hoy, req.nextUrl.searchParams.get("desde"));
  const mios = req.nextUrl.searchParams.get("alcance") !== "todos";
  const carta = cartaStandup(db, hoy, { desde, hasta }, mios ? supervisadosDe(u.id, empresa.clave) : null, req.nextUrl.searchParams.get("persona"));
  return NextResponse.json({ hoy, desde, hasta, alcance: mios ? "mios" : "todos", feriados: feriadosEntre(db, desde, hasta), ...carta });
});

export const POST = manejar(async (req: NextRequest) => {
  const { u, db } = await contexto(req, ["admin"]);
  const o = await leerJson(req, esquemaObjetivoGantt);
  try {
    return NextResponse.json({ id: crearObjetivo(db, o, { id: u.id, nombre: u.nombre }) }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
