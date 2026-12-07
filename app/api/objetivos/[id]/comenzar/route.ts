import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { ErrorGantt, cargaMisObjetivos, comenzarObjetivo } from "@/lib/gantt";
import { HttpError, manejar } from "@/lib/http";
import { ahoraIso, hoyLocal } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

export const POST = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  try {
    comenzarObjetivo(db, id, u.id, hoyLocal(), ahoraIso());
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json(cargaMisObjetivos(db, u.id));
});
