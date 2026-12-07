"use client";

import { useCallback, useState } from "react";

// Borradores de formularios de creación, por empresa: sobreviven al cambio de empresa
// (los paneles se remontan con key={empresa}) mientras la página siga abierta.
const guardados = new Map<string, unknown>();

export function useBorrador<T>(clave: string, inicial: T): [T, (v: T) => void] {
  const [valor, setValor] = useState<T>(() => (guardados.has(clave) ? (guardados.get(clave) as T) : inicial));
  const poner = useCallback(
    (v: T) => {
      guardados.set(clave, v);
      setValor(v);
    },
    [clave],
  );
  return [valor, poner];
}
