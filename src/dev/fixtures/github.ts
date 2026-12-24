import type { GithubStatus } from "../../components/GithubPanel/GithubPanel";

export const githubStatus: GithubStatus = {
  platform: "linux",
  gitInstalled: true,
  ghInstalled: true,
  authenticated: true,
  isRepo: true,
  isGithubRepo: true,
  branch: "feature/preview-harness",
  branches: ["main", "dev-branch", "feature/preview-harness"],
  remote: "origin",
  repoUrl: "https://github.com/example/arc-demo",
  ahead: 2,
  behind: 0,
  changes: [
    { path: "src/greet.ts", status: "M", staged: true, unstaged: false },
    { path: "src/main.ts", status: "M", staged: false, unstaged: true },
    { path: "src/styles.css", status: "??", staged: false, unstaged: true },
  ],
  userName: "Preview User",
  userEmail: "preview@example.com",
};

export const githubAccount = {
  login: "octocat",
  name: "The Octocat",
  avatarUrl: "https://github.com/octocat.png",
  htmlUrl: "https://github.com/octocat",
};

export const githubProfileGist = {
  id: "preview-profile-gist",
  revision: "preview-revision-1",
  updatedAt: "2026-12-23T00:00:00.000Z",
  content: "",
};

export const githubRepos = [
  { nameWithOwner: "example/arc-demo", description: "Arc preview demo", isPrivate: false, updatedAt: "2026-11-30T09:00:00.000Z" },
  { nameWithOwner: "example/handbook", description: "Team handbook", isPrivate: true, updatedAt: "2026-11-29T09:00:00.000Z" },
];
