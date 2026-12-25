"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { UnvaluedItem } from "./components/UnvaluedItem";
import { SHOWN_AT_FIRST } from "./consts";
import { useIncompleteBanner } from "./hooks";
import { LIST } from "./styles";
import type { IncompleteBannerProps } from "./types";

/** Says which amounts a report leaves out, why, and how to fix it. Renders nothing when nothing is missing. */
export function IncompleteBanner({ unvalued, into, names }: IncompleteBannerProps) {
  const { nameOf, isExpanded, expand } = useIncompleteBanner(names);
  if (unvalued.length === 0) return null;
  const shown = isExpanded ? unvalued : unvalued.slice(0, SHOWN_AT_FIRST);
  return (
    <Alert tone="warning" title={`Incompleto: no se ${unvalued.length === 1 ? "pudo valuar 1 importe" : `pudieron valuar ${unvalued.length} importes`}`}>
      Las cifras de esta página no los incluyen.
      <ul className={LIST}>
        {shown.map((line, index) => (
          <UnvaluedItem key={index} line={line} name={nameOf(line.accountId)} into={into} />
        ))}
      </ul>
      {shown.length < unvalued.length && (
        <Button size="sm" variant="ghost" onPress={expand}>
          {`Mostrar los ${unvalued.length}`}
        </Button>
      )}
    </Alert>
  );
}
