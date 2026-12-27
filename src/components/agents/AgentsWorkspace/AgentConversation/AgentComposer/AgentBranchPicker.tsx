import { useEffect, useRef, useState } from "react";
import { invoke } from "../../../../../lib/transport";
import { errorMessage } from "../../../../../lib/errors";
import { Check, GitBranch } from "lucide-react";
import usePopoverLayout from "../../../common/usePopoverLayout";
import useMenuKeyboard from "../../../common/useMenuKeyboard";
import { invalidateGitBranch } from "../../../common/useGitBranch";
import type { GitBranchInfo } from "../../../common/useGitBranch";
import { Button, useAnchoredPopover } from "../../../../../ui";

export default function AgentBranchPicker({ root }: { root: string }) {
  const [view, setView] = useState<{
    root: string;
    status: GitBranchInfo | null;
    open: boolean;
    error: string;
  }>(() => ({ root, status: null, open: false, error: "" }));
  const current =
    view.root === root
      ? view
      : { root, status: null, open: false, error: "" };
  const { status, open, error } = current;
  const updateView = (patch: Partial<Pick<typeof current, "status" | "open" | "error">>) =>
    setView({ ...current, ...patch, root });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef(0);
  const { maxHeight, maxWidth } = usePopoverLayout(open, rootRef);

  const load = async () => {
    const request = ++requestRef.current;
    try {
      const next = await invoke<GitBranchInfo>("github_status", { root });
      if (request !== requestRef.current) return;
      updateView({ status: next, error: "" });
    } catch (loadError) {
      if (request !== requestRef.current) return;
      updateView({ status: null, error: errorMessage(loadError) });
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [root]);

  const menu = useMenuKeyboard({
    open,
    onClose: () => updateView({ open: false }),
    rootRef,
    triggerRef,
    itemsDependency: status?.branches.length,
  });
  useAnchoredPopover({
    active: open,
    popoverRef: menu.menuRef,
    anchorRef: rootRef,
    placement: "top-end",
    offset: 8,
  });

  if (!status?.isRepo) return null;

  const choose = async (branch: string) => {
    if (branch === status.branch) {
      menu.closeAndRestore();
      return;
    }
    try {
      await invoke("github_switch_branch", { root, branch });
      invalidateGitBranch(root);
      updateView({ open: false });
      window.requestAnimationFrame(() => triggerRef.current?.focus());
      await load();
    } catch (switchError) {
      updateView({ error: errorMessage(switchError) });
    }
  };

  return (
    <div className="agents-branch-picker relative min-w-0" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger agents-branch-trigger inline-flex items-center gap-sm min-w-0 h-control-md [html_&]:min-h-control-md [html_&]:rounded-lg [html_&]:text-md font-normal max-w-[calc(var(--space-xs)*60)] px-sm border border-transparent [html_&]:bg-transparent [html_&]:text-app-secondary [html_&]:enabled:hover:border-app-border [html_&]:enabled:hover:bg-app-raised [html_&]:enabled:hover:text-app-text [html_&]:aria-expanded:border-app-border [html_&]:aria-expanded:bg-app-raised [html_&]:aria-expanded:text-app-text agents-max-520:w-control-md agents-max-520:justify-center [&_.ui-button-content]:gap-sm [&_.ui-button-content]:max-w-[calc(var(--space-xs)*50)] [&_.ui-button-content]:min-w-0"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) void load();
          updateView({ open: !open });
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            updateView({ open: true });
          }
        }}
      >
        <GitBranch size={15} />
        <span className="min-w-0 max-w-[calc(var(--space-xs)*50)] truncate agents-max-520:hidden">{status.branch || "No branch"}</span>
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className="agents-branch-popover absolute right-0 bottom-[calc(100%+var(--space-sm))] z-popover w-[calc(var(--space-xs)*60)] max-h-[calc(var(--space-xs)*75)] overflow-y-auto scrollbar-none p-sm border border-app-border-subtle rounded-xl bg-app-raised shadow-md"
          role="menu"
          aria-label="Branches"
          tabIndex={-1}
          style={{ maxHeight, maxWidth }}
          onKeyDown={menu.onMenuKeyDown}
        >
          {status.branches.map((branch) => (
            <button
              type="button"
              key={branch}
              role="menuitemradio"
              aria-checked={branch === status.branch}
              className={`w-full flex items-center justify-between gap-sm p-sm rounded-lg text-app-text text-left text-md hover:bg-app-selected ${branch === status.branch ? "selected bg-app-selected" : "bg-transparent"}`}
              onClick={() => void choose(branch)}
            >
              <span>{branch}</span>
              {branch === status.branch ? <Check size={15} /> : null}
            </button>
          ))}
          {status.branches.length === 0 ? (
            <p className="agents-model-empty mx-0 my-xs p-sm text-app-muted text-sm leading-[calc(var(--leading-normal)*0.933333)]">No branches found.</p>
          ) : null}
          {error ? <p className="agents-branch-error mx-sm my-[calc(var(--space-xs)+2px)] text-app-error text-sm">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
