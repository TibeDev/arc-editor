import { useSyncExternalStore } from "react";
import {
  File,
  FileImage,
  Globe,
  Puzzle,
  Server,
} from "lucide-react";
import {
  SiCss,
  SiHtml5,
  SiJavascript,
  SiJson,
  SiMarkdown,
  SiPhp,
  SiReact,
  SiSass,
  SiSvg,
  SiTypescript,
  SiXml,
  SiYaml,
} from "react-icons/si";
import {
  getPluginFileIcons,
  resolvePluginFileIcon,
  subscribePluginFileIcons,
} from "../lib/fileIcons";
import { extensionOf } from "../lib/files";
import { isImageName } from "./helpers";

export function FileIcon({ name }: { name: string }) {
  const pluginIcons = useSyncExternalStore(
    subscribePluginFileIcons,
    getPluginFileIcons,
  );
  const pluginSvg = resolvePluginFileIcon(name, pluginIcons);
  if (pluginSvg)
    return (
      <span
        className="file-icon plugin-file-icon"
        dangerouslySetInnerHTML={{ __html: pluginSvg }}
      />
    );
  const ext = extensionOf(name);
  if (["html", "htm"].includes(ext))
    return <SiHtml5 className="file-icon icon-html" />;
  if (ext === "php") return <SiPhp className="file-icon icon-php" />;
  if (ext === "css") return <SiCss className="file-icon icon-css" />;
  if (ext === "scss") return <SiSass className="file-icon icon-scss" />;
  if (["jsx", "tsx"].includes(ext))
    return <SiReact className="file-icon icon-react" />;
  if (["js", "mjs", "cjs"].includes(ext))
    return <SiJavascript className="file-icon icon-js" />;
  if (["ts", "mts", "cts"].includes(ext))
    return <SiTypescript className="file-icon icon-ts" />;
  if (["json", "jsonc"].includes(ext))
    return <SiJson className="file-icon icon-json" />;
  if (["md", "mdx"].includes(ext))
    return <SiMarkdown className="file-icon icon-md" />;
  if (ext === "svg") return <SiSvg className="file-icon icon-svg" />;
  if (isImageName(name)) return <FileImage className="file-icon icon-image" />;
  if (["yaml", "yml"].includes(ext))
    return <SiYaml className="file-icon icon-yaml" />;
  if (["xml", "xsl", "xslt", "xsd", "xhtml"].includes(ext))
    return <SiXml className="file-icon icon-xml" />;
  return <File size={14} className="file-icon" />;
}

export function PluginToolbarIcon({ name, svg }: { name?: string; svg?: string }) {
  if (svg)
    return (
      <span
        className="plugin-svg-icon"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  if (name === "server") return <Server size={15} />;
  if (name === "globe") return <Globe size={15} />;
  return <Puzzle size={15} />;
}
