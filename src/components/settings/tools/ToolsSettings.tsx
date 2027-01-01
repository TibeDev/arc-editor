import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { agentsApi } from "../../../lib/agents/api";
import type { ToolStatus } from "../../../lib/agents/types";
import type { AppSettings } from "../../../lib/settings";
import { errorMessage } from "../../../lib/errors";
import { Badge, Button, EmptyState, Select } from "../../../ui";
import {
  SETTINGS_NOTE_CLASSES,
  SETTINGS_NOTE_ERROR_CLASSES,
  SettingRow,
  SettingToggleRow,
  SettingsSection,
  SettingsToggleInput,
} from "../common/shared";

const STATUS_LABEL: Record<ToolStatus["status"], string> = {
  system: "System",
  "arc-managed": "Arc-managed",
  "not-installed": "Not installed",
  "update-available": "Update available",
  unsupported: "Not available for this platform",
  error: "Error",
};

export default function ToolsSettings({
  settings,
  onChange,
  manage = true,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  manage?: boolean;
}) {
  const [statuses, setStatuses] = useState<ToolStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void agentsApi
      .toolsStatus()
      .then((list) => {
        if (!cancelled) {
          setStatuses(list);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const replaceStatus = (next: ToolStatus) => {
    setStatuses((current) =>
      current.some((entry) => entry.id === next.id)
        ? current.map((entry) => (entry.id === next.id ? next : entry))
        : [...current, next],
    );
  };

  const runAction = async (toolId: string, action: () => Promise<ToolStatus>) => {
    setBusy(toolId);
    try {
      replaceStatus(await action());
      setError("");
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(null);
    }
  };

  const toggleTool = async (toolId: string, enabled: boolean) => {
    const next = enabled
      ? [...settings.agentTools.filter((id) => id !== toolId), toolId]
      : settings.agentTools.filter((id) => id !== toolId);
    onChange({ agentTools: next });
    setBusy(toolId);
    try {
      const list = await agentsApi.setToolEnabled(toolId, enabled);
      setStatuses(list);
      setError("");
    } catch (toggleError) {
      setError(errorMessage(toggleError));
    } finally {
      setBusy(null);
    }
  };

  const enabledTools = new Set(settings.agentTools);
  const compressorOptions = [
    { value: "", label: "None" },
    ...["rtk", "downshift", "sift"].map((id) => {
      const status = statuses.find((entry) => entry.id === id);
      const available = status
        ? status.status !== "not-installed" && status.status !== "unsupported"
        : false;
      return {
        value: id,
        label: `${status?.name ?? id}${available ? "" : " (install and enable first)"}`,
      };
    }),
  ];
  const selectedCompressorStatus = statuses.find(
    (entry) => entry.id === settings.agentOutputCompressor,
  );
  const compressorInactive =
    settings.agentOutputCompressor !== "" &&
    (!selectedCompressorStatus ||
      selectedCompressorStatus.status === "not-installed" ||
      selectedCompressorStatus.status === "unsupported" ||
      !enabledTools.has(settings.agentOutputCompressor));

  return (
    <>
      <SettingsSection
        title="Managed tools"
        description="Install curated token-saving tools under Arc app data. System installations are detected; remote and mobile show status and can toggle agent use."
      >
        {loading ? (
          <div className="settings-tools-loading flex items-center gap-sm p-xl text-app-muted text-md" role="status">
            <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
            <span>Checking tools…</span>
          </div>
        ) : error && statuses.length === 0 ? (
          <div className="p-xl" role="alert">
            <p className={SETTINGS_NOTE_ERROR_CLASSES}>{error}</p>
          </div>
        ) : statuses.length === 0 ? (
          <div className="p-xl">
            <EmptyState compact title="No managed tools" description="Tool status is unavailable." />
          </div>
        ) : (
          statuses.map((tool) => {
            const working = busy === tool.id;
            return (
              <SettingRow
                key={tool.id}
                id={`tool:${tool.id}`}
                wide
                label={
                  <span className="flex items-center gap-sm">
                    <span>{tool.name}</span>
                    <Badge>{STATUS_LABEL[tool.status] ?? tool.status}</Badge>
                  </span>
                }
                description={
                  <>
                    <span>{tool.summary} {tool.version}</span>
                    <span className="flex flex-wrap items-center gap-sm mt-xs">
                      <a className="text-app-accent-strong text-md hover:underline" href={tool.homepage} target="_blank" rel="noreferrer">Source</a>
                      <a className="text-app-accent-strong text-md hover:underline" href={tool.licenseUrl} target="_blank" rel="noreferrer">{tool.license}</a>
                      {tool.installedVersion && <span>Installed {tool.installedVersion}</span>}
                      {tool.systemBinaryPath && <span>System copy found</span>}
                      {tool.status === "unsupported" && <span>Not available for this platform.</span>}
                      {tool.error && <span className="text-app-error">{tool.error}</span>}
                    </span>
                  </>
                }
              >
                <div className="settings-tool-row-actions flex flex-wrap items-center gap-sm">
                  <div className="settings-row--toggle flex items-center gap-xs text-app-muted text-md">
                    <SettingsToggleInput
                      checked={enabledTools.has(tool.id)}
                      disabled={working}
                      ariaLabel={`Enable ${tool.name} for agents`}
                      onChange={(checked) => void toggleTool(tool.id, checked)}
                    />
                    <span>Use</span>
                  </div>
                  {manage && tool.supported && tool.status !== "arc-managed" && tool.status !== "update-available" && (
                    <Button size="sm" disabled={working} onClick={() => void runAction(tool.id, () => agentsApi.installTool(tool.id))}>
                      Install
                    </Button>
                  )}
                  {manage && tool.supported && (tool.status === "arc-managed" || tool.status === "update-available") && tool.managedVersion !== tool.version && (
                    <Button size="sm" disabled={working} onClick={() => void runAction(tool.id, () => agentsApi.updateTool(tool.id))}>
                      Update
                    </Button>
                  )}
                  {manage && tool.supported && tool.managedVersion && (
                    <Button size="sm" variant="ghost" disabled={working || !tool.managedPrevious} onClick={() => void runAction(tool.id, () => agentsApi.rollbackTool(tool.id))}>
                      Roll back
                    </Button>
                  )}
                  {manage && tool.managedCurrent && (
                    <Button size="sm" variant="ghost" disabled={working} onClick={() => void runAction(tool.id, () => agentsApi.uninstallTool(tool.id))}>
                      Uninstall
                    </Button>
                  )}
                </div>
              </SettingRow>
            );
          })
        )}
        {error && statuses.length > 0 && <p className={[SETTINGS_NOTE_ERROR_CLASSES, "px-xl pb-lg"].join(" ")} role="alert">{error}</p>}
        {!manage && <p className={[SETTINGS_NOTE_CLASSES, "px-xl pb-lg"].join(" ")}>Install, update, rollback, and removal are available on desktop Arc.</p>}
      </SettingsSection>
      <SettingsSection
        title="Output compression"
        description="Choose at most one installed compressor. Where a provider has no supported hook, rule guidance still applies and no wrapper is installed."
      >
        <SettingRow id="agentOutputCompressor">
          <Select
            ariaLabel="Output compressor"
            value={settings.agentOutputCompressor}
            options={compressorOptions}
            onChange={(value) =>
              onChange({
                agentOutputCompressor: value as AppSettings["agentOutputCompressor"],
              })
            }
          />
        </SettingRow>
        {compressorInactive && (
          <p className={[SETTINGS_NOTE_CLASSES, "px-xl pb-lg"].join(" ")}>
            Select an installed, enabled compressor to use output compression rules.
          </p>
        )}
        <SettingToggleRow
          id="agentOutputWrapper"
          description="Unavailable: no current protocol provider exposes an Arc-scoped output wrapper hook. Rule guidance still works."
          checked={settings.agentOutputWrapper}
          disabled
          onChange={(checked) => onChange({ agentOutputWrapper: checked })}
        />
      </SettingsSection>
      <SettingsSection title="Updates">
        <SettingToggleRow
          id="agentToolAutoUpdate"
          checked={settings.agentToolAutoUpdate}
          onChange={(checked) => onChange({ agentToolAutoUpdate: checked })}
        />
      </SettingsSection>
    </>
  );
}
