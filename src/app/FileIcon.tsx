import { useSyncExternalStore } from "react";
import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Globe,
  Presentation,
  Puzzle,
  Server,
} from "lucide-react";
import {
  SiCss,
  SiGnubash,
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
  if (["zip", "tar", "gz", "bz2", "xz", "7z", "rar"].includes(ext))
    return <FileArchive size={14} className="file-icon icon-archive" />;
  if (["sh", "bash", "zsh"].includes(ext))
    return <SiGnubash className="file-icon icon-shell" />;
  if (["mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"].includes(ext))
    return <FileAudio size={14} className="file-icon icon-audio" />;
  if (["mp4", "mkv", "webm", "mov", "avi", "m4v"].includes(ext))
    return <FileVideo size={14} className="file-icon icon-video" />;
  if (ext === "pdf")
    return <FileText size={14} className="file-icon icon-pdf" />;
  if (
    ["txt", "rtf", "doc", "docx", "docm", "dot", "dotx", "dotm", "odt"].includes(
      ext,
    )
  )
    return <FileText size={14} className="file-icon icon-document" />;
  if (
    [
      "xls",
      "xlsx",
      "xlsm",
      "xlsb",
      "xlt",
      "xltx",
      "xltm",
      "ods",
      "csv",
      "tsv",
    ].includes(ext)
  )
    return <FileSpreadsheet size={14} className="file-icon icon-spreadsheet" />;
  if (
    [
      "ppt",
      "pptx",
      "pptm",
      "pps",
      "ppsx",
      "ppsm",
      "pot",
      "potx",
      "potm",
      "odp",
    ].includes(ext)
  )
    return <Presentation size={14} className="file-icon icon-presentation" />;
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
