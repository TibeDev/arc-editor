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
import AgentVisualCard from "./AgentVisualCard";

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

type MdastNode = {
  type?: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: MdastNode[];
};

function remarkRenderFences() {
  return (tree: unknown) => {
    const convert = (node: MdastNode) => {
      if (
        node.type === "code" &&
        node.lang?.toLowerCase() === "html" &&
        (node.meta ?? "").trim() === "render"
      ) {
        node.lang = "arc-visual";
        node.meta = null;
      }
      for (const child of node.children ?? []) convert(child);
    };
    const group = (node: MdastNode) => {
      if (!node.children) return;
      for (const child of node.children) group(child);
      const grouped: MdastNode[] = [];
      for (let index = 0; index < node.children.length; ) {
        const current = node.children[index];
        if (current?.type === "code" && current.lang === "arc-visual") {
          let end = index + 1;
          while (
            end < node.children.length &&
            node.children[end]?.type === "code" &&
            node.children[end]?.lang === "arc-visual"
          ) {
            end += 1;
          }
          if (end - index > 1) {
            grouped.push({
              type: "code",
              lang: "arc-visual-group",
              meta: null,
              value: JSON.stringify(
                node.children.slice(index, end).map((entry) => ({
                  html: entry.value ?? "",
                })),
              ),
            });
            index = end;
            continue;
          }
        }
        if (current) grouped.push(current);
        index += 1;
      }
      node.children = grouped;
    };
    const root = tree as MdastNode;
    convert(root);
    group(root);
  };
}

function classList(node: HastNode): string[] {
  const value = node.properties?.className;
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  return [];
}

function addClasses(node: HastNode, classes: string) {
  const existing = classList(node);
  const additions = classes.split(/\s+/).filter((entry) => entry && !existing.includes(entry));
  if (!additions.length) return;
  node.properties = {
    ...node.properties,
    className: [...existing, ...additions],
  };
}

function hasProperty(node: HastNode, names: string[]): boolean {
  const properties = node.properties;
  if (!properties) return false;
  return names.some((name) => properties[name] !== undefined && properties[name] !== false);
}

const MARKDOWN_HEADING_CLASSES = {
  h1: "mt-lg mb-sm text-app-text font-semibold leading-tight text-2xl",
  h2: "mt-lg mb-sm text-app-text font-semibold leading-tight text-xl",
  h3: "mt-lg mb-sm text-app-text font-semibold leading-tight text-lg",
  h4: "mt-lg mb-sm text-app-text font-semibold leading-tight text-md",
  h5: "mt-lg mb-sm text-app-secondary font-semibold leading-tight text-md",
  h6: "mt-lg mb-sm text-app-secondary font-semibold leading-tight text-md",
} satisfies Record<string, string>;

const HLJS_CLASSES = {
  "hljs-comment": "text-app-syntax-comment italic",
  "hljs-quote": "text-app-syntax-comment italic",
  "hljs-keyword": "text-app-syntax-keyword",
  "hljs-selector-tag": "text-app-syntax-keyword",
  "hljs-literal": "text-app-syntax-keyword",
  "hljs-section": "text-app-syntax-keyword",
  "hljs-link": "text-app-syntax-keyword",
  "hljs-doctag": "text-app-syntax-keyword",
  "hljs-control": "text-app-syntax-control",
  "hljs-built_in": "text-app-syntax-type",
  "hljs-type": "text-app-syntax-type",
  "hljs-number": "text-app-syntax-number",
  "hljs-bullet": "text-app-syntax-number",
  "hljs-string": "text-app-syntax-string",
  "hljs-regexp": "text-app-syntax-string",
  "hljs-attr": "text-app-syntax-attribute",
  "hljs-attribute": "text-app-syntax-attribute",
  "hljs-property": "text-app-syntax-property",
  "hljs-variable": "text-app-syntax-property",
  "hljs-template-variable": "text-app-syntax-property",
  "hljs-params": "text-app-syntax-property",
  "hljs-tag": "text-app-syntax-tag",
  "hljs-name": "text-app-syntax-tag",
  "hljs-selector-id": "text-app-syntax-tag",
  "hljs-selector-class": "text-app-syntax-tag",
  "hljs-operator": "text-app-syntax-operator",
  "hljs-punctuation": "text-app-syntax-operator",
  "hljs-meta": "text-app-syntax-meta",
  "hljs-invalid": "text-app-syntax-invalid bg-app-syntax-invalid-bg",
  "hljs-addition": "text-app-success bg-[color-mix(in_srgb,var(--app-success)_16%,transparent)]",
  "hljs-deletion": "text-app-error bg-[color-mix(in_srgb,var(--app-error)_16%,transparent)]",
  "hljs-emphasis": "italic",
  "hljs-strong": "font-semibold",
} satisfies Record<string, string>;

