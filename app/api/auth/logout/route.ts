import { NextRequest, NextResponse } from "next/server";
import { borrarSesion } from "@/lib/auth";
import { manejar } from "@/lib/http";

export const POST = manejar(async () => borrarSesion(NextResponse.json({ ok: true })));

/** Borra la cookie de una sesión caducada y vuelve a una página propia (solo ruta relativa del mismo origen). */
export const GET = (req: NextRequest) => {
  const next = req.nextUrl.searchParams.get("next") ?? "/login";
  const seguro = next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") && !/[\r\n]/.test(next);
  const destino = new URL(seguro ? next : "/login", req.url);
  if (req.nextUrl.searchParams.get("expirada") === "1") destino.searchParams.set("expirada", "1");
  return borrarSesion(NextResponse.redirect(destino));
};
