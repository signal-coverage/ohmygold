import { CategoryRow } from "./components/CategoryRow";
import { EMPTY, LIST } from "./styles";
import type { CategoryListProps } from "./types";

/** The categories of one movement type. */
export function CategoryList({ label, categories, ...actions }: CategoryListProps) {
  if (categories.length === 0) return <p className={EMPTY}>Todavía no hay categorías de este tipo.</p>;
  return (
    <ul aria-label={label} className={LIST}>
      {categories.map((category) => (
        <CategoryRow key={category.id} category={category} {...actions} />
      ))}
    </ul>
  );
}
