import { createContext } from "react";
import type { SectionDrag } from "./types";

/** Given to a section that can be moved. Without it, a section has no handle. */
export const SectionHandleContext = createContext<SectionDrag | null>(null);
