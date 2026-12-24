import { categoryLook } from "@/components/CategoryIcon";
import { RING, RING_LENGTH } from "./consts";
import { DONUT, TRACK } from "./styles";
import type { DonutProps } from "./types";
import { donutArcs } from "./utils";

/** The shares of the categories as a ring. Decoration: the list beside it says the same in words. */
export function Donut({ categories }: DonutProps) {
  const arcs = donutArcs(categories.map((category) => category.amount));
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={DONUT}>
      <circle {...RING} className={TRACK} />
      {categories.map((category, i) => (
        <circle
          key={category.accountId}
          {...RING}
          className={categoryLook(category.name).stroke}
          pathLength={RING_LENGTH}
          strokeDasharray={`${arcs[i]!.length} ${RING_LENGTH - arcs[i]!.length}`}
          strokeDashoffset={-arcs[i]!.offset}
        />
      ))}
    </svg>
  );
}
