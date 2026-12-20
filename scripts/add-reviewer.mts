/**
 * Adds an existing RoundPath user to the Premium reviewer roster, or reactivates them with
 * the given role. Use it to bootstrap the first review lead; after that, leads manage the
 * roster in the console at /review/roster.
 *
 * Run: tsx --env-file=.env.local scripts/add-reviewer.mts <email> <role> [--lead] [--freelance]
 * Roles: analyst, financial_modeller, valuation_lead, partner
 */
import postgres from "postgres";

const ROLES = ["analyst", "financial_modeller", "valuation_lead", "partner"] as const;
type Role = (typeof ROLES)[number];
const FLAGS = new Set(["--lead", "--freelance"]);

/** A problem the person running the script can fix; printed without a stack trace. */
class UsageError extends Error {}

function isRole(value: string | undefined): value is Role {
  return ROLES.some((role) => role === value);
}

function parseArgs(args: readonly string[]): { email: string; role: Role; isLead: boolean; freelance: boolean } {
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const [email, role, ...extra] = args.filter((a) => !a.startsWith("--"));
  if (!email || !isRole(role) || extra.length > 0 || [...flags].some((f) => !FLAGS.has(f))) {
    throw new UsageError(`Usage: add-reviewer.mts <email> <${ROLES.join("|")}> [--lead] [--freelance]`);
  }
  return { email: email.trim().toLowerCase(), role, isLead: flags.has("--lead"), freelance: flags.has("--freelance") };
}

async function addReviewer(args: readonly string[]): Promise<string> {
  const { email, role, isLead, freelance } = parseArgs(args);
  const url = process.env.DATABASE_URL;
  if (!url) throw new UsageError("DATABASE_URL is not set. Run with --env-file=.env.local.");
  const sql = postgres(url, { max: 1 });
  try {
    const [person] = await sql<{ id: string; name: string }[]>`
      select id, name from "user" where lower(email) = ${email} limit 1`;
    if (!person) throw new UsageError(`No RoundPath account uses ${email}. Sign up first, then run this again.`);

    await sql.begin(async (tx) => {
      await tx`
        insert into staff_members (user_id, role, is_lead, freelance, active)
        values (${person.id}, ${role}, ${isLead}, ${freelance}, true)
        on conflict (user_id) do update set
          role = excluded.role, is_lead = excluded.is_lead, freelance = excluded.freelance, active = true`;
      await tx`
        insert into audit_events (actor_type, action, target_type, target_id, meta)
        values ('system', 'review.roster_add', 'user', ${person.id}, ${tx.json({ role, isLead, freelance, via: "script" })})`;
    });
    return `${person.name} is on the reviewer roster as ${role}${isLead ? ", lead" : ""}${freelance ? ", freelance" : ""}.`;
  } finally {
    await sql.end();
  }
}

try {
  console.log(await addReviewer(process.argv.slice(2)));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
