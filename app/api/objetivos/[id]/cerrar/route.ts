import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { ErrorGantt, cargaMisObjetivos, cerrarObjetivo } from "@/lib/gantt";
import { HttpError, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  try {
    cerrarObjetivo(db, id, u.id, ahoraIso());
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json(cargaMisObjetivos(db, u.id));
});
