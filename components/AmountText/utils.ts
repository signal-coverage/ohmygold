/** Read from the sign that is on screen, so the colour can never contradict it. */
export function toneOf(formatted: string): "positive" | "negative" | "neutral" {
  if (formatted.startsWith("+")) return "positive";
  return formatted.startsWith("-") ? "negative" : "neutral";
}
