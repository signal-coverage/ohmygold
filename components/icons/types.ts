import type { ComponentType, SVGProps } from "react";

/** An svg file compiled by SVGR. Size and colour come from the call site: `className="size-5 text-muted"`. */
export type Icon = ComponentType<SVGProps<SVGSVGElement>>;
