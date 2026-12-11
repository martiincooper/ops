import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { proyectosActivos } from "@/lib/dominio";
import { proyectosLegado } from "@/lib/legado";
import { manejar } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Legado de la empresa (?empresa=clave): proyectos entregados con su costo, aportes por persona e hitos. */
export const GET = manejar(async (req: NextRequest) => {
  const { db } = await contexto(req, ["admin"]);
  return NextResponse.json({ proyectos: proyectosLegado(db), activos: proyectosActivos(db) });
});
