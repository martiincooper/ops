import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaCambioSubtareaAdmin } from "@/lib/esquemas";
import { ErrorGantt, borrarSubtareaAdmin, cambiarSubtareaAdmin } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

function traducir(e: unknown): never {
  if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
  throw e;
}

export const PATCH = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const c = await leerJson(req, esquemaCambioSubtareaAdmin);
  try {
    cambiarSubtareaAdmin(db, id, c, u, ahoraIso());
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});

export const DELETE = manejar<Ctx>(async (req, { params }) => {
  const { db } = await contexto(req, ["admin"]);
  const { id } = await params;
  try {
    return NextResponse.json({ ok: true, subtarea: borrarSubtareaAdmin(db, id) });
  } catch (e) {
    traducir(e);
  }
});
