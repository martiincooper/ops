import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { colorDeUsuario, feriadosEntre, objetivosDePersona } from "@/lib/gantt";
import { manejar } from "@/lib/http";
import { ahoraIso, hoyLocal } from "@/lib/tiempo";

/** "Mis objetivos": los objetivos asignados a la persona, con solo sus subtareas, su color y los feriados del rango. */
export const GET = manejar(async (req) => {
  const { u, db } = await contexto(req, ["team"]);
  const objetivos = objetivosDePersona(db, u.id, ahoraIso());
  const feriados = objetivos.length
    ? feriadosEntre(
        db,
        objetivos.reduce((m, o) => (o.fecha_inicio < m ? o.fecha_inicio : m), objetivos[0].fecha_inicio),
        objetivos.reduce((m, o) => (o.fecha_termino > m ? o.fecha_termino : m), objetivos[0].fecha_termino),
      )
    : [];
  return NextResponse.json({ hoy: hoyLocal(), color: colorDeUsuario(db, u.id), feriados, objetivos });
});
