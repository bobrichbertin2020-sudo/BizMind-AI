import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends email through the SMTP settings in the environment (SMTP_HOST, SMTP_PORT,
 * SMTP_USER, SMTP_PASS, SMTP_SENDER_EMAIL, SMTP_SENDER_NAME). Server only.
 */

let transport: Transporter | null = null;

export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.SMTP_SENDER_EMAIL);
}

function getTransport(): Transporter {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

/** Test and reserved addresses that must never get real email (they bounce and hurt the sender's name). */
export function isUndeliverable(email: string | null | undefined): boolean {
  if (!email || !email.includes("@")) return true;
  const domain = email.split("@").pop()!.toLowerCase();
  return /^(example\.(com|org|net)|localhost)$/.test(domain) || /\.(test|example|invalid|localhost|local)$/.test(domain);
}

export async function sendEmail(msg: { to: string; subject: string; html: string; text: string }): Promise<void> {
  const name = process.env.SMTP_SENDER_NAME || "BizMind AI";
  await getTransport().sendMail({
    from: { name, address: process.env.SMTP_SENDER_EMAIL! },
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
  });
}
