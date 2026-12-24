import { Bell, Bot, Check, Code2, Copy, FolderOpen, Globe, Link2, LoaderCircle, Menu, Mic, Palette, Plus, QrCode, RefreshCw, RotateCcw, Search, SlidersHorizontal, Sparkles, SquareTerminal, Trash2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { QRCodeSVG } from "qrcode.react";
import { appThemeDefinition, DEFAULT_SETTINGS, DEFAULT_THEME, SETTINGS_LIMITS, TAB_SIZES } from '../lib/settings';
import type { AppSettings, AppThemeDefinition, SpeechToTextModelId, ThemeDefinition } from '../lib/settings';
import { formatModelSize } from "../lib/stt";
import ShortcutRecorder from "./ShortcutRecorder";
import type { SttModelInfo } from "../lib/stt";
import { sttApi } from "../lib/sttCommands";
import type { UpdateInfo } from "../lib/updater";
import { peerApi, remoteApi, useRemoteStatus } from "../lib/remote";
import type { RemoteRoute } from "../lib/remote";
import { errorMessage } from "../lib/errors";
import { agentsApi } from "../lib/agents/api";
import type { AgentModel, AgentProviderInstance, PeerOverview, PushStatus } from "../lib/agents/types";
import ProviderIcon from "./agents/ProviderIcon";
import ThemeColorPicker from "./ThemeColorPicker";
import ProviderUsage from "./ProviderUsage";
import { Badge, Button, Dialog, EmptyState, IconButton, Input, Select, useAnchoredPopover } from "../ui";
import { readRememberedSettingsCategory, rememberSettingsCategory, SETTINGS_INDEX } from "../lib/settingsIndex";
import type { SettingsCategoryId, SettingsIndexEntry } from "../lib/settingsIndex";
import { showArcDialog } from "../lib/dialog";
import { MOTION_HOLD_MS, scrollIntoViewWhenAllowed } from "../lib/motion";
import { listen } from "../lib/transport";
import "./SettingsPanel.css";

const TERMINAL_PROVIDER_NOTE = "Runs the CLI in the chat; no transcript or notifications.";
const NO_MODELS: AgentModel[] = [];
const QR_SIZE = 132;
let remoteStopped = false;

function focusAfterRender(selector: string) {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(selector)?.focus();
  });
}

function keyTarget(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  index: number,
  length: number,
): number | null {
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    return index === length - 1 ? 0 : index + 1;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    return index === 0 ? length - 1 : index - 1;
  }
  if (event.key === "Home") return 0;
  if (event.key === "End") return length - 1;
  return null;
}

type SettingsCategoryDefinition = {
  id: SettingsCategoryId;
  label: string;
  icon: LucideIcon;
};

const settingsCategories: SettingsCategoryDefinition[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "effects", label: "Effects", icon: Sparkles },
  { id: "editor", label: "Editor", icon: Code2 },
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
  { id: "ai", label: "Agents", icon: Bot },
  { id: "speech", label: "Speech", icon: Mic },
  { id: "remote", label: "Remote", icon: Globe },
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "updates", label: "Updates", icon: RefreshCw },
];

const SETTINGS_NAV_GROUPS: { label: string; categories: SettingsCategoryId[] }[] = [
  { label: "Personalize", categories: ["appearance", "effects", "editor", "terminal"] },
  { label: "Workspace", categories: ["ai", "speech", "remote"] },
  { label: "Application", categories: ["general", "notifications", "updates"] },
];

type FontOption = { label: string; value: string };

const interfaceFonts: FontOption[] = [
  { label: "Theme default", value: "" },
  { label: "Allo", value: '"Allo", system-ui, sans-serif' },
  { label: "System UI", value: "system-ui, sans-serif" },
  { label: "Inter", value: "Inter, sans-serif" },
  { label: "Roboto", value: "Roboto, sans-serif" },
  { label: "Noto Sans", value: "'Noto Sans', sans-serif" },
  { label: "Open Sans", value: "'Open Sans', sans-serif" },
  { label: "Lato", value: "Lato, sans-serif" },
  { label: "Ubuntu", value: "Ubuntu, sans-serif" },
  { label: "Segoe UI", value: "'Segoe UI', sans-serif" },
  { label: "Arial", value: "Arial, sans-serif" },
];

const editorFonts: FontOption[] = [
  { label: "JetBrains Mono", value: "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace" },
  { label: "Fira Code", value: "'Fira Code', monospace" },
  { label: "Cascadia Code", value: "'Cascadia Code', monospace" },
  { label: "IBM Plex Mono", value: "'IBM Plex Mono', monospace" },
  { label: "Source Code Pro", value: "'Source Code Pro', monospace" },
  { label: "Iosevka", value: "Iosevka, monospace" },
  { label: "Inconsolata", value: "Inconsolata, monospace" },
  { label: "Hack", value: "Hack, monospace" },
  { label: "Ubuntu Mono", value: "'Ubuntu Mono', monospace" },
  { label: "SF Mono", value: "'SFMono-Regular', Consolas, monospace" },
  { label: "Menlo", value: "Menlo, monospace" },
  { label: "Consolas", value: "Consolas, monospace" },
  { label: "System monospace", value: "ui-monospace, monospace" },
];

const terminalFonts: FontOption[] = [
  { label: "JetBrains Mono", value: "'JetBrains Mono', monospace" },
  ...editorFonts.slice(1),
];

function fontNameFromStack(stack: string) {
  const value = stack.trim();
  const quote = value[0];
  if (quote !== "'" && quote !== '"') return value.split(",")[0].trim();
  let name = "";
  for (let index = 1; index < value.length; index += 1) {
    if (value[index] === "\\" && index + 1 < value.length) {
      name += value[index + 1];
      index += 1;
    } else if (value[index] === quote) {
      return name;
    } else {
      name += value[index];
    }
  }
  return name;
}

