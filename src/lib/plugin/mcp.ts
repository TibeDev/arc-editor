export function mcpExposureDefinition(entry: { pluginId: string; kind: string; definition: unknown }) {
  return (entry.definition ?? {}) as Record<string, unknown>;
}

export function mcpExposureName(entry: { pluginId: string; kind: string; definition: unknown }, scope?: string): string {
  const definition = mcpExposureDefinition(entry);
  const raw = String(definition.name ?? definition.title ?? entry.kind);
  const name = raw.includes(":") ? raw : `${entry.pluginId}:${raw}`;
  return scope && name.startsWith(`${scope}:`) ? name.slice(scope.length + 1) : name;
}

/** `/mcp/plugin/<id>` serves only that plugin's entries, without the `<id>:` prefix. */
export function mcpScopeFromUrl(url: string): string | undefined {
  const path = url.split("?")[0] ?? "";
  const match = /\/mcp\/plugin\/([^/]+)\/?$/.exec(path);
  if (!match?.[1]) return undefined;
  try { return decodeURIComponent(match[1]); } catch { return undefined; }
}

export function mcpTemplateMatches(template: string, uri: string): Record<string, string> | null {
  const escaped = template.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(/\\\{[^}]+\\\}/g, "([^/]+)");
  const match = new RegExp(`^${escaped}$`).exec(uri);
  if (!match) return null;
  const names = [...template.matchAll(/\{([^}]+)\}/g)].map((item) => item[1]);
  return Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1] ?? "")]));
}

export function mcpContentResult(value: unknown) {
  if (value && typeof value === "object" && Array.isArray((value as { content?: unknown }).content)) return value as never;
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2);
  return { content: [{ type: "text", text }], isError: Boolean((value as { isError?: boolean })?.isError), structuredContent: value };
}

