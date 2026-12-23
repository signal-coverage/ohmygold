import type { Metadata } from "next";
import { CopyNotice } from "@/components/CopyNotice";
import { PageHeader } from "@/components/PageHeader";
import { TemplateCard } from "@/components/TemplateCard";
import { TextLink } from "@/components/TextLink";
import { PAGE } from "./styles";

export const metadata: Metadata = { title: "Templates" };

export default function TemplatesPage() {
  return (
    <div className={PAGE}>
      <PageHeader
        title="Templates"
        description="Files to fill in. To import one, open any ledger and go to Import and export."
        actions={<TextLink href="/">Open a ledger</TextLink>}
      />
      <CopyNotice />
      <TemplateCard />
    </div>
  );
}
