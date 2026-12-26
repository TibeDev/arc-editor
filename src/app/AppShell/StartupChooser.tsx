import { Code2, MessagesSquare } from "lucide-react";
import { Button } from "../../ui";
import type { AppScreen } from "../../lib/machinePreferences";

export default function StartupChooser({
  pending,
  error,
  onChoose,
  onRetry,
}: {
  pending: AppScreen | null;
  error: string;
  onChoose: (screen: AppScreen) => void;
  onRetry: () => void;
}) {
  return (
    <section className="startup-chooser flex-1 min-h-0 flex items-center justify-center p-2xl bg-app-canvas" aria-labelledby="startup-chooser-title">
      <div className="startup-chooser-panel w-[min(560px,100%)] flex flex-col items-center gap-lg text-center">
        <h1 className="m-0 text-app-text text-3xl font-medium leading-tight" id="startup-chooser-title">Choose your starting screen</h1>
        <p className="max-w-[44ch] m-0 text-app-secondary text-lg leading-normal">
          Arc opens on the screen you pick. You can switch anytime from the
          title bar or with Ctrl+Shift+A.
        </p>
        <div className="startup-chooser-options w-full grid grid-cols-2 gap-lg mt-sm max-sm:grid-cols-1">
          <Button
            variant="secondary"
            className="startup-chooser-choice min-h-[112px] justify-start p-xl text-left whitespace-normal"
            disabled={pending !== null}
            loading={pending === "editor"}
            onClick={() => onChoose("editor")}
          >
            <Code2 size={20} />
            <span className="startup-chooser-choice-copy min-w-0 flex flex-col gap-xs">
              <span className="startup-chooser-choice-title text-app-text text-xl font-medium leading-tight">Editor</span>
              <span className="startup-chooser-choice-description text-app-secondary text-md font-normal leading-normal">
                Files, terminals, and editor panels
              </span>
            </span>
          </Button>
          <Button
            variant="secondary"
            className="startup-chooser-choice min-h-[112px] justify-start p-xl text-left whitespace-normal"
            disabled={pending !== null}
            loading={pending === "agents"}
            onClick={() => onChoose("agents")}
          >
            <MessagesSquare size={20} />
            <span className="startup-chooser-choice-copy min-w-0 flex flex-col gap-xs">
              <span className="startup-chooser-choice-title text-app-text text-xl font-medium leading-tight">Agents</span>
              <span className="startup-chooser-choice-description text-app-secondary text-md font-normal leading-normal">
                Projects and chats
              </span>
            </span>
          </Button>
        </div>
        {error ? (
          <div className="startup-chooser-error w-full flex items-center justify-between gap-sm px-lg py-sm border border-[color-mix(in_srgb,var(--app-error)_45%,var(--app-border))] rounded-lg bg-[color-mix(in_srgb,var(--app-error)_12%,var(--app-surface))] text-app-text text-md text-left" role="alert">
            <span>{error}</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending !== null}
              onClick={onRetry}
            >
              Try again
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
