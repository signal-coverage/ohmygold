"use client";

import { useLayoutEffect, useState } from "react";

export interface Dialog<Subject> {
  /** What the open dialog is about; undefined while it is closed. */
  subject: Subject | undefined;
  open: (subject: Subject) => void;
  close: () => void;
}

/**
 * A dialog of a page. The router keeps visited pages mounted but hidden, so it is closed when the page is left:
 * otherwise it would be open on the way back.
 */
export function useDialog<Subject>(): Dialog<Subject> {
  const [subject, setSubject] = useState<Subject>();
  const close = () => setSubject(undefined);
  useLayoutEffect(() => () => setSubject(undefined), []);
  return { subject, open: (next) => setSubject(() => next), close };
}
