import { LIGHT_THEME } from "./settings";

export const PREVIEW_HOME = "/home/preview";
export const PREVIEW_WORKSPACE = `${PREVIEW_HOME}/projects/arc-demo`;
export const PREVIEW_APP_DATA = `${PREVIEW_HOME}/.local/share/dev.arc.ide`;

const workspaceFiles: Record<string, string> = {
  "README.md": "# arc-demo\n\nA small fixture project for the Arc preview harness.\n",
  "package.json": '{\n  "name": "arc-demo",\n  "private": true,\n  "scripts": { "dev": "vite" }\n}\n',
  "index.html": "<!doctype html>\n<title>arc-demo</title>\n<div id=\"app\"></div>\n<script type=\"module\" src=\"/src/main.ts\"></script>\n",
  "src/main.ts": "import { greet } from \"./greet\";\n\ndocument.querySelector(\"#app\")!.textContent = greet(\"Arc\");\n",
  "src/greet.ts": "export function greet(name: string): string {\n  return `Hello, ${name}`;\n}\n",
  "src/styles.css": "body {\n  margin: 0;\n  font-family: system-ui;\n}\n",
  "public/favicon.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\"><circle cx=\"8\" cy=\"8\" r=\"6\"/></svg>\n",
};

const files: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(workspaceFiles).map(([name, content]) => [`${PREVIEW_WORKSPACE}/${name}`, content]),
  ),
  [`${PREVIEW_APP_DATA}/themes/${LIGHT_THEME.id}/theme.json`]: JSON.stringify(LIGHT_THEME, null, 2),
};

export type FixtureEntry = { name: string; isDirectory: boolean; isFile: boolean; isSymlink: boolean };

function normalize(path: string): string {
  return path.replaceAll('\\', "/").replaceAll(/\/+/g, "/").replace(/\/$/, "");
}

export function readFixtureDir(path: string): FixtureEntry[] {
  const prefix = `${normalize(path)}/`;
  const names = new Map<string, boolean>();
  for (const file of Object.keys(files)) {
    if (!file.startsWith(prefix)) continue;
    const [head, ...tail] = file.slice(prefix.length).split("/");
    names.set(head, tail.length > 0 || names.get(head) === true);
  }
  return [...names.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, isDirectory]) => ({ name, isDirectory, isFile: !isDirectory, isSymlink: false }));
}

export function readFixtureFile(path: string): string | null {
  return files[normalize(path)] ?? null;
}

export function fixtureExists(path: string): boolean {
  const key = normalize(path);
  return key in files || Object.keys(files).some((file) => file.startsWith(`${key}/`));
}
