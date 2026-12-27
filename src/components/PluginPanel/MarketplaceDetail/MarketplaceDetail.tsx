import { Suspense } from "react";
import { ArrowLeft, BookOpen, Check, Download, ExternalLink, Palette, RefreshCw } from "lucide-react";
import { Button, EmptyState } from "../../../ui";
import { THEME_COLOR_KEYS, safeGithubRepositoryUrl } from "../../../lib/marketplace";
import type { MarketplaceEntry } from "../../../lib/marketplace";
import { PALETTE_LABELS } from "./ThemePreview";
import ThemePreview from "./ThemePreview";
import ReadmeMarkdown from "./MarketplaceReadme";
import { useMarketplaceDetail } from "./useMarketplaceDetail";

const DETAIL_GRID_LAYOUT = "grid grid-cols-[minmax(0,1.12fr)_minmax(calc(var(--space-3xl)*9_+_2px),0.88fr)] gap-2xl items-start max-820:grid-cols-1";
const DETAIL_HERO_CLASS = ["marketplace-detail-hero", DETAIL_GRID_LAYOUT, "pb-2xl border-b border-app-border"].join(" ");
const DETAIL_GRID_CLASS = ["marketplace-detail-grid", DETAIL_GRID_LAYOUT, "pt-2xl"].join(" ");
const DETAIL_BLOCK_CLASS = "marketplace-detail-block min-w-0 p-xl border border-app-border-subtle rounded-lg bg-app-surface";
const DETAIL_BLOCK_H2_CLASS = "mx-0 mt-0 mb-lg text-app-secondary text-md font-medium";
const DETAIL_META_ROW_CLASS = "marketplace-detail-meta-row grid grid-cols-[calc(var(--space-3xl)*2_+_var(--space-lg))_minmax(0,1fr)] gap-sm items-baseline";
const DETAIL_PREVIEW_COL_CLASS = "marketplace-detail-preview-col min-w-0";
const DETAIL_LINK_CLASS = "rounded-xs text-app-accent no-underline hover:underline transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-2";
const DETAIL_SKELETON = "marketplace-detail-skeleton ui-skeleton bg-[color-mix(in_srgb,var(--app-text)_8%,var(--app-surface))]";
const DETAIL_README_LOADING = "marketplace-detail-readme-loading grid gap-sm";
const DETAIL_README_WRAPPER = "marketplace-detail-readme text-app-secondary text-lg leading-normal wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0";

export type MarketplaceInstallState = "install" | "update" | "installed";

export type MarketplaceDetailProps = {
  entry: MarketplaceEntry;
  installState: MarketplaceInstallState;
  installBusy: boolean;
  onInstall: () => void;
  onBack: () => void;
  onOpenUrl: (url: string) => void;
};

