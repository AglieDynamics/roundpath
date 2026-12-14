import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date } from "@/lib/format";
import type { RosterMember } from "@/lib/review/roster";
import { STAFF_ROLE_LABEL } from "@/lib/taxonomy";
import { ReviewerActiveButton } from "./RosterForms";
import r from "./review.module.css";

/** The named reviewer roster. Leads can deactivate and reactivate; nobody is deleted. */
export function RosterTable({ members, canManage, viewerId }: { members: readonly RosterMember[]; canManage: boolean; viewerId: string }) {
  const activeLeads = members.filter((m) => m.active && m.isLead).length;
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Reviewer roster</caption>
        <thead>
          <tr>
            <th scope="col">Reviewer</th>
            <th scope="col">Role</th>
            <th scope="col">Status</th>
            <th scope="col" className={ui.num}>
              Open gates
            </th>
            <th scope="col">Since</th>
            {canManage ? <th scope="col">Access</th> : null}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId} className={m.active ? undefined : r.inactive}>
              <td>
                <span className={r.company}>
                  <b>
                    {m.name}
                    {m.userId === viewerId ? " (you)" : ""}
                  </b>
                  <span className={r.sub}>{m.email}</span>
                </span>
              </td>
              <td>
                <span className={r.cellStack}>
                  {STAFF_ROLE_LABEL[m.role]}
                  <span className={r.flags}>
                    {m.isLead ? <Pill tone="accent">Lead</Pill> : null}
                    {m.freelance ? <Pill>Freelance</Pill> : null}
                  </span>
                </span>
              </td>
              <td>{m.active ? <Pill tone="ok">Active</Pill> : <Pill>Inactive</Pill>}</td>
              <td className={ui.num}>{m.openGates}</td>
              <td className="num">{date(m.createdAt)}</td>
              {canManage ? (
                <td>
                  <ReviewerActiveButton
                    userId={m.userId}
                    name={m.name}
                    active={m.active}
                    openGates={m.openGates}
                    lastLead={m.active && m.isLead && activeLeads <= 1}
                  />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
