/** What a webhook endpoint is created with. Pure: shared by the settings form, the API and its OpenAPI document. */
import { z } from "zod";
import { WEBHOOK_EVENTS } from "./events";

export const ENDPOINT_URL_MAX = 500;

export const endpointInputSchema = z.object({
  url: z.string().trim().min(1, "Enter the URL to send events to").max(ENDPOINT_URL_MAX, "Use a shorter URL"),
  events: z
    .array(z.enum(WEBHOOK_EVENTS, "Choose events from the list"))
    .min(1, "Choose at least one event")
    .refine((events) => new Set(events).size === events.length, "Choose each event once"),
});

export type EndpointInput = z.input<typeof endpointInputSchema>;
