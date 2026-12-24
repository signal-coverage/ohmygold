/**
 * Whether a part of a date or time field is empty. A field left that way goes on holding its former value while showing
 * only part of it, so what it holds has to be dropped: what is saved is what is read.
 */
export const isPartlyEmpty = (field: Element | null): boolean => field !== null && field.querySelector("[data-placeholder]") !== null;
