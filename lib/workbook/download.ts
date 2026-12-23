"use client";

import { useRef, useState } from "react";
import { submitErrorMessage } from "@/lib/forms/errors";
import { downloadWorkbook } from "./client";

/** Hands a file to the browser as a download. */
function save(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Not at once: some browsers start reading only after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads a workbook with a request instead of a link, so a refusal is a message on the page and not a page of JSON. */
export function useDownload(path: string): { download: () => Promise<void>; isDownloading: boolean; error: string | undefined } {
  const [isDownloading, setDownloading] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);

  async function download() {
    if (inFlight.current) return;
    inFlight.current = true;
    setDownloading(true);
    setError(undefined);
    try {
      const { blob, filename } = await downloadWorkbook(path);
      save(blob, filename);
    } catch (failure) {
      setError(submitErrorMessage(failure));
    } finally {
      inFlight.current = false;
      setDownloading(false);
    }
  }

  return { download, isDownloading, error };
}
