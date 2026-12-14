import "server-only";
import { z } from "zod";
import { accountJobHandlers } from "@/lib/account/jobs";
import { sendEmail } from "@/lib/email";
import { evaluationJobHandlers } from "@/lib/evaluate/jobs";
import { premiumJobHandlers } from "@/lib/evaluate/premium-jobs";
import { intakeJobHandlers } from "@/lib/intake/jobs";
import { hubspotJobHandlers } from "@/lib/integrations/hubspot/jobs";
import { mailJobHandlers } from "@/lib/integrations/mail/jobs";
import { lpJobHandlers } from "@/lib/lp/jobs";
import { outcomeJobHandlers } from "@/lib/outcomes/jobs";
import { submissionJobHandlers } from "@/lib/raise/submission-jobs";
import { reviewJobHandlers } from "@/lib/review/jobs";
import { taskJobHandlers } from "@/lib/raise/tasks-jobs";
import { sourcingJobHandlers } from "@/lib/portfolio/sourcing-jobs";
import { updatesJobHandlers } from "@/lib/portfolio/updates-jobs";
import { webhookJobHandlers } from "@/lib/webhooks/jobs";
import type { JobRegistry } from "./queue";

const emailPayload = z.object({
  to: z.email(),
  subject: z.string().min(1),
  text: z.string().min(1),
  replyTo: z.email().optional(),
});

/** Every job type the app runs, by name. Domain modules add their handlers here. */
export const jobRegistry: JobRegistry = {
  "email.send": async (payload) => {
    await sendEmail(emailPayload.parse(payload));
  },
  ...submissionJobHandlers,
  ...taskJobHandlers,
  ...sourcingJobHandlers,
  ...updatesJobHandlers,
  ...evaluationJobHandlers,
  ...intakeJobHandlers,
  ...webhookJobHandlers,
  ...premiumJobHandlers,
  ...lpJobHandlers,
  ...reviewJobHandlers,
  ...hubspotJobHandlers,
  ...mailJobHandlers,
  ...outcomeJobHandlers,
  ...accountJobHandlers,
};
