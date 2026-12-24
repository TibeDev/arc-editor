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
    <span className="agents-start-project-switcher" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        className="agents-start-project-trigger"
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
          className="agents-start-project-menu ui-menu"
          role="menu"
          aria-label="Switch project"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          {sections.map((section) => (
            <div
              key={section.id}
              className="agents-start-project-group"
              role="group"
              aria-label={section.name || "Projects"}
            >
              {computers.length > 0 && section.name ? (
                <div className="agents-start-project-group-label">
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
                  className={`ui-menu-item agents-start-project-option${project.id === projectId ? " selected" : ""}`}
                  onClick={() => {
                    menu.closeAndRestore();
                    if (project.id !== projectId) onSwitchProject(project.id);
                  }}
                >
                  <span className="agents-start-project-option-label">
                    {project.name}
                  </span>
                  <span className="agents-start-project-option-path">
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
