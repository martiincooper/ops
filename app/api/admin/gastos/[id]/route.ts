import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { esquemaValidacionGasto } from "@/lib/esquemas";
import { ErrorGasto, eliminarGasto } from "@/lib/gastos";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";

type Ctx = { params: Promise<{ id: string }> };

/** Aprobar / rechazar (con motivo) / volver a pendiente. */
export const PATCH = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["admin"]);
  const { id } = await params;
  const v = await leerJson(req, esquemaValidacionGasto);
  if (!db.prepare("SELECT 1 FROM gastos WHERE id = ?").get(id)) throw new HttpError(404, "Compra no encontrada");
  const rechaza = v.estado === "rechazado" ? 1 : 0;
  const pendiente = v.estado === "pendiente";
  db.prepare(
    `UPDATE gastos SET estado = ?, observacion = ?, validado_por = ?, validado_por_nombre = ?, validado_en = ?,
            rechazo_motivo = CASE WHEN ? THEN ? ELSE rechazo_motivo END,
            rechazo_por_nombre = CASE WHEN ? THEN ? ELSE rechazo_por_nombre END,
            rechazo_en = CASE WHEN ? THEN ? ELSE rechazo_en END
      WHERE id = ?`,
  ).run(
    v.estado,
    v.observacion || null,
    pendiente ? null : u.id,
    pendiente ? null : u.nombre,
    pendiente ? null : ahoraIso(),
    rechaza, v.observacion || null,
    rechaza, u.nombre,
    rechaza, ahoraIso(),
    id,
  );
  return NextResponse.json({ ok: true });
});

/** Elimina cualquier compra de la empresa, en cualquier estado. */
export const DELETE = manejar<Ctx>(async (req, { params }) => {
  const { db } = await contexto(req, ["admin"]);
  const { id } = await params;
  try {
    eliminarGasto(db, id);
  } catch (e) {
    if (e instanceof ErrorGasto) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json({ ok: true });
});
