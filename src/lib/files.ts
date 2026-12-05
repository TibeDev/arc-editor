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

export function makeTree(files: DiskFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  const directories = new Map<string, TreeNode>();
  const depths = new Map<string, number>();
  for (const file of files) depths.set(file.path, file.path.split('/').length);
  const depthOf = (path: string) => depths.get(path) ?? path.split('/').length;
  for (const file of [...files].sort((a, b) => {
    const depth = depthOf(a.path) - depthOf(b.path);
    if (depth !== 0) return depth;
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  })) {
    const parentPath = file.path.split('/').slice(0, -1).join('/');
    const parent = directories.get(parentPath);
    const node: TreeNode = {
      ...file,
      ...(file.kind === 'directory' ? { children: [] } : {}),
    };
    (parent?.children ?? root).push(node);
    if (file.kind === 'directory') directories.set(file.path, node);
  }
  return root;
}

export function removeNestedEntries(entries: DiskFile[]): DiskFile[] {
  const directories = new Set(
    entries
      .filter((entry) => entry.kind === 'directory')
      .map((entry) => entry.path),
  );
  return entries.filter((entry) => {
    let parent = entry.path.split('/').slice(0, -1).join('/');
    while (parent) {
      if (directories.has(parent)) return false;
      parent = parent.split('/').slice(0, -1).join('/');
    }
    return true;
  });
}
