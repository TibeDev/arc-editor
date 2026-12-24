import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Github,
  LoaderCircle,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { Button, Dialog, usePopoverLayer, useTransientState } from "../../../ui";
import type {
  GithubAccount,
  ProfileSyncStatus,
} from "../../../lib/profileSync";
import "./ProfileBar.css";

function statusLabel(status: ProfileSyncStatus): string {
  switch (status) {
    case "syncing":
      return "Syncing profile…";
    case "pending":
      return "Local changes waiting to sync";
    case "error":
      return "Last sync failed";
    default:
      return "";
  }
}

export type ProfileBarProps = {
  account: GithubAccount | null;
  accountLoading: boolean;
  status: ProfileSyncStatus;
  error: string;
  signInOpen: boolean;
  userCode: string;
  onSignIn: () => void | Promise<void>;
  onCancelSignIn: () => void;
  onSignOut: () => void | Promise<void>;
  onSyncNow: () => void | Promise<void>;
};

export function ProfileBar({
  account,
  accountLoading,
  status,
  error,
  signInOpen,
  userCode,
  onSignIn,
  onCancelSignIn,
  onSignOut,
  onSyncNow,
}: ProfileBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const { active: copied, show: showCopied, reset: resetCopied } = useTransientState();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverLayer(menuRef, menuOpen);

  const closeMenu = useCallback((returnFocus = true) => {
    setMenuOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        !rootRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    menuRef.current
      ?.querySelector<HTMLButtonElement>("[role='menuitem']:not(:disabled)")
      ?.focus();
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeMenu, menuOpen]);

  const handleSignIn = () => {
    resetCopied();
    void onSignIn();
  };

  const closeSignIn = () => {
    resetCopied();
    onCancelSignIn();
  };

  const copyCode = () => {
    if (!userCode) return;
    void writeText(userCode)
      .then(showCopied)
      .catch(() => undefined);
  };

  const openProfile = () => {
    closeMenu(false);
    if (account) void openUrl(account.htmlUrl).catch(() => undefined);
  };

  const syncNow = () => {
    closeMenu(false);
    void onSyncNow();
  };

  const signOut = () => {
    closeMenu(false);
    void onSignOut();
  };

  const showStatus = status !== "idle" && status !== "synced";
  const statusText = status === "error" && error ? error : statusLabel(status);
  const showAvatar =
    Boolean(account?.avatarUrl) && failedAvatar !== account?.avatarUrl;
  const initials = account?.login.slice(0, 2).toUpperCase() ?? "";

  return (
    <div className="profile-bar" ref={rootRef}>
      {accountLoading ? (
        <Button
          variant="ghost"
          size="sm"
          className="profile-chip"
          aria-label="Checking GitHub account"
          disabled
        >
          <LoaderCircle size={14} className="ui-motion-spin" />
          <span className="profile-loading-label">GitHub</span>
        </Button>
      ) : account ? (
        <>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="sm"
            className="profile-chip"
            aria-label={`GitHub account ${account.login}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {showAvatar ? (
              <img
                className="profile-avatar"
                src={account.avatarUrl}
                alt=""
                onError={() => setFailedAvatar(account.avatarUrl)}
              />
            ) : (
              <span className="profile-avatar profile-avatar-fallback" aria-hidden="true">
                {initials || <Github size={14} />}
              </span>
            )}
            <span className="profile-login">{account.login}</span>
            {status !== "idle" && (
              <span
                className={`profile-status-dot is-${status}`}
                aria-hidden="true"
              />
            )}
            {menuOpen ? (
              <ChevronUp size={14} className="profile-chevron" />
            ) : (
              <ChevronDown size={14} className="profile-chevron" />
            )}
          </Button>
          {menuOpen &&
            createPortal(
              <div
                ref={menuRef}
                popover="manual"
                className="ui-menu profile-menu"
                role="menu"
                aria-label="GitHub account"
              >
                {showStatus && (
                  <>
                    <div
                      className={`profile-menu-status${status === "error" ? " is-error" : ""}`}
                      role="status"
                    >
                      <span
                        className={`profile-status-dot is-${status}`}
                        aria-hidden="true"
                      />
                      <span>{statusText}</span>
                    </div>
                    <div className="ui-menu-separator" role="separator" />
                  </>
                )}
                <Button
                  variant="ghost"
                  role="menuitem"
                  className="ui-menu-item"
                  disabled={status === "syncing"}
                  onClick={syncNow}
                >
                  <RefreshCw size={14} />
                  Sync now
                </Button>
                <Button
                  variant="ghost"
                  role="menuitem"
                  className="ui-menu-item"
                  onClick={openProfile}
                >
                  <ExternalLink size={14} />
                  Open GitHub profile
                </Button>
                <div className="ui-menu-separator" role="separator" />
                <Button
                  variant="ghost"
                  role="menuitem"
                  className="ui-menu-item"
                  disabled={status === "syncing"}
                  onClick={signOut}
                >
                  <LogOut size={14} />
                  Sign out
                </Button>
              </div>,
              document.querySelector(".app-shell") ?? document.body,
            )}
        </>
      ) : (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="sm"
          className="profile-chip"
          aria-label="Sign in to GitHub"
          onClick={handleSignIn}
        >
          <Github size={14} />
          <span className="profile-sign-in-label">Sign in</span>
          <ChevronDown size={14} className="profile-chevron" />
        </Button>
      )}
      <Dialog
        open={signInOpen}
        title="Sign in to GitHub"
        onClose={closeSignIn}
        size="sm"
        footer={
          <Button variant="ghost" onClick={closeSignIn}>
            Cancel sign-in
          </Button>
        }
        closeOnBackdrop
      >
        {userCode && (
          <div className="profile-auth">
            <div className="profile-device-code" aria-live="polite">
              <code>{userCode}</code>
              <Button variant="secondary" size="sm" onClick={copyCode}>
                <Copy size={14} />
                {copied ? "Copied" : "Copy code"}
              </Button>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                void openUrl("https://github.com/login/device").catch(() => undefined);
              }}
            >
              <ExternalLink size={14} />
              Open GitHub device page
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

export default ProfileBar;
