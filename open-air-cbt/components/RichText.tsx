import katex from "katex";

function tex(src: string) {
  try { return katex.renderToString(src, { throwOnError: false }); } catch { return src; }
}

function Plain({ t }: { t: string }) {
  const parts = t.replace(/<br\s*\/?>/gi, "\n").split(/(\^\{[^}]+\}|\^-?\w+|_\{[^}]+\}|_\d+)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("^") ? <sup key={i}>{p.slice(1).replace(/[{}]/g, "")}</sup>
        : p.startsWith("_") && p.length > 1 ? <sub key={i}>{p.slice(1).replace(/[{}]/g, "")}</sub>
        : <span key={i}>{p}</span>)}
    </>
  );
}

// Renders $latex$ with KaTeX, and x^2 / H_2 style text with sup/sub. No raw HTML is injected from questions.
export default function RichText({ text, className = "" }: { text: string; className?: string }) {
  const parts = text.split(/(\$[^$]+\$)/g);
  return (
    <span className={`whitespace-pre-line ${className}`}>
      {parts.map((p, i) =>
        p.length > 2 && p.startsWith("$") && p.endsWith("$")
          ? <span key={i} dangerouslySetInnerHTML={{ __html: tex(p.slice(1, -1)) }} />
          : <Plain key={i} t={p} />)}
    </span>
  );
}
