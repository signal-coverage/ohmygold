import { accountGroups } from "@/lib/accounts/tree";
import { AccountRow } from "../AccountRow";
import { KIND_HEADINGS } from "@/lib/accounts/labels";
import { GROUP, GROUPS, HEADING, LIST } from "./styles";
import type { AccountTreeProps } from "./types";

export function AccountTree({ accounts, showClosed }: AccountTreeProps) {
  return (
    <div className={GROUPS}>
      {accountGroups(accounts, { showClosed }).map(({ kind, nodes }) => (
        <section key={kind} className={GROUP}>
          <h2 className={HEADING}>{KIND_HEADINGS[kind]}</h2>
          <ul aria-label={KIND_HEADINGS[kind]} className={LIST}>
            {nodes.map((node) => (
              <AccountRow key={node.account.id} node={node} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
