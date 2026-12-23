import { CONTROLS } from "./consts";

/** The first control the reader can use, skipping what is hidden from assistive technology (a Select's native twin). */
export function firstControl(...areas: (Element | null | undefined)[]): HTMLElement | undefined {
  for (const area of areas) {
    const control = [...(area?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].find((el) => el.closest('[aria-hidden="true"]') === null);
    if (control) return control;
  }
  return undefined;
}
