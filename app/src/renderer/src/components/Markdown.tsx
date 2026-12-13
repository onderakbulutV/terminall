import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Claude's answers in Markdown, drawn as React elements (no raw HTML is ever rendered), in the window's type scale.
// Links open in the browser (the main process opens only https:// ones).
const COMPONENTS: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">{children}</a>,
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-heading font-semibold text-bright">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-heading font-semibold text-bright">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 text-title font-semibold text-bright">{children}</h4>,
  ul: ({ children }) => <ul className="my-2 ml-5 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 ml-5 list-decimal space-y-1">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-border-focus pl-3 text-muted">{children}</blockquote>,
  code: ({ className, children }) => className?.startsWith("language-")
    ? <code className={className}>{children}</code>
    : <code className="rounded bg-bar px-1.5 py-0.5 font-mono text-[0.9em] text-bright">{children}</code>,
  pre: ({ children }) => <pre className="my-2 overflow-x-auto rounded-lg border border-border bg-bar p-3 font-mono text-body text-text">{children}</pre>,
  table: ({ children }) => <div className="my-2 overflow-x-auto"><table className="w-full border-collapse text-body">{children}</table></div>,
  th: ({ children }) => <th className="border border-border px-2.5 py-1.5 text-left font-semibold text-bright">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2.5 py-1.5">{children}</td>,
  hr: () => <hr className="my-3 border-border" />,
};

export function Markdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</ReactMarkdown>;
}
