import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "@/lib/env";

let transporter: Transporter | undefined;

function transport(): Transporter {
  transporter ??= nodemailer.createTransport(env.SMTP_URL);
  return transporter;
}

export type Email = {
  to: string;
  subject: string;
  /** Plain-text body; every email has one. */
  text: string;
  replyTo?: string;
};

/** Sends one email over SMTP. Throws on delivery failure so callers can retry or report. */
export async function sendEmail(email: Email): Promise<void> {
  await transport().sendMail({
    from: env.EMAIL_FROM,
    to: email.to,
    subject: email.subject,
    text: email.text,
    replyTo: email.replyTo,
  });
}
