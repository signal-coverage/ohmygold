import { TopBar } from "./components/TopBar";
import { CONTENT_ID } from "./consts";
import { MAIN, SHELL, SKIP_LINK } from "./styles";
import type { AppShellProps } from "./types";

export function AppShell({ children }: AppShellProps) {
  return (
    <div className={SHELL}>
      <a href={`#${CONTENT_ID}`} className={SKIP_LINK}>
        Saltar al contenido
      </a>
      <TopBar />
      <main id={CONTENT_ID} tabIndex={-1} className={MAIN}>
        {children}
      </main>
    </div>
  );
}
