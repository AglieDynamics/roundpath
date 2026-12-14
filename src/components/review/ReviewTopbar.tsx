import Image from "next/image";
import Link from "next/link";
import app from "@/components/app/app.module.css";
import { UserMenu } from "@/components/app/UserMenu";
import { canSeeQuality, requireStaff } from "@/lib/review/access";
import { STAFF_ROLE_LABEL } from "@/lib/taxonomy";
import { ReviewNav, type ReviewNavItem } from "./ReviewNav";
import r from "./review.module.css";

/** The console's slim top bar: its sections and who is signed in, with their role. */
export async function ReviewTopbar() {
  const staff = await requireStaff("/review");
  const items: ReviewNavItem[] = [
    { href: "/review", label: "Queue" },
    { href: "/review/roster", label: "Roster" },
    ...(canSeeQuality(staff) ? [{ href: "/review/quality", label: "Quality" }] : []),
  ];
  const role = `${STAFF_ROLE_LABEL[staff.role]}${staff.isLead ? ", lead" : ""}${staff.freelance ? ", freelance" : ""}`;
  return (
    <div className={`wrap ${app.topRow}`}>
      <Link href="/review" className={app.mark} aria-label="Review queue">
        <Image src="/brand/mark.png" alt="" width={28} height={28} />
      </Link>
      <span className={r.consoleName}>Review</span>
      <ReviewNav items={items} />
      <div className={app.right}>
        <span className={r.who}>
          <b>{staff.user.name}</b>
          <span>{role}</span>
        </span>
        <UserMenu name={staff.user.name} email={staff.user.email} />
      </div>
    </div>
  );
}
