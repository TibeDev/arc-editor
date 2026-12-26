import { useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { copyText } from "../../../../lib/agents/sanitize";
import { MOTION_HOLD_MS } from "../../../../lib/motion";
import { providerNeedsInstall, store } from "../../../../lib/agents/store";
import type {
  AgentProviderInstance,
  ProviderAvailability,
  ProviderInstallStep,
} from "../../../../lib/agents/types";
import { Badge, Button, Dialog } from "../../../../ui";
import ProviderIcon from "../../../common/ProviderIcon";

type Phase = "idle" | "checking" | "done";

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
    <div className="agents-install-command flex items-center gap-sm min-w-0 px-xs py-xs pl-lg border border-app-border rounded-md bg-app-input">
      <code className="flex-1 min-w-0 overflow-x-auto font-code text-md text-app-text whitespace-pre select-text">{step.command}</code>
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label="Copy command"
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
  openExternalUrl,
  onClose,
}: {
  provider: AgentProviderInstance;
  availability: ProviderAvailability | undefined;
  openExternalUrl: (url: string) => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"provider" | "node" | null>(null);
  const label = provider.label;
  const install = availability?.install;
  const nodeInstall = availability?.nodeInstall;
  const needsNode = Boolean(availability?.npmMissing);
  const installed = availability?.status === "installed";
  const hostWindows = [install?.shell, nodeInstall?.shell].some(
    (shell) => shell === "cmd" || shell === "powershell",
  );
  const checking = phase === "checking";

  const copy = (target: "provider" | "node", command: string) => {
    void copyText(command)
      .then(() => {
        setCopied(target);
        window.setTimeout(() => setCopied(null), MOTION_HOLD_MS);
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
          : `Arc still can't find ${label}. If the install finished, check again or restart Arc.`,
      );
    }
    setPhase("done");
  };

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
        <span className="agents-install-title inline-flex items-center gap-sm">
          <ProviderIcon driver={provider.driver} size={16} />
          {installed ? label : `Install ${label}?`}
        </span>
      }
      description={summary(label, availability)}
      closeOnBackdrop={!checking}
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
            disabled={checking}
            onClick={() => void recheck()}
          >
            <RefreshCw size={14} />
            Check again
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="agents-install-body flex flex-col gap-lg min-w-0">
        {needsNode && showProviderStep ? (
          <section className="agents-install-step flex flex-col gap-sm min-w-0">
            <h3 className="flex items-center gap-sm m-0 text-md font-medium text-app-secondary">
              <Badge tone="warning">Step 1</Badge>
              Install Node.js
            </h3>
            <p className="m-0 text-md leading-normal text-app-secondary">
              {label} installs with npm, and Arc can&apos;t find npm. Install Node.js
              first, then check again.
            </p>
            {nodeInstall ? (
              <CommandBlock
                step={nodeInstall}
                copied={copied === "node"}
                onCopy={() => copy("node", nodeInstall.command)}
              />
            ) : null}
            <div className="agents-install-step-actions flex flex-wrap gap-sm">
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
          <section className="agents-install-step flex flex-col gap-sm min-w-0">
            <h3 className="flex items-center gap-sm m-0 text-md font-medium text-app-secondary">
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
              <p className="agents-install-note m-0 text-md leading-normal text-app-muted">
                This downloads and runs Cursor&apos;s install script from
                cursor.com.
              </p>
            ) : null}
            {npmNote ? <p className="agents-install-note m-0 text-md leading-normal text-app-muted">{npmNote}</p> : null}
          </section>
        ) : null}
        {!install && !installed ? (
          <p className="agents-install-note m-0 text-md leading-normal text-app-muted">
            Arc can&apos;t install {label} for you. Follow its install guide, then
            check again.
          </p>
        ) : null}
        {availability?.loginHint && !checking ? (
          <p className="agents-install-note m-0 text-md leading-normal text-app-muted">{availability.loginHint}</p>
        ) : null}
        {result ? (
          <p className="agents-install-result m-0 text-md leading-normal text-app-text" role="status">
            {result}
          </p>
        ) : null}
        {error ? (
          <p className="agents-install-error m-0 text-md leading-normal text-app-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
