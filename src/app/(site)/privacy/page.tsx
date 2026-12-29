import { LegalPage, type LegalSection } from "@/components/site/legal-page";
import { SITE } from "@/lib/site";

export const metadata = { title: "Privacy Policy", description: `How ${SITE.name} collects, uses and protects your information.` };

const SECTIONS: LegalSection[] = [
  {
    title: "Who we are",
    body: [
      `${SITE.name} is an AI business advisor and business management tool for entrepreneurs in ${SITE.country}, created and run by ${SITE.creator}. ` +
      `In this policy, "we" means ${SITE.name} and "you" means anyone who uses it. For any privacy question, contact ${SITE.email}.`,
    ],
  },
  {
    title: "Information we collect",
    body: [
      "We only collect what we need to run the service:",
      [
        "Account details: your name, email address, and if you add them, your phone number, country, preferred language and a short bio. If you sign in with Google, we receive your name and email from Google.",
        "Your conversations with the AI advisor, the business ideas you save and the plans, reports and other content created for them.",
        "Business information you enter: business profiles, sales, expenses, stock, staff and similar records.",
        "Voice messages: the recording is sent for transcription and turned into text. We don't keep the audio.",
        "Feedback you give, such as 👍/👎 on an answer and any comment you add.",
        "Basic technical information: when you sign in, how many AI requests you make, and error logs that help us keep the service working.",
        "If paid plans are offered: the mobile money number you pay with and the payment status. We never see or store your mobile money PIN.",
      ],
    ],
  },
  {
    title: "How we use your information",
    body: [
      [
        "To give you the service: answer your questions, draft ideas and plans, and show your business records.",
        "To keep your account secure and stop misuse.",
        "To improve the quality of the AI's answers, for example by reviewing which answers were rated helpful or not.",
        "To send you emails you need, such as sign-in codes and password resets.",
        "To contact you when you ask us for help.",
      ],
      "We do not sell your information, and we don't use it for advertising.",
    ],
  },
  {
    title: "AI processing",
    body: [
      "To answer you, your messages and the relevant business information are sent to the AI provider that powers BizMind (Google Gemini, and OpenAI when it is active). " +
      "They process the text to produce an answer under their own data protection terms. AI answers can contain mistakes: check important numbers before you rely on them.",
    ],
  },
  {
    title: "Services that help us run BizMind",
    body: [
      "We use trusted providers to host and run the service. They only process your information for us:",
      [
        "Supabase: database, sign-in and secure storage.",
        "Vercel: hosting of the website.",
        "Google and OpenAI: AI answers, transcription and translation.",
        "Resend: sending emails such as sign-in codes.",
        "Google sign-in, if you choose to use it.",
        "MTN Mobile Money and Airtel Money, only if you pay for a plan.",
      ],
      "Some of these providers store or process data outside Rwanda. We choose providers that protect data with strong security.",
    ],
  },
  {
    title: "How long we keep information",
    body: [
      [
        "Chats you don't save as an idea, and that aren't linked to an idea or business, are deleted automatically 48 hours after the last message.",
        "Saved ideas, business records and your account stay until you delete them or ask us to delete your account.",
        "Payment records, if any, are kept as long as the law requires for financial records.",
      ],
    ],
  },
  {
    title: "How we protect it",
    body: [
      "Each account can only see its own information: this is enforced by the database itself. Connections are encrypted, payment keys are stored encrypted, " +
      "and only a small number of authorised staff can open the admin tools, with every action recorded.",
    ],
  },
  {
    title: "Your rights",
    body: [
      "Under Rwanda's law on the protection of personal data and privacy (Law No. 058/2021), you can:",
      [
        "ask for a copy of the personal information we hold about you;",
        "correct it (most details can be changed in Settings);",
        "ask us to delete your information or your account;",
        "object to or ask us to limit some uses of it.",
      ],
      `To use these rights, email ${SITE.email} or message us on WhatsApp at ${SITE.phone}. We may ask you to confirm that the account is yours.`,
    ],
  },
  {
    title: "Cookies",
    body: [
      "We use only the cookies needed to keep you signed in and remember basic settings such as light or dark mode. We don't use advertising or tracking cookies.",
    ],
  },
  {
    title: "Children",
    body: ["BizMind is meant for people aged 16 and over. If you believe a child has given us personal information, contact us and we will delete it."],
  },
  {
    title: "Changes to this policy",
    body: ["If we change this policy, we will update the date at the top. For important changes, we will also tell you in the app or by email."],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`Your business information is private, and we treat it that way. This policy explains what ${SITE.name} collects, why, and the choices you have.`}
      sections={SECTIONS}
    />
  );
}
