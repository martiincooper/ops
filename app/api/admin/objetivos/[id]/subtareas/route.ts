import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaSubtareaAdmin } from "@/lib/esquemas";
import { ErrorGantt, crearSubtareaAdmin } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const { usuario_id, restaurar, ...s } = await leerJson(req, esquemaSubtareaAdmin);
  try {
    return NextResponse.json({ id: crearSubtareaAdmin(db, id, usuario_id, s, u, restaurar) }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
