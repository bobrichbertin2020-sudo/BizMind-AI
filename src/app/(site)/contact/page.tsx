import { Instagram, Mail, MessageCircle, Phone } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { SITE } from "@/lib/site";

export const metadata = {
  title: "Contact",
  description: `Contact ${SITE.name}: WhatsApp, phone, email and Instagram.`,
};

const CHANNELS = [
  {
    icon: MessageCircle,
    title: "WhatsApp",
    value: SITE.phone,
    note: "The fastest way to reach us",
    href: SITE.whatsappHref,
    cta: "Chat on WhatsApp",
    external: true,
    color: "text-green-600 bg-green-50 dark:bg-green-950/40",
  },
  {
    icon: Phone,
    title: "Phone",
    value: SITE.phone,
    note: "Call us",
    href: SITE.phoneHref,
    cta: "Call",
    external: false,
    color: "text-brand-600 bg-brand-50 dark:bg-brand-950/40",
  },
  {
    icon: Mail,
    title: "Email",
    value: SITE.email,
    note: "For questions, support and partnerships",
    href: `mailto:${SITE.email}?subject=${encodeURIComponent("BizMind AI")}`,
    cta: "Send an email",
    external: false,
    color: "text-blue-600 bg-blue-50 dark:bg-blue-950/40",
  },
  {
    icon: Instagram,
    title: "Instagram",
    value: SITE.instagram,
    note: "News and updates",
    href: SITE.instagramHref,
    cta: "Follow on Instagram",
    external: true,
    color: "text-pink-600 bg-pink-50 dark:bg-pink-950/40",
  },
];

export default function ContactPage() {
  return (
    <div className="container mx-auto max-w-4xl px-4 pb-12 pt-4 sm:pb-16 sm:pt-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Contact us</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Questions about {SITE.name}, help with your account, or ideas to make it better? Reach out: we&apos;re happy to help.
          You can write in Kinyarwanda, English or French.
        </p>
      </div>

      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        {CHANNELS.map((c) => (
          <Card key={c.title}>
            <CardContent className="flex h-full flex-col gap-4 p-6">
              <div className="flex items-start gap-4">
                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${c.color}`}>
                  <c.icon className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold">{c.title}</h2>
                  <p className="break-all font-medium">{c.value}</p>
                  <p className="text-sm text-muted-foreground">{c.note}</p>
                </div>
              </div>
              <a
                href={c.href}
                {...(c.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="mt-auto inline-flex min-h-10 items-center justify-center rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent"
              >
                {c.cta}
              </a>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6 border-brand-200 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/20">
        <CardContent className="p-6 text-center">
          <p className="text-sm text-muted-foreground">{SITE.name} was created by</p>
          <p className="mt-1 text-xl font-bold">{SITE.creator}</p>
          <p className="mt-1 text-sm text-muted-foreground">{SITE.country}</p>
        </CardContent>
      </Card>
    </div>
  );
}
