import { randomUUID } from "node:crypto";
import { PIN_INICIAL } from "@/lib/pin";
import { NextRequest, NextResponse } from "next/server";
import { contexto, emailEnUso } from "@/lib/auth";
import { empresaPorEmail } from "@/lib/empresas";
import { esquemaUsuarioNuevo } from "@/lib/esquemas";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { colorParaNuevoUsuario } from "@/lib/gantt";
import { fijarSupervisores, supervisoresPorUsuario } from "@/lib/supervision";
import { AREA_POR_DEFECTO } from "@/lib/area-gerencia";

export const dynamic = "force-dynamic";

// Cuentas de la empresa elegida (?empresa=): equipo y gerencia, con sus supervisores.
export const GET = manejar(async (req: NextRequest) => {
  const { empresa, db } = await contexto(req, ["admin"]);
  const sup = supervisoresPorUsuario(empresa.clave);
  const usuarios = (
    db
      .prepare(
        `SELECT u.id, u.nombre, u.email, u.rol, u.area, u.activo, u.debe_cambiar_pin, u.ultimo_acceso, u.bloqueado_hasta,
                (SELECT COUNT(*) FROM objetivo_personas op WHERE op.usuario_id = u.id) AS objetivos,
                (SELECT COUNT(*) FROM subtareas s WHERE s.usuario_id = u.id) AS subtareas,
                EXISTS (SELECT 1 FROM bitacoras b WHERE b.usuario_id = u.id) AS con_jornadas,
                (SELECT COUNT(*) FROM gastos g WHERE g.usuario_id = u.id) AS compras
           FROM usuarios u WHERE u.admin_id IS NULL
          ORDER BY u.activo DESC, u.rol DESC, u.nombre COLLATE NOCASE`,
      )
      .all() as { id: string }[]
  ).map((u) => ({ ...u, supervisores: sup.get(u.id) ?? [] }));
  return NextResponse.json({ empresa, usuarios });
});

export const POST = manejar(async (req: NextRequest) => {
  const { u, empresa, db } = await contexto(req, ["admin"]);
  const datos = await leerJson(req, esquemaUsuarioNuevo);
  // El dominio del email decide la empresa al ingresar: debe coincidir con la empresa elegida.
  const deEmail = empresaPorEmail(datos.email);
  if (deEmail && deEmail.clave !== empresa.clave) {
    throw new HttpError(400, `Ese email es de ${deEmail.nombre}: cambia la empresa arriba`);
  }
  if (deEmail?.clave !== empresa.clave) {
    throw new HttpError(400, `El email debe ser de ${empresa.dominios.map((d) => "@" + d).join(" o ")}`);
  }
  const enUso = emailEnUso(datos.email);
  if (enUso) throw new HttpError(409, `Ese email ya existe (${enUso})`);

  const id = randomUUID();
  db.prepare("INSERT INTO usuarios (id, nombre, email, rol, color, area) VALUES (?, ?, ?, ?, ?, ?)").run(
    id,
    datos.nombre,
    datos.email,
    datos.rol,
    datos.rol === "team" ? colorParaNuevoUsuario(db) : null,
    datos.rol === "executive" ? (datos.area ?? AREA_POR_DEFECTO) : null,
  );
  if (datos.rol === "team") fijarSupervisores(empresa.clave, id, datos.supervisores ?? [u.id]);
  return NextResponse.json({ id, pin_inicial: PIN_INICIAL }, { status: 201 });
});
