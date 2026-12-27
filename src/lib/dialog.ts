import { restoreFocus, trapTabKey } from "./a11y";
import { runMotionExit } from "./motion";
import { buttonClasses } from "../ui/Button/Button";

type DialogButton = {
  label: string;
  value: string;
  primary?: boolean;
  danger?: boolean;
};

type ArcDialogShell = {
  panel: HTMLDivElement;
  actions: HTMLDivElement;
  close: (value: string | null) => void;
  promise: Promise<string | null>;
};

let dialogCounter = 0;

function createArcDialogShell(options: {
  title: string;
  description?: string;
}): ArcDialogShell {
  const id = ++dialogCounter;
  const titleId = `arc-dialog-title-${id}`;
  const descriptionId = `arc-dialog-message-${id}`;
  const trigger = document.activeElement as HTMLElement | null;
  const overlay = document.createElement("div");
  overlay.className = "arc-plugin-overlay arc-dialog-overlay";
  const panel = document.createElement("div");
  panel.className = "arc-plugin-modal arc-dialog";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("tabindex", "-1");
  panel.setAttribute("aria-labelledby", titleId);
  if (options.description !== undefined) panel.setAttribute("aria-describedby", descriptionId);
  const title = document.createElement("div");
  title.className = "arc-dialog-title";
  title.id = titleId;
  title.textContent = options.title;
  panel.append(title);
  if (options.description !== undefined) {
    const message = document.createElement("div");
    message.className = "arc-dialog-message";
    message.id = descriptionId;
    message.textContent = options.description;
    panel.append(message);
  }
  const actions = document.createElement("div");
  actions.className = "arc-dialog-actions";
  panel.append(actions);
  overlay.append(panel);

  const host = document.querySelector<HTMLElement>(".app-shell") ?? document.body;
  const inertTargets: HTMLElement[] = [];
  host.append(overlay);
  for (const candidate of Array.from(host.children)) {
    if (!(candidate instanceof HTMLElement) || candidate === overlay) continue;
    inertTargets.push(candidate);
    candidate.inert = true;
  }

  let resolve!: (value: string | null) => void;
  const promise = new Promise<string | null>((done) => {
    resolve = done;
  });
  let closed = false;
  const close = (value: string | null) => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    for (const target of inertTargets) target.inert = false;
    restoreFocus(trigger);
    resolve(value);
    void runMotionExit(overlay).then(() => overlay.remove());
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(null);
      return;
    }
    trapTabKey(event, panel);
  };
  document.addEventListener("keydown", onKey);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close(null);
  });
  return { panel, actions, close, promise };
}

function addDialogButtons(
  actions: HTMLDivElement,
  buttons: DialogButton[],
  close: (value: string | null) => void,
) {
  for (const button of buttons) {
    const element = document.createElement("button");
    element.type = "button";
    const variant = button.danger ? "danger" : button.primary ? "primary" : "secondary";
    element.className = `${buttonClasses({ variant })}${button.danger ? " arc-dialog-danger" : ""}`;
    element.textContent = button.label;
    element.addEventListener("click", () => close(button.value));
    actions.append(element);
  }
}

export function showArcDialog(options: {
  title: string;
  message: string;
  buttons: DialogButton[];
}): Promise<string | null> {
  const { actions, close, promise } = createArcDialogShell({
    title: options.title,
    description: options.message,
  });
  addDialogButtons(actions, options.buttons, close);
  actions.querySelector("button")?.focus();
  return promise;
}

export function showArcDialogWithCheckbox(options: {
  title: string;
  message: string;
  checkboxLabel: string;
  buttons: DialogButton[];
}): Promise<{ value: string; checked: boolean } | null> {
  const { panel, actions, close, promise } = createArcDialogShell({
    title: options.title,
    description: options.message,
  });
  const label = document.createElement("label");
  label.className = "arc-dialog-checkbox";
  const input = document.createElement("input");
  input.type = "checkbox";
  const text = document.createElement("span");
  text.textContent = options.checkboxLabel;
  label.append(input, text);
  panel.insertBefore(label, actions);
  addDialogButtons(actions, options.buttons, close);
  actions.querySelector("button")?.focus();
  return promise.then((value) =>
    value === null ? null : { value, checked: input.checked },
  );
}

export function showArcPrompt(options: {
  title: string;
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
}): Promise<string | null> {
  const { panel, actions, close, promise } = createArcDialogShell({
    title: options.title,
  });
  const input = document.createElement("input");
  input.className = "arc-dialog-input";
  input.type = "text";
  input.value = options.value ?? "";
  input.placeholder = options.placeholder ?? "";
  input.setAttribute("aria-label", options.title);
  const submit = () => {
    const value = input.value.trim();
    if (value) close(value);
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  });
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = buttonClasses({ variant: "secondary" });
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => close(null));
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = buttonClasses({ variant: "primary" });
  confirm.textContent = options.confirmLabel ?? "Save";
  confirm.addEventListener("click", submit);
  actions.append(cancel, confirm);
  panel.insertBefore(input, actions);
  input.focus();
  input.select();
  return promise;
}
