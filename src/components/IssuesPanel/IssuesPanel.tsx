import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  Check,
  CircleDot,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  GitFork,
  ListChecks,
  LoaderCircle,
  MessageSquarePlus,
  PenLine,
  RefreshCw,
  Search,
  SearchCheck,
  Wrench,
} from "lucide-react";
import type { AgentsHost } from "../agents/host";
import { store } from "../../lib/agents/store";
import { ensureProjectTrusted } from "../../lib/agents/trust";
import type {
  AgentProject,
  GithubRepo,
  IssueChatSeed,
} from "../../lib/agents/types";
import { errorMessage } from "../../lib/errors";
import { rovingIndex } from "../../lib/a11y";
import { invoke } from "../../lib/transport";
import {
  buildIssueContext,
  buildQuickActionPrompt,
  formatRelativeTime,
  issueKey,
  matchProjectForRepo,
} from "../../lib/githubIssues";
import type {
  GithubIssue,
  GithubIssueDetail,
  GithubIssuePage,
  IssueQuickAction,
} from "../../lib/githubIssues";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  Select,
  ViewSwitch,
} from "../../ui";
import type { ViewMode } from "../../ui/ViewSwitch/ViewSwitch";

const PAGE_SIZE = 30;
const CACHE_TTL = 60_000;
const VIEW_KEY = "arc.issues-view";

const ISSUES_CHOICE_BASE =
  "w-full min-h-0! justify-start! rounded-md! text-left whitespace-normal! py-sm [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:flex-1 [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:gap-lg";
const ISSUES_CHOICE_IDLE =
  "border-app-border! [&_.ui-button-content>svg:first-child]:flex-none [&_.ui-button-content>svg:first-child]:text-app-muted";
const ISSUES_CHOICE_SELECTED =
  "border-app-accent! bg-app-selected! text-app-text! [&_.ui-button-content>svg:first-child]:flex-none [&_.ui-button-content>svg:first-child]:text-app-accent";
const ISSUES_LIST_BASE = "issues-list grid gap-sm content-start m-0 p-0 list-none";
const ISSUES_LIST_GRID =
  "grid-cols-[repeat(auto-fill,minmax(calc(var(--space-3xl)*8.125),1fr))]";
const ISSUES_ROW_SHARED =
  "issues-row min-w-0 grid items-start gap-x-lg gap-y-sm p-lg border border-app-border-subtle rounded-md bg-app-surface transition-colors duration-(--duration-fast) ease-standard hover:border-app-border focus-within:border-app-border [@container_issues_(max-width:480px)]:grid-cols-[auto_minmax(calc(var(--space-xs)_-_var(--space-xs)),1fr)]";
const ISSUES_ROW_LIST =
  "grid-cols-[auto_minmax(calc(var(--space-xs)_-_var(--space-xs)),1fr)_auto]";
const ISSUES_ROW_GRID =
  "grid-cols-[auto_minmax(calc(var(--space-xs)_-_var(--space-xs)),1fr)] grid-rows-[minmax(calc(var(--space-xs)_-_var(--space-xs)),1fr)_auto]";
const ISSUES_ROW_ACTIONS_BASE =
  "issues-row-actions flex items-center gap-xs whitespace-nowrap [@container_issues_(max-width:480px)]:col-start-2 [@container_issues_(max-width:480px)]:justify-end";
const ISSUES_ROW_ACTIONS_GRID = "col-start-2 justify-end";

type ChatAction = IssueQuickAction | "write";
type ChatLocation = "clone" | "workspace" | "folder";

