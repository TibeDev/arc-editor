export function activate(api) {
  api.debug.registerAdapter("node", () => ({
    protocol: "node-inspector",
    label: "Node.js",
    extensions: [".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"],
  }));
  return () => {};
}
