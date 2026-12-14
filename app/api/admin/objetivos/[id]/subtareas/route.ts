import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaSubtareaAdmin } from "@/lib/esquemas";
import { ErrorGantt, crearSubtareasAdmin } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const { usuario_ids, fechas_objetivo, restaurar, ...s } = await leerJson(req, esquemaSubtareaAdmin);
  try {
    const ids = crearSubtareasAdmin(db, id, usuario_ids, s, u, { fechasObjetivo: fechas_objetivo, restaurar });
    return NextResponse.json({ id: ids[0], ids }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
