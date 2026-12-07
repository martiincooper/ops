import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaSubtarea } from "@/lib/esquemas";
import { ErrorGantt, crearSubtarea } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  const { restaurar, ...s } = await leerJson(req, esquemaSubtarea);
  try {
    return NextResponse.json({ id: crearSubtarea(db, id, u, s, restaurar) }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
