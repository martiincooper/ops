import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaObjetivoGantt } from "@/lib/esquemas";
import { ErrorGantt, colorDePersona, crearObjetivo, leerObjetivos } from "@/lib/gantt";
import { leerJson, manejar, HttpError } from "@/lib/http";
import { equipoActivo } from "@/lib/tableros";
import { hoyLocal } from "@/lib/tiempo";

/** Carta Gantt (por ahora solo la lista): objetivos con sus personas y el equipo activo con su color. `alcance` se ignora. */
export const GET = manejar(async (req: NextRequest) => {
  const { db } = await contexto(req, ["admin"]);
  const hoy = hoyLocal();
  const equipo = equipoActivo(db).map((p, i) => ({ id: p.id, nombre: p.nombre, color: colorDePersona(i) }));
  return NextResponse.json({ hoy, equipo, objetivos: leerObjetivos(db, hoy) });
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
