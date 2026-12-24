import { Suspense } from "react";
import { ArrowLeft, BookOpen, Check, Download, ExternalLink, Palette, RefreshCw } from "lucide-react";
import { Button, EmptyState } from "../../../ui";
import { THEME_COLOR_KEYS, safeGithubRepositoryUrl } from "../../../lib/marketplace";
import type { MarketplaceEntry } from "../../../lib/marketplace";
import { PALETTE_LABELS } from "./ThemePreview";
import ThemePreview from "./ThemePreview";
import ReadmeMarkdown from "./MarketplaceReadme";
import { useMarketplaceDetail } from "./useMarketplaceDetail";
import "../../common/RenderedMarkdown.css";
import "./MarketplaceDetail.css";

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
    <div className="marketplace-detail">
      <Button variant="ghost" size="sm" className="marketplace-detail-back" onClick={onBack}>
        <ArrowLeft size={14} /> Back to marketplace
      </Button>

      <div className="marketplace-detail-hero">
        <header className="marketplace-detail-head">
          <p className="marketplace-detail-kicker">
            <span className="marketplace-detail-type">{kind}</span>
            <span>v{version}</span>
          </p>
          <h1 className="marketplace-detail-title">{entry.name}</h1>
          <p className="marketplace-detail-lede">{description}</p>
          <div className="marketplace-detail-actions">
            <Button
              variant={installState === "installed" ? "secondary" : "primary"}
              loading={installBusy}
              disabled={installState === "installed" || installBusy}
              aria-label={actionAria}
              onClick={onInstall}
            >
              {actionIcon}
              {actionLabel}
            </Button>
            {sourceUrl && (
              <Button
                variant="secondary"
                aria-label={`View source for ${entry.name} on GitHub`}
                onClick={() => onOpenUrl(sourceUrl)}
              >
                <ExternalLink size={14} /> View source
              </Button>
            )}
          </div>
          {tags.length > 0 && (
            <div className="marketplace-detail-tags">
              {tags.map((tag) => <span className="marketplace-detail-tag" key={tag}>{tag}</span>)}
            </div>
          )}
        </header>

        <section className="marketplace-detail-block" aria-label="Metadata">
          <h2>Metadata</h2>
          <dl className="marketplace-detail-meta">
            <div className="marketplace-detail-meta-row"><dt>Type</dt><dd>{kind}</dd></div>
            <div className="marketplace-detail-meta-row"><dt>Version</dt><dd>{version}</dd></div>
            <div className="marketplace-detail-meta-row"><dt>Author</dt><dd>{entry.author || "Arc marketplace"}</dd></div>
            <div className="marketplace-detail-meta-row"><dt>ID</dt><dd>{entry.id}</dd></div>
            {repositoryUrl && (
              <div className="marketplace-detail-meta-row">
                <dt>Repository</dt>
                <dd>
                  <a
                    href={repositoryUrl}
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
            <div className="marketplace-detail-grid">
              <section className="marketplace-detail-preview-col">
                <p className="marketplace-detail-label">Preview</p>
                <div className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--preview" aria-hidden="true" />
              </section>
              <section className="marketplace-detail-block">
                <h2>Palette</h2>
                <div className="marketplace-detail-skeleton-grid" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, index) => (
                    <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--swatch" key={index} />
                  ))}
                </div>
              </section>
            </div>
          </div>
        ) : themeFailed ? (
          <section className="marketplace-detail-block marketplace-detail-fallback" aria-label="Theme preview unavailable">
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
          <div className="marketplace-detail-grid">
            <section className="marketplace-detail-preview-col">
              <p className="marketplace-detail-label">Preview</p>
              <ThemePreview name={entry.name} colors={themeColors} />
            </section>
            <section className="marketplace-detail-block" aria-label="Palette">
              <h2>Palette</h2>
              <ul className="marketplace-detail-palette">
                {THEME_COLOR_KEYS.map((key) => (
                  <li className="marketplace-detail-swatch" key={key}>
                    <i aria-hidden="true" style={{ background: themeColors[key] }} />
                    <span>
                      <b>{PALETTE_LABELS[key]}</b>
                      <code>{themeColors[key]}</code>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null
      )}

      {!isTheme && (
        <section className="marketplace-detail-block marketplace-detail-readme-block" aria-label="Readme">
          <h2>Readme</h2>
          {readmeLoading ? (
            <div className="marketplace-detail-readme-loading" role="status" aria-label="Loading README">
              <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--line" aria-hidden="true" />
              <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--line marketplace-detail-skeleton--short" aria-hidden="true" />
              <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--line" aria-hidden="true" />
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
            <div className="marketplace-detail-readme">
              <Suspense
                fallback={
                  <div className="marketplace-detail-readme-loading" role="status" aria-label="Loading README renderer">
                    <span className="ui-skeleton marketplace-detail-skeleton marketplace-detail-skeleton--line" aria-hidden="true" />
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
            <p className="marketplace-detail-readme-empty">No README available for this plugin.</p>
          )}
        </section>
      )}
    </div>
  );
}
