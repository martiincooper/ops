import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaMensajeSubtarea } from "@/lib/esquemas";
import { ErrorGantt, escribirMensajeSubtarea } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

/** La jefatura agrega una nota al hilo de la subtarea; la persona asignada la ve y puede responder. */
export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const { texto } = await leerJson(req, esquemaMensajeSubtarea);
  try {
    return NextResponse.json({ ok: true, mensaje: escribirMensajeSubtarea(db, id, u, true, texto, ahoraIso()) }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
