"use client";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useDownload } from "@/lib/workbook/download";
import { STACK } from "./styles";
import type { DownloadButtonProps } from "./types";

export function DownloadButton({ children, path }: DownloadButtonProps) {
  const { download, isDownloading, error } = useDownload(path);
  return (
    <div className={STACK}>
      <Button variant="secondary" isLoading={isDownloading} onPress={download}>
        {children}
      </Button>
      {error !== undefined && <Alert tone="danger" title={error} />}
    </div>
  );
}
