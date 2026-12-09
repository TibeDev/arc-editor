import type { PluginCommandDefinition } from "../lib/pluginRuntime";

export function CommandPalette({
  open,
  query,
  commandItems,
  onQueryChange,
  onClose,
  onRun,
}: {
  open: boolean;
  query: string;
  commandItems: (PluginCommandDefinition & {
    pluginId: string;
    pluginName: string;
  })[];
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onRun: (
    command: PluginCommandDefinition & { pluginId: string; pluginName: string },
  ) => void;
}) {
  if (!open) return null;
  return (
    <div className="command-palette-backdrop" onClick={onClose}>
      <section
        className="command-palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          autoFocus
          value={query}
          placeholder="Search commands and plugin actions…"
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
            else if (event.key === "Enter" && commandItems[0])
              void onRun(commandItems[0]);
          }}
        />
        <div>
          {commandItems.map((command) => (
            <button
              type="button"
              key={command.id}
              onClick={() => void onRun(command)}
            >
              <span>
                {command.title}
                <small>{command.description}</small>
              </span>
              <small>
                {command.shortcut ? (
                  <kbd>{command.shortcut}</kbd>
                ) : (
                  command.pluginName
                )}
              </small>
            </button>
          ))}
          {commandItems.length === 0 && <p>No matching commands.</p>}
        </div>
      </section>
    </div>
  );
}
