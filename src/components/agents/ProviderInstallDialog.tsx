import { useState } from "react";
import type { ReactNode } from "react";
import { Check, Copy, Download, ExternalLink, RefreshCw } from "lucide-react";
import { agentsApi } from "../../lib/agents/api";
import { copyText } from "../../lib/agents/sanitize";
import { providerNeedsInstall, store } from "../../lib/agents/store";
import type {
  AgentInstallLaunch,
  AgentProviderInstance,
  ProviderAvailability,
  ProviderInstallStep,
  ProviderInstallTarget,
} from "../../lib/agents/types";
import { Badge, Button, Dialog } from "../../ui";
import type { AgentInstallTerminalProps } from "./host";
import ProviderIcon from "./ProviderIcon";
import "./ProviderInstallDialog.css";

type Phase = "idle" | "running" | "checking" | "done";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function summary(
  label: string,
  availability: ProviderAvailability | undefined,
): string {
  if (!availability) return `Checking whether ${label} is installed.`;
  switch (availability.status) {
    case "installed":
      return `${label} is installed.`;
    case "npx":
      return `${label} runs through npx, which checks the npm registry on every start. Install it globally for a faster start.`;
    case "missingDependency":
      return `${label} needs ${availability.missing.map((name) => `\`${name}\``).join(", ")}, which Arc can't find.`;
    default:
      return `Arc can't find ${label} on this computer.`;
  }
}

function CommandBlock({
  step,
  copied,
  onCopy,
}: {
  step: ProviderInstallStep;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="agents-install-command">
      <code>{step.command}</code>
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label="Copy command"
        title="Copy command"
        onClick={onCopy}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </Button>
    </div>
  );
}

export default function ProviderInstallDialog({
  provider,
  availability,
  renderTerminal,
  openExternalUrl,
  onClose,
}: {
  provider: AgentProviderInstance;
  availability: ProviderAvailability | undefined;
  renderTerminal?: (props: AgentInstallTerminalProps) => ReactNode;
  openExternalUrl: (url: string) => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [launch, setLaunch] = useState<AgentInstallLaunch | null>(null);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<ProviderInstallTarget | null>(null);
  const label = provider.label;
  const install = availability?.install;
  const nodeInstall = availability?.nodeInstall;
  const needsNode = Boolean(availability?.npmMissing);
  const canRun = Boolean(renderTerminal);
  const installed = availability?.status === "installed";
  const hostWindows = [install?.shell, nodeInstall?.shell].some(
    (shell) => shell === "cmd" || shell === "powershell",
  );

  const copy = (target: ProviderInstallTarget, command: string) => {
    void copyText(command)
      .then(() => {
        setCopied(target);
        window.setTimeout(() => setCopied(null), 1500);
      })
      .catch(() => setError("Could not copy the command."));
  };

  const recheck = async () => {
    setPhase("checking");
    const list = await store.detectProviders(true);
    const next = list.find((entry) => entry.providerId === provider.id);
    if (next && !providerNeedsInstall(next)) {
      setResult(
        next.status === "npx"
          ? `${label} can start through npx.`
          : `${label} is installed.${next.loginHint ? ` ${next.loginHint}` : ""}`,
      );
    } else if (next?.npmMissing && next.status === "missing") {
      setResult(
        "npm is still not on PATH. Install Node.js, then check again.",
      );
    } else {
      setResult(
        hostWindows
          ? `Arc still can't find ${label}. If the install finished, restart Arc so it picks up the new PATH.`
          : `Arc still can't find ${label}. Check the terminal output above.`,
      );
    }
    setPhase("done");
  };

  const run = async (target: ProviderInstallTarget) => {
    setError("");
    setResult("");
    try {
      setLaunch(await agentsApi.installCommand(provider.id, target));
      setPhase("running");
    } catch (cause) {
      setError(message(cause));
    }
  };

  const running = phase === "running" || phase === "checking";
  const showProviderStep = Boolean(install) && !installed;
  const npmNote =
    install?.needsNpm && !hostWindows
      ? "If npm reports a permission error, use a user-level Node install (mise, nvm, fnm) or run the command yourself with sudo."
      : "";

  return (
    <Dialog
      open
      size="lg"
      title={
        <span className="agents-install-title">
          <ProviderIcon driver={provider.driver} size={16} />
          {installed ? label : `Install ${label}?`}
        </span>
      }
      description={summary(label, availability)}
      closeOnBackdrop={!running}
      className="agents-install-dialog"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              if (availability) openExternalUrl(availability.docsUrl);
            }}
            disabled={!availability}
          >
            <ExternalLink size={14} />
            Install guide
          </Button>
          <Button
            variant="ghost"
            disabled={running}
            onClick={() => void recheck()}
          >
            <RefreshCw size={14} />
            Check again
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {phase === "running" ? "Cancel" : "Close"}
          </Button>
          {showProviderStep && install?.auto && canRun && !needsNode ? (
            <Button
              variant="primary"
              disabled={running}
              loading={phase === "running"}
              onClick={() => void run("provider")}
            >
              <Download size={14} />
              Install
            </Button>
          ) : null}
        </>
      }
    >
      <div className="agents-install-body">
        {needsNode && showProviderStep ? (
          <section className="agents-install-step">
            <h3>
              <Badge tone="warning">Step 1</Badge>
              Install Node.js
            </h3>
            <p>
              {label} installs with npm, and Arc can't find npm. Install Node.js
              first, then check again.
            </p>
            {nodeInstall ? (
              <CommandBlock
                step={nodeInstall}
                copied={copied === "node"}
                onCopy={() => copy("node", nodeInstall.command)}
              />
            ) : null}
            <div className="agents-install-step-actions">
              {nodeInstall?.auto && canRun ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={running}
                  onClick={() => void run("node")}
                >
                  <Download size={14} />
                  Install Node.js
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (availability) openExternalUrl(availability.nodeDocsUrl);
                }}
              >
                <ExternalLink size={14} />
                nodejs.org
              </Button>
            </div>
          </section>
        ) : null}
        {showProviderStep && install ? (
          <section className="agents-install-step">
            <h3>
              {needsNode ? <Badge>Step 2</Badge> : null}
              {install.shell === "powershell"
                ? "Runs in PowerShell"
                : "Command"}
            </h3>
            <CommandBlock
              step={install}
              copied={copied === "provider"}
              onCopy={() => copy("provider", install.command)}
            />
            {provider.driver === "cursor" ? (
              <p className="agents-install-note">
                This downloads and runs Cursor's install script from
                cursor.com.
              </p>
            ) : null}
            {npmNote ? <p className="agents-install-note">{npmNote}</p> : null}
            {!canRun ? (
              <p className="agents-install-note">
                Run this command on the computer where Arc is running.
              </p>
            ) : null}
          </section>
        ) : null}
        {!install && !installed ? (
          <p className="agents-install-note">
            Arc can't install {label} for you. Follow its install guide, then
            check again.
          </p>
        ) : null}
        {availability?.loginHint && !running ? (
          <p className="agents-install-note">{availability.loginHint}</p>
        ) : null}
        {launch && renderTerminal ? (
          <div className="agents-install-terminal">
            {renderTerminal({
              launch,
              onExit: () => void recheck(),
            })}
          </div>
        ) : null}
        {result ? (
          <p className="agents-install-result" role="status">
            {result}
          </p>
        ) : null}
        {error ? (
          <p className="agents-install-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
