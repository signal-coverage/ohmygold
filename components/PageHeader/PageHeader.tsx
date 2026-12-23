import { DESCRIPTION, HEADER, TITLE } from "./styles";
import type { PageHeaderProps } from "./types";

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className={HEADER}>
      <div>
        <h1 className={TITLE}>{title}</h1>
        {description !== undefined && <p className={DESCRIPTION}>{description}</p>}
      </div>
      {actions}
    </header>
  );
}
