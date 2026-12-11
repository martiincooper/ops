import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaObjetivoGantt } from "@/lib/esquemas";
import { ErrorGantt, cartaStandup, crearObjetivo, feriadosEntre, ventana } from "@/lib/gantt";
import { leerJson, manejar, HttpError } from "@/lib/http";
import { supervisadosDe } from "@/lib/supervision";
import { hoyLocal, sumarDias } from "@/lib/tiempo";

/**
 * Carta Gantt en una ventana de 28 días (`?desde=` lunes): feriados, objetivos con sus personas y el equipo activo con su color. `alcance=mios|todos` (como el standup) limita personas, subtareas y objetivos; con KPIs y totales por persona; `persona=<id>` hace que los KPIs cuenten solo a esa persona.
 * Con `todo=1` no hay ventana: van todos los objetivos del alcance, `inicio` (2 días antes del primer objetivo, o hoy si no hay) y los feriados desde `inicio` en adelante; la carta se desplaza en el cliente.
 */
export const GET = manejar(async (req: NextRequest) => {
  const { u, empresa, db } = await contexto(req, ["admin"]);
  const hoy = hoyLocal();
  const mios = req.nextUrl.searchParams.get("alcance") !== "todos";
  const ids = mios ? supervisadosDe(u.id, empresa.clave) : null;
  const persona = req.nextUrl.searchParams.get("persona");
  if (req.nextUrl.searchParams.get("todo") === "1") {
    const carta = cartaStandup(db, hoy, null, ids, persona);
    const primero = carta.objetivos.reduce((m, o) => (o.fecha_inicio < m ? o.fecha_inicio : m), "9999-12-31");
    const inicio = primero === "9999-12-31" ? hoy : sumarDias(primero, -2);
    return NextResponse.json({ hoy, inicio, alcance: mios ? "mios" : "todos", feriados: feriadosEntre(db, inicio, "9999-12-31"), ...carta });
  }
  const { desde, hasta } = ventana(hoy, req.nextUrl.searchParams.get("desde"));
  const carta = cartaStandup(db, hoy, { desde, hasta }, ids, persona);
  return NextResponse.json({ hoy, desde, hasta, alcance: mios ? "mios" : "todos", feriados: feriadosEntre(db, desde, hasta), ...carta });
});

export const POST = manejar(async (req: NextRequest) => {
  const { u, db } = await contexto(req, ["admin"]);
  const o = await leerJson(req, esquemaObjetivoGantt);
  try {
    return NextResponse.json({ id: crearObjetivo(db, o, { id: u.id, nombre: u.nombre }) }, { status: 201 });
  } catch (e) {
    if (e instanceof ErrorGantt) throw new HttpError(e.status, e.message);
    throw e;
  }
});