function fontStackFromName(name: string, fallback: string) {
  // eslint-disable-next-line no-control-regex -- Font names must not carry control characters.
  const safeName = name.replaceAll(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
  if (!safeName.trim()) return "";
  return `"${safeName.replaceAll('\\', "\\\\").replaceAll('"', "\\\"")}", ${fallback}`;
}

const genericFonts = new Set(["system-ui", "ui-monospace", "sans-serif", "serif", "monospace"]);
const fontAvailability = new Map<string, boolean>();

function isFontAvailable(stack: string) {
  const family = fontNameFromStack(stack);
  if (genericFonts.has(family.toLowerCase())) return true;
  const cached = fontAvailability.get(family);
  if (cached !== undefined) return cached;
  if (family === "Allo" && document.fonts.check('13px Allo')) {
    fontAvailability.set(family, true);
    return true;
  }
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return false;
  const samples = ["mmmmmmmmmmlliWW", "0123456789", "Arc Editor"];
  const fallbackWidths = samples.map((sample) => ["monospace", "serif", "sans-serif"].map((fallback) => {
    context.font = `72px ${fallback}`;
    return context.measureText(sample).width;
  }));
  const available = samples.some((sample, index) => {
    context.font = `72px ${JSON.stringify(family)}, monospace`;
    const width = context.measureText(sample).width;
    return !fallbackWidths[index].includes(width);
  });
  fontAvailability.set(family, available);
  return available;
}

const SETTINGS_BY_ID = new Map(SETTINGS_INDEX.map((entry) => [entry.id, entry]));

function SettingsPage({ title, hidden, children }: {
  title: string;
  hidden: boolean;
  children: ReactNode;
}) {
  return <section className="settings-page" aria-label={title} hidden={hidden}>
    {children}
  </section>;
}

function SettingsSection({ title, description, action, hidden = false, children }: {
  title: string;
  description?: string;
  action?: ReactNode;
  hidden?: boolean;
  children: ReactNode;
}) {
  return <section className="settings-section" hidden={hidden}>
    <div className="settings-section-head">
      <h3 className="settings-section-title">{title}</h3>
      {action}
    </div>
    {description && <p className="settings-section-description">{description}</p>}
    <div className="settings-card">{children}</div>
  </section>;
}

function SettingRow({ id, label, description, wide = false, children }: {
  id: string;
  label?: ReactNode;
  description?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const meta = SETTINGS_BY_ID.get(id);
  const title = label ?? meta?.label ?? id;
  const detail = description ?? meta?.description;
  return <div className={`settings-row${wide ? " settings-row--wide" : ""}`} data-setting-id={id}>
    <div className="settings-row-label">
      <span className="settings-row-title">{title}</span>
      {detail && <span className="settings-row-description">{detail}</span>}
    </div>
    <div className="settings-row-control">{children}</div>
  </div>;
}

function SettingsToggleInput({ checked, disabled = false, ariaLabel, onChange }: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return <input type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(event) => onChange(event.target.checked)} />;
}

function SettingToggleRow({ id, label, description, checked, disabled = false, onChange }: {
  id: string;
  label?: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const meta = SETTINGS_BY_ID.get(id);
  const title = label ?? meta?.label ?? id;
  const detail = description ?? meta?.description;
  return <label className="settings-row settings-row--toggle" data-setting-id={id}>
    <span className="settings-row-label">
      <span className="settings-row-title">{title}</span>
      {detail && <span className="settings-row-description">{detail}</span>}
    </span>
    <span className="settings-row-control">
      <SettingsToggleInput checked={checked} disabled={disabled} onChange={onChange} />
    </span>
  </label>;
}

function SettingSlider({ id, value, min, max, step, display, onChange }: {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display?: string;
  onChange: (value: number) => void;
}) {
  const label = SETTINGS_BY_ID.get(id)?.label ?? id;
  return <SettingRow id={id}>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={display} onChange={(event) => onChange(Number(event.target.value))} />
    <output className="settings-slider-value">{display ?? value}</output>
  </SettingRow>;
}

function FontFamilySetting({ id, value, options, fallback, themeDefault, onChange }: {
  id: string;
  value: string;
  options: FontOption[];
  fallback: string;
  themeDefault: string;
  onChange: (value: string) => void;
}) {
  const label = SETTINGS_BY_ID.get(id)?.label ?? id;
  const allOptions = [{ value: "", label: "App theme default" }, ...options];
  const preset = allOptions.find((option) => option.value === value);
  const customName = preset ? "" : fontNameFromStack(value);
  const [customDraft, setCustomDraft] = useState(customName);
  // eslint-disable-next-line react/set-state-in-effect -- Syncs the custom font draft with saved settings.
  useEffect(() => setCustomDraft(customName), [value]);
  return <SettingRow
    id={id}
    label={label}
    wide
  >
    <div className="settings-font-controls">
      <Select
        value={preset ? value : "__custom"}
        ariaLabel={`${label} preset`}
        options={[
          ...(!preset ? [{ value: "__custom", label: "Custom font name below", disabled: true }] : []),
          ...allOptions.map((option) => ({ value: option.value, label: option.label })),
        ]}
        onChange={(next) => {
          const selected = allOptions.find((option) => option.value === next);
          if (selected) onChange(selected.value);
        }}
      />
      <Input type="text" value={customDraft} aria-label={`Custom ${label.toLowerCase()} family`} placeholder="Enter installed font name" onChange={(event) => {
        setCustomDraft(event.target.value);
        if (event.target.value.trim()) onChange(fontStackFromName(event.target.value, fallback));
      }} onBlur={() => {
        if (!customDraft.trim() && !preset) onChange("");
      }} />
      <div className="settings-font-preview" style={{ fontFamily: value || themeDefault }}>Aa Bb Cc 0123</div>
    </div>
  </SettingRow>;
}

function SpeechToTextSettings({ settings, onChange }: {
  settings: AppSettings;
  onChange: (settings: Partial<AppSettings>) => void;
}) {
  const [models, setModels] = useState<SttModelInfo[]>([]);
  const [installing, setInstalling] = useState<SpeechToTextModelId | null>(null);
  const [progress, setProgress] = useState<{ downloaded: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [consentOpen, setConsentOpen] = useState(false);
  const selectedId = settings.agentSpeechToTextModel;
  const selected = models.find((model) => model.id === selectedId);

  const refresh = () => Promise.all([sttApi.models(), sttApi.status()])
    .then(([nextModels, status]) => {
      setModels(nextModels);
      setInstalling(status.installing);
    })
    .catch(() => undefined);

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!installing || progress) return;
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [installing, progress]);

  const install = async (id: SpeechToTextModelId) => {
    setError("");
    setInstalling(id);
    setProgress({ downloaded: 0, total: models.find((model) => model.id === id)?.size ?? 0 });
    try {
      await sttApi.install(id, (event) => {
        if (event.kind === "progress") setProgress({ downloaded: event.downloaded, total: event.total });
      });
    } catch (installError) {
      setError(`Couldn't download the model. Check your connection and try again. ${errorMessage(installError)}`);
    } finally {
      setInstalling(null);
      setProgress(null);
      await refresh();
    }
  };

  const remove = async (id: SpeechToTextModelId) => {
    setError("");
    try {
      await sttApi.remove(id);
    } catch (removeError) {
      setError(errorMessage(removeError));
    }
    await refresh();
  };

  const percent = progress?.total ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : null;
  const downloading = installing === selectedId;
  const fileStatus = selected?.installed
    ? "Installed. Works offline."
    : downloading
      ? percent === null ? "Downloading…" : `Downloading… ${percent}%`
      : selected
        ? `${formatModelSize(selected.size)} download from Hugging Face.`
        : "Not installed.";
  const modelOptions = models.length
    ? models.map((model) => ({ value: model.id, label: `${model.label}, ${formatModelSize(model.size)}` }))
    : [{ value: selectedId, label: selectedId }];

  return <>
    <SettingsSection title="Speech to text">
      <SettingToggleRow
        id="agentSpeechToTextEnabled"
        checked={settings.agentSpeechToTextEnabled}
        onChange={(enabled) => {
          if (!enabled || selected?.installed) onChange({ agentSpeechToTextEnabled: enabled });
          else setConsentOpen(true);
        }}
      />
      <SettingRow id="agentSpeechToTextModel" description={selected ? `${selected.pros} ${selected.cons}` : undefined}>
        <Select value={selectedId} ariaLabel="Speech model" options={modelOptions} onChange={(next) => onChange({ agentSpeechToTextModel: next as SpeechToTextModelId })} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextModelFiles" label="Model files" description={fileStatus}>
        {selected?.installed
          ? <Button size="sm" variant="ghost" onClick={() => void remove(selectedId)}>Remove model</Button>
          : downloading
            ? <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
            : <Button size="sm" disabled={installing !== null || !selected} onClick={() => void install(selectedId)}>Download model</Button>}
      </SettingRow>
      <SettingRow id="agentSpeechToTextActivation">
        <Select value={settings.agentSpeechToTextActivation} ariaLabel="Mic button and shortcut" onChange={(next) => onChange({ agentSpeechToTextActivation: next as AppSettings["agentSpeechToTextActivation"] })} options={[
          { value: "push-to-talk", label: "Hold to talk" },
          { value: "toggle", label: "Press to start and stop" },
        ]} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextShortcut">
        <ShortcutRecorder value={settings.agentSpeechToTextShortcut} ariaLabel="Dictation shortcut" onChange={(next) => onChange({ agentSpeechToTextShortcut: next })} />
      </SettingRow>
      {error && <p className="settings-note settings-note-error">{error}</p>}
    </SettingsSection>
    <p className="settings-note">Speech is transcribed on this computer. Audio and text never leave it. English only.</p>
    <Dialog
      open={consentOpen}
      title={`Download ${selected?.label ?? "the speech model"}?`}
      description="Arc downloads the model once from Hugging Face. Speech is transcribed on this computer and never leaves it."
      size="sm"
      closeOnBackdrop
      onClose={() => setConsentOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setConsentOpen(false)}>Cancel</Button>
        <Button disabled={!selected} onClick={() => {
          setConsentOpen(false);
          onChange({ agentSpeechToTextEnabled: true });
          void install(selectedId);
        }}>Download and turn on</Button>
      </>}
    >
      {selected && <dl className="settings-stt-facts">
        <dt>Size</dt>
        <dd>{formatModelSize(selected.size)}</dd>
        <dt>Strengths</dt>
        <dd>{selected.pros}</dd>
        <dt>Limits</dt>
        <dd>{selected.cons}</dd>
      </dl>}
    </Dialog>
  </>;
}

