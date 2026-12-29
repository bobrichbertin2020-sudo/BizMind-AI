import { LegalPage, type LegalSection } from "@/components/site/legal-page";
import { SITE } from "@/lib/site";

export const metadata = { title: "Terms of Service", description: `The rules for using ${SITE.name}.` };

const SECTIONS: LegalSection[] = [
  {
    title: "About these terms",
    body: [
      `These terms are an agreement between you and ${SITE.name}, created and run by ${SITE.creator} in ${SITE.country}. ` +
      "By creating an account or using BizMind, you accept them. If you don't agree, please don't use the service.",
    ],
  },
  {
    title: "What BizMind does",
    body: [
      "BizMind gives you an AI business advisor, tools to find and develop business ideas, and tools to record and follow your business (sales, expenses, stock, reports and plans).",
    ],
  },
  {
    title: "AI advice is guidance, not a guarantee",
    body: [
      "BizMind's answers are produced by artificial intelligence. They can be incomplete, out of date or wrong, and costs, prices and forecasts are estimates.",
      [
        "Check important numbers and facts yourself before you spend money or make a big decision.",
        "BizMind is not a lawyer, accountant, tax adviser or bank. For legal, tax, registration or loan decisions, confirm with RDB, RRA, your bank or SACCO, or a qualified professional.",
        "You are responsible for the decisions you make for your business.",
      ],
    ],
  },
  {
    title: "Your account",
    body: [
      [
        "Give correct information and keep your password and sign-in codes private.",
        "You are responsible for what happens in your account. Tell us quickly if you think someone else is using it.",
        "One account per person. You must be 16 or older to use BizMind.",
      ],
    ],
  },
  {
    title: "Acceptable use",
    body: [
      "You agree not to:",
      [
        "use BizMind for anything illegal, fraudulent or harmful, including scams or illegal businesses;",
        "try to access other people's accounts or information, or to break or overload the service;",
        "copy, resell or automate the service without our permission;",
        "upload content you don't have the right to use.",
      ],
      "We may suspend or close accounts that break these rules.",
    ],
  },
  {
    title: "Your content",
    body: [
      "Your ideas, business records and conversations stay yours. You let us store and process them only to run the service for you, as described in the Privacy Policy. " +
      "Chats you don't save as an idea are deleted automatically 48 hours after the last message.",
    ],
  },
  {
    title: "Price",
    body: [
      "BizMind is currently free to use. If we introduce paid plans, we will show the prices clearly before you pay, payments will be made with mobile money, " +
      "and paid plans will run for the period shown when you subscribe.",
    ],
  },
  {
    title: "Availability and changes",
    body: [
      "We work to keep BizMind running and safe, but we can't promise it will always be available or free of errors. We may improve, change or stop features, and we will tell you about important changes.",
    ],
  },
  {
    title: "Limitation of liability",
    body: [
      `As far as the law allows, ${SITE.name} and ${SITE.creator} are not responsible for losses that come from using, or not being able to use, the service, including business decisions based on AI answers. Nothing in these terms limits rights you have under Rwandan law that can't be limited.`,
    ],
  },
  {
    title: "Ending your use",
    body: [`You can stop using BizMind at any time. To delete your account and data, contact ${SITE.email}.`],
  },
  {
    title: "Law",
    body: ["These terms are governed by the laws of the Republic of Rwanda."],
  },
  {
    title: "Changes to these terms",
    body: ["We may update these terms. We will change the date at the top and, for important changes, tell you in the app or by email. Using BizMind after a change means you accept the new terms."],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={`Please read these terms before using ${SITE.name}. They are written to be simple and clear.`}
      sections={SECTIONS}
    />
  );
}
