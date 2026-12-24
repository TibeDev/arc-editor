import { useEffect, useRef, useState } from "react";
import { invoke } from "../../lib/transport";
import { errorMessage } from "../../lib/errors";
import { Check, GitBranch } from "lucide-react";
import usePopoverLayout from "./usePopoverLayout";
import useMenuKeyboard from "./useMenuKeyboard";
import { Button, useAnchoredPopover } from "../../ui";

type BranchStatus = {
  isRepo: boolean;
  branch?: string | null;
  branches: string[];
};

export default function AgentBranchPicker({ root }: { root: string }) {
  const [status, setStatus] = useState<BranchStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef(0);
  const { maxHeight, maxWidth } = usePopoverLayout(open, rootRef);

  const load = async () => {
    const request = ++requestRef.current;
    try {
      const next = await invoke<BranchStatus>("github_status", { root });
      if (request !== requestRef.current) return;
      setStatus(next);
      setError("");
    } catch (loadError) {
      if (request !== requestRef.current) return;
      setStatus(null);
      setError(errorMessage(loadError));
    }
  };

  useEffect(() => {
  // eslint-disable-next-line react/set-state-in-effect -- Resets picker state when the repository root changes.
    setStatus(null);
    setOpen(false);
    setError("");
    void load();
  }, [root]);

  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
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
      setOpen(false);
      window.requestAnimationFrame(() => triggerRef.current?.focus());
      await load();
    } catch (switchError) {
      setError(
        errorMessage(switchError),
      );
    }
  };

  return (
    <div className="agents-branch-picker" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger agents-branch-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) void load();
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <GitBranch size={15} />
        <span>{status.branch || "No branch"}</span>
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className="agents-branch-popover"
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
              className={branch === status.branch ? "selected" : ""}
              onClick={() => void choose(branch)}
            >
              <span>{branch}</span>
              {branch === status.branch ? <Check size={15} /> : null}
            </button>
          ))}
          {status.branches.length === 0 ? (
            <p className="agents-model-empty">No branches found.</p>
          ) : null}
          {error ? <p className="agents-branch-error">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
