import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import { tokenize, languageOf } from "../../utils/highlight";

const TOKEN_CLASS_BY_TYPE = {
  plain: "token-plain",
  comment: "token-comment",
  string: "token-string",
  number: "token-number",
  keyword: "token-keyword",
  fn: "token-fn",
  key: "token-key",
  tag: "token-tag",
  attr: "token-attr",
  punct: "token-punct",
  constant: "token-constant",
  class: "token-class",
};

const isSafeUrl = (url) => {
  if (typeof url !== "string" || !url.trim()) return false;
  const value = url.trim();
  if (/^(javascript|data|vbscript|file):/i.test(value)) return false;
  if (/^(https?|mailto|ftp):\/\//i.test(value)) return true;
  if (value.startsWith("/")) return true;
  return false;
};

const CodeBlock = ({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const tokens = tokenize(code || "", languageOf(language) || "plaintext");

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable; the user can still select the code */
    }
  };

  return (
    <div className="ai-code-block">
      <div className="flex items-center justify-between gap-2 rounded-t-lg bg-ink-900 px-3 py-1.5 dark:bg-ink-950">
        <span className="font-mono text-[10px] text-mist">{language || "code"}</span>
        <button
          type="button"
          onClick={copyCode}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-mist transition-colors hover:bg-ink-800"
          aria-label="Copy code block"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-b-lg bg-ink-950 p-2.5 text-[11px] leading-relaxed text-mist">
        <code>
          {tokens.map((token, index) => (
            <span key={`${token.type}-${index}`} className={TOKEN_CLASS_BY_TYPE[token.type] || "token-plain"}>
              {token.text}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
};

const AiMarkdown = memo(function AiMarkdown({ content }) {
  const components = {
    h1: ({ children }) => <h1 className="ai-md-h1 mt-3 mb-2 text-[13px] font-semibold first:mt-0">{children}</h1>,
    h2: ({ children }) => <h2 className="ai-md-h2 mt-3 mb-1.5 text-[12.5px] font-semibold first:mt-0">{children}</h2>,
    h3: ({ children }) => <h3 className="ai-md-h3 mt-2.5 mb-1 text-[12px] font-semibold first:mt-0">{children}</h3>,
    h4: ({ children }) => <h4 className="ai-md-h4 mt-2 mb-1 text-[11.5px] font-semibold first:mt-0">{children}</h4>,
    h5: ({ children }) => <h5 className="ai-md-h5 mt-2 mb-1 text-[11px] font-semibold first:mt-0">{children}</h5>,
    h6: ({ children }) => <h6 className="ai-md-h6 mt-2 mb-1 text-[10.5px] font-semibold first:mt-0">{children}</h6>,
    p: ({ children }) => <p className="my-1.5 text-[11.5px] leading-relaxed first:mt-0">{children}</p>,
    a: ({ href, children }) =>
      isSafeUrl(href) ? (
        <a
          href={href}
          className="ai-md-link text-brand-600 underline dark:text-brand-300"
          target="_blank"
          rel="noreferrer noopener"
        >
          {children}
        </a>
      ) : (
        <span>{children}</span>
      ),
    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
    ul: ({ children }) => <ul className="my-1.5 list-disc pl-4 text-[11.5px] leading-relaxed">{children}</ul>,
    ol: ({ children }) => <ol className="my-1.5 list-decimal pl-4 text-[11.5px] leading-relaxed">{children}</ol>,
    blockquote: ({ children }) => <blockquote className="my-1.5 border-l-2 border-line pl-2 text-muted">{children}</blockquote>,
    code: ({ className, children }) => {
      const match = /language-([\w+#.-]*)/.exec(className || "");
      const code = String(children ?? "");
      if (match) {
        return <CodeBlock language={match[1]} code={code} />;
      }
      return (
        <code className="ai-md-inline-code rounded bg-hover px-1 py-0.5 font-mono text-[10.5px] text-graphite dark:bg-ink-800 dark:text-mist">
          {code}
        </code>
      );
    },
    pre: ({ children }) => <pre className="overflow-x-auto rounded-lg bg-ink-950 p-2.5 text-[11px] leading-relaxed text-mist">{children}</pre>,
    table: ({ children }) => (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-[10.5px]">{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border border-line px-2 py-1 text-left font-semibold dark:border-line-dark">{children}</th>,
    td: ({ children }) => <td className="border border-line px-2 py-1 dark:border-line-dark">{children}</td>,
    hr: () => <hr className="my-2 border-line dark:border-line-dark" />,
  };

  if (!content) {
    return <p className="text-[11px] text-subtle dark:text-faint">No response yet.</p>;
  }

  return (
    <div className="ai-markdown text-[11.5px] text-graphite dark:text-mist">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} url="about:blank">
        {content}
      </ReactMarkdown>
    </div>
  );
});

export default AiMarkdown;
