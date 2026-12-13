import "server-only";
import { z } from "zod";
import { sendEmail } from "@/lib/email";
import { evaluationJobHandlers } from "@/lib/evaluate/jobs";
import { intakeJobHandlers } from "@/lib/intake/jobs";
import { submissionJobHandlers } from "@/lib/raise/submission-jobs";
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
};
