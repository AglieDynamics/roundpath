import "server-only";
import { z } from "zod";
import type { JobRegistry } from "@/lib/jobs/queue";
import { SCORE_JOB, scoreApplication } from "./scoring";

const scorePayload = z.object({ applicationId: z.uuid() });

/** Intake background work: fit scoring and the scorecard order for each application. */
export const intakeJobHandlers: JobRegistry = {
  [SCORE_JOB]: async (payload) => {
    await scoreApplication(scorePayload.parse(payload).applicationId);
  },
};
