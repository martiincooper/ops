import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adjuntarSesion } from "@/lib/auth";
import { getDbControl, getDbEmpresa, type DB } from "@/lib/db";
import { empresaPorEmail } from "@/lib/empresas";
import { esquemaLogin } from "@/lib/esquemas";
import { HttpError, ipCliente, leerJson, manejar } from "@/lib/http";
import { inicioPorRol, type Rol } from "@/lib/jwt";
import { minutosRestantes, registrarFallo } from "@/lib/limites";
import { esperaIp, registrarFalloIp } from "@/lib/limite-ip";
import { PIN_INICIAL, senuelo, verificarPin } from "@/lib/pin";
import { ahoraIso } from "@/lib/tiempo";

interface FilaLogin {
  id: string;
  rol: Rol;
  activo: number;
  pin_hash: string | null;
  debe_cambiar_pin: number;
  version_sesion: number;
  bloqueado_hasta: string | null;
}

const CREDENCIALES = "Email o código incorrecto";

function igualSeguro(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const POST = manejar(async (req: NextRequest) => {
  const ip = ipCliente(req);
  const esperaDeIp = esperaIp(ip);
  if (esperaDeIp > 0) {
    throw new HttpError(429, `Demasiados intentos fallidos desde esta conexión. Espera ${esperaDeIp} min.`);
  }
  const { email, pin } = await leerJson(req, esquemaLogin);

  // 1) Administradores (cualquier dominio). 2) Si no, la empresa que corresponde al dominio del email.
  const SQL = `SELECT id, rol, activo, pin_hash, debe_cambiar_pin, version_sesion, bloqueado_hasta
                 FROM usuarios WHERE email = ?`;
  let db: DB = getDbControl();
  let empresa: string | null = null;
  let u = db.prepare(SQL).get(email) as FilaLogin | undefined;
  if (!u) {
    const emp = empresaPorEmail(email);
    if (emp) {
      db = getDbEmpresa(emp.clave);
      empresa = emp.clave;
      u = db.prepare(SQL).get(email) as FilaLogin | undefined;
    }
  }

  if (!u || u.activo !== 1) {
    await verificarPin(pin, await senuelo()); // mismo costo de tiempo que un usuario real
    registrarFalloIp(ip);
    throw new HttpError(401, CREDENCIALES);
  }

  const espera = minutosRestantes(u.bloqueado_hasta);
  if (espera > 0) {
    throw new HttpError(429, `Cuenta bloqueada por intentos fallidos. Intenta en ${espera} min.`);
  }

  const ok = u.pin_hash
    ? await verificarPin(pin, u.pin_hash)
    : (await verificarPin(pin, await senuelo()), igualSeguro(pin, PIN_INICIAL));

  if (!ok) {
    registrarFalloIp(ip);
    const f = registrarFallo(db, u.id);
    if (f.bloqueado_hasta) {
      throw new HttpError(429, `Cuenta bloqueada por intentos fallidos. Intenta en ${minutosRestantes(f.bloqueado_hasta)} min.`);
    }
    throw new HttpError(401, CREDENCIALES);
  }

  db.prepare(
    "UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = ? WHERE id = ?",
  ).run(ahoraIso(), u.id);

  const res = NextResponse.json({
    redirigir: u.debe_cambiar_pin === 1 ? "/cambiar-pin" : inicioPorRol(u.rol),
  });
  return adjuntarSesion(res, { ...u, empresa });
});
