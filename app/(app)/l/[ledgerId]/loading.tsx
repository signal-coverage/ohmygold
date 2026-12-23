import { Skeleton } from "@/components/ui/Skeleton";

/** Pages read the session, so navigating to one needs a boundary to show while the server answers. */
export default function Loading() {
  return <Skeleton label="Cargando" lines={4} />;
}
