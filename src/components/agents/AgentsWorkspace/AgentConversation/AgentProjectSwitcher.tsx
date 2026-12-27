import { useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { AgentComputer, AgentProject } from "../../../../lib/agents/types";
import { sourceOfId } from "../../../../lib/agents/store";
import { Button, useAnchoredPopover } from "../../../../ui";
import useMenuKeyboard from "../../common/useMenuKeyboard";

export default function ProjectSwitcher({
  projects,
  computers,
  projectId,
  projectName,
  onSwitchProject,
}: {
  projects: AgentProject[];
  computers: AgentComputer[];
  projectId: string;
  projectName: string;
  onSwitchProject: (projectId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
    rootRef,
    triggerRef,
    itemsDependency: projects.length,
  });
  useAnchoredPopover({
    active: open,
    popoverRef: menu.menuRef,
    anchorRef: rootRef,
    placement: "bottom-center",
  });
  const localId = computers.find((computer) => computer.local)?.id;
  const sections =
    computers.length > 0
      ? computers
          .map((computer) => ({
            id: computer.id,
            name: computer.name.trim() || "Arc computer",
            projects: projects.filter(
              (project) =>
                (project.sourceId ??
                  sourceOfId(project.id) ??
                  localId ??
                  "local") === computer.id,
            ),
          }))
          .filter((section) => section.projects.length > 0)
      : [{ id: "local", name: "", projects }];
  return (
    <span className="agents-start-project-switcher relative inline-flex min-w-0" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        className="agents-start-project-trigger h-auto! min-h-control-sm! max-w-full px-xs! py-0 text-3xl! font-medium text-app-accent-strong! enabled:hover:bg-app-hover! enabled:hover:text-app-accent-strong! agents-max-520:text-2xl!"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {projectName}
        <ChevronDown size={14} />
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className="agents-start-project-menu ui-menu absolute top-[calc(100%+var(--space-xs))] left-1/2 z-popover w-[min(calc(var(--space-xs)*80),80vw)]! max-h-[calc(var(--space-xs)*80)]! min-w-0! overflow-y-auto scrollbar-none flex flex-col gap-xs p-xs border border-app-border rounded-xl! bg-app-raised shadow-md -translate-x-1/2 text-left"
          role="menu"
          aria-label="Switch project"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          {sections.map((section) => (
            <div
              key={section.id}
              className="agents-start-project-group flex flex-col gap-px min-w-0"
              role="group"
              aria-label={section.name || "Projects"}
            >
              {computers.length > 0 && section.name ? (
                <div className="agents-start-project-group-label px-sm py-xs text-app-muted text-sm font-medium">
                  {section.name}
                </div>
              ) : null}
              {section.projects.map((project) => (
                <Button
                  key={project.id}
                  variant="ghost"
                  size="sm"
                  role="menuitemradio"
                  aria-checked={project.id === projectId}
                  className={`ui-menu-item agents-start-project-option w-full min-h-control-md! h-auto! justify-start! px-sm! py-xs! rounded-lg! text-app-text! text-md! font-normal! text-left enabled:hover:bg-app-selected! enabled:hover:text-app-text! [&_.ui-button-content]:flex [&_.ui-button-content]:w-full [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:gap-sm ${project.id === projectId ? "selected bg-app-selected!" : "bg-transparent!"}`}
                  onClick={() => {
                    if (project.id !== projectId) onSwitchProject(project.id);
                  }}
                >
                  <span className="agents-start-project-option-label flex-1 min-w-0 truncate">
                    {project.name}
                  </span>
                  <span className="agents-start-project-option-path min-w-0 max-w-[calc(45%+var(--space-xs)*0)] truncate text-app-muted text-xs">
                    {project.path}
                  </span>
                  {project.id === projectId ? <Check size={14} /> : null}
                </Button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </span>
  );
}
