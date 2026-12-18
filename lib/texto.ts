// Texto de presentación sin dependencias de servidor (se prueba en scripts/test-logica.ts).

/** Iniciales de las dos primeras palabras que contienen una letra, sin signos («[QA-ADM1] Dos 🚀» → «QD»). */
export function iniciales(nombre: string): string {
  const letras: string[] = [];
  for (const palabra of nombre.split(/\s+/)) {
    const letra = palabra.match(/\p{L}/u)?.[0];
    if (letra) letras.push(letra);
    if (letras.length === 2) break;
  }
  return letras.join("").toUpperCase();
}

/** Solo la primera letra en mayúscula («lun, 7 dic» → «Lun, 7 dic»); el resto, intacto (los meses van en minúscula). */
export function primeraMayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
