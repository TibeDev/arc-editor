import { isValidElement, useId, useMemo } from "react";
import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGemoji from "remark-gemoji";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkSmartypants from "remark-smartypants";
import "katex/dist/katex.min.css";
import {
  copyText,
  isAllowedExternalHref,
  isBlockedHref,
  isHttpHref,
} from "../../../../lib/agents/sanitize";
import { Button, useTransientState } from "../../../../ui";
import { useAgentsHost } from "../../host";
import AgentMermaid from "./AgentMermaid";

const markdownSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "mark"],
};

type HastNode = {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

function createFragmentLinksPlugin(prefix: string) {
  return function fragmentLinksPlugin() {
    return (tree: unknown) => {
      const root = tree as HastNode;
      const idMap = new Map<string, string>();
      const anchors: HastNode[] = [];
      const elements: HastNode[] = [];
      const visit = (node: HastNode) => {
        if (node.type === "element") {
          elements.push(node);
          const id = node.properties?.id;
          if (typeof id === "string") {
            const uniqueId = `${prefix}${id}`;
            idMap.set(id, uniqueId);
            node.properties = { ...node.properties, id: uniqueId };
          }
          if (node.tagName === "a" && typeof node.properties?.href === "string") {
            anchors.push(node);
          }
        }
        for (const child of node.children ?? []) visit(child);
      };
      visit(root);
      for (const element of elements) {
        const properties = element.properties;
        if (!properties) continue;
        for (const attribute of ["aria-describedby", "aria-labelledby"]) {
          const value = properties[attribute];
          if (typeof value === "string") {
            const mapped = idMap.get(value);
            if (mapped) properties[attribute] = mapped;
          }
        }
      }
      for (const anchor of anchors) {
        const href = anchor.properties?.href;
        if (typeof href !== "string" || !href.startsWith("#")) continue;
        const fragment = href.slice(1);
        if (!fragment) continue;
        const mapped =
          idMap.get(fragment) ?? idMap.get(`user-content-${fragment}`);
        if (mapped) {
          anchor.properties = { ...anchor.properties, href: `#${mapped}` };
        }
      }
    };
  };
}

function textFromNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textFromNode).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textFromNode(node.props.children);
  }
  return "";
}

function CodeBlock({ children, code }: { children: ReactNode; code: string }) {
  const { active: copied, show } = useTransientState();
  return (
    <div className="agents-code-block">
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        className="agents-code-copy"
        aria-label={copied ? "Copied" : "Copy code"}
        onClick={() => {
          void copyText(code)
            .then(show)
            .catch(() => undefined);
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </Button>
      <pre>{children}</pre>
    </div>
  );
}

export default function AgentMarkdown({ text }: { text: string }) {
  const host = useAgentsHost();
  const rawId = useId();
  const idPrefix = `agents-md-${rawId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}-`;
  const fragmentLinks = useMemo(
    () => createFragmentLinksPlugin(idPrefix),
    [idPrefix],
  );
  return (
    <div className="agents-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkSmartypants, remarkGemoji]}
        remarkRehypeOptions={{ clobberPrefix: "" }}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, markdownSchema],
          fragmentLinks,
          [rehypeKatex, { throwOnError: false, strict: "ignore" }],
          [rehypeHighlight, { plainText: ["mermaid"] }],
        ]}
        components={{
          a: ({ href, children, node: _node, ...props }) => {
            const value = href ?? "";
            if (!value || isBlockedHref(value)) {
              return <span>{children}</span>;
            }
            if (value.startsWith("#")) {
              return (
                <a
                  {...props}
                  href={value}
                  onClick={(event) => {
                    const target = document.getElementById(value.slice(1));
                    if (!target) return;
                    event.preventDefault();
                    if (typeof target.scrollIntoView === "function") {
                      target.scrollIntoView({ block: "start" });
                    }
                  }}
                >
                  {children}
                </a>
              );
            }
            if (isHttpHref(value) && isAllowedExternalHref(value)) {
              return (
                <a
                  {...props}
                  href={value}
                  onClick={(event) => {
                    event.preventDefault();
                    host.openExternalUrl(value);
                  }}
                >
                  {children}
                </a>
              );
            }
            return (
              <button
                type="button"
                className="agents-link-copy"
                onClick={() => void copyText(value)}
              >
                {children}
              </button>
            );
          },
          img: ({ src, alt, title, node: _node, ...props }) => {
            const value = typeof src === "string" ? src : "";
            if (!value || isBlockedHref(value) || !isHttpHref(value)) {
              return (
                <span className="agents-image-alt">[{alt ?? "image"}]</span>
              );
            }
            return (
              <img
                {...props}
                className="agents-markdown-image"
                src={value}
                alt={alt ?? ""}
                title={title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            );
          },
          pre: ({ children }) => {
            if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
              const className =
                typeof children.props.className === "string"
                  ? children.props.className
                  : "";
              if (className.split(/\s+/).includes("language-mermaid")) {
                return <AgentMermaid code={textFromNode(children.props.children)} />;
              }
            }
            const code = textFromNode(children);
            return (
              <CodeBlock code={code.replace(/\n$/, "")}>
                {children}
              </CodeBlock>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
