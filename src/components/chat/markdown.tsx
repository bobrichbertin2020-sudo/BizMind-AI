"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Raw HTML in model output is ignored by react-markdown (no rehype-raw), so this is XSS-safe.
const components: Components = {
  h1: ({ children }) => <h3 className="text-lg font-semibold mt-4 mb-2">{children}</h3>,
  h2: ({ children }) => <h3 className="text-base font-semibold mt-4 mb-2">{children}</h3>,
  h3: ({ children }) => <h4 className="font-semibold mt-3 mb-1.5">{children}</h4>,
  h4: ({ children }) => <h4 className="font-semibold mt-3 mb-1">{children}</h4>,
  p: ({ children }) => <p className="leading-7 [&:not(:first-child)]:mt-3">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-6 my-3 space-y-1.5">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-6 my-3 space-y-1.5">{children}</ol>,
  li: ({ children }) => <li className="leading-7 pl-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-4 border-primary/30 pl-4 my-3 text-muted-foreground">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-border" />,
  code: ({ className, children }) =>
    className ? (
      <code className={`${className} block`}>{children}</code>
    ) : (
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>
    ),
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{children}</pre>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children }) => <th className="px-3 py-2 text-left font-semibold border-b">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 border-b last:border-0 align-top">{children}</td>,
};

export function Markdown({ content }: { content: string }) {
  return (
    <div className="text-[15px] text-foreground/90 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
