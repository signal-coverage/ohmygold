import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CategoryIcon, categoryLook } from "@/components/CategoryIcon";
import { FoodIcon, HealthIcon, HouseIcon, IncomeIcon, LeisureIcon, OtherIcon, SalaryIcon, TransferIcon, TransportIcon, UtilitiesIcon, type Icon } from "@/components/icons";

const drawing = (ui: React.ReactNode) => render(ui).container.querySelector("svg")!.innerHTML;

/** The names that have a look of their own, for what carries no icon and colour. */
const STARTERS: [string, Icon][] = [
  ["Comida", FoodIcon],
  ["Transporte", TransportIcon],
  ["Servicios", UtilitiesIcon],
  ["Salud", HealthIcon],
  ["Hogar", HouseIcon],
  ["Ocio", LeisureIcon],
  ["Otros", OtherIcon],
  ["Sueldo", SalaryIcon],
  ["Otros ingresos", IncomeIcon],
];

describe("CategoryIcon", () => {
  it.each(STARTERS)("gives %s its own icon", (name, Icon) => {
    expect(drawing(<CategoryIcon name={name} />)).toBe(drawing(<Icon />));
  });

  it.each([["Mascotas"], ["comida rápida"], ["constructor"], ["Comida, Hogar"], [undefined]])("gives %s the icon for anything else", (name) => {
    expect(drawing(<CategoryIcon name={name} />)).toBe(drawing(<OtherIcon />));
  });

  it("takes its look from the icon and colour given, whatever its name", () => {
    expect(drawing(<CategoryIcon name="Comida" icon="health" colour="sky" />)).toBe(drawing(<HealthIcon />));
    expect(drawing(<CategoryIcon icon="health" colour="sky" isMove />)).toBe(drawing(<HealthIcon />));
    const { container } = render(<CategoryIcon name="Comida" icon="health" colour="sky" />);
    expect(container.firstElementChild).toHaveClass("bg-sky-500/15", "text-sky-600");
  });

  it("draws a movement between own accounts as a transfer", () => {
    expect(drawing(<CategoryIcon isMove />)).toBe(drawing(<TransferIcon />));
  });

  it("is decoration: the words beside it say which category it is", () => {
    const { container } = render(<CategoryIcon name="Comida" />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("tells the usual names apart by colour", () => {
    expect(new Set(STARTERS.map(([name]) => categoryLook({ name }).stroke)).size).toBe(STARTERS.length);
  });

  it("keeps the colour of a category of the user's own, so the chart and the list agree", () => {
    const colours = ["Mascotas", "Regalos", "Viajes", "Educación"].map((name) => categoryLook({ name }).stroke);
    expect(colours).toEqual(["Mascotas", "Regalos", "Viajes", "Educación"].map((name) => categoryLook({ name }).stroke));
    expect(new Set(colours).size).toBeGreaterThan(1);
    expect(colours).not.toContain(categoryLook({}).stroke);
  });
});
