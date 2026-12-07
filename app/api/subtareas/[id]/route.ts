import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaMarcaSubtarea, esquemaSubtarea } from "@/lib/esquemas";
import { ErrorGantt, borrarSubtarea, cambiarSubtarea, marcarSubtarea } from "@/lib/gantt";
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
    borrarSubtarea(db, id, u.id);
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});

export const PATCH = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  const { hecha } = await leerJson(req, esquemaMarcaSubtarea);
  try {
    marcarSubtarea(db, id, u, hecha, ahoraIso());
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});
