import { NextRequest, NextResponse } from "next/server";
import {
  COOKIE_SESION,
  RENOVAR_TRAS_S,
  firmarSesion,
  inicioPorRol,
  opcionesCookie,
  verificarSesion,
  type Rol,
} from "./lib/jwt";

// Solo páginas: enrutamiento por rol y renovación deslizante de la sesión.
// Las rutas /api/* quedan fuera del matcher: cada route handler autentica con requireUsuario() contra SQLite.
// (Pasar /api por el middleware Node.js de Next 15.5 producía 500 intermitentes en subidas multipart:
//  "Response body object should not be disturbed or locked".)

const PUBLICAS = ["/login"];
const PERMITIDAS_CAMBIO_PIN = ["/cambiar-pin"];

const ACCESO_PAGINAS: { prefijo: string; roles: Rol[] }[] = [
  { prefijo: "/admin", roles: ["admin"] },
  { prefijo: "/exec", roles: ["executive", "admin"] },
  { prefijo: "/gerencia", roles: ["executive", "admin", "team"] }, // gerentes de Datasheq y administradores (lo valida la página)
  { prefijo: "/checkin", roles: ["team"] },
  { prefijo: "/mi-progreso", roles: ["team"] },
];

function coincide(path: string, prefijo: string) {
  return path === prefijo || path.startsWith(prefijo + "/");
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const claims = await verificarSesion(req.cookies.get(COOKIE_SESION)?.value);

  if (PUBLICAS.some((p) => coincide(pathname, p))) {
    // ?expirada=1: la sesión fue invalidada; se muestra el formulario aunque el JWT aún esté firmado.
    if (claims && pathname === "/login" && req.nextUrl.searchParams.get("expirada") !== "1") {
      // ?portal=gerencia → portal; ?portal=admin → panel del portal (administradores) o portal (el resto)
      const portal = req.nextUrl.searchParams.get("portal");
      const destino =
        portal === "admin" ? (claims.rol === "admin" ? "/admin?vista=chat" : "/gerencia") : portal === "gerencia" ? "/gerencia" : inicioPorRol(claims.rol);
      return NextResponse.redirect(new URL(claims.cp ? "/cambiar-pin" : destino, req.url));
    }
    return NextResponse.next();
  }

  if (!claims) {
    const portal = pathname === "/gerencia" || pathname.startsWith("/gerencia/");
    const res = NextResponse.redirect(new URL(portal ? "/login?portal=gerencia" : "/login", req.url));
    // Cookie que no verifica (basura o vencida): se borra para que no se reenvíe.
    if (req.cookies.has(COOKIE_SESION)) res.cookies.set(COOKIE_SESION, "", { ...opcionesCookie(), maxAge: 0 });
    return res;
  }

  if (claims.cp && !PERMITIDAS_CAMBIO_PIN.some((p) => coincide(pathname, p))) {
    return NextResponse.redirect(new URL("/cambiar-pin", req.url));
  }

  if (pathname === "/") return NextResponse.redirect(new URL(inicioPorRol(claims.rol), req.url));
  const regla = ACCESO_PAGINAS.find((r) => coincide(pathname, r.prefijo));
  if (regla && !regla.roles.includes(claims.rol)) {
    return NextResponse.redirect(new URL(inicioPorRol(claims.rol), req.url));
  }

  const res = NextResponse.next();
  const ahora = Math.floor(Date.now() / 1000);
  if (claims.iat && ahora - claims.iat > RENOVAR_TRAS_S) {
    const token = await firmarSesion({ sub: claims.sub, rol: claims.rol, ver: claims.ver, cp: claims.cp, emp: claims.emp });
    res.cookies.set(COOKIE_SESION, token, opcionesCookie());
  }
  return res;
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest).*)"],
};
