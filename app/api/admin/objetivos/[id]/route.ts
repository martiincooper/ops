import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaObjetivoGantt } from "@/lib/esquemas";
import { ErrorGantt, borrarObjetivo, cambiarObjetivo } from "@/lib/gantt";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

function traducir(e: unknown): never {
  if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
  throw e;
}

export const PUT = manejar<Ctx>(async (req, { params }) => {
  const { db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const o = await leerJson(req, esquemaObjetivoGantt);
  try {
    cambiarObjetivo(db, id, o, ahoraIso());
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});

export const DELETE = manejar<Ctx>(async (req, { params }) => {
  const { db } = await contexto(req, ["admin"]);
  const { id } = await params;
  try {
    borrarObjetivo(db, id);
  } catch (e) {
    traducir(e);
  }
  return NextResponse.json({ ok: true });
});