function hljsClasses(classes: string[], ancestors: string[][]): string {
  const all = new Set(classes);
  const ancestorClass = (name: string) =>
    ancestors.some((list) => list.includes(name));
  const result: string[] = [];
  if (all.has("hljs")) result.push("text-app-text bg-transparent");
  if (all.has("hljs-title")) {
    const isType =
      all.has("class_") || ancestorClass("hljs-class");
    const isFunction =
      all.has("function_") || ancestorClass("hljs-function");
    if (isType && !isFunction) result.push("text-app-syntax-type");
    else result.push("text-app-syntax-function");
  }
  for (const name of classes) {
    if (name === "hljs-title" || !HLJS_CLASSES[name as keyof typeof HLJS_CLASSES]) continue;
    result.push(HLJS_CLASSES[name as keyof typeof HLJS_CLASSES]);
  }
  return result.join(" ");
}

function markdownClassesPlugin() {
  return (tree: unknown) => {
    const visit = (node: HastNode, parent: HastNode | undefined, ancestors: string[][]) => {
      if (node.type === "element" && node.tagName) {
        const tag = node.tagName;
        const classes = classList(node);
        const properties = node.properties ?? {};
        if (MARKDOWN_HEADING_CLASSES[tag as keyof typeof MARKDOWN_HEADING_CLASSES]) {
          addClasses(node, MARKDOWN_HEADING_CLASSES[tag as keyof typeof MARKDOWN_HEADING_CLASSES]);
        } else if (tag === "p") {
          addClasses(node, parent?.tagName === "li" ? "my-xs wrap-anywhere" : "my-sm wrap-anywhere");
        } else if (tag === "em") {
          addClasses(node, "italic");
        } else if (tag === "del") {
          addClasses(node, "text-app-muted");
        } else if (tag === "mark") {
          addClasses(node, "px-xs rounded-xs bg-[color-mix(in_srgb,var(--app-warning)_35%,transparent)] text-app-text");
        } else if (tag === "kbd") {
          addClasses(node, "inline-block px-xs border border-app-border border-b-2 rounded-sm bg-app-raised text-app-text text-sm leading-normal");
        } else if (tag === "sup") {
          addClasses(node, "text-sm leading-[calc(var(--leading-normal)*0)] align-super");
        } else if (tag === "sub") {
          addClasses(node, "text-sm leading-[calc(var(--leading-normal)*0)] align-sub");
        } else if (tag === "ul" || tag === "ol") {
          const inFootnote = parent?.tagName === "section" &&
            hasProperty(parent, ["dataFootnotes", "data-footnotes"]);
          const nested = parent?.tagName === "li";
          if (inFootnote) addClasses(node, "my-sm pl-xl");
          else addClasses(node, nested ? "my-xs pl-2xl" : "my-sm pl-2xl");
        } else if (tag === "li") {
          addClasses(node, "my-xs wrap-anywhere");
          if (classes.includes("task-list-item")) addClasses(node, "list-none");
        } else if (tag === "input" && properties.type === "checkbox") {
          addClasses(node, "size-[calc(var(--font-lg))] mr-xs ml-0 my-0 align-middle accent-app-accent");
        } else if (tag === "blockquote") {
          if (parent?.tagName === "blockquote") {
            addClasses(node, "my-sm px-lg py-xs border-l-2 border-app-border rounded-r-sm bg-transparent text-app-secondary");
          } else {
            addClasses(node, "my-lg px-lg py-xs border-l-2 border-app-accent rounded-r-sm bg-[color-mix(in_srgb,var(--app-raised)_45%,transparent)] text-app-secondary");
          }
        } else if (tag === "hr") {
          addClasses(node, "h-px my-xl border-0 bg-app-border");
        } else if (tag === "code") {
          if (parent?.tagName === "pre") {
            addClasses(node, "block p-0 border-0 bg-transparent font-code text-md whitespace-pre");
          } else {
            addClasses(node, "px-xs py-px border border-app-border-subtle rounded-sm bg-app-surface font-code text-md");
          }
        } else if (tag === "table") {
          addClasses(node, "block w-max max-w-full my-lg overflow-x-auto scrollbar-none border-collapse text-md");
        } else if (tag === "th" || tag === "td") {
          const align = typeof properties.align === "string" ? properties.align : "";
          const alignment =
            align === "center" ? "text-center" : align === "right" ? "text-right" : tag === "th" ? "text-left" : "";
          addClasses(node, ["px-sm py-xs border border-app-border align-top", tag === "th" ? "bg-app-raised text-app-text font-semibold" : "", alignment].filter(Boolean).join(" "));
        } else if (tag === "a") {
          const footnote = hasProperty(node, ["dataFootnoteRef", "data-footnote-ref"]);
          addClasses(
            node,
            footnote
              ? "text-app-accent-strong text-sm no-underline hover:text-app-accent"
              : "text-app-accent-strong underline underline-offset-[calc(var(--leading-normal)*0.1em)] hover:text-app-accent",
          );
        } else if (tag === "details") {
          addClasses(node, "group my-lg px-lg py-sm border border-app-border-subtle rounded-md bg-[color-mix(in_srgb,var(--app-raised)_45%,transparent)]");
        } else if (tag === "summary") {
          addClasses(node, "cursor-pointer text-app-text font-medium group-open:mb-sm");
        } else if (tag === "section" && hasProperty(node, ["dataFootnotes", "data-footnotes"])) {
          addClasses(node, "mt-xl pt-lg border-t border-app-border text-app-secondary text-md");
        }
        if (classes.includes("katex-display")) {
          addClasses(node, "my-lg py-xs overflow-x-auto overflow-y-hidden scrollbar-none");
        }
        if (classes.includes("sr-only")) {
          addClasses(node, "sr-only");
        }
        if (classes.some((entry) => entry.startsWith("hljs"))) {
          addClasses(node, hljsClasses(classes, ancestors));
        }
        for (const child of node.children ?? []) {
          visit(child, node, [...ancestors, classes]);
        }
        return;
      }
      for (const child of node.children ?? []) {
        visit(child, parent, ancestors);
      }
    };
    visit(tree as HastNode, undefined, []);
  };
}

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

