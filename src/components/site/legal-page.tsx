import Link from "next/link";
import { SITE } from "@/lib/site";

export type LegalSection = { title: string; body: (string | string[])[] };

/** Layout for Privacy and Terms: title, date, sections (paragraphs and bullet lists), contact box. */
export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <article className="container mx-auto max-w-4xl px-4 pb-12 pt-4 sm:pb-16 sm:pt-6">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {SITE.legalUpdated}</p>
      <p className="mt-6 leading-relaxed">{intro}</p>

      {sections.map((s, i) => (
        <section key={s.title} className="mt-8">
          <h2 className="text-xl font-semibold">{i + 1}. {s.title}</h2>
          {s.body.map((b, j) =>
            Array.isArray(b) ? (
              <ul key={j} className="mt-3 list-disc space-y-1.5 pl-6 leading-relaxed">
                {b.map((li) => <li key={li}>{li}</li>)}
              </ul>
            ) : (
              <p key={j} className="mt-3 leading-relaxed">{b}</p>
            )
          )}
        </section>
      ))}

      <div className="mt-10 rounded-lg border bg-muted/40 p-5 text-sm">
        <p className="font-medium">Questions?</p>
        <p className="mt-1 text-muted-foreground">
          Email <a href={`mailto:${SITE.email}`} className="font-medium text-brand-600 hover:underline">{SITE.email}</a>,
          WhatsApp <a href={SITE.whatsappHref} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 hover:underline">{SITE.phone}</a>,
          or see <Link href="/contact" className="font-medium text-brand-600 hover:underline">all contact options</Link>.
        </p>
      </div>
    </article>
  );
}
