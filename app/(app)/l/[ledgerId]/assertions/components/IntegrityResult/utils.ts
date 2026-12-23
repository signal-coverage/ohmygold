export function elsewhereText(count: number): string {
  return count === 1 ? "Se encontró 1 problema más en otra parte del libro." : `Se encontraron ${count} problemas más en otra parte del libro.`;
}
