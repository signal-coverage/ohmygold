export const PICKER = "flex flex-col items-start gap-2";
export const EMPTY = "text-sm text-muted";
export const OPTIONS = "grid grid-cols-3 gap-1";
export const OPTION =
  "flex w-full min-w-0 flex-col items-center gap-1 rounded-2xl border border-transparent px-0.5 py-2 text-center data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-focus data-[selected=true]:border-foreground";
// Little room at 1024 px: a word longer than its column is split by the page's language (es), not at any letter.
export const NAME = "w-full text-xs break-words hyphens-auto";
