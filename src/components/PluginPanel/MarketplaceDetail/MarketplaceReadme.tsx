import { lazy } from "react";
import { resolveMarketplaceUrl } from "../../../lib/marketplace";

type ReadmeMarkdownProps = {
  text: string;
  rawBase: string;
  treeBase: string;
  onOpenUrl: (url: string) => void;
};

const ReadmeMarkdown = lazy(async () => {
  const [{ default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: function ReadmeMarkdown({ text, rawBase, treeBase, onOpenUrl }: ReadmeMarkdownProps) {
      return (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          urlTransform={(url) => url}
          components={{
            a: ({ href, children }) => {
              const url = href ? resolveMarketplaceUrl(href, treeBase) : null;
              if (!url) return <span>{children}</span>;
              return (
                <a
                  href={url}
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
              return url ? <img src={url} alt={alt ?? ""} loading="lazy" /> : null;
            },
          }}
        >
          {text}
        </ReactMarkdown>
      );
    },
  };
});


export default ReadmeMarkdown;
