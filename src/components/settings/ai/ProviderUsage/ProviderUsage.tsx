import type { KeyboardEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../../../lib/errors";
import {
  formatAveragePerDay,
  formatPercent,
  formatResetIn,
  formatUsageDateTime,
  primaryWindow,
  usageApi,
} from "../../../../lib/usage";
import type {
  ProviderUsage as ProviderUsageData,
  UsageOverview,
  UsageWindow,
} from "../../../../lib/usage";
import { Button, EmptyState } from "../../../../ui";
import ProviderIcon from "../../../common/ProviderIcon";
import "./ProviderUsage.css";

const AUTO_REFRESH_MS = 60_000;

export default function ProviderUsage({ enabledProviderIds, providerId }: { enabledProviderIds: string[]; providerId?: string }) {
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const overviewRef = useRef<UsageOverview | null>(null);
  const requestRef = useRef(0);
  const enabledKey = enabledProviderIds.join("\u0000");
  const enabledIds = useMemo(
    () => (enabledKey ? enabledKey.split("\u0000") : []),
    [enabledKey],
  );

  const load = useCallback(async (refresh: boolean, silent = false) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    const first = !overviewRef.current;
    if (refresh) setRefreshing(true);
    else if (!silent && first) setLoading(true);
    setError("");
    try {
      const next = await usageApi.overview(refresh, enabledIds);
      if (request !== requestRef.current) return;
      overviewRef.current = next;
      setOverview(next);
    } catch (loadError) {
      if (request !== requestRef.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (request === requestRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [enabledIds]);

  useEffect(() => {
    if (!enabledKey) {
      requestRef.current += 1;
      overviewRef.current = null;
      return;
    }
    const first = window.setTimeout(() => void load(false), 0);
    const timer = window.setInterval(() => void load(false, true), AUTO_REFRESH_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [enabledKey, load]);

  const enabledSet = useMemo(() => new Set(enabledKey.split("\u0000")), [enabledKey]);
  const providers = useMemo(
    () => (overview?.providers ?? []).filter(
      (provider) =>
        enabledSet.has(provider.providerId) &&
        (!providerId || provider.providerId === providerId),
    ),
    [enabledSet, overview, providerId],
  );

  const selected = providers.find((provider) => provider.providerId === selectedId) ?? providers[0];
  const showSkeleton = Boolean(enabledKey) && loading && !overview;
  const busy = Boolean(enabledKey) && (loading || refreshing);

  const onTabKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!providers.length) return;
    const current = providers.findIndex((provider) => provider.providerId === selected?.providerId);
    let next: number;
    if (event.key === "ArrowDown") next = (current + 1) % providers.length;
    else if (event.key === "ArrowUp") next = (current - 1 + providers.length) % providers.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = providers.length - 1;
    else return;
    event.preventDefault();
    const target = providers[next];
    setSelectedId(target.providerId);
    document.getElementById(`usage-tab-${target.providerId}`)?.focus();
  };

  return <div className={providerId ? "usage-panel usage-panel--single" : "usage-panel"} aria-busy={busy}>
    {error && <div className={providers.length ? "usage-state usage-state--compact" : "usage-state"}>
      <EmptyState
        compact
        error
        title="Could not refresh usage"
        description={error}
        action={<Button size="sm" onClick={() => void load(true)}>Retry</Button>}
      />
    </div>}
    {showSkeleton && <UsageSkeleton />}
    {!showSkeleton && !providers.length && !error && <div className="usage-state">
      <EmptyState
        compact
        title={enabledKey ? "No usage data yet" : "No providers enabled"}
        description={enabledKey ? "Usage will appear after the first check." : "Enable a provider above to see its usage."}
      />
    </div>}
    {providers.length > 0 && <div className={`usage-layout${providerId ? " usage-layout--single" : ""}`}>
      {!providerId && <div className="usage-tabs" role="tablist" aria-label="Provider usage">
        {providers.map((provider) => {
          const active = provider.providerId === selected?.providerId;
          return <Button
            key={provider.providerId}
            id={`usage-tab-${provider.providerId}`}
            role="tab"
            aria-selected={active}
            aria-controls={active ? `usage-panel-${provider.providerId}` : undefined}
            tabIndex={active ? 0 : -1}
            variant={active ? "secondary" : "ghost"}
            size="sm"
            className="usage-tab"
            onClick={() => setSelectedId(provider.providerId)}
            onKeyDown={onTabKeyDown}
          >
            <ProviderIcon driver={provider.driver} size={14} />
            <span>{provider.label}</span>
          </Button>;
        })}
      </div>}
      {!providerId && <span className="usage-divider" aria-hidden="true" />}
      {selected && <div
        key={selected.providerId}
        id={`usage-panel-${selected.providerId}`}
        role="tabpanel"
        aria-labelledby={providerId ? undefined : `usage-tab-${selected.providerId}`}
        tabIndex={0}
        className="usage-panel-body"
      >
        <ProviderDetail usage={selected} onRetry={() => void load(true)} />
      </div>}
    </div>}
  </div>;
}

function UsageSkeleton() {
  return <div className="usage-skeleton" aria-hidden="true">
    <span className="ui-skeleton usage-skeleton-tabs" />
    <span className="ui-skeleton usage-skeleton-line" />
    <span className="ui-skeleton usage-skeleton-block" />
  </div>;
}

function ProviderDetail({ usage, onRetry }: { usage: ProviderUsageData; onRetry: () => void }) {
  const window = primaryWindow(usage);
  const showData = usage.status === "ok" && window;
  return <div className="usage-detail">
    {showData && window
      ? <>
        <dl className="usage-stats">
          <div>
            <dt>Resets in</dt>
            <dd>{formatResetIn(window.resetAt)}</dd>
          </div>
          <div>
            <dt>Average</dt>
            <dd>{usage.averagePerDay === undefined ? "—" : `${formatAveragePerDay(usage.averagePerDay)} a day`}</dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>{formatUsageDateTime(usage.updatedAt)}</dd>
          </div>
        </dl>
        <UsageBars windows={usage.windows} />
      </>
      : <div className="usage-state"><UsageEmpty usage={usage} onRetry={onRetry} /></div>}
  </div>;
}

function UsageBars({ windows }: { windows: UsageWindow[] }) {
  return <section className="usage-section" aria-label="Usage windows">
    <h4 className="usage-section-title">Usage</h4>
    <div className="usage-bar-list">
      {windows.map((window) => {
        const tone = window.usedPercent >= 100 ? "danger" : window.usedPercent >= 80 ? "warning" : "accent";
        const width = Math.min(Math.max(window.usedPercent, 0), 100);
        return <div className="usage-bar" key={window.id}>
          <div className="usage-bar-head">
            <span className="usage-bar-label">{window.label}</span>
            <span className="usage-bar-value">{formatPercent(window.usedPercent)} used</span>
          </div>
          <div
            className="usage-bar-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(width)}
            aria-valuetext={`${formatPercent(window.usedPercent)} used`}
            aria-label={`${window.label} usage`}
          >
            <span className={`usage-bar-fill usage-bar-fill--${tone}`} style={{ transform: `scaleX(${width / 100})` }} />
          </div>
          <div className="usage-bar-foot">
            <span>{formatPercent(window.remainingPercent)} remaining</span>
            <span>Resets in {formatResetIn(window.resetAt)}</span>
          </div>
        </div>;
      })}
    </div>
  </section>;
}

function UsageEmpty({ usage, onRetry }: { usage: ProviderUsageData; onRetry: () => void }) {
  if (usage.status === "ok") {
    return <EmptyState
      compact
      title="No usage window"
      description="The provider did not report a usage window."
    />;
  }
  if (usage.status === "not_reported") {
    return <EmptyState
      compact
      title="Usage not reported"
      description={usage.message === "Usage not reported." ? "This provider does not expose a usage surface." : usage.message}
    />;
  }
  if (usage.status === "signed_out") {
    return <EmptyState compact title="Signed out" description={usage.message ?? "Sign in with the provider CLI."} />;
  }
  if (usage.status === "unavailable") {
    return <EmptyState compact title="Usage unavailable" description={usage.message ?? "Try again later."} />;
  }
  return <EmptyState
    compact
    error
    title="Could not read usage"
    description={usage.message ?? "The provider did not return usage."}
    action={<Button size="sm" onClick={onRetry}>Retry</Button>}
  />;
}


