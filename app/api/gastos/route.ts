import { NextRequest, NextResponse } from "next/server";
import { contexto } from "@/lib/auth";
import { gastosRecientes } from "@/lib/dominio";
import { ESTADOS_PAGO, esquemaGasto } from "@/lib/esquemas";
import { HttpError, leerJson, manejar } from "@/lib/http";
import { ErrorGasto, crearGasto, necesitaTipoCambio } from "@/lib/gastos";
import { tipoCambioHoy } from "@/lib/tipoCambio";
import { ahoraIso } from "@/lib/tiempo";

export const dynamic = "force-dynamic";

const HISTORIAL = 1000;

/**
 * Historial de compras (hasta HISTORIAL): las propias o, con ?de=todos, las de toda la empresa (cualquiera del equipo
 * las ve y las edita). ?pago=por_enviar|esperando_pago|comprada filtra por estado de pago; ?proyecto=id, por proyecto
 * (legado).
 */
export const GET = manejar(async (req: NextRequest) => {
  const { u, db } = await contexto(req, ["team"]);
  const q = req.nextUrl.searchParams;
  const pago = ESTADOS_PAGO.find((e) => e === q.get("pago")) ?? null;
  return NextResponse.json({ gastos: gastosRecientes(db, u.id, HISTORIAL, pago, q.get("de") === "todos", q.get("proyecto") || null) });
});

/**
 * Compra: nombre, descripción (opcional), monto de la compra, envío e impuesto opcionales, tipo de costo y uno o más
 * proyectos (montos en CLP, o en USD convertidos con el dólar del día). Se guarda monto_clp = compra + envío + impuesto (total pagado) y el envío y el impuesto
 * aparte. Con varios proyectos el total se reparte en partes iguales (la suma siempre cuadra con el total).
 */
export const POST = manejar(async (req: NextRequest) => {
  const { u, db } = await contexto(req, ["team"]);
  const g = await leerJson(req, esquemaGasto);
  const tipoCambio = necesitaTipoCambio(db, null, g) ? await tipoCambioHoy() : null;
  let id: string;
  try {
    id = crearGasto(db, {
      usuarioId: u.id,
      bitacoraId: null,
      datos: g,
      ahora: ahoraIso(),
      tipoCambio,
    });
  } catch (e) {
    if (e instanceof ErrorGasto) throw new HttpError(e.status, e.message);
    throw e;
  }
  return NextResponse.json({ id, gastos: gastosRecientes(db, u.id) }, { status: 201 });
});
