import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaPatchSubtarea, esquemaSubtarea } from "@/lib/esquemas";
import { ErrorGantt, borrarSubtarea, cambiarBloqueoSubtarea, cambiarSubtarea, marcarSubtarea } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

function traducir(e: unknown): never {
  if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
  throw e;
}

export const PUT = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  const s = await leerJson(req, esquemaSubtarea);
  try {
    cambiarSubtarea(db, id, u.id, s);
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});

export const DELETE = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  try {
    return NextResponse.json({ ok: true, subtarea: borrarSubtarea(db, id, u.id) });
  } catch (e) {
    traducir(e);
  }
});

export const PATCH = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  const c = await leerJson(req, esquemaPatchSubtarea);
  try {
    if ("hecha" in c) marcarSubtarea(db, id, u, c.hecha, ahoraIso());
    else cambiarBloqueoSubtarea(db, id, u.id, c.bloqueo, ahoraIso());
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});
