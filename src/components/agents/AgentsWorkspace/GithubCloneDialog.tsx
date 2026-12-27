import { useEffect, useRef, useState } from "react";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { Badge, Button, Dialog, Input } from "../../../ui";
import { agentsApi } from "../../../lib/agents/api";
import { errorMessage } from "../../../lib/errors";
import { ensureProjectTrusted } from "../../../lib/agents/trust";
import type { GithubCliStatus, GithubRepo } from "../../../lib/agents/types";
import { useAgentsHost } from "../host";

export default function GithubCloneDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const host = useAgentsHost();
  const [status, setStatus] = useState<GithubCliStatus | null>(null);
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authActive, setAuthActive] = useState(false);
  const [deviceCode, setDeviceCode] = useState("");
  const stopAuth = useRef<(() => void) | null>(null);

  const endAuth = () => {
    stopAuth.current?.();
    stopAuth.current = null;
  };

  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await agentsApi.githubCliStatus();
      setStatus(next);
      if (next.ghInstalled && next.authenticated) {
        setRepos(await agentsApi.githubListRepos());
      }
    } catch (error_) {
      setError(errorMessage(error_));
    } finally {
      setBusy(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => {
      window.clearTimeout(timer);
      endAuth();
    };
  }, []);

  useEffect(() => {
    if (!authActive) return;
    let inFlight = false;
    const interval = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void agentsApi
        .githubCliStatus()
        .then((next) => {
          setStatus(next);
          if (!next.authenticated) return;
          endAuth();
          setAuthActive(false);
          setDeviceCode("");
          void refresh();
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    }, 1500);
    return () => window.clearInterval(interval);
  }, [authActive]);

  const beginAuth = async () => {
    if (!host.startGithubAuth) return;
    setError("");
    setDeviceCode("");
    setBusy(true);
    endAuth();
    try {
      stopAuth.current = await host.startGithubAuth((code) =>
        setDeviceCode(code),
      );
      setAuthActive(true);
    } catch (error_) {
      setAuthActive(false);
      setError(errorMessage(error_));
    } finally {
      setBusy(false);
    }
  };

  const clone = async (repo: GithubRepo) => {
    setBusy(true);
    setError("");
    try {
      const project = await host.cloneProject(repo.nameWithOwner);
      if (!project) return;
      await ensureProjectTrusted(project);
      onClose();
    } catch (error_) {
      setError(errorMessage(error_));
    } finally {
      setBusy(false);
    }
  };

  const search = query.trim().toLowerCase();
  const visible = search
    ? repos.filter((repo) => repo.nameWithOwner.toLowerCase().includes(search))
    : repos;

  return (
    <Dialog open title="Clone from GitHub" size="lg" className="agents-clone-dialog max-h-[min(calc(var(--space-xs)*140),calc(100vh-var(--space-xs)*12))]! overflow-hidden! flex flex-col [&_.ui-dialog-body]:flex [&_.ui-dialog-body]:flex-col [&_.ui-dialog-body]:gap-lg [&_.ui-dialog-body]:flex-auto [&_.ui-dialog-body]:min-h-0 [&_.ui-dialog-body]:overflow-auto [&_.ui-dialog-body]:scrollbar-none" closeButton onClose={onClose}>
        {loading ? (
          <p className="agents-dialog-hint flex flex-col gap-sm m-0 text-app-secondary text-lg">
            <LoaderCircle size={15} className="github-spin" /> Checking GitHub
            setup…
          </p>
        ) : !host.startGithubAuth &&
          (!status?.ghInstalled || !status.authenticated) ? (
          <div className="agents-dialog-hint flex flex-col gap-sm m-0 text-app-secondary text-lg">
            <p>Connect GitHub in Arc on your computer, then check again.</p>
            <div className="agents-dialog-actions flex flex-wrap gap-sm">
              <Button
                type="button"
                className="action-button"
                disabled={busy}
                onClick={() => void refresh()}
              >
                Check again
              </Button>
            </div>
          </div>
        ) : !status?.ghInstalled ? (
          <div className="agents-dialog-hint flex flex-col gap-sm m-0 text-app-secondary text-lg">
            <p>GitHub CLI is not installed.</p>
            <p>Install it, then check again.</p>
            <div className="agents-dialog-actions flex flex-wrap gap-sm">
              <Button
                type="button"
                className="action-button action-button--secondary"
                onClick={() => host.openExternalUrl("https://cli.github.com")}
              >
                <ExternalLink size={14} /> GitHub CLI download
              </Button>
              <Button
                type="button"
                className="action-button"
                disabled={busy}
                onClick={() => void refresh()}
              >
                Check again
              </Button>
            </div>
          </div>
        ) : !status.authenticated ? (
          <div className="agents-dialog-hint flex flex-col gap-sm m-0 text-app-secondary text-lg">
            <p>Sign in with GitHub to list your repositories.</p>
            {authActive ? (
              <>
                {deviceCode ? (
                  <p>
                    Enter this one-time code on GitHub:{" "}
                    <code>{deviceCode}</code>
                  </p>
                ) : (
                  <p>Starting secure GitHub sign-in…</p>
                )}
                <div className="agents-dialog-actions flex flex-wrap gap-sm">
                  <Button
                    type="button"
                    className="action-button action-button--secondary"
                    onClick={() =>
                      host.openExternalUrl("https://github.com/login/device")
                    }
                  >
                    <ExternalLink size={14} /> Open GitHub device page
                  </Button>
                </div>
              </>
            ) : (
              <div className="agents-dialog-actions flex flex-wrap gap-sm">
                <Button
                  type="button"
                  className="action-button"
                  disabled={busy}
                  onClick={() => void beginAuth()}
                >
                  Sign in with GitHub
                </Button>
                <Button
                  type="button"
                  className="action-button action-button--secondary"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  Check again
                </Button>
              </div>
            )}
          </div>
        ) : (
          <>
            <label className="agents-clone-search">
              <Input
                type="search"
                className="w-full h-control-lg! px-sm border! border-app-border rounded-lg! outline-hidden! bg-app-input text-app-text text-lg! focus:border-app-focus-ring"
                value={query}
                placeholder="Search repositories"
                aria-label="Search repositories"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <ul className="agents-repo-list list-none m-0 p-0 overflow-auto scrollbar-none flex flex-col gap-sm flex-auto min-h-0">
              {visible.map((repo) => (
                <li key={repo.nameWithOwner} className="flex items-center gap-lg p-sm border border-app-border rounded-xl">
                  <div className="flex-1 min-w-0">
                    <strong className="text-app-text text-lg">{repo.nameWithOwner}</strong>
                    <Badge className="agents-repo-badge ml-sm px-sm py-px border [html_&]:border-app-border rounded-pill [html_&]:text-app-muted">
                      {repo.isPrivate ? "Private" : "Public"}
                    </Badge>
                    {repo.description ? <p className="mt-xs mb-0 text-app-muted text-lg">{repo.description}</p> : null}
                    <p className="mt-xs mb-0 text-app-muted text-lg">{new Date(repo.updatedAt).toLocaleDateString()}</p>
                  </div>
                  <Button
                    type="button"
                    className="action-button"
                    disabled={busy}
                    onClick={() => void clone(repo)}
                  >
                    Clone
                  </Button>
                </li>
              ))}
              {visible.length === 0 ? (
                <li className="agents-empty-hint p-sm text-app-muted text-md">No repositories found.</li>
              ) : null}
            </ul>
            {repos.length >= 200 ? (
              <p className="agents-dialog-hint flex flex-col gap-sm m-0 text-app-secondary text-lg">
                Showing the 200 most recently updated repositories.
              </p>
            ) : null}
          </>
        )}
        {error ? <div className="agents-dialog-error p-sm rounded-lg bg-[color-mix(in_srgb,var(--app-error)_16%,transparent)] text-app-error text-lg">{error}</div> : null}
    </Dialog>
  );
}
