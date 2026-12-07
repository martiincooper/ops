import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { redirigirSinSesion, usuarioPagina } from "@/lib/auth";
import { COOKIE_SESION, inicioPorRol } from "@/lib/jwt";

export default async function Inicio() {
  const u = await usuarioPagina();
  if (!u) redirigirSinSesion((await cookies()).get(COOKIE_SESION)?.value);
  redirect(u.debe_cambiar_pin ? "/cambiar-pin" : inicioPorRol(u.rol));
}
