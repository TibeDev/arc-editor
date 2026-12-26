import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import ShortcutRecorder from "../../components/common/ShortcutRecorder";
import ThemeColorPicker from "../../components/common/ThemeColorPicker/ThemeColorPicker";
import { Select } from "../../ui";
import type { SelectOption } from "../../ui/Select/Select";
import "../../components/settings/common/settings-contract.css";

type PluginControl<P> = { update: (props: Partial<P>) => void; dispose: () => void };

type PluginSelectProps = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
};

type PluginColorPickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

type PluginShortcutProps = {
  value: string;
  ariaLabel: string;
  onChange: (value: string) => void;
};

export type PluginControlsApi = {
  select: (container: HTMLElement, props: PluginSelectProps) => PluginControl<PluginSelectProps>;
  colorPicker: (container: HTMLElement, props: PluginColorPickerProps) => PluginControl<PluginColorPickerProps>;
  shortcut: (container: HTMLElement, props: PluginShortcutProps) => PluginControl<PluginShortcutProps>;
};

function mount<P>(container: HTMLElement, initial: P, render: (props: P) => ReactNode, track: (dispose: () => void) => void): PluginControl<P> {
  const root = createRoot(container);
  let props = initial;
  let live = true;
  const draw = () => { if (live) root.render(render(props)); };
  const dispose = () => {
    if (!live) return;
    live = false;
    queueMicrotask(() => root.unmount());
  };
  draw();
  track(dispose);
  return {
    update: (next) => {
      props = { ...props, ...next };
      draw();
    },
    dispose,
  };
}

/** Arc's own Select, color picker, and shortcut recorder, mounted into plugin-owned DOM. */
export function createPluginControlsApi(track: (dispose: () => void) => void): PluginControlsApi {
  return {
    select: (container, props) => mount(container, props, (current) => (
      <Select value={current.value} options={current.options} onChange={current.onChange} ariaLabel={current.ariaLabel} disabled={current.disabled} />
    ), track),
    colorPicker: (container, props) => mount(container, props, (current) => (
      <ThemeColorPicker label={current.label} value={current.value} onChange={current.onChange} disabled={current.disabled} />
    ), track),
    shortcut: (container, props) => mount(container, props, (current) => (
      <ShortcutRecorder value={current.value} ariaLabel={current.ariaLabel} onChange={current.onChange} />
    ), track),
  };
}