const CHAT_ACTIONS: {
  value: ChatAction;
  label: string;
  hint: string;
  icon: typeof PenLine;
}[] = [
  {
    value: "write",
    label: "Write my own prompt",
    hint: "Puts the issue in the composer. Nothing is sent until you send it.",
    icon: PenLine,
  },
  {
    value: "plan",
    label: "Plan a fix",
    hint: "Lists the affected files, steps, and risks. No file changes.",
    icon: ListChecks,
  },
  {
    value: "review",
    label: "Review the issue",
    hint: "Explains the likely cause and how to fix it. No file changes.",
    icon: SearchCheck,
  },
  {
    value: "fix",
    label: "Fix the issue",
    hint: "Makes the smallest change that resolves it and runs the checks.",
    icon: Wrench,
  },
];

type CacheEntry = {
  items: GithubIssue[];
  totalCount: number;
  nextPage: number | null;
  hasMore: boolean;
  fetchedAt: number;
};

const issuesCache = new Map<string, CacheEntry>();
let reposCache: GithubRepo[] | null = null;

function needsGithubSetup(message: string) {
  return /not installed|not signed in|not authenticated|gh auth|github cli/i.test(
    message,
  );
}

function handleRadioKeyDown<T extends string>(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  index: number,
  options: { value: T }[],
  setValue: (value: T) => void,
  prefix: string,
) {
  const next = rovingIndex(index, options.length, event.key, "both");
  if (next === null) return;
  event.preventDefault();
  const value = options[next].value;
  setValue(value);
  window.requestAnimationFrame(() => {
    document.getElementById(`${prefix}-${value}`)?.focus();
  });
}