function externalHttpUrl(value: string | undefined): string | null {
  if (!value || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export default function MarketplaceDetail({
  entry,
  installState,
  installBusy,
  onInstall,
  onBack,
  onOpenUrl,
}: MarketplaceDetailProps) {
  const {
    isTheme,
    themeLoading,
    themeColors,
    themeFailed,
    readmeLoading,
    readme,
    readmeFailed,
    retryTheme,
    retryReadme,
  } = useMarketplaceDetail(entry);

  const kind = isTheme ? "Theme" : "Plugin";
  const version = entry.version || "0.0.0";
  const description = entry.description || "No description provided.";
  const repositoryUrl = externalHttpUrl(entry.repository);
  const sourceUrl = safeGithubRepositoryUrl(entry.repository);
  const tags = (entry.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean);
  const actionLabel = installState === "update" ? "Update" : installState === "installed" ? "Installed" : "Install";
  const actionAria = installBusy
    ? installState === "update" ? `Updating ${entry.name}` : `Installing ${entry.name}`
    : installState === "update"
      ? `Update ${entry.name}`
      : installState === "installed"
        ? `${entry.name} is installed`
        : `Install ${entry.name}`;
  const actionIcon = installState === "update"
    ? <RefreshCw size={14} />
    : installState === "installed"
      ? <Check size={14} />
      : <Download size={14} />;

  return (
    <div className="marketplace-detail flex-1 min-w-0 min-h-0 overflow-y-auto px-0 pt-xl pb-3xl max-560:pt-lg max-560:pb-2xl scrollbar-thin scrollbar-thumb-app-border scrollbar-track-transparent">
      <Button variant="ghost" size="sm" className="marketplace-detail-back mb-lg pr-sm [&.marketplace-detail-back]:pl-0 [&.marketplace-detail-back]:hover:bg-app-hover [&.marketplace-detail-back]:hover:text-app-text" onClick={onBack}>
        <ArrowLeft size={14} /> Back to marketplace
      </Button>

      <div className={DETAIL_HERO_CLASS}>
        <header className="marketplace-detail-head min-w-0">
          <p className="marketplace-detail-kicker flex items-center gap-sm mx-0 mt-0 mb-sm text-app-muted text-sm font-medium">
            <span className="marketplace-detail-type text-app-accent">{kind}</span>
            <span>v{version}</span>
          </p>
          <h1 className="marketplace-detail-title mx-0 mt-0 mb-sm text-app-text text-4xl font-medium leading-tight wrap-anywhere">{entry.name}</h1>
          <p className="marketplace-detail-lede m-0 max-w-prose text-app-secondary text-lg leading-normal wrap-anywhere">{description}</p>
          <div className="marketplace-detail-actions flex flex-wrap gap-sm mt-xl max-560:flex-col max-560:items-stretch">
            <Button
              variant={installState === "installed" ? "secondary" : "primary"}
              loading={installBusy}
              disabled={installState === "installed" || installBusy}
              aria-label={actionAria}
              className="max-560:w-full"
              onClick={onInstall}
            >
              {actionIcon}
              {actionLabel}
            </Button>
            {sourceUrl && (
              <Button
                variant="secondary"
                aria-label={`View source for ${entry.name} on GitHub`}
                className="max-560:w-full"
                onClick={() => onOpenUrl(sourceUrl)}
              >
                <ExternalLink size={14} /> View source
              </Button>
            )}
          </div>
          {tags.length > 0 && (
            <div className="marketplace-detail-tags flex flex-wrap gap-sm mt-xl">
              {tags.map((tag) => <span className="marketplace-detail-tag px-sm py-px rounded-pill bg-app-hover text-app-secondary text-xs" key={tag}>{tag}</span>)}
            </div>
          )}
        </header>

        <section className={DETAIL_BLOCK_CLASS} aria-label="Metadata">
          <h2 className={DETAIL_BLOCK_H2_CLASS}>Metadata</h2>
          <dl className="marketplace-detail-meta m-0 grid gap-sm">
            <div className={DETAIL_META_ROW_CLASS}><dt className="text-app-muted text-xs">Type</dt><dd className="m-0 text-app-secondary text-md leading-normal wrap-anywhere">{kind}</dd></div>
            <div className={DETAIL_META_ROW_CLASS}><dt className="text-app-muted text-xs">Version</dt><dd className="m-0 text-app-secondary text-md leading-normal wrap-anywhere">{version}</dd></div>
            <div className={DETAIL_META_ROW_CLASS}><dt className="text-app-muted text-xs">Author</dt><dd className="m-0 text-app-secondary text-md leading-normal wrap-anywhere">{entry.author || "Arc marketplace"}</dd></div>
            <div className={DETAIL_META_ROW_CLASS}><dt className="text-app-muted text-xs">ID</dt><dd className="m-0 text-app-secondary text-md leading-normal wrap-anywhere">{entry.id}</dd></div>
            {repositoryUrl && (
              <div className={DETAIL_META_ROW_CLASS}>
                <dt className="text-app-muted text-xs">Repository</dt>
                <dd className="m-0 text-app-secondary text-md leading-normal wrap-anywhere">
                  <a
                    href={repositoryUrl}
                    className={DETAIL_LINK_CLASS}
                    onClick={(event) => {
                      event.preventDefault();
                      onOpenUrl(repositoryUrl);
                    }}
                  >
                    {repositoryUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "")}
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      {isTheme && (
        themeLoading ? (
          <div className="marketplace-detail-loading" role="status" aria-label="Loading theme preview">
            <div className={DETAIL_GRID_CLASS}>
              <section className={DETAIL_PREVIEW_COL_CLASS}>
                <p className="marketplace-detail-label mx-0 mt-0 mb-sm text-app-secondary text-sm font-medium">Preview</p>
                <div className="marketplace-detail-skeleton marketplace-detail-skeleton--preview ui-skeleton h-[calc(var(--space-3xl)*7_+_var(--space-sm))] rounded-xl bg-[color-mix(in_srgb,var(--app-text)_8%,var(--app-surface))]" aria-hidden="true" />
              </section>
              <section className={DETAIL_BLOCK_CLASS}>
                <h2 className={DETAIL_BLOCK_H2_CLASS}>Palette</h2>
                <div className="marketplace-detail-skeleton-grid grid grid-cols-2 gap-x-lg gap-y-sm" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, index) => (
                    <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--swatch h-[calc(var(--space-xl)_+_2px)] bg-[color-mix(in_srgb,var(--app-text)_8%,var(--app-surface))]" key={index} />
                  ))}
                </div>
              </section>
            </div>
          </div>
        ) : themeFailed ? (
          <section className={[DETAIL_BLOCK_CLASS, "marketplace-detail-fallback mt-2xl"].join(" ")} aria-label="Theme preview unavailable">
            <EmptyState
              compact
              error
              icon={<Palette size={20} />}
              title="Couldn't load theme preview"
              description="Check your connection and try again."
              action={
                <Button variant="secondary" size="sm" onClick={retryTheme}>
                  <RefreshCw size={14} /> Retry
                </Button>
              }
            />
          </section>
        ) : themeColors ? (
          <div className={DETAIL_GRID_CLASS}>
            <section className={DETAIL_PREVIEW_COL_CLASS}>
              <p className="marketplace-detail-label mx-0 mt-0 mb-sm text-app-secondary text-sm font-medium">Preview</p>
              <ThemePreview name={entry.name} colors={themeColors} />
            </section>
            <section className={DETAIL_BLOCK_CLASS} aria-label="Palette">
              <h2 className={DETAIL_BLOCK_H2_CLASS}>Palette</h2>
              <ul className="marketplace-detail-palette m-0 p-0 list-none grid grid-cols-2 gap-x-lg gap-y-sm">
                {THEME_COLOR_KEYS.map((key) => (
                  <li className="marketplace-detail-swatch flex items-center gap-sm min-w-0" key={key}>
                    <i aria-hidden="true" className="w-[calc(var(--space-xl)_+_2px)] h-[calc(var(--space-xl)_+_2px)] flex-none border border-app-border rounded-sm" style={{ background: themeColors[key] }} />
                    <span className="flex flex-col min-w-0 leading-tight">
                      <b className="text-app-secondary text-xs font-medium">{PALETTE_LABELS[key]}</b>
                      <code className="text-app-muted font-code text-xs wrap-anywhere">{themeColors[key]}</code>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null
      )}

      {!isTheme && (
        <section className={[DETAIL_BLOCK_CLASS, "marketplace-detail-readme-block mt-2xl"].join(" ")} aria-label="Readme">
          <h2 className={DETAIL_BLOCK_H2_CLASS}>Readme</h2>
          {readmeLoading ? (
            <div className={DETAIL_README_LOADING} role="status" aria-label="Loading README">
              <span className={[DETAIL_SKELETON, "marketplace-detail-skeleton--line h-lg"].join(" ")} aria-hidden="true" />
              <span className={[DETAIL_SKELETON, "marketplace-detail-skeleton--line marketplace-detail-skeleton--short h-lg w-3/5"].join(" ")} aria-hidden="true" />
              <span className={[DETAIL_SKELETON, "marketplace-detail-skeleton--line h-lg"].join(" ")} aria-hidden="true" />
            </div>
          ) : readmeFailed ? (
            <EmptyState
              compact
              error
              icon={<BookOpen size={20} />}
              title="Couldn't load README"
              description="Check your connection and try again."
              action={
                <Button variant="secondary" size="sm" onClick={retryReadme}>
                  <RefreshCw size={14} /> Retry
                </Button>
              }
            />
          ) : readme ? (
            <div className={DETAIL_README_WRAPPER}>
              <Suspense
                fallback={
                  <div className={DETAIL_README_LOADING} role="status" aria-label="Loading README renderer">
                    <span className={[DETAIL_SKELETON, "marketplace-detail-skeleton--line h-lg"].join(" ")} aria-hidden="true" />
                  </div>
                }
              >
                <ReadmeMarkdown
                  text={readme.text}
                  rawBase={readme.rawBase}
                  treeBase={readme.treeBase}
                  onOpenUrl={onOpenUrl}
                />
              </Suspense>
            </div>
          ) : (
            <p className="marketplace-detail-readme-empty m-0 text-app-muted text-md">No README available for this plugin.</p>
          )}
        </section>
      )}
    </div>
  );
}
