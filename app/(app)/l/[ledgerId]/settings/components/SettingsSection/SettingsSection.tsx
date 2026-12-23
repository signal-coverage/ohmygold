import { DESCRIPTION, SECTION, TITLE } from "./styles";
import type { SettingsSectionProps } from "./types";

export function SettingsSection({ title, description, children }: SettingsSectionProps) {
  return (
    <section aria-label={title} className={SECTION}>
      <h2 className={TITLE}>{title}</h2>
      <p className={DESCRIPTION}>{description}</p>
      {children}
    </section>
  );
}
