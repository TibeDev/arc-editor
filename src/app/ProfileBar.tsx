import { useCallback, useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Github,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { Button, Dialog } from "../ui";
import type {
  GithubAccount,
  ProfileSyncStatus,
} from "../lib/profileSync";
import "./ProfileBar.css";

function statusLabel(status: ProfileSyncStatus): string {
  switch (status) {
    case "syncing":
      return "Syncing profile…";
    case "synced":
      return "Profile synced";
    case "pending":
      return "Local changes waiting to sync";
    case "error":
      return "Last sync failed";
    default:
      return "Profile ready";
  }
}

export type ProfileBarProps = {
  account: GithubAccount | null;
  accountLoading: boolean;
  ghMissing: boolean;
  status: ProfileSyncStatus;
  error: string;
  signInOpen: boolean;
  deviceCode: string;
  authError: string;
  authStarting: boolean;
  onSignIn: () => void | Promise<void>;
  onCancelSignIn: () => void;
  onSyncNow: () => void | Promise<void>;
};

export function ProfileBar({
  account,
  accountLoading,
  ghMissing,
  status,
  error,
  signInOpen,
  deviceCode,
  authError,
  authStarting,
  onSignIn,
  onCancelSignIn,
  onSyncNow,
}: ProfileBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback((returnFocus = true) => {
    setMenuOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current || !(event.target instanceof Node)) return;
      if (!rootRef.current.contains(event.target)) setMenuOpen(false);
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
    setCopied(false);
    void onSignIn();
  };

  const closeSignIn = () => {
    setCopied(false);
    onCancelSignIn();
  };

  const copyCode = () => {
    if (!deviceCode) return;
    void writeText(deviceCode)
      .then(() => setCopied(true))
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
          <LoaderCircle size={14} className="profile-spin" />
          <span>GitHub</span>
        </Button>
      ) : account ? (
        <>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="sm"
            className="profile-chip"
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
            {menuOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </Button>
          {menuOpen && (
            <div
              ref={menuRef}
              className="ui-menu profile-menu"
              role="menu"
              aria-label="GitHub account"
            >
              <div
                className={`profile-menu-status${status === "error" ? " is-error" : ""}`}
                role="status"
              >
                {status !== "idle" && (
                  <span
                    className={`profile-status-dot is-${status}`}
                    aria-hidden="true"
                  />
                )}
                <span>{statusText}</span>
              </div>
              <div className="ui-menu-separator" role="separator" />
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
            </div>
          )}
        </>
      ) : (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="sm"
          className="profile-chip"
          aria-label={ghMissing ? "Set up GitHub CLI" : "Sign in to GitHub"}
          onClick={handleSignIn}
        >
          <Github size={14} />
          <span>Sign in</span>
          <ChevronDown size={14} />
        </Button>
      )}
      <Dialog
        open={signInOpen}
        title="Sign in to GitHub"
        description="Arc uses the GitHub CLI device flow to connect your account. No token is stored in Arc."
        onClose={closeSignIn}
        footer={
          <Button variant="ghost" onClick={closeSignIn}>
            Cancel sign-in
          </Button>
        }
        closeOnBackdrop
      >
        <div className="profile-auth">
          {deviceCode ? (
            <>
              <p>Enter this one-time code on GitHub:</p>
              <div className="profile-device-code" aria-live="polite">
                <code>{deviceCode}</code>
                <Button variant="secondary" size="sm" onClick={copyCode}>
                  <Copy size={14} />
                  {copied ? "Copied" : "Copy code"}
                </Button>
              </div>
            </>
          ) : (
            !authError && (
              <div className="profile-auth-waiting" role="status">
                <LoaderCircle size={14} className="profile-spin" />
                <span>
                  {authStarting
                    ? "Starting secure GitHub sign-in…"
                    : "Waiting for GitHub authorization…"}
                </span>
              </div>
            )
          )}
          {authError && (
            <p className="profile-auth-error" role="alert">
              {authError}
            </p>
          )}
          {deviceCode && (
            <div className="profile-auth-actions">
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
          <p className="profile-auth-hint">
            The browser opens automatically. Arc waits until you approve sign-in.
          </p>
        </div>
      </Dialog>
    </div>
  );
}

export default ProfileBar;