export default function IssuesPanel({
  workspace,
  onStartChat,
  host,
}: {
  workspace: string;
  onStartChat: (seed: IssueChatSeed) => void;
  host: AgentsHost;
}) {
  const [repos, setRepos] = useState<GithubRepo[]>(() => reposCache ?? []);
  const [repoFilter, setRepoFilter] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ViewMode>(() =>
    localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list",
  );
  const [items, setItems] = useState<GithubIssue[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [startingIssue, setStartingIssue] = useState<string | null>(null);
  const [chatDraft, setChatDraft] = useState<{
    issue: GithubIssue;
    project: AgentProject | null;
  } | null>(null);
  const [chatAction, setChatAction] = useState<ChatAction>("write");
  const [chatLocation, setChatLocation] = useState<ChatLocation>("clone");
  const requestRef = useRef(0);
  const pendingRef = useRef(new Set<string>());
  const activeFilterRef = useRef(repoFilter);

  const loadPage = async (filter: string, page: number, replace: boolean) => {
    const pendingKey = `${filter}:${page}`;
    if (pendingRef.current.has(pendingKey)) return;
    pendingRef.current.add(pendingKey);
    const requestId = ++requestRef.current;
    if (replace) setLoading(true);
    setLoadError("");
    try {
      const result = await invoke<GithubIssuePage>("github_list_issues", {
        repo: filter || null,
        page,
        perPage: PAGE_SIZE,
      });
      if (
        requestId !== requestRef.current ||
        activeFilterRef.current !== filter
      )
        return;
      const base = replace ? [] : (issuesCache.get(filter)?.items ?? []);
      const seen = new Set(base.map((issue) => issue.id));
      const merged = [
        ...base,
        ...result.items.filter((issue) => !seen.has(issue.id)),
      ];
      const entry: CacheEntry = {
        items: merged,
        totalCount: result.totalCount,
        nextPage: result.nextPage,
        hasMore: result.hasMore,
        fetchedAt: Date.now(),
      };
      issuesCache.set(filter, entry);
      setItems(entry.items);
      setTotalCount(entry.totalCount);
      setNextPage(entry.nextPage);
      setHasMore(entry.hasMore);
    } catch (error_) {
      if (requestId === requestRef.current) setLoadError(errorMessage(error_));
    } finally {
      pendingRef.current.delete(pendingKey);
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    void store.ensureLoaded();
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (reposCache) return;
    void (async () => {
      try {
        const list = await invoke<GithubRepo[]>("github_list_repos");
        if (cancelled) return;
        reposCache = list;
        setRepos(list);
      } catch {
        // The repository filter is optional; the issue list still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyEntry = (entry: CacheEntry | null, fetching: boolean) => {
    setItems(entry?.items ?? []);
    setTotalCount(entry?.totalCount ?? 0);
    setNextPage(entry?.nextPage ?? null);
    setHasMore(entry?.hasMore ?? false);
    setLoadError("");
    setLoading(fetching);
  };

  useEffect(() => {
    activeFilterRef.current = repoFilter;
    const cached = issuesCache.get(repoFilter);
    const fresh = Boolean(cached && Date.now() - cached.fetchedAt < CACHE_TTL);
    const timer = window.setTimeout(() => {
      applyEntry(cached ?? null, !cached);
      if (!fresh) void loadPage(repoFilter, 1, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [repoFilter]);

  const changeView = (next: ViewMode) => {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  };

  const refresh = () => {
    issuesCache.delete(repoFilter);
    setActionError("");
    void loadPage(repoFilter, 1, true);
  };

  const openLink = (url: string) => host.openExternalUrl(url);

  const locationOptions = [
    {
      value: "clone" as const,
      label: "Clone repository",
      hint: "Clones it and adds it as an Agents project.",
      icon: GitFork,
    },
    ...(workspace
      ? [
          {
            value: "workspace" as const,
            label: "Use current workspace",
            hint: workspace,
            icon: FolderGit2,
          },
        ]
      : []),
    ...(host.pickProjectFolder
      ? [
          {
            value: "folder" as const,
            label: "Choose a folder",
            hint: "Use a local copy you already have.",
            icon: FolderOpen,
          },
        ]
      : []),
  ];

  const openChatDialog = async (issue: GithubIssue) => {
    setActionError("");
    await store.ensureLoaded();
    const match = matchProjectForRepo(
      store.getSnapshot().projects,
      issue.repo,
      workspace,
    );
    setChatAction("write");
    setChatLocation("clone");
    setChatDraft({ issue, project: match ?? null });
  };

  const resolveLocation = async (
    repo: string,
    location: ChatLocation,
  ): Promise<AgentProject | null> => {
    if (location === "clone") return host.cloneProject(repo);
    if (location === "folder") return store.addProject();
    if (!workspace) return null;
    return (
      store
        .getSnapshot()
        .projects.find((project) => project.path === workspace) ??
      store.addProject(workspace)
    );
  };

  const startChat = async () => {
    if (!chatDraft) return;
    const { issue, project: matched } = chatDraft;
    const action = chatAction;
    const location = chatLocation;
    setChatDraft(null);
    const key = issueKey(issue);
    setStartingIssue(key);
    try {
      const project = matched ?? (await resolveLocation(issue.repo, location));
      if (!project) return;
      if (!(await ensureProjectTrusted(project))) return;
      const detail = await invoke<GithubIssueDetail>("github_issue_detail", {
        repo: issue.repo,
        number: issue.number,
      });
      const context = buildIssueContext(issue, detail);
      onStartChat({
        projectId: project.id,
        prompt:
          action === "write"
            ? context
            : buildQuickActionPrompt(action, context),
        autoSend: action !== "write",
      });
    } catch (error_) {
      setActionError(`Could not start the chat. ${errorMessage(error_)}`);
    } finally {
      setStartingIssue(null);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? items.filter(
        (issue) =>
          issue.title.toLowerCase().includes(normalizedQuery) ||
          issue.repo.toLowerCase().includes(normalizedQuery),
      )
    : items;
  const setupRequired = needsGithubSetup(loadError);
  const feedback = actionError || (loadError && items.length ? loadError : "");
  const countLabel =
    loading && !items.length
      ? "Loading issues…"
      : loadError && !items.length
        ? "Unavailable"
        : `${items.length}${totalCount > items.length ? ` of ${totalCount}` : ""}`;
  const repositoryOptions = [
    { value: "", label: "All repositories" },
    ...repos.map((repo) => ({
      value: repo.nameWithOwner,
      label: repo.nameWithOwner,
    })),
  ];

  const viewSwitch = (
    <ViewSwitch
      className="issues-view-switch ml-auto"
      value={view}
      onChange={changeView}
    />
  );

  return (
    <div className="issues-panel min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden bg-app-canvas text-app-text text-lg">
      <header className="issues-header min-h-[calc(var(--space-3xl)+var(--space-xl))] flex-none flex items-center justify-between gap-lg px-xl border-b border-app-border bg-app-surface">
        <div className="issues-heading min-w-0 flex items-center gap-sm">
          <CircleDot size={15} className="flex-none text-app-secondary" />
          <strong className="text-lg font-medium whitespace-nowrap">Issues</strong>
        </div>
        <IconButton
          label="Refresh issues"
          disabled={loading}
          aria-busy={loading}
          onClick={refresh}
        >
          {loading ? (
            <LoaderCircle className="ui-motion-spin" size={15} />
          ) : (
            <RefreshCw size={15} />
          )}
        </IconButton>
      </header>

      <section className={`issues-content issues-view-${view} w-[min(1200px,calc(100%-var(--space-3xl)))] min-h-0 flex-1 flex flex-col overflow-hidden mx-auto my-0 pt-2xl @container/issues`}>
        <div className="issues-section-heading flex-none flex items-center gap-sm mb-lg">
          <h2 className="m-0 text-lg font-medium whitespace-nowrap">Open issues</h2>
          <span className="issues-count min-w-0 truncate text-app-muted text-sm" role="status">
            {countLabel}
          </span>
          {viewSwitch}
        </div>
        <div className="issues-toolbar flex-none flex flex-wrap items-center gap-sm pb-xl [&_.ui-input-wrap]:min-w-0 [&_.ui-input-wrap]:flex-[1_1_calc(var(--space-3xl)*6.875)]">
          <div className="issues-repo-filter min-w-0 flex-[0_1_calc(var(--space-3xl)*8.125)]">
            <Select
              value={repoFilter}
              options={repositoryOptions}
              onChange={setRepoFilter}
              ariaLabel="Filter by repository"
              menuMaxHeight={320}
            />
          </div>
          <Input
            type="search"
            value={query}
            placeholder="Filter loaded issues"
            aria-label="Filter loaded issues"
            leading={<Search size={14} />}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        <div className="issues-scroll min-h-0 flex-1 flex flex-col overflow-y-auto pb-3xl" aria-busy={loading}>
          {feedback ? (
            <div className="issues-feedback flex items-start gap-sm mb-lg px-lg py-sm border border-[color-mix(in_srgb,var(--app-error)_45%,var(--app-border))] rounded-md bg-[color-mix(in_srgb,var(--app-error)_10%,var(--app-surface))] text-app-text text-md leading-normal wrap-anywhere" role="alert">
              <span className="min-w-0 flex-1">{feedback}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActionError("");
                  if (items.length) setLoadError("");
                }}
              >
                Dismiss
              </Button>
            </div>
          ) : null}

          {loadError && !items.length ? (
            <EmptyState
              error
              icon={<CircleDot size={20} />}
              title={
                setupRequired ? "GitHub setup needed" : "Could not load issues"
              }
              description={
                setupRequired
                  ? `${loadError} Install or sign in to the GitHub CLI on the host machine, then try again.`
                  : loadError
              }
              action={<Button onClick={refresh}>Try again</Button>}
              className="m-auto"
            />
          ) : loading && !items.length ? (
            <div className="issues-loading m-auto flex items-center gap-sm text-app-muted">
              <LoaderCircle className="ui-motion-spin" size={20} />
              <span>Loading issues…</span>
            </div>
          ) : !items.length ? (
            repoFilter ? (
              <EmptyState
                icon={<CircleDot size={20} />}
                title={`No open issues in ${repoFilter}`}
                description="This repository has no open issues."
                action={
                  <Button onClick={() => setRepoFilter("")}>
                    Show all repositories
                  </Button>
                }
                className="m-auto"
              />
            ) : (
              <EmptyState
                icon={<CircleDot size={20} />}
                title="No open issues"
                description="Open issues from your repositories appear here."
                action={<Button onClick={refresh}>Refresh</Button>}
                className="m-auto"
              />
            )
          ) : !visibleItems.length ? (
            <EmptyState
              compact
              icon={<Search size={20} />}
              title={`No matches for “${query.trim()}”`}
              description="Clear the text filter to see all loaded issues."
              action={
                <Button onClick={() => setQuery("")}>Clear filter</Button>
              }
              className="m-auto"
            />
          ) : (
            <>
              <ul className={[ISSUES_LIST_BASE, view === "grid" ? ISSUES_LIST_GRID : ""].filter(Boolean).join(" ")}>
                {visibleItems.map((issue) => {
                  const key = issueKey(issue);
                  return (
                    <li key={issue.id} className={[ISSUES_ROW_SHARED, view === "grid" ? ISSUES_ROW_GRID : ISSUES_ROW_LIST].join(" ")}>
                      <CircleDot className="issues-row-icon mt-0.5 text-app-success" size={14} />
                      <div className="issues-row-details min-w-0 grid gap-xs">
                        <strong className="issues-title line-clamp-2 text-md font-medium leading-tight">
                          {issue.title}
                        </strong>
                        <div className="issues-meta min-w-0 flex flex-wrap items-center gap-x-sm gap-y-0.5 text-app-muted text-sm">
                          <span className="issues-repo min-w-0 max-w-full truncate text-app-secondary">
                            {issue.repo}
                          </span>
                          <span className="issues-number flex-none font-code">#{issue.number}</span>
                          <span>{issue.author}</span>
                          <span>
                            {issue.comments} comment
                            {issue.comments === 1 ? "" : "s"}
                          </span>
                          <span>{formatRelativeTime(issue.updatedAt)}</span>
                        </div>
                        {issue.labels.length ? (
                          <div className="issues-labels flex flex-wrap gap-xs mt-0.5">
                            {issue.labels.map((label) => (
                              <Badge key={label.name}>{label.name}</Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className={[ISSUES_ROW_ACTIONS_BASE, view === "grid" ? ISSUES_ROW_ACTIONS_GRID : ""].filter(Boolean).join(" ")}>
                        <IconButton
                          size="sm"
                          label={`Open ${key} on GitHub`}
                          onClick={() => openLink(issue.url)}
                        >
                          <ExternalLink size={14} />
                        </IconButton>
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={startingIssue === key}
                          disabled={
                            startingIssue !== null && startingIssue !== key
                          }
                          onClick={() => void openChatDialog(issue)}
                        >
                          <MessageSquarePlus size={14} />
                          Start chat
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {hasMore ? (
                <div className="issues-load-more flex justify-center pt-lg">
                  <Button
                    variant="secondary"
                    loading={loading}
                    onClick={() => {
                      if (nextPage) void loadPage(repoFilter, nextPage, false);
                    }}
                  >
                    Load more
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      <Dialog
        open={chatDraft !== null}
        title={chatDraft ? `Start chat from ${issueKey(chatDraft.issue)}` : ""}
        description={chatDraft?.issue.title}
        onClose={() => setChatDraft(null)}
        closeButton
        className="issues-chat-dialog [&_.ui-dialog-description]:line-clamp-2"
        footer={
          <>
            <Button variant="ghost" onClick={() => setChatDraft(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void startChat()}>
              Start chat
            </Button>
          </>
        }
      >
        {chatDraft ? (
          <div className="issues-chat-form grid gap-xl">
            <section className="issues-chat-group grid gap-sm">
              <h3 className="m-0 text-app-secondary text-md font-medium" id="issues-chat-action">How to start</h3>
              <div
                className="issues-choices grid gap-xs"
                role="radiogroup"
                aria-labelledby="issues-chat-action"
              >
                {CHAT_ACTIONS.map(({ value, label, hint, icon: Icon }, index) => {
                  const selected = chatAction === value;
                  return (
                    <Button
                      key={value}
                      id={`issues-chat-action-${value}`}
                      variant="ghost"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      className={["issues-choice", selected ? "is-selected" : "", ISSUES_CHOICE_BASE, selected ? ISSUES_CHOICE_SELECTED : ISSUES_CHOICE_IDLE].filter(Boolean).join(" ")}
                      onClick={() => setChatAction(value)}
                      onKeyDown={(event) => handleRadioKeyDown(event, index, CHAT_ACTIONS, setChatAction, "issues-chat-action")}
                    >
                      <Icon size={16} />
                      <span className="issues-choice-text min-w-0 flex-1 grid gap-0.5">
                        <strong className="text-app-text text-md font-medium">{label}</strong>
                        <span className="text-app-muted text-sm font-normal leading-normal wrap-anywhere">{hint}</span>
                      </span>
                      <Check className={["issues-choice-check flex-none text-app-accent", selected ? "opacity-100" : "opacity-0"].join(" ")} size={14} />
                    </Button>
                  );
                })}
              </div>
            </section>

            <section className="issues-chat-group grid gap-sm">
              <h3 className="m-0 text-app-secondary text-md font-medium" id="issues-chat-project">Project</h3>
              {chatDraft.project ? (
                <div className="issues-chat-project flex items-center gap-lg px-lg py-sm border border-app-border rounded-md bg-app-surface">
                  <FolderGit2 className="flex-none text-app-muted" size={16} />
                  <span className="issues-choice-text min-w-0 flex-1 grid gap-0.5">
                    <strong className="text-app-text text-md font-medium">{chatDraft.project.name}</strong>
                    <span className="text-app-muted text-sm font-normal leading-normal wrap-anywhere">
                      {chatDraft.project.path}
                    </span>
                  </span>
                </div>
              ) : (
                <>
                  <p className="issues-chat-note m-0 text-app-muted text-sm leading-normal">
                    No Agents project matches {chatDraft.issue.repo}. Choose
                    where the chat runs.
                  </p>
                  <div
                    className="issues-choices grid gap-xs"
                    role="radiogroup"
                    aria-labelledby="issues-chat-project"
                  >
                    {locationOptions.map(
                      ({ value, label, hint, icon: Icon }, index) => {
                        const selected = chatLocation === value;
                        return (
                          <Button
                            key={value}
                            id={`issues-chat-location-${value}`}
                            variant="ghost"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={selected ? 0 : -1}
                            className={["issues-choice", selected ? "is-selected" : "", ISSUES_CHOICE_BASE, selected ? ISSUES_CHOICE_SELECTED : ISSUES_CHOICE_IDLE].filter(Boolean).join(" ")}
                            onClick={() => setChatLocation(value)}
                            onKeyDown={(event) => handleRadioKeyDown(event, index, locationOptions, setChatLocation, "issues-chat-location")}
                          >
                            <Icon size={16} />
                            <span className="issues-choice-text min-w-0 flex-1 grid gap-0.5">
                              <strong className="text-app-text text-md font-medium">{label}</strong>
                              <span className="text-app-muted text-sm font-normal leading-normal wrap-anywhere">{hint}</span>
                            </span>
                            <Check className={["issues-choice-check flex-none text-app-accent", selected ? "opacity-100" : "opacity-0"].join(" ")} size={14} />
                          </Button>
                        );
                      },
                    )}
                  </div>
                </>
              )}
            </section>

            <p className="issues-chat-note m-0 text-app-muted text-sm leading-normal">
              {chatAction === "write"
                ? "The issue text goes to your AI provider only when you send the message."
                : "The issue text is sent to your selected AI provider as soon as the chat starts."}
            </p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
