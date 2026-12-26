import { FolderPlus, Github } from "lucide-react";
import { Button, Dialog } from "../../../ui";

export default function AddProjectDialog({
  onLocal,
  onGithub,
  onClose,
}: {
  onLocal: () => void;
  onGithub: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      title="Add project"
      size="sm"
      className="agents-add-project-dialog"
      closeButton
      onClose={onClose}
      footer={<Button variant="ghost" onClick={onClose}>Cancel</Button>}
    >
      <div className="agents-add-project-choices flex flex-col gap-lg">
        <Button variant="secondary" className="agents-add-project-choice flex! items-center gap-lg w-full p-xl! border border-app-border rounded-lg! bg-app-raised text-app-text text-left [html_&]:enabled:hover:bg-app-hover [&_.ui-button-content]:w-full [&_.ui-button-content]:gap-lg" onClick={onLocal}>
          <FolderPlus size={20} />
          <span className="flex flex-col gap-0.5">
            <strong className="text-xl">Local project</strong>
            <small className="text-app-muted text-lg">Open a folder on this computer.</small>
          </span>
        </Button>
        <Button variant="secondary" className="agents-add-project-choice flex! items-center gap-lg w-full p-xl! border border-app-border rounded-lg! bg-app-raised text-app-text text-left [html_&]:enabled:hover:bg-app-hover [&_.ui-button-content]:w-full [&_.ui-button-content]:gap-lg" onClick={onGithub}>
          <Github size={20} />
          <span className="flex flex-col gap-0.5">
            <strong className="text-xl">Clone from GitHub</strong>
            <small className="text-app-muted text-lg">Choose a repository and clone it.</small>
          </span>
        </Button>
      </div>
    </Dialog>
  );
}
