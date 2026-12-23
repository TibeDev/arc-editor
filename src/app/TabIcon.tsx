import {
  Bug,
  CircleDot,
  GitBranch,
  Globe,
  MessagesSquare,
  MonitorSmartphone,
  Puzzle,
  Terminal as TerminalIcon,
  WandSparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { classifyTabKey, TAB_BY_KEY } from "./tabs";
import type { TabIconName } from "./tabs";

const INTERNAL_ICONS: Record<TabIconName, LucideIcon> = {
  git: GitBranch,
  issues: CircleDot,
  agents: MessagesSquare,
  plugins: Puzzle,
  remote: MonitorSmartphone,
  builder: WandSparkles,
  "run-debug": Bug,
  "debug-console": TerminalIcon,
};

export function TabIcon({
  tabKey,
  fileName,
}: {
  tabKey: string;
  fileName?: string;
}) {
  const definition = TAB_BY_KEY.get(tabKey);
  if (definition) {
    const Icon = INTERNAL_ICONS[definition.icon];
    return <Icon size={14} className="file-icon" />;
  }
  switch (classifyTabKey(tabKey)) {
    case "plugin-view":
      return <Puzzle size={14} className="file-icon" />;
    case "preview":
      return <Globe size={14} className="file-icon" />;
    case "terminal":
      return <TerminalIcon size={14} className="file-icon" />;
    default:
      return <FileIcon name={fileName ?? ""} />;
  }
}
