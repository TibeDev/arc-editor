import type { Plugin } from 'prettier';

export type DiskFile = { name: string; path: string; kind: 'file' | 'directory' };
export type TreeNode = DiskFile & { children?: TreeNode[] };

export const extensionOf = (name: string) =>
  name.split('.').pop()?.toLowerCase() ?? '';

export function contentFingerprint(value: string): string {
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 0x01000193);
    hashB = Math.imul(hashB ^ code, 0x85ebca6b);
  }
  return `${value.length}:${(hashA >>> 0).toString(36)}:${(hashB >>> 0).toString(36)}`;
}

export async function prettierFormat(
  name: string,
  content: string,
): Promise<string | null> {
  const ext = extensionOf(name);
  let parser: string;
  let plugins: Plugin[];
  if (['html', 'htm', 'svg', 'vue'].includes(ext)) {
    parser = 'html';
    plugins = [await import('prettier/plugins/html')];
  } else if (['css', 'scss'].includes(ext)) {
    parser = ext === 'scss' ? 'scss' : 'css';
    plugins = [await import('prettier/plugins/postcss')];
  } else if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) {
    parser = 'babel';
    plugins = await Promise.all([
      import('prettier/plugins/babel'),
      import('prettier/plugins/estree'),
    ]);
  } else if (['ts', 'mts', 'cts', 'tsx'].includes(ext)) {
    parser = 'typescript';
    plugins = await Promise.all([
      import('prettier/plugins/typescript'),
      import('prettier/plugins/estree'),
    ]);
  } else if (['json', 'jsonc'].includes(ext)) {
    parser = 'json';
    plugins = await Promise.all([
      import('prettier/plugins/babel'),
      import('prettier/plugins/estree'),
    ]);
  } else if (['md', 'mdx'].includes(ext)) {
    parser = ext === 'mdx' ? 'mdx' : 'markdown';
    plugins = [await import('prettier/plugins/markdown')];
  } else if (['yaml', 'yml'].includes(ext)) {
    parser = 'yaml';
    plugins = [await import('prettier/plugins/yaml')];
  } else {
    return null;
  }
  const prettier = await import('prettier/standalone');
  return prettier.format(content, {
    parser,
    plugins,
    tabWidth: 2,
    useTabs: false,
    singleQuote: true,
  });
}

function pathDepth(path: string): number {
  let depth = 1;
  for (let index = 0; index < path.length; index += 1) {
    if (path.charCodeAt(index) === 47) depth += 1;
  }
  return depth;
}

function pathParent(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function makeTree(files: DiskFile[]): TreeNode[] {
  if (!files.length) return [];
  const records = files.map((file) => {
    const depth = pathDepth(file.path);
    const parent = pathParent(file.path);
    return { file, depth, parent };
  });
  records.sort((left, right) => {
    const depth = left.depth - right.depth;
    if (depth !== 0) return depth;
    if (left.file.kind !== right.file.kind) {
      return left.file.kind === "directory" ? -1 : 1;
    }
    return left.file.name.localeCompare(right.file.name);
  });
  const root: TreeNode[] = [];
  const directories = new Map<string, TreeNode>();
  for (const { file, parent } of records) {
    const parentNode = parent ? directories.get(parent) : undefined;
    if (file.kind === "directory") {
      const node: TreeNode = { ...file, children: [] };
      (parentNode?.children ?? root).push(node);
      directories.set(file.path, node);
    } else {
      (parentNode?.children ?? root).push(file);
    }
  }
  return root;
}

export function removeNestedEntries(entries: DiskFile[]): DiskFile[] {
  const directories = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "directory") directories.add(entry.path);
  }
  if (!directories.size) return [...entries];
  return entries.filter((entry) => {
    let parent = pathParent(entry.path);
    while (parent) {
      if (directories.has(parent)) return false;
      parent = pathParent(parent);
    }
    return true;
  });
}