function RemoteSettings({ active }: { active: boolean }) {
  const { status, busy, error, run } = useRemoteStatus();
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState("");
  const [qrKind, setQrKind] = useState<RemoteRoute["kind"] | null>(null);
  const copyTimer = useRef<number | null>(null);
  const [overview, setOverview] = useState<PeerOverview | null>(null);
  const [peerBusy, setPeerBusy] = useState(false);
  const [peerError, setPeerError] = useState("");
  const [linkValue, setLinkValue] = useState("");
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [responded, setResponded] = useState<string | null>(null);

  const reloadPeers = useCallback(() => {
    void peerApi
      .overview()
      .then((next) => {
        setOverview(next);
        setRequested((current) => {
          const connected = new Set(next.direct.map((peer) => peer.environmentId));
          const nextRequested = new Set([...current].filter((id) => !connected.has(id)));
          return nextRequested.size === current.size ? current : nextRequested;
        });
      })
      .catch((error_: unknown) => setPeerError(errorMessage(error_)));
  }, []);

  useEffect(() => {
    if (!active) return;
    reloadPeers();
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    for (const event of ["peer_discovery_changed", "pair_requested", "peer_changed"]) {
      void listen(event, () => {
        if (!cancelled) reloadPeers();
      }).then((unlisten) => {
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      });
    }
    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [active, reloadPeers]);

  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  const copy = async (url: string, label: string) => {
    setActionError("");
    try {
      await writeText(url);
      setCopied(label);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(""), MOTION_HOLD_MS);
    } catch (error_) {
      setActionError(errorMessage(error_));
    }
  };

  const start = useCallback(() => {
    remoteStopped = false;
    return run(async () => {
      setActionError("");
      const next = await remoteApi.start();
      if (!next.running || !next.firewall || next.firewallAllowed) return next;
      try {
        await remoteApi.allowFirewall(next.port);
        return await remoteApi.status();
      } catch (error_) {
        setActionError(errorMessage(error_));
        return next;
      }
    });
  }, [run]);

  const runAction = (op: Parameters<typeof run>[0]) => {
    setActionError("");
    return run(op);
  };

  const stop = () => {
    remoteStopped = true;
    return runAction(() => remoteApi.stop());
  };

  const toggleHttps = (enable: boolean) =>
    runAction(() =>
      enable
        ? remoteApi.enableTailscaleHttps()
        : remoteApi.disableTailscaleHttps(),
    );

  const running = status?.running ?? false;
  useEffect(() => {
    if (active && running) reloadPeers();
  }, [active, running, reloadPeers]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!active || !status || status.running || autoStarted.current || remoteStopped) return;
    autoStarted.current = true;
    void start();
  }, [active, status, start]);

  const url = status?.url ?? null;
  const sessions = status?.sessions ?? [];
  const routes = status?.routes ?? [];
  const tailscale = status?.tailscale;
  const token = url?.match(/#access=([^&]+)/)?.[1] ?? "";
  const routeLink = (route: RemoteRoute) =>
    token ? `${route.url}/#access=${token}` : route.url;
  const activeQrKind = qrKind ?? routes[0]?.kind ?? null;
  const qrRoute = routes.find((route) => route.kind === activeQrKind);
  const qrValue = qrRoute ? routeLink(qrRoute) : url;

  const resetLink = async () => {
    const choice = await showArcDialog({
      title: "Reset access link?",
      message: "Every paired phone or browser will need the new link to reconnect. Arc computers stay paired; manage them under Computers.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Reset link", value: "reset", danger: true },
      ],
    });
    if (choice === "reset") void runAction(() => remoteApi.resetLink());
  };

  const revokeAll = async () => {
    const choice = await showArcDialog({
      title: "Revoke all trusted devices?",
      message: `This disconnects ${sessions.length} trusted device${sessions.length === 1 ? "" : "s"}. Each one must pair again with the access link.`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Revoke all", value: "revoke", danger: true },
      ],
    });
    if (choice === "revoke") {
      void runAction(async () => {
        await remoteApi.revokeAll();
        return remoteApi.status();
      });
    }
  };

  const revokeSession = async (session: (typeof sessions)[number]) => {
    const choice = await showArcDialog({
      title: `Revoke ${session.label}?`,
      message: "This device disconnects within 25 seconds and must pair again with the access link.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Revoke device", value: "revoke", danger: true },
      ],
    });
    if (choice === "revoke") {
      void runAction(async () => {
        await remoteApi.revoke(session.id);
        return remoteApi.status();
      });
    }
  };

  const runPeer = async (op: () => Promise<unknown>) => {
    setPeerBusy(true);
    setPeerError("");
    try {
      await op();
      reloadPeers();
    } catch (error_) {
      setPeerError(errorMessage(error_));
    } finally {
      setPeerBusy(false);
    }
  };

  const connectLink = async () => {
    const link = linkValue.trim();
    if (!link) {
      setPeerError("Paste a Remote link to connect another Arc computer.");
      return;
    }
    if (!status?.running) {
      await start();
      const next = await remoteApi.status();
      if (!next.running) return;
    }
    await runPeer(async () => {
      await peerApi.join(link);
      setLinkValue("");
    });
  };

  const confirmDisconnect = async (peer: { environmentId: string; name: string }) => {
    const choice = await showArcDialog({
      title: `Disconnect ${peer.name}?`,
      message:
        "This removes the Arc computer link on both sides when reachable. Browser sessions and access links are managed separately.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Disconnect", value: "disconnect", primary: true, danger: true },
      ],
    });
    if (choice === "disconnect") {
      await runPeer(() => peerApi.disconnect(peer.environmentId));
    }
  };

  const pendingRequest = overview?.pending[0];
  const directPeers = overview?.direct ?? [];
  const indirectPeers = overview?.indirect ?? [];
  const candidates = overview?.candidates ?? [];

  return <>
    <SettingsSection title="Share this computer">
      <div className="remote-share-body">
        <div className="remote-share-main">
          <div className="remote-share-info">
            <div className="remote-link-row">
              {routes.length > 0 ? (
                routes.map((route) => {
                  const copiedRoute = copied === route.label;
                  const link = routeLink(route);
                  return (
                    <div className="remote-route-card" key={route.kind}>
                      <div className="remote-route-head">
                        <span className="remote-route-label">{route.label}</span>
                        <span className="remote-route-kind">{route.secure ? "HTTPS" : "HTTP"}</span>
                      </div>
                      <div className="remote-route-row">
                        <code className="remote-route-link" title={link}>{copiedRoute ? "Copied" : link}</code>
                        <div className="remote-route-actions">
                          <IconButton
                            label={copiedRoute ? `${route.label} link copied` : `Copy ${route.label} link`}
                            className="remote-copy-toggle"
                            active={copiedRoute}
                            onClick={() => void copy(link, route.label)}
                          >
                            {copiedRoute ? <Check size={15} /> : <Copy size={15} />}
                          </IconButton>
                          <IconButton
                            label={`Show ${route.label} QR code`}
                            className="remote-qr-toggle"
                            active={activeQrKind === route.kind}
                            onClick={() => setQrKind(route.kind)}
                          >
                            <QrCode size={15} />
                          </IconButton>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : url ? (
                <div className="remote-route-card">
                  <div className="remote-route-head">
                    <span className="remote-route-label">Access link</span>
                  </div>
                  <div className="remote-route-row">
                    <code className="remote-route-link" title={url}>{copied === "Copied link" ? "Copied" : url}</code>
                    <div className="remote-route-actions">
                      <IconButton
                        label={copied === "Copied link" ? "Link copied" : "Copy link"}
                        className="remote-copy-toggle"
                        active={copied === "Copied link"}
                        onClick={() => void copy(url, "Copied link")}
                      >
                        {copied === "Copied link" ? <Check size={15} /> : <Copy size={15} />}
                      </IconButton>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="remote-route-empty">Start the server to create an access link.</div>
              )}
            </div>
            {url && status?.accessTokenExpiresAt ? (
              <p className="remote-hint">
                {/* eslint-disable-next-line react/purity -- Pairing link expiry is checked at render time. */}
                {status.accessTokenExpiresAt > Date.now()
                  ? `New devices can pair with this link until ${new Date(status.accessTokenExpiresAt).toLocaleString()}.`
                  : "This link has expired for new devices. Reset it to pair another device."}
              </p>
            ) : null}
            {actionError || error ? <div className="remote-error" role="alert">{actionError || error}</div> : null}
          </div>
          {qrValue ? (
            <div className="remote-qr">
              <QRCodeSVG
                value={qrValue}
                size={QR_SIZE}
                level="Q"
                marginSize={4}
                bgColor="#ffffff"
                fgColor="#000000"
                title="Arc pairing QR code"
              />
            </div>
          ) : (
            <div className="remote-qr remote-qr-placeholder" aria-hidden>
              <QRCodeSVG
                value="arc-remote-placeholder"
                size={QR_SIZE}
                level="M"
                marginSize={4}
                bgColor="#ffffff"
                fgColor="#000000"
              />
            </div>
          )}
        </div>
        <div className="remote-share-footer">
          <div className="remote-actions">
            {running ? (
              <Button variant="secondary" loading={busy} disabled={busy} onClick={() => void stop()}>Stop server</Button>
            ) : (
              <Button variant="primary" loading={busy} disabled={!status || busy} onClick={() => void start()}>Start server</Button>
            )}
            {running && status?.tailscaleEnabled && tailscale?.running && !tailscale.serveActive && (
              <Button variant="secondary" disabled={busy} onClick={() => void toggleHttps(true)}>Enable Tailscale HTTPS</Button>
            )}
            {running && status?.tailscaleEnabled && tailscale?.serveActive && (
              <Button variant="secondary" disabled={busy} onClick={() => void toggleHttps(false)}>Disable Tailscale HTTPS</Button>
            )}
            {url && (
              <Button variant="secondary" onClick={() => void resetLink()}>Reset link</Button>
            )}
          </div>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection title="Server">
      <SettingRow id="remotePort">
        <Input type="number" aria-label="Port" min={1024} max={65535} defaultValue={status?.port ?? 4780} key={status?.port} disabled={!status || busy} onBlur={(event) => {
          const port = Number(event.target.value);
          if (!status || !Number.isFinite(port) || port === status.port) return;
          void runAction(() => remoteApi.configSet({
            enabled: status.enabled,
            port,
            allowedHosts: status.allowedHosts,
            publicHost: status.publicHost,
          }));
        }} />
      </SettingRow>
      <SettingToggleRow
        id="remoteAutoStart"
        checked={status?.autoStart ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setAutoStart(enabled))}
      />
      <SettingToggleRow
        id="remoteLan"
        checked={status?.lanEnabled ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setLan(enabled))}
      />
      {status?.lanEnabled && (
        <p className="remote-card-note settings-note-warning">Home network access uses unencrypted HTTP. Anyone on the network who sees the link can control agents on this computer. Use Tailscale when you can.</p>
      )}
    </SettingsSection>

    <SettingsSection title="Tailscale">
      <SettingToggleRow
        id="remoteTailscale"
        checked={status?.tailscaleEnabled ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setTailscale(enabled))}
      />
    </SettingsSection>

    <SettingsSection
      title="Computers"
      description="Link another Arc computer to share chats and tools."
      action={<IconButton label="Refresh nearby computers" onClick={() => reloadPeers()}><RefreshCw size={15} /></IconButton>}
    >
      {peerError ? <p className="remote-card-note settings-note-error" role="alert">{peerError}</p> : null}
      {directPeers.map((peer) => (
        <div className="settings-row" key={peer.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{peer.name || "Arc computer"}</span>
            <span className="settings-row-description">{peer.connected ? "Connected" : "Offline — reconnecting"}</span>
          </div>
          <div className="settings-row-control">
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void confirmDisconnect(peer)}>Disconnect</Button>
          </div>
        </div>
      ))}
      {indirectPeers.map((peer) => (
        <div className="settings-row" key={peer.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{peer.name || "Arc computer"}</span>
            <span className="settings-row-description">{peer.hidden ? "Hidden on this computer" : "Shown in Agents"}</span>
          </div>
          <div className="settings-row-control">
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void runPeer(() => peerApi.hide(peer.environmentId, !peer.hidden))}>
              {peer.hidden ? "Unhide" : "Hide"}
            </Button>
          </div>
        </div>
      ))}
      {candidates.map((candidate) => (
        <div className="settings-row" key={candidate.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{candidate.name || "Arc computer"}</span>
            <span className="settings-row-description">
              {candidate.source === "tailscale" ? "Tailscale" : "Home network"} · {candidate.address}:{candidate.port}
            </span>
          </div>
          <div className="settings-row-control">
            <Button
              variant="secondary"
              size="sm"
              disabled={peerBusy || requested.has(candidate.environmentId)}
              onClick={() => {
                setRequested((current) => new Set(current).add(candidate.environmentId));
                window.setTimeout(() => {
                  setRequested((current) => {
                    if (!current.has(candidate.environmentId)) return current;
                    const next = new Set(current);
                    next.delete(candidate.environmentId);
                    return next;
                  });
                }, 12000);
                void runPeer(() => peerApi.request(candidate.environmentId));
              }}
            >
              {requested.has(candidate.environmentId) ? "Request sent" : "Connect"}
            </Button>
          </div>
        </div>
      ))}
      {directPeers.length + indirectPeers.length + candidates.length === 0 ? (
        <p className="remote-card-note">{running ? "No other Arc computers found yet." : "Remote is stopped."}</p>
      ) : null}
      <div className="settings-row settings-row--wide">
        <div className="settings-row-label">
          <span className="settings-row-title">Connect another computer</span>
          <span className="settings-row-description">Paste a Remote access link from the other computer.</span>
        </div>
        <div className="settings-row-control">
          <div className="remote-connect-fields">
            <Input
              value={linkValue}
              placeholder="Paste a Remote access link"
              aria-label="Remote access link"
              onChange={(event) => setLinkValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void connectLink();
              }}
            />
            <Button variant="secondary" disabled={peerBusy || !linkValue.trim()} onClick={() => void connectLink()}>
              <Link2 size={15} /> Connect
            </Button>
          </div>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection
      title="Trusted devices"
      action={sessions.length > 0 ? <Button variant="ghost" size="sm" className="remote-text-button" onClick={() => void revokeAll()}>Revoke all</Button> : undefined}
    >
      {sessions.length === 0 ? (
        <p className="remote-card-note">
          {status && !status.lanEnabled && !status.tailscaleEnabled
            ? "No devices yet. Only this computer can reach the server. Turn on Tailscale or home network access above."
            : "No devices yet. Open the access link on another device."}
        </p>
      ) : (
        sessions.map((session) => (
          <div className="settings-row" key={session.id}>
            <div className="settings-row-label">
              <span className="settings-row-title">{session.label}</span>
              <span className="settings-row-description">Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
            </div>
            <div className="settings-row-control">
              <IconButton label={`Revoke ${session.label}`} disabled={busy} onClick={() => void revokeSession(session)}>
                <Trash2 size={15} />
              </IconButton>
            </div>
          </div>
        ))
      )}
      {sessions.length > 0 && <p className="remote-card-note">Revoking a device disconnects it within 25 seconds.</p>}
    </SettingsSection>

    {pendingRequest ? (
      <Dialog
        open
        size="sm"
        title={`Allow ${pendingRequest.name} to connect?`}
        description={`${pendingRequest.address}${pendingRequest.port ? `:${pendingRequest.port}` : ""} requested at ${new Date(pendingRequest.createdAt).toLocaleTimeString()}. Allowing creates a two-way Arc computer connection with chat access.`}
        onClose={() => undefined}
        closeOnBackdrop={false}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={peerBusy}
              onClick={() => {
                setResponded(pendingRequest.environmentId);
                void runPeer(() => peerApi.reject(pendingRequest.environmentId)).finally(() =>
                  setResponded(null),
                );
              }}
            >
              Reject
            </Button>
            <Button
              variant="primary"
              loading={peerBusy || responded === pendingRequest.environmentId}
              disabled={peerBusy}
              onClick={() => {
                setResponded(pendingRequest.environmentId);
                void runPeer(() => peerApi.approve(pendingRequest.environmentId)).finally(() =>
                  setResponded(null),
                );
              }}
            >
              Allow
            </Button>
          </>
        }
      >
        <p className="remote-hint">
          Over a home network this connection uses plain HTTP. Use Tailscale for
          encrypted traffic.
        </p>
      </Dialog>
    ) : null}
  </>;
}

