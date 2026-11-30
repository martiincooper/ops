import { NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { gastosRecientes } from "@/lib/dominio";
import { esquemaGastoCambio } from "@/lib/esquemas";
import { ErrorGasto, editarGasto, eliminarGasto, necesitaTipoCambio } from "@/lib/gastos";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ahoraIso } from "@/lib/tiempo";
import { tipoCambioHoy } from "@/lib/tipoCambio";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Edita cualquier compra de la empresa (propia o de otra persona del equipo) en cualquier estado: precios finales,
 * envío, impuesto (p. ej. aduana que llega después de aprobada), proyectos, reparto, tipo de costo. Si estaba aprobada
 * y cambian sus datos, vuelve a «pendiente» para que la jefatura la valide de nuevo (el estado de pago solo, no).
 */
export const PATCH = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  const c = await leerJson(req, esquemaGastoCambio);
  const tipoCambio = necesitaTipoCambio(db, id, c) ? await tipoCambioHoy() : null;
  try {
    editarGasto(db, id, c, { nombre: u.nombre, ahora: ahoraIso(), reabrir: true }, tipoCambio);
  } catch (e) {
    if (e instanceof ErrorGasto) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json({ gastos: gastosRecientes(db, u.id) });
});

/** Elimina una compra propia en cualquier estado (las de otras personas solo las elimina la jefatura). */
export const DELETE = manejar<Ctx>(async (req, { params }) => {
  const { u, db } = await contexto(req, ["team"]);
  const { id } = await params;
  try {
    eliminarGasto(db, id, u.id);
  } catch (e) {
    if (e instanceof ErrorGasto) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json({ gastos: gastosRecientes(db, u.id) });
});
