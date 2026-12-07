import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { ausenciasDesde, gastosRecientes } from "@/lib/dominio";
import { objetivosEntregados } from "@/lib/gantt";
import { manejar } from "@/lib/http";
import { hoyLocal } from "@/lib/tiempo";

export const dynamic = "force-dynamic";

export const GET = manejar(async (req: NextRequest) => {
  const { u, db } = await contexto(req, ["team"]);
  return NextResponse.json({
    entregados: objetivosEntregados(db, u.id),
    gastos: gastosRecientes(db, u.id),
    ausencias: ausenciasDesde(db, u.id, hoyLocal()),
  });
});
