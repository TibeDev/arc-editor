import { lazy } from "react";
import type { Components } from "react-markdown";
import { resolveMarketplaceUrl } from "../../../lib/marketplace";

type ReadmeMarkdownProps = {
  text: string;
  rawBase: string;
  treeBase: string;
  onOpenUrl: (url: string) => void;
};

const README_HEADING = "mx-0 mt-2xl mb-sm text-app-text font-medium leading-tight";
const README_INLINE_CODE = "px-xs py-px border border-app-border rounded-xs bg-app-canvas text-app-text font-code text-sm";
const README_PRE = "overflow-auto mx-0 mt-0 mb-xl px-xl py-lg border border-app-border rounded-lg bg-app-canvas text-app-text font-code text-sm leading-normal [&>code]:p-0 [&>code]:border-0 [&>code]:rounded-none [&>code]:bg-transparent [&>code]:text-inherit [&>code]:font-code [&>code]:text-sm [&>code]:leading-normal [&>code]:whitespace-pre";
const README_LINK = "rounded-xs text-app-accent underline-offset-3 hover:underline transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-2";
const README_TABLE = "block w-full overflow-x-auto border-collapse text-md";
const README_TH = "border border-app-border px-lg py-sm text-left align-top bg-app-raised text-app-text font-medium";
const README_TD = "border border-app-border px-lg py-sm text-left align-top text-app-secondary";

const ReadmeMarkdown = lazy(async () => {
  const [{ default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: function ReadmeMarkdown({ text, rawBase, treeBase, onOpenUrl }: ReadmeMarkdownProps) {
      const components: Components = {
        h1: ({ children }) => <h1 className={[README_HEADING, "text-2xl"].join(" ")}>{children}</h1>,
        h2: ({ children }) => <h2 className={[README_HEADING, "text-xl"].join(" ")}>{children}</h2>,
        h3: ({ children }) => <h3 className={[README_HEADING, "text-lg"].join(" ")}>{children}</h3>,
        h4: ({ children }) => <h4 className={[README_HEADING, "text-md"].join(" ")}>{children}</h4>,
        h5: ({ children }) => <h5 className={[README_HEADING, "text-md"].join(" ")}>{children}</h5>,
        h6: ({ children }) => <h6 className={[README_HEADING, "text-md"].join(" ")}>{children}</h6>,
        p: ({ children }) => <p className="mx-0 mt-0 mb-lg">{children}</p>,
        ul: ({ children }) => <ul className="mx-0 mt-0 mb-lg pl-2xl">{children}</ul>,
        ol: ({ children }) => <ol className="mx-0 mt-0 mb-lg pl-2xl">{children}</ol>,
        li: ({ children }) => <li className="mx-0 my-xs">{children}</li>,
        code: ({ className, children }) => <code className={[README_INLINE_CODE, className].filter(Boolean).join(" ")}>{children}</code>,
        pre: ({ children }) => <pre className={README_PRE}>{children}</pre>,
        blockquote: ({ children }) => <blockquote className="mx-0 mt-0 mb-lg py-0.5 pl-lg pr-0 border-l-2 border-app-border text-app-muted [&>p:last-child]:mb-0">{children}</blockquote>,
        table: ({ children }) => <table className={README_TABLE}>{children}</table>,
        th: ({ children }) => <th className={README_TH}>{children}</th>,
        td: ({ children }) => <td className={README_TD}>{children}</td>,
        hr: () => <hr className="mx-0 my-2xl border-0 border-t border-t-app-border" />,
        a: ({ href, children }) => {
          const url = href ? resolveMarketplaceUrl(href, treeBase) : null;
          if (!url) return <span>{children}</span>;
          return (
            <a
              href={url}
              className={README_LINK}
              onClick={(event) => {
                event.preventDefault();
                onOpenUrl(url);
              }}
            >
              {children}
            </a>
          );
        },
        img: ({ src, alt }) => {
          const url = typeof src === "string" ? resolveMarketplaceUrl(src, rawBase) : null;
          return url ? <img src={url} alt={alt ?? ""} loading="lazy" className="block max-w-full h-auto mx-0 my-lg rounded-lg" /> : null;
        },
      };
      return (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          urlTransform={(url) => url}
          components={components}
        >
          {text}
        </ReactMarkdown>
      );
    },
  };
});


export default ReadmeMarkdown;
