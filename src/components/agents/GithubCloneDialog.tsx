import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { ExternalLink, Github, LoaderCircle, X } from "lucide-react";
import { agentsApi } from "../../lib/agents/api";
import { store } from "../../lib/agents/store";
import { ensureProjectTrusted } from "../../lib/agents/trust";
import type { GithubCliStatus, GithubRepo } from "../../lib/agents/types";
import {
  forgetTerminalOutput,
  subscribeTerminalOutput,
  terminalOutputReady,
} from "../../lib/terminalOutput";

export default function GithubCloneDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const [status, setStatus] = useState<GithubCliStatus | null>(null);
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authSessionId, setAuthSessionId] = useState<string | null>(null);
  const [deviceCode, setDeviceCode] = useState("");
  const authSession = useRef<{ id: string; unsubscribe: () => void; enterSent: boolean } | null>(null);

  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await agentsApi.githubCliStatus();
      setStatus(next);
      if (next.ghInstalled && next.authenticated) {
        setRepos(await agentsApi.githubListRepos());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    return () => {
      const session = authSession.current;
      if (!session) return;
      session.unsubscribe();
      void invoke("terminal_close", { id: session.id });
      forgetTerminalOutput(session.id);
      authSession.current = null;
    };
  }, []);

  useEffect(() => {
    if (!authSessionId) return;
    let inFlight = false;
    const interval = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void agentsApi
        .githubCliStatus()
        .then((next) => {
          setStatus(next);
          if (!next.authenticated) return;
          const session = authSession.current;
          if (session) {
            session.unsubscribe();
            void invoke("terminal_close", { id: session.id });
            forgetTerminalOutput(session.id);
            authSession.current = null;
          }
          setAuthSessionId(null);
          setDeviceCode("");
          void refresh();
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    }, 1500);
    return () => window.clearInterval(interval);
  }, [authSessionId]);

  const beginAuth = async () => {
    const id = `agent-github-auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setError("");
    setDeviceCode("");
    setBusy(true);
    try {
      await terminalOutputReady();
      let output = "";
      const unsubscribe = subscribeTerminalOutput(id, (data) => {
        output = `${output}${data}`.slice(-12000);
        const plain = output
          .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
          .replace(/\r/g, "\n");
        const match =
          plain.match(/one-time code\s*:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i) ??
          plain.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/i);
        const session = authSession.current;
        if (match && session?.id === id) {
          setDeviceCode(match[1].toUpperCase());
          if (!session.enterSent) {
            session.enterSent = true;
            void invoke("terminal_write", { id, data: "\r" });
          }
        }
      });
      authSession.current = { id, unsubscribe, enterSent: false };
      setAuthSessionId(id);
      await invoke("terminal_spawn", {
        id,
        cwd: null,
        command:
          "gh auth login --hostname github.com --git-protocol https --web && echo __ARC_GH_AUTH_DONE__ || echo __ARC_GH_AUTH_FAILED__",
      });
    } catch (cause) {
      authSession.current?.unsubscribe();
      authSession.current = null;
      setAuthSessionId(null);
      setError(cause instanceof Error ? cause.message : String(cause));
      await invoke("terminal_close", { id }).catch(() => undefined);
      forgetTerminalOutput(id);
    } finally {
      setBusy(false);
    }
  };

  const clone = async (repo: GithubRepo) => {
    setBusy(true);
    setError("");
    try {
      const parent = await agentsApi.pickProject();
      if (!parent) return;
      const path = await agentsApi.githubCloneRepo(repo.nameWithOwner, parent);
      const project = await store.addProject(path);
      if (project) await ensureProjectTrusted(project);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const search = query.trim().toLowerCase();
  const visible = search
    ? repos.filter((repo) => repo.nameWithOwner.toLowerCase().includes(search))
    : repos;

  return createPortal(
    <div
      className="agents-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="agents-modal agents-clone-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Clone from GitHub"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <Github size={18} />
          <h2>Clone from GitHub</h2>
          <button
            type="button"
            className="agents-icon-button"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        {loading ? (
          <p className="agents-dialog-hint">
            <LoaderCircle size={15} className="github-spin" /> Checking GitHub
            setup…
          </p>
        ) : !status?.ghInstalled ? (
          <div className="agents-dialog-hint">
            <p>GitHub CLI is not installed.</p>
            <p>Install it, then check again.</p>
            <div className="agents-dialog-actions">
              <button
                type="button"
                className="action-button action-button--secondary"
                onClick={() =>
                  void invoke("open_external_url", {
                    url: "https://cli.github.com",
                  })
                }
              >
                <ExternalLink size={14} /> GitHub CLI download
              </button>
              <button
                type="button"
                className="action-button"
                disabled={busy}
                onClick={() => void refresh()}
              >
                Check again
              </button>
            </div>
          </div>
        ) : !status.authenticated ? (
          <div className="agents-dialog-hint">
            <p>Sign in with GitHub to list your repositories.</p>
            {authSessionId ? (
              <>
                {deviceCode ? (
                  <p>
                    Enter this one-time code on GitHub:{" "}
                    <code>{deviceCode}</code>
                  </p>
                ) : (
                  <p>Starting secure GitHub sign-in…</p>
                )}
                <div className="agents-dialog-actions">
                  <button
                    type="button"
                    className="action-button action-button--secondary"
                    onClick={() =>
                      void invoke("open_external_url", {
                        url: "https://github.com/login/device",
                      })
                    }
                  >
                    <ExternalLink size={14} /> Open GitHub device page
                  </button>
                </div>
              </>
            ) : (
              <div className="agents-dialog-actions">
                <button
                  type="button"
                  className="action-button"
                  disabled={busy}
                  onClick={() => void beginAuth()}
                >
                  Sign in with GitHub
                </button>
                <button
                  type="button"
                  className="action-button action-button--secondary"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  Check again
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <label className="agents-clone-search">
              <input
                type="search"
                value={query}
                placeholder="Search repositories"
                aria-label="Search repositories"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <ul className="agents-repo-list">
              {visible.map((repo) => (
                <li key={repo.nameWithOwner}>
                  <div>
                    <strong>{repo.nameWithOwner}</strong>
                    <span className="agents-repo-badge">
                      {repo.isPrivate ? "Private" : "Public"}
                    </span>
                    {repo.description ? <p>{repo.description}</p> : null}
                    <p>{new Date(repo.updatedAt).toLocaleDateString()}</p>
                  </div>
                  <button
                    type="button"
                    className="action-button"
                    disabled={busy}
                    onClick={() => void clone(repo)}
                  >
                    Clone
                  </button>
                </li>
              ))}
              {visible.length === 0 ? (
                <li className="agents-empty-hint">No repositories found.</li>
              ) : null}
            </ul>
            {repos.length >= 200 ? (
              <p className="agents-dialog-hint">
                Showing the 200 most recently updated repositories.
              </p>
            ) : null}
          </>
        )}
        {error ? <div className="agents-dialog-error">{error}</div> : null}
      </section>
    </div>,
    document.querySelector(".app-shell") ?? document.body,
  );
}
