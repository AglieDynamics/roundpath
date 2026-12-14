import "server-only";
import type { JobRegistry } from "@/lib/jobs/queue";
import { REPORT_EMAIL_JOB, deliverReportEmail } from "./sends";

/** LP reporting's background jobs, wired into the central job registry. */
export const lpJobHandlers: JobRegistry = {
  [REPORT_EMAIL_JOB]: deliverReportEmail,
};
