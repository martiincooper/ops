import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { cargaMisObjetivos } from "@/lib/gantt";
import { manejar } from "@/lib/http";

/** "Mis objetivos": los objetivos asignados a la persona, con solo sus subtareas, su color y los feriados del rango. */
export const GET = manejar(async (req) => {
  const { u, db } = await contexto(req, ["team"]);
  return NextResponse.json(cargaMisObjetivos(db, u.id));
});
