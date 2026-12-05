import type {
  GithubIssue,
  GithubIssueDetail,
  GithubIssuePage,
} from "../../lib/githubIssues";
import { minutesAgo } from "./time";

export const githubIssues: GithubIssue[] = [
  {
    id: 1,
    number: 42,
    title: "Editor loses the active split when the window regains focus",
    url: "https://github.com/example/arc-demo/issues/42",
    repo: "example/arc-demo",
    state: "open",
    author: "preview-user",
    labels: [
      { name: "bug", color: "d73a4a" },
      { name: "editor", color: "1d76db" },
    ],
    updatedAt: minutesAgo(12),
    comments: 3,
  },
  {
    id: 2,
    number: 38,
    title: "Add a keyboard shortcut for closing all split groups",
    url: "https://github.com/example/arc-demo/issues/38",
    repo: "example/arc-demo",
    state: "open",
    author: "designer",
    labels: [{ name: "enhancement", color: "a2eeef" }],
    updatedAt: minutesAgo(60 * 5),
    comments: 1,
  },
  {
    id: 3,
    number: 17,
    title: "Document the plugin manifest fields for themes",
    url: "https://github.com/example/handbook/issues/17",
    repo: "example/handbook",
    state: "open",
    author: "writer",
    labels: [
      { name: "documentation", color: "0075ca" },
      { name: "good first issue", color: "7057ff" },
    ],
    updatedAt: minutesAgo(60 * 26),
    comments: 0,
  },
  {
    id: 4,
    number: 9,
    title: "Search results should keep the current file filter",
    url: "https://github.com/example/arc-demo/issues/9",
    repo: "example/arc-demo",
    state: "open",
    author: "preview-user",
    labels: [],
    updatedAt: minutesAgo(60 * 24 * 4),
    comments: 6,
  },
];

export function githubIssuePage(page: number, perPage: number): GithubIssuePage {
  const start = (page - 1) * perPage;
  const items = githubIssues.slice(start, start + perPage);
  const hasMore = start + perPage < githubIssues.length;
  return {
    items,
    totalCount: githubIssues.length,
    hasMore,
    nextPage: hasMore ? page + 1 : null,
  };
}

export const githubIssueDetail: GithubIssueDetail = {
  repo: "example/arc-demo",
  number: 42,
  title: "Editor loses the active split when the window regains focus",
  body: "Reproduce by splitting the editor, focusing another app, and returning to Arc. The first split becomes active again.",
  url: "https://github.com/example/arc-demo/issues/42",
  labels: githubIssues[0].labels,
  author: "preview-user",
  updatedAt: githubIssues[0].updatedAt,
};