function parseVisualVersions(raw: string): { id: string; html: string }[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const versions = parsed.flatMap((entry, index) => {
      if (typeof entry !== "object" || entry === null) return [];
      const html = (entry as { html?: unknown }).html;
      if (typeof html === "string") {
        return [{ id: `fence-${index}`, html }];
      }
      return [];
    });
    return versions.length === parsed.length && versions.length ? versions : null;
  } catch {
    return null;
  }
}

function CodeBlock({ children, code }: { children: ReactNode; code: string }) {
  const { active: copied, show } = useTransientState();
  return (
    <div className="agents-code-block relative my-lg">
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        className="agents-code-copy absolute top-xs right-xs z-content border [html_&]:border-app-border-subtle [html_&]:bg-app-surface text-app-secondary"
        aria-label={copied ? "Copied" : "Copy code"}
        onClick={() => {
          void copyText(code)
            .then(show)
            .catch(() => undefined);
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </Button>
      <pre className="m-0! p-lg! pr-3xl! overflow-x-auto scrollbar-none rounded-md bg-app-raised border border-app-border-subtle font-code text-md leading-[calc(var(--leading-normal)*1.033333)]">{children}</pre>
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
    <div className="agents-markdown min-w-0 text-app-text leading-[calc(var(--leading-normal)*1.1)] select-text selection:bg-[color-mix(in_srgb,var(--app-accent)_35%,transparent)] selection:text-app-text *:first:mt-0 *:last:mb-0">
      <ReactMarkdown
        remarkPlugins={[remarkRenderFences, remarkGfm, remarkMath, remarkSmartypants, remarkGemoji]}
        remarkRehypeOptions={{ clobberPrefix: "" }}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, markdownSchema],
          fragmentLinks,
          [rehypeKatex, { throwOnError: false, strict: "ignore" }],
          [rehypeHighlight, { plainText: ["mermaid"] }],
          markdownClassesPlugin,
        ]}
        components={{
          strong: ({ children }) => (
            <span className="contents [&>strong]:font-semibold [&>strong]:text-app-text">
              <strong>{children}</strong>
            </span>
          ),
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
                className="agents-link-copy inline p-0 bg-transparent text-app-accent-strong underline decoration-dotted font-ui"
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
                <span className="agents-image-alt text-app-muted">[{alt ?? "image"}]</span>
              );
            }
            return (
              <img
                {...props}
                className="agents-markdown-image block max-w-full h-auto my-lg border border-app-border-subtle rounded-md"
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
              if (className.split(/\s+/).includes("language-arc-visual")) {
                return (
                  <AgentVisualCard
                    html={textFromNode(children.props.children).replace(/\n$/, "")}
                  />
                );
              }
              if (className.split(/\s+/).includes("language-arc-visual-group")) {
                const versions = parseVisualVersions(
                  textFromNode(children.props.children).replace(/\n$/, ""),
                );
                if (versions) return <AgentVisualCard versions={versions} />;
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
