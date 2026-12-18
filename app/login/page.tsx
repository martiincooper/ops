import Login from "./Login";
import { EMPRESAS } from "@/lib/empresas";

export const dynamic = "force-dynamic";

export default function Pagina() {
  return <Login dominios={EMPRESAS.flatMap((e) => e.dominios)} />;
}
