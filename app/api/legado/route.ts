import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { proyectosActivos } from "@/lib/dominio";
import { proyectosLegado } from "@/lib/legado";
import { manejar } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Legado del equipo: proyectos entregados con su costo, lo que aportó cada persona y sus hitos, y los proyectos activos
 * (una compra de un proyecto entregado puede repartirse también entre proyectos activos).
 */
export const GET = manejar(async (req: NextRequest) => {
  const { db } = await contexto(req, ["team"]);
  return NextResponse.json({ proyectos: proyectosLegado(db), activos: proyectosActivos(db) });
});
