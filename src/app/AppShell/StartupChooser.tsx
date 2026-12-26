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
    <section className="startup-chooser" aria-labelledby="startup-chooser-title">
      <div className="startup-chooser-panel">
        <h1 id="startup-chooser-title">Choose your starting screen</h1>
        <p>
          Arc opens on the screen you pick. You can switch anytime from the
          title bar or with Ctrl+Shift+A.
        </p>
        <div className="startup-chooser-options">
          <Button
            variant="secondary"
            className="startup-chooser-choice"
            disabled={pending !== null}
            loading={pending === "editor"}
            onClick={() => onChoose("editor")}
          >
            <Code2 size={20} />
            <span className="startup-chooser-choice-copy">
              <span className="startup-chooser-choice-title">Editor</span>
              <span className="startup-chooser-choice-description">
                Files, terminals, and editor panels
              </span>
            </span>
          </Button>
          <Button
            variant="secondary"
            className="startup-chooser-choice"
            disabled={pending !== null}
            loading={pending === "agents"}
            onClick={() => onChoose("agents")}
          >
            <MessagesSquare size={20} />
            <span className="startup-chooser-choice-copy">
              <span className="startup-chooser-choice-title">Agents</span>
              <span className="startup-chooser-choice-description">
                Projects and chats
              </span>
            </span>
          </Button>
        </div>
        {error ? (
          <div className="startup-chooser-error" role="alert">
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