export default function SettingsPanel({
  settings,
  themes,
  appThemes,
  onChange,
  onClose,
  onOpenThemeMaker,
  onOpenAppThemeBuilder,
  onOpenAppThemesFolder,
  customThemeIds,
  customAppThemeIds,
  onDeleteTheme,
  onDeleteAppTheme,
  onRefreshThemes,
  appVersion,
  updateAvailable,
  updateChecking,
  updateInstalling,
  updateProgress,
  updateError,
  onCheckForUpdates,
  onInstallUpdate,
  initialCategory,
}: {
  settings: AppSettings;
  themes: ThemeDefinition[];
  appThemes: AppThemeDefinition[];
  onChange: (settings: Partial<AppSettings>) => void;
  onClose: () => void;
  onOpenThemeMaker: () => void;
  onOpenAppThemeBuilder: () => void;
  onOpenAppThemesFolder: () => void;
  customThemeIds: Set<string>;
  customAppThemeIds: Set<string>;
  onDeleteTheme: (id: string) => void;
  onDeleteAppTheme: (id: string) => void;
  onRefreshThemes: () => Promise<void>;
  appVersion: string;
  updateAvailable: UpdateInfo | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgress: { downloaded: number; total: number | null };
  updateError: string;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
  initialCategory?: SettingsCategoryId;
}) {
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(() => initialCategory ?? readRememberedSettingsCategory() ?? "appearance");
  const [navOpen, setNavOpen] = useState(false);
  const [themeSearch, setThemeSearch] = useState("");
  const [appThemeSearch, setAppThemeSearch] = useState("");
  const [themesRefreshing, setThemesRefreshing] = useState(false);
  const [agentProviders, setAgentProviders] = useState<AgentProviderInstance[]>([]);
  const [agentModels, setAgentModels] = useState<Record<string, AgentModel[]>>({});
  const [agentModelsLoading, setAgentModelsLoading] = useState("");
  const [agentTab, setAgentTab] = useState("");
  const [agentModelQuery, setAgentModelQuery] = useState("");
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushError, setPushError] = useState("");
  const [notificationTestError, setNotificationTestError] = useState("");
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [highlightedSetting, setHighlightedSetting] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchResultsRef = useRef<HTMLDivElement>(null);
  const navWasOpen = useRef(false);
  const searchListId = useId();

  useEffect(() => {
    if (navOpen === navWasOpen.current) return;
    navWasOpen.current = navOpen;
    if (navOpen) {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(".settings-nav-button[aria-current='page']")
          ?? document.querySelector<HTMLElement>(".settings-nav-button");
        target?.focus();
      });
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        setNavOpen(false);
      };
      document.addEventListener("keydown", onKey, true);
      return () => document.removeEventListener("keydown", onKey, true);
    }
    document.querySelector<HTMLElement>(".settings-nav-toggle")?.focus();
    return undefined;
  }, [navOpen]);

  useEffect(() => {
    void agentsApi.listProviders().then(setAgentProviders).catch(() => {});
  }, []);
  const enabledAgentProviders = useMemo(
    () => agentProviders.filter((provider) => settings.agentEnabledProviderIds.includes(provider.id)),
    [agentProviders, settings.agentEnabledProviderIds],
  );
  const selectedAgentProvider =
    agentProviders.find((provider) => provider.id === agentTab) ?? enabledAgentProviders[0] ?? agentProviders[0];
  const selectedAgentProviderId = selectedAgentProvider?.id ?? "";
  useEffect(() => {
    if (activeCategory !== "ai") return;
    void agentsApi
      .modelCache()
      .then((cache) => setAgentModels((current) => ({ ...cache, ...current })))
      .catch(() => {});
  }, [activeCategory]);
  useEffect(() => {
    if (
      activeCategory !== "ai" ||
      !selectedAgentProviderId ||
      selectedAgentProvider?.kind === "terminal" ||
      agentModels[selectedAgentProviderId]
    ) {
      return;
    }
    // eslint-disable-next-line react/set-state-in-effect -- Shows the loading state before the model fetch resolves.
    setAgentModelsLoading(selectedAgentProviderId);
    void agentsApi
      .models(selectedAgentProviderId)
      .then((models) =>
        setAgentModels((current) => ({ ...current, [selectedAgentProviderId]: models })),
      )
      .catch(() =>
        setAgentModels((current) => ({ ...current, [selectedAgentProviderId]: [] })),
      )
      .finally(() =>
        setAgentModelsLoading((current) =>
          current === selectedAgentProviderId ? "" : current,
        ),
      );
  }, [
    activeCategory,
    agentModels,
    selectedAgentProviderId,
    selectedAgentProvider?.kind,
  ]);
  useEffect(() => {
    rememberSettingsCategory(activeCategory);
  }, [activeCategory]);
  useEffect(() => {
    if (activeCategory !== "notifications") return;
    void agentsApi.pushStatus().then(setPushStatus).catch(() => setPushStatus(null));
  }, [activeCategory]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [searchOpen]);
  useEffect(() => {
    if (!pendingJump) return;
    const row = document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(pendingJump)}"]`);
  // eslint-disable-next-line react/set-state-in-effect -- Applies a pending settings jump after render.
    setPendingJump(null);
    if (!row) return;
    scrollIntoViewWhenAllowed(row, { block: "center" });
    row.querySelector<HTMLElement>('input:not([type="hidden"]), select, button, textarea, [tabindex="0"]')?.focus({ preventScroll: true });
    setHighlightedSetting(pendingJump);
  }, [pendingJump]);
  useEffect(() => {
    if (!highlightedSetting) return;
    const timer = window.setTimeout(() => setHighlightedSetting(null), MOTION_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [highlightedSetting]);
  useEffect(() => {
    const rows = document.querySelectorAll<HTMLElement>("[data-setting-id]");
    if (!rows.length) return;
    for (const row of rows) row.removeAttribute("data-setting-highlighted");
    if (!highlightedSetting) return;
    document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(highlightedSetting)}"]`)?.setAttribute("data-setting-highlighted", "true");
  }, [highlightedSetting]);

  const hiddenModelSet = new Set(settings.agentHiddenModelIds);
  const setProviderEnabled = (providerId: string, enabled: boolean) => {
    const ids = settings.agentEnabledProviderIds;
    onChange({
      agentEnabledProviderIds: enabled
        ? ids.includes(providerId) ? ids : [...ids, providerId]
        : ids.filter((id) => id !== providerId),
    });
  };
  const setModelVisible = (key: string, visible: boolean) => {
    onChange({
      agentHiddenModelIds: visible
        ? settings.agentHiddenModelIds.filter((id) => id !== key)
        : [...settings.agentHiddenModelIds.filter((id) => id !== key), key],
    });
  };
  const reloadAgentModels = (providerId: string) => {
    setAgentModels((current) => {
      const next = { ...current };
      delete next[providerId];
      return next;
    });
  };
  const selectAgentProvider = (providerId: string) => {
    setAgentTab(providerId);
    setAgentModelQuery("");
  };
  const handleAgentTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = keyTarget(event, index, agentProviders.length);
    const provider = next === null ? null : agentProviders[next];
    if (!provider) return;
    event.preventDefault();
    selectAgentProvider(provider.id);
    focusAfterRender(`[data-agent-tab="${CSS.escape(provider.id)}"]`);
  };
  const selectedAgentModels = selectedAgentProvider
    ? agentModels[selectedAgentProvider.id] ?? NO_MODELS
    : NO_MODELS;
  const selectedAgentModelsLoading = selectedAgentProvider
    ? agentModelsLoading === selectedAgentProvider.id
    : false;
  const modelQuery = agentModelQuery.trim().toLowerCase();
  const modelMatches = (model: AgentModel) =>
    !modelQuery ||
    `${model.name} ${model.providerName} ${model.modelID}`.toLowerCase().includes(modelQuery);
  const matchingModelCount = modelQuery
    ? selectedAgentModels.filter(modelMatches).length
    : selectedAgentModels.length;
  const setShownModelsVisible = (visible: boolean) => {
    const keys = selectedAgentModels
      .filter(modelMatches)
      .map((model) => `${model.providerID}/${model.modelID}`);
    if (!keys.length) return;
    const hidden = new Set(settings.agentHiddenModelIds);
    for (const key of keys) {
      if (visible) hidden.delete(key);
      else hidden.add(key);
    }
    onChange({ agentHiddenModelIds: [...hidden] });
  };

  const settingsIndex = useMemo<SettingsIndexEntry[]>(() => [
    ...SETTINGS_INDEX,
    ...Object.values(agentModels).flat().map((model) => ({
      id: `agentModel:${model.providerID}/${model.modelID}`,
      label: model.name,
      description: `${model.providerName} model in the Agents picker.`,
      category: "ai" as const,
      section: "Models",
      keywords: ["agent", "model", model.providerName],
    })),
    {
      id: "updateAvailable",
      label: "Update available",
      description: "Install the downloaded update.",
      category: "updates",
      section: "Automatic updates",
      keywords: ["update", "install", "available"],
      when: () => Boolean(updateAvailable),
    },
  ], [updateAvailable, agentModels]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const rendered = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-setting-id]"), (row) => row.dataset.settingId ?? ""));
    const providersPending = agentProviders.length === 0;
    const asyncIds = new Set(["agentEnabledProviderIds", "agentHiddenModelIds", "providerUsage"]);
    const expected = new Set(settingsIndex
      .filter((entry) => entry.when?.(settings) !== false)
      .filter((entry) => !(providersPending && asyncIds.has(entry.id)))
      .map((entry) => entry.id));
    const selectedPrefix = selectedAgentProviderId ? `agentModel:${selectedAgentProviderId}/` : null;
    for (const id of expected) {
      if (id.startsWith("agentModel:") && !id.startsWith(selectedPrefix ?? "")) continue;
      if (!rendered.has(id)) console.warn(`[settings] Missing row for search entry "${id}".`);
    }
    for (const id of rendered) {
      if (providersPending && asyncIds.has(id)) continue;
      if (!expected.has(id)) console.warn(`[settings] Row "${id}" is missing from the search index.`);
    }
  }, [settings, settingsIndex, selectedAgentProviderId, agentProviders.length]);

  const availableFonts = useMemo(() => ({
    interface: interfaceFonts.filter((option) => !option.value || isFontAvailable(option.value)),
    editor: editorFonts.filter((option) => isFontAvailable(option.value)),
    terminal: terminalFonts.filter((option) => isFontAvailable(option.value)),
  }), []);
  const filteredThemes = useMemo(() => themes.filter((theme) => theme.name.toLowerCase().includes(themeSearch.toLowerCase())), [themeSearch, themes]);
  const filteredAppThemes = useMemo(() => {
    const query = appThemeSearch.trim().toLowerCase();
    if (!query) return appThemes;
    return appThemes.filter((theme) =>
      `${theme.name} ${theme.description} ${theme.tags.join(" ")}`.toLowerCase().includes(query),
    );
  }, [appThemeSearch, appThemes]);
  const selectedTheme = themes.find((theme) => theme.id === settings.selectedTheme) ?? DEFAULT_THEME;
  const terminalSelectionColor = settings.terminalSelectionColor || selectedTheme.colors.selection.slice(0, 7);
  const refreshThemes = async () => {
    if (themesRefreshing) return;
    setThemesRefreshing(true);
    try {
      await onRefreshThemes();
    } finally {
      setThemesRefreshing(false);
    }
  };
  const updatePercent = updateProgress.total
    ? Math.min(100, Math.round((updateProgress.downloaded / updateProgress.total) * 100))
    : null;
  const searchResults = useMemo(() => {
    const tokens = searchQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return settingsIndex.filter((entry) => {
      if (entry.when?.(settings) === false) return false;
      const category = settingsCategories.find((item) => item.id === entry.category);
      const haystack = [entry.label, entry.description ?? "", category?.label ?? "", entry.section, ...(entry.keywords ?? [])].join(" ").toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [searchQuery, settings, settingsIndex]);
  const activeResultIndex = searchResults.length ? Math.min(activeResult, searchResults.length - 1) : 0;
  const resultsOpen = searchOpen && searchQuery.trim().length > 0;
  useAnchoredPopover({
    active: resultsOpen,
    popoverRef: searchResultsRef,
    anchorRef: searchWrapRef,
    matchWidth: true,
  });

  const selectCategory = (id: SettingsCategoryId) => {
    setActiveCategory(id);
    setNavOpen(false);
    setPendingJump(null);
    setSearchOpen(false);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  const selectSearchResult = (entry: SettingsIndexEntry) => {
    setSearchOpen(false);
    setSearchQuery("");
    setActiveResult(0);
    setActiveCategory(entry.category);
    setNavOpen(false);
    if (entry.id === "agentHiddenModelIds") {
      setAgentModelQuery("");
    }
    if (entry.id.startsWith("agentModel:")) {
      setAgentModelQuery("");
      const providerId = entry.id.slice("agentModel:".length).split("/")[0];
      if (providerId && agentProviders.some((provider) => provider.id === providerId)) {
        setAgentTab(providerId);
      }
    }
    setPendingJump(entry.id);
  };
  const toggle = (key: keyof AppSettings) => <SettingToggleRow
    key={key}
    id={key}
    checked={Boolean(settings[key])}
    onChange={(checked) => onChange({ [key]: checked })}
  />;
  const editorBackgroundName = settings.editorBackgroundImage.split(/[\\/]/).pop() ?? "";
  const chooseEditorBackground = async () => {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose app background",
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"] }],
      });
      if (typeof selected === "string") onChange({ editorBackgroundImage: selected });
    } catch {
      // Dialog is unavailable outside Tauri.
    }
  };

  const sendTestNotification = async () => {
    setNotificationTestError("");
    try {
      await agentsApi.testNotification();
    } catch (error) {
      setNotificationTestError(
        errorMessage(error),
      );
    }
  };

  const sendTestPush = async () => {
    setPushError("");
    try {
      await agentsApi.testPush();
    } catch (error) {
      setPushError(errorMessage(error));
    }
  };

  const confirmDeleteTheme = async (theme: ThemeDefinition) => {
    const choice = await showArcDialog({
      title: `Remove theme ${theme.name}?`,
      message: "This removes the custom theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", danger: true },
      ],
    });
    if (choice === "remove") onDeleteTheme(theme.id);
  };
  const confirmDeleteAppTheme = async (theme: AppThemeDefinition) => {
    const choice = await showArcDialog({
      title: `Remove app theme ${theme.name}?`,
      message: "This removes the custom app theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", danger: true },
      ],
    });
    if (choice === "remove") onDeleteAppTheme(theme.id);
  };
  const activeCategoryLabel = settingsCategories.find((category) => category.id === activeCategory)?.label ?? activeCategory;
  return <Dialog open title="Settings" size="lg" className="settings-dialog" closeOnBackdrop onClose={onClose} initialFocusRef={searchInputRef}>
    <section className="settings-panel" aria-label="Settings">
      <IconButton
        className="settings-nav-toggle"
        label="Toggle settings menu"
        aria-expanded={navOpen}
        aria-controls="settings-nav"
        onClick={() => setNavOpen((current) => !current)}
      >
        <Menu size={16} />
      </IconButton>
      <div className="settings-layout">
        {navOpen && <div className="settings-nav-scrim" aria-hidden="true" onClick={() => setNavOpen(false)} />}
        <nav id="settings-nav" className={`settings-nav${navOpen ? " open" : ""}`} aria-label="Settings categories">
          <div className="settings-search-wrap" ref={searchWrapRef} onKeyDown={(event) => {
            if (event.key !== "Escape" || !searchQuery) return;
            event.preventDefault();
            event.stopPropagation();
            setSearchQuery("");
            setSearchOpen(false);
          }}>
            <Input
              ref={searchInputRef}
              className="settings-search-input"
              type="text"
              role="combobox"
              aria-label="Search settings"
              aria-expanded={resultsOpen}
              aria-controls={searchListId}
              aria-autocomplete="list"
              aria-activedescendant={resultsOpen && searchResults.length ? `${searchListId}-option-${activeResultIndex}` : undefined}
              placeholder="Search settings"
              leading={<Search size={14} />}
              value={searchQuery}
              onFocus={() => setSearchOpen(Boolean(searchQuery.trim()))}
              onChange={(event) => {
                const value = event.target.value;
                setSearchQuery(value);
                setSearchOpen(Boolean(value.trim()));
                setActiveResult(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  if (!searchQuery) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setSearchQuery("");
                  setSearchOpen(false);
                  return;
                }
                if (!resultsOpen || !searchResults.length) return;
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveResult((activeResultIndex + 1) % searchResults.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveResult((activeResultIndex - 1 + searchResults.length) % searchResults.length);
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  selectSearchResult(searchResults[activeResultIndex]);
                }
              }}
            />
            {resultsOpen && <div ref={searchResultsRef} popover="manual" className="settings-search-results" id={searchListId} role={searchResults.length ? "listbox" : undefined} aria-label="Settings search results">
              {searchResults.map((entry, index) => {
                const category = settingsCategories.find((item) => item.id === entry.category);
                return <Button
                  key={entry.id}
                  id={`${searchListId}-option-${index}`}
                  variant="ghost"
                  role="option"
                  aria-selected={index === activeResultIndex}
                  className={`settings-search-result${index === activeResultIndex ? " is-active" : ""}`}
                  onMouseEnter={() => setActiveResult(index)}
                  onClick={() => selectSearchResult(entry)}
                >
                  <span className="settings-search-result-label">{entry.label}</span>
                  <span className="settings-search-result-path">{category?.label ?? entry.category} / {entry.section}</span>
                </Button>;
              })}
              {!searchResults.length && <div className="settings-search-empty">
                <p>No settings match &quot;{searchQuery}&quot;.</p>
                <div className="settings-search-suggestions">
                  {(["appearance", "editor", "terminal"] as const).map((id) => {
                    const category = settingsCategories.find((item) => item.id === id);
                    return category ? <Button key={id} variant="ghost" onClick={() => selectCategory(id)}>{category.label}</Button> : null;
                  })}
                </div>
              </div>}
            </div>}
          </div>
          <div className="settings-nav-list">
            {SETTINGS_NAV_GROUPS.map((group) => <div className="settings-nav-group" key={group.label}>
              <p className="settings-nav-caption">{group.label}</p>
              {group.categories.map((id) => {
                const category = settingsCategories.find((item) => item.id === id);
                if (!category) return null;
                const Icon = category.icon;
                return <button type="button" key={id} className="settings-nav-button" aria-current={activeCategory === id ? "page" : undefined} onClick={() => selectCategory(id)}><Icon size={14} />{category.label}</button>;
              })}
            </div>)}
          </div>
          <div className="settings-nav-footer">
            <Button variant="ghost" className="settings-reset" onClick={() => setResetConfirmOpen(true)}><RotateCcw size={15} /> Reset all settings</Button>
          </div>
        </nav>
        <section className="settings-main" aria-label="Settings content">
          <header className="settings-main-header">
            <div className="settings-breadcrumb">
              <span>Settings</span>
              <span aria-hidden="true">/</span>
              <strong>{activeCategoryLabel}</strong>
            </div>
            <IconButton label="Close settings" onClick={onClose}><X size={16} /></IconButton>
          </header>
          <div className="settings-scroll" ref={scrollRef}>
            <SettingsPage title="Appearance" hidden={activeCategory !== "appearance"}>
              <SettingsSection title="Theme">
                <SettingRow id="appTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={appThemeSearch} onChange={(event) => setAppThemeSearch(event.target.value)} placeholder="Search app themes" aria-label="Search app themes" />
                  <div className="theme-list" role="list" aria-label="App themes">
                    {filteredAppThemes.map((theme) => {
                      const active = settings.appTheme === theme.id;
                      return <div className={`theme-choice app-theme-choice ${active ? "active" : ""}`} key={theme.id} role="listitem">
                        <Button type="button" aria-pressed={active} onClick={() => onChange({ appTheme: theme.id })}>
                          <span className="theme-choice-name">{theme.name}<small>{customAppThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                          {theme.description && <span className="app-theme-choice-description">{theme.description}</span>}
                          {theme.tags.length > 0 && <span className="app-theme-choice-tags">{theme.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>}
                        </Button>
                        {customAppThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteAppTheme(theme)}><Trash2 size={15} /></IconButton>}
                      </div>;
                    })}
                    {!filteredAppThemes.length && <div className="theme-list-empty">No matching app themes.</div>}
                  </div>
                  <div className="settings-inline">
                    <Button size="sm" onClick={onOpenAppThemeBuilder}><Plus size={14} /> New app theme</Button>
                    <Button size="sm" variant="ghost" onClick={onOpenAppThemesFolder}><FolderOpen size={14} /> Open folder</Button>
                    <Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button>
                  </div>
                </SettingRow>
                <SettingRow id="selectedTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={themeSearch} onChange={(event) => setThemeSearch(event.target.value)} placeholder="Search color themes" aria-label="Search color themes" />
                  <div className="theme-list" role="list" aria-label="Editor color themes">
                    {filteredThemes.map((theme) => <div className={`theme-choice ${settings.selectedTheme === theme.id ? "active" : ""}`} key={theme.id} role="listitem">
                      <button type="button" aria-pressed={settings.selectedTheme === theme.id} onClick={() => onChange({ selectedTheme: theme.id })}>
                        <span className="theme-choice-name">{theme.name}<small>{customThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                        <span className="theme-swatches" aria-hidden="true">{[theme.colors.background, theme.colors.keyword, theme.colors.string, theme.colors.function].map((color, index) => <i key={index} style={{ background: color }} />)}</span>
                      </button>
                      {customThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteTheme(theme)}><Trash2 size={15} /></IconButton>}
                    </div>)}
                    {!filteredThemes.length && <div className="theme-list-empty">No matching themes.</div>}
                  </div>
                  <div className="settings-inline">
                    <Button size="sm" onClick={onOpenThemeMaker}>Open Theme Maker</Button>
                    <Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button>
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Interface">
                <FontFamilySetting id="interfaceFontFamily" value={settings.interfaceFontFamily} options={availableFonts.interface} fallback="sans-serif" themeDefault={appThemeDefinition(settings.appTheme).interfaceFont} onChange={(interfaceFontFamily) => onChange({ interfaceFontFamily })} />
                <SettingSlider id="zoomLevel" value={settings.zoomLevel} min={SETTINGS_LIMITS.zoomLevel.min} max={SETTINGS_LIMITS.zoomLevel.max} step={SETTINGS_LIMITS.zoomLevel.step} display={`${Math.round(settings.zoomLevel * 100)}%`} onChange={(zoomLevel) => onChange({ zoomLevel })} />
                {toggle("titleBarEnabled")}
                <SettingSlider id="resizeSmoothness" value={settings.resizeSmoothness} min={SETTINGS_LIMITS.resizeSmoothness.min} max={SETTINGS_LIMITS.resizeSmoothness.max} step={SETTINGS_LIMITS.resizeSmoothness.step} display={`${settings.resizeSmoothness}%`} onChange={(resizeSmoothness) => onChange({ resizeSmoothness })} />
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Effects" hidden={activeCategory !== "effects"}>
              <SettingsSection title="Background">
                <SettingRow id="editorBackgroundImage" wide>
                  <div className="settings-inline">
                    <Button size="sm" onClick={() => void chooseEditorBackground()}>Choose image</Button>
                    {settings.editorBackgroundImage && <Button size="sm" variant="ghost" onClick={() => onChange({ editorBackgroundImage: "" })}>Remove</Button>}
                  </div>
                  {settings.editorBackgroundImage && <span className="settings-value">{editorBackgroundName}</span>}
                </SettingRow>
                {settings.editorBackgroundImage && <>
                  <SettingSlider id="editorBackgroundTransparency" value={settings.editorBackgroundTransparency} min={SETTINGS_LIMITS.transparency.min} max={SETTINGS_LIMITS.transparency.max} step={SETTINGS_LIMITS.transparency.step} display={`${settings.editorBackgroundTransparency}%`} onChange={(editorBackgroundTransparency) => onChange({ editorBackgroundTransparency })} />
                  <SettingSlider id="editorBackgroundBlur" value={settings.editorBackgroundBlur} min={SETTINGS_LIMITS.editorBackgroundBlur.min} max={SETTINGS_LIMITS.editorBackgroundBlur.max} step={SETTINGS_LIMITS.editorBackgroundBlur.step} display={`${settings.editorBackgroundBlur}px`} onChange={(editorBackgroundBlur) => onChange({ editorBackgroundBlur })} />
                </>}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Editor" hidden={activeCategory !== "editor"}>
              <SettingsSection title="Typography">
                <FontFamilySetting id="fontFamily" value={settings.fontFamily} options={availableFonts.editor} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).editorFont} onChange={(fontFamily) => onChange({ fontFamily })} />
                <SettingSlider id="fontSize" value={settings.fontSize} min={SETTINGS_LIMITS.fontSize.min} max={SETTINGS_LIMITS.fontSize.max} step={SETTINGS_LIMITS.fontSize.step} display={`${settings.fontSize}px`} onChange={(fontSize) => onChange({ fontSize })} />
                <SettingSlider id="lineHeight" value={settings.lineHeight} min={SETTINGS_LIMITS.lineHeight.min} max={SETTINGS_LIMITS.lineHeight.max} step={SETTINGS_LIMITS.lineHeight.step} display={settings.lineHeight.toFixed(1)} onChange={(lineHeight) => onChange({ lineHeight })} />
              </SettingsSection>
              <SettingsSection title="Display">
                {toggle("lineNumbers")}
                {toggle("indentGuides")}
                {toggle("activeLine")}
                {toggle("wordWrap")}
              </SettingsSection>
              <SettingsSection title="Editing">
                {toggle("autocomplete")}
                {toggle("autoCloseBrackets")}
                {toggle("bracketMatching")}
                {toggle("autoIndent")}
                <SettingRow id="tabSize">
                  <Select value={String(settings.tabSize)} ariaLabel="Tab size" onChange={(next) => onChange({ tabSize: Number(next) })} options={TAB_SIZES.map((size) => ({ value: String(size), label: `${size} spaces` }))} />
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Formatting">
                {toggle("prettierOnSave")}
                <div className="settings-note">Format current file: <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd></div>
              </SettingsSection>
              <p className="settings-note"><kbd>Ctrl</kbd> <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> zooms the app, or changes editor font size when a code editor is focused.</p>
            </SettingsPage>
            <SettingsPage title="Terminal" hidden={activeCategory !== "terminal"}>
              <SettingsSection title="Appearance">
                <FontFamilySetting id="terminalFontFamily" value={settings.terminalFontFamily} options={availableFonts.terminal} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).terminalFont} onChange={(terminalFontFamily) => onChange({ terminalFontFamily })} />
                <SettingSlider id="terminalFontSize" value={settings.terminalFontSize} min={SETTINGS_LIMITS.terminalFontSize.min} max={SETTINGS_LIMITS.terminalFontSize.max} step={SETTINGS_LIMITS.terminalFontSize.step} display={`${settings.terminalFontSize}px`} onChange={(terminalFontSize) => onChange({ terminalFontSize })} />
                <SettingRow id="terminalCursorStyle">
                  <Select value={settings.terminalCursorStyle} ariaLabel="Cursor shape" onChange={(next) => onChange({ terminalCursorStyle: next as AppSettings["terminalCursorStyle"] })} options={[{ value: "block", label: "Block" }, { value: "underline", label: "Underline" }, { value: "bar", label: "Bar" }]} />
                </SettingRow>
                <SettingRow id="terminalSelectionColor">
                  <div className="settings-inline">
                    <ThemeColorPicker label="Selection color" value={terminalSelectionColor} onChange={(value) => onChange({ terminalSelectionColor: value })} align="start" />
                    {settings.terminalSelectionColor && <Button size="sm" variant="ghost" onClick={() => onChange({ terminalSelectionColor: "" })}>Use theme selection color</Button>}
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("terminalShowTitle")}
                <SettingSlider id="terminalScrollback" value={settings.terminalScrollback} min={SETTINGS_LIMITS.terminalScrollback.min} max={SETTINGS_LIMITS.terminalScrollback.max} step={SETTINGS_LIMITS.terminalScrollback.step} display={String(settings.terminalScrollback)} onChange={(terminalScrollback) => onChange({ terminalScrollback })} />
                <SettingSlider id="terminalPadding" value={settings.terminalPadding} min={SETTINGS_LIMITS.terminalPadding.min} max={SETTINGS_LIMITS.terminalPadding.max} step={SETTINGS_LIMITS.terminalPadding.step} display={`${settings.terminalPadding}px`} onChange={(terminalPadding) => onChange({ terminalPadding })} />
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Agents" hidden={activeCategory !== "ai"}>
              <SettingsSection
                title="Providers"
                description={agentProviders.length > 0 ? `${enabledAgentProviders.length} of ${agentProviders.length} enabled. Select a provider to see its usage and models.` : undefined}
              >
                {agentProviders.length === 0 ? (
                  <p className="settings-note">Open Agents once to load providers.</p>
                ) : (
                  <div className="settings-agent-layout">
                    <div className="settings-agent-providers" role="tablist" aria-label="Agent providers" aria-orientation="vertical" data-setting-id="agentEnabledProviderIds">
                      {agentProviders.map((provider, index) => {
                        const enabled = settings.agentEnabledProviderIds.includes(provider.id);
                        const active = provider.id === selectedAgentProviderId;
                        const models = agentModels[provider.id];
                        const shown = models?.filter((model) => !hiddenModelSet.has(`${model.providerID}/${model.modelID}`)).length;
                        const meta = provider.kind === "terminal"
                          ? "Terminal provider"
                          : models
                            ? `${shown} of ${models.length} models shown`
                            : enabled ? "Models load on first use" : "Not enabled";
                        return <div key={provider.id} role="presentation" className={`settings-agent-provider-row${active ? " active" : ""}${enabled ? "" : " off"}`}>
                          <Button
                            id={`settings-agent-tab-${provider.id}`}
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            data-agent-tab={provider.id}
                            variant="ghost"
                            size="sm"
                            className="settings-agent-provider"
                            onClick={() => selectAgentProvider(provider.id)}
                            onKeyDown={(event) => handleAgentTabKeyDown(event, index)}
                          >
                            <ProviderIcon driver={provider.driver} size={15} />
                            <span className="settings-agent-provider-text">
                              <strong>{provider.label}</strong>
                              <small>{meta}</small>
                            </span>
                          </Button>
                          <span className="settings-row--toggle settings-agent-provider-toggle">
                            <SettingsToggleInput
                              checked={enabled}
                              ariaLabel={`Enable ${provider.label}`}
                              onChange={(next) => {
                                setProviderEnabled(provider.id, next);
                                if (next) selectAgentProvider(provider.id);
                              }}
                            />
                          </span>
                        </div>;
                      })}
                    </div>
                    {selectedAgentProvider && (
                      <div className="settings-agent-detail-wrap">
                        <div className="settings-agent-detail" role="tabpanel" aria-labelledby={`settings-agent-tab-${selectedAgentProvider.id}`} tabIndex={0}>
                          <div className="settings-agent-detail-head">
                            <ProviderIcon driver={selectedAgentProvider.driver} size={16} />
                            <h4>{selectedAgentProvider.label}</h4>
                            {selectedAgentProvider.kind === "terminal" && <Badge>Terminal</Badge>}
                            {!settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) && (
                              <Button size="sm" onClick={() => setProviderEnabled(selectedAgentProvider.id, true)}>Enable provider</Button>
                            )}
                          </div>
                          {settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) ? (
                            <div data-setting-id="providerUsage">
                              <ProviderUsage enabledProviderIds={settings.agentEnabledProviderIds} providerId={selectedAgentProvider.id} />
                            </div>
                          ) : (
                            <p className="settings-note settings-agent-detail-note">
                              {selectedAgentProvider.label} is off. Enable it to see usage{selectedAgentProvider.kind === "terminal" ? "" : " and forecasts"}.
                            </p>
                          )}
                          <div className="settings-agent-models" data-setting-id="agentHiddenModelIds">
                            {selectedAgentProvider.kind === "terminal" ? (
                              <div className="settings-agent-model-state">
                                <p className="settings-note">{selectedAgentProvider.label} picks its model in its own terminal. {TERMINAL_PROVIDER_NOTE}</p>
                              </div>
                            ) : selectedAgentModelsLoading ? (
                              <div className="settings-agent-model-state">
                                <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
                                <span>Loading models…</span>
                              </div>
                            ) : selectedAgentModels.length === 0 ? (
                              <div className="settings-agent-empty">
                                <EmptyState
                                  compact
                                  title="No models loaded"
                                  description="Open a chat with this provider to load its models."
                                  action={<Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>}
                                />
                              </div>
                            ) : (
                              <>
                                <div className="settings-agent-models-actions">
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(true)}>Show all</Button>
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(false)}>Hide all</Button>
                                  <div className="settings-agent-models-search">
                                    <Input
                                      type="search"
                                      leading={<Search size={14} />}
                                      value={agentModelQuery}
                                      onChange={(event) => setAgentModelQuery(event.target.value)}
                                      placeholder="Search models"
                                      aria-label={`Search ${selectedAgentProvider.label} models`}
                                    />
                                  </div>
                                </div>
                                <div className="settings-agent-models-list">
                                  {selectedAgentModels.map((model) => {
                                    const key = `${model.providerID}/${model.modelID}`;
                                    return <label
                                      key={key}
                                      hidden={!modelMatches(model)}
                                      className="settings-row--toggle settings-agent-model"
                                      data-setting-id={`agentModel:${key}`}
                                    >
                                      <span className="settings-agent-model-name">{model.name}</span>
                                      {model.contextWindow ? (
                                        <span className="settings-agent-model-meta">{Math.round(model.contextWindow / 1000)}k context</span>
                                      ) : null}
                                      <SettingsToggleInput
                                        checked={!hiddenModelSet.has(key)}
                                        ariaLabel={`Show ${model.name} in model picker`}
                                        onChange={(next) => setModelVisible(key, next)}
                                      />
                                    </label>;
                                  })}
                                  {matchingModelCount === 0 && (
                                    <p className="settings-note settings-agent-models-empty">No models match &ldquo;{agentModelQuery.trim()}&rdquo;.</p>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Speech" hidden={activeCategory !== "speech"}>
              <SpeechToTextSettings settings={settings} onChange={onChange} />
            </SettingsPage>
            <SettingsPage title="Remote" hidden={activeCategory !== "remote"}>
              <RemoteSettings active={activeCategory === "remote"} />
            </SettingsPage>
            <SettingsPage title="General" hidden={activeCategory !== "general"}>
              <SettingsSection title="Editor">
                {toggle("activatePaneOnHover")}
              </SettingsSection>
              <SettingsSection title="Explorer">
                {toggle("showHiddenFiles")}
              </SettingsSection>
              <SettingsSection title="Background">
                {toggle("closeToTray")}
              </SettingsSection>
              <SettingsSection title="Debugging">
                {toggle("debugAutoOpenConsole")}
                <SettingRow id="resetDebugToolbar">
                  <Button size="sm" onClick={() => onChange({ debugToolbarX: DEFAULT_SETTINGS.debugToolbarX, debugToolbarY: DEFAULT_SETTINGS.debugToolbarY })}>Reset position</Button>
                </SettingRow>
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Notifications" hidden={activeCategory !== "notifications"}>
              <SettingsSection title="Agent notifications">
                {toggle("agentNotifications")}
                <SettingRow id="agentNotificationTest" label="Send test notification" description="Checks that Arc can reach the system notification service.">
                  <Button size="sm" onClick={() => void sendTestNotification()}>Send test</Button>
                </SettingRow>
                {notificationTestError && <p className="settings-note settings-note-error">{notificationTestError}</p>}
              </SettingsSection>
              <SettingsSection title="Browser push">
                <SettingRow
                  id="browserPushTest"
                  label="Send push test"
                  description={pushStatus ? `${pushStatus.webSubscriptions} browser subscription(s) registered.` : "Push status is unavailable."}
                >
                  <Button size="sm" onClick={() => void sendTestPush()}>Send test</Button>
                </SettingRow>
                {pushError && <p className="settings-note settings-note-error">{pushError}</p>}
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("notificationsEnabled")}
                {settings.notificationsEnabled && <>
                  {toggle("notificationAutoDismiss")}
                  {settings.notificationAutoDismiss && <SettingSlider id="notificationDuration" value={settings.notificationDuration} min={SETTINGS_LIMITS.notificationDuration.min} max={SETTINGS_LIMITS.notificationDuration.max} step={SETTINGS_LIMITS.notificationDuration.step} display={`${settings.notificationDuration}s`} onChange={(notificationDuration) => onChange({ notificationDuration })} />}
                </>}
              </SettingsSection>
              <p className="settings-note">Hover over a notification to pause its timer.</p>
            </SettingsPage>
            <SettingsPage title="Updates" hidden={activeCategory !== "updates"}>
              <SettingsSection title="Version and channel">
                <SettingRow id="updateChannel">
                  <Select value={settings.updateChannel} ariaLabel="Channel" onChange={(next) => onChange({ updateChannel: next as AppSettings["updateChannel"] })} options={[{ value: "stable", label: "Stable" }, { value: "beta", label: "Beta" }]} />
                </SettingRow>
                <SettingRow id="remoteVersion" label="Version" description={`Current version: ${appVersion || "unknown"}`}>
                  <div className="settings-inline">
                    <IconButton label="Check for updates" disabled={updateChecking || updateInstalling} onClick={onCheckForUpdates}>{updateChecking ? <LoaderCircle size={15} className="ui-motion-spin" /> : <RefreshCw size={15} />}</IconButton>
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Automatic updates">
                {toggle("autoCheckUpdates")}
                {toggle("autoInstallUpdates")}
                {updateAvailable && <SettingRow id="updateAvailable" label={`Arc ${updateAvailable.version} is available`} description={`You have ${updateAvailable.currentVersion}.`} wide>
                  {updateAvailable.notes && <p className="settings-note settings-update-notes">{updateAvailable.notes}</p>}
                  <div className="settings-inline"><Button size="sm" disabled={updateInstalling || updateChecking} onClick={onInstallUpdate}>Install update</Button></div>
                </SettingRow>}
              </SettingsSection>
              <p className="settings-note">Automatic checks run only in packaged builds.</p>
              {updateError && <p className="settings-note settings-note-error">{updateError}</p>}
              {updateInstalling && <p className="settings-note">{updatePercent === null ? "Downloading update…" : `Downloading update… ${updatePercent}%`}</p>}
            </SettingsPage>
          </div>
        </section>
      </div>
    </section>
    <Dialog
      open={resetConfirmOpen}
      title="Reset all settings?"
      description="Every app setting returns to its default. This cannot be undone."
      size="sm"
      closeOnBackdrop
      onClose={() => setResetConfirmOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setResetConfirmOpen(false)}>Cancel</Button>
        <Button variant="danger" onClick={() => {
          onChange({ ...DEFAULT_SETTINGS });
          setResetConfirmOpen(false);
        }}>Reset everything</Button>
      </>}
    />
  </Dialog>;
}
