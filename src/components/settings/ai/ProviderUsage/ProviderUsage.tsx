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

const AUTO_REFRESH_MS = 60_000;

const USAGE_PANEL_CLASSES = "usage-panel flex flex-col gap-lg h-auto min-h-0 p-xl overflow-visible max-560:h-auto";
const USAGE_PANEL_SINGLE_CLASSES = "usage-panel usage-panel--single flex flex-col gap-lg h-auto min-h-0 p-0 overflow-visible max-560:h-auto [&_.usage-detail]:gap-lg";
const USAGE_LAYOUT_CLASSES = "usage-layout grid flex-1 min-h-0 min-w-0 grid-cols-[minmax(calc(4*var(--space-3xl)_+_var(--space-lg)),calc(6*var(--space-3xl)_-_var(--space-lg)))_1px_minmax(calc(0*var(--space-xs)),1fr)] items-stretch gap-xl max-560:grid-cols-1";
const USAGE_LAYOUT_SINGLE_CLASSES = "usage-layout usage-layout--single grid flex-1 min-h-0 min-w-0 grid-cols-1 items-stretch gap-0";
const USAGE_STATE_CLASSES = "usage-state flex flex-1 min-h-0 items-center justify-center";
const USAGE_STATE_COMPACT_CLASSES = "usage-state usage-state--compact block flex-none min-h-0";
const USAGE_FILL_CLASSES = "usage-bar-fill block w-full h-full rounded-pill origin-left transition-transform duration-base ease-standard";
const USAGE_FILL_TONE_CLASSES = {
  accent: "bg-app-accent",
  warning: "usage-bar-fill--warning bg-app-warning",
  danger: "usage-bar-fill--danger bg-app-error",
} as const;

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

  return <div className={providerId ? USAGE_PANEL_SINGLE_CLASSES : USAGE_PANEL_CLASSES} aria-busy={busy}>
    {error && <div className={providers.length ? USAGE_STATE_COMPACT_CLASSES : USAGE_STATE_CLASSES}>
      <EmptyState
        compact
        error
        title="Could not refresh usage"
        description={error}
        action={<Button size="sm" onClick={() => void load(true)}>Retry</Button>}
      />
    </div>}
    {showSkeleton && <UsageSkeleton />}
    {!showSkeleton && !providers.length && !error && <div className={USAGE_STATE_CLASSES}>
      <EmptyState
        compact
        title={enabledKey ? "No usage data yet" : "No providers enabled"}
        description={enabledKey ? "Usage will appear after the first check." : "Enable a provider above to see its usage."}
      />
    </div>}
    {providers.length > 0 && <div className={providerId ? USAGE_LAYOUT_SINGLE_CLASSES : USAGE_LAYOUT_CLASSES}>
      {!providerId && <div className="usage-tabs flex flex-col items-stretch gap-xs h-full min-h-0 overflow-y-auto overscroll-contain scrollbar-none [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Provider usage">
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
            className="usage-tab justify-start w-full whitespace-nowrap aria-selected:shadow-none [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:gap-sm"
            onClick={() => setSelectedId(provider.providerId)}
            onKeyDown={onTabKeyDown}
          >
            <ProviderIcon driver={provider.driver} size={14} />
            <span>{provider.label}</span>
          </Button>;
        })}
      </div>}
      {!providerId && <span className="usage-divider self-stretch bg-app-border max-560:hidden" aria-hidden="true" />}
      {selected && <div
        key={selected.providerId}
        id={`usage-panel-${selected.providerId}`}
        role="tabpanel"
        aria-labelledby={providerId ? undefined : `usage-tab-${selected.providerId}`}
        tabIndex={0}
        className="usage-panel-body flex flex-col min-w-0 focus-visible:outline-2 focus-visible:outline-app-focus-ring focus-visible:outline-offset-[calc(var(--space-xs))] focus-visible:rounded-lg max-560:pt-sm max-560:border-t max-560:border-app-border"
      >
        <ProviderDetail usage={selected} onRetry={() => void load(true)} />
      </div>}
    </div>}
  </div>;
}

function UsageSkeleton() {
  return <div className="usage-skeleton flex flex-col gap-lg p-lg border border-app-border rounded-lg bg-app-raised" aria-hidden="true">
    <span className="ui-skeleton usage-skeleton-tabs w-1/2 h-control-sm" />
    <span className="ui-skeleton usage-skeleton-line w-3/5 h-lg" />
    <span className="ui-skeleton usage-skeleton-block h-3xl" />
  </div>;
}

function ProviderDetail({ usage, onRetry }: { usage: ProviderUsageData; onRetry: () => void }) {
  const window = primaryWindow(usage);
  const showData = usage.status === "ok" && window;
  return <div className="usage-detail flex flex-1 flex-col justify-center gap-xl min-h-0">
    {showData && window
      ? <>
        <dl className="usage-stats grid grid-cols-[repeat(3,minmax(calc(3*var(--space-3xl)),1fr))] gap-lg m-0 [&_dt]:text-app-muted [&_dt]:text-xs [&_dd]:m-0 [&_dd]:text-app-text [&_dd]:text-md [&_dd]:tabular-nums">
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
      : <div className={USAGE_STATE_CLASSES}><UsageEmpty usage={usage} onRetry={onRetry} /></div>}
  </div>;
}

function UsageBars({ windows }: { windows: UsageWindow[] }) {
  return <section className="usage-section flex flex-col gap-sm min-w-0" aria-label="Usage windows">
    <h4 className="usage-section-title m-0 text-app-secondary text-sm font-medium">Usage</h4>
    <div className="usage-bar-list flex flex-col gap-lg">
      {windows.map((window) => {
        const tone = window.usedPercent >= 100 ? "danger" : window.usedPercent >= 80 ? "warning" : "accent";
        const width = Math.min(Math.max(window.usedPercent, 0), 100);
        return <div className="usage-bar flex flex-col gap-xs" key={window.id}>
          <div className="usage-bar-head flex items-baseline justify-between gap-sm">
            <span className="usage-bar-label text-app-text text-md">{window.label}</span>
            <span className="usage-bar-value text-app-muted text-xs">{formatPercent(window.usedPercent)} used</span>
          </div>
          <div
            className="usage-bar-track h-sm overflow-hidden rounded-pill bg-app-hover"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(width)}
            aria-valuetext={`${formatPercent(window.usedPercent)} used`}
            aria-label={`${window.label} usage`}
          >
            <span className={[USAGE_FILL_CLASSES, USAGE_FILL_TONE_CLASSES[tone]].join(" ")} style={{ transform: `scaleX(${width / 100})` }} />
          </div>
          <div className="usage-bar-foot flex items-baseline justify-between gap-sm text-app-muted text-xs">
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


