import { useMemo, useRef, useState } from "react";
import { AlignLeft, ArrowLeft, ArrowRight, Bot, Check, Copy, Download, FolderOpen, Info, Layers, LayoutPanelTop, ListChecks, LoaderCircle, MessageSquareText, Moon, Network, Palette, PanelRight, PanelsTopLeft, PlugZap, Puzzle, Rocket, Sparkles, StickyNote, Sun, SwatchBook, Terminal, Type, WandSparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import ThemeColorPicker from "../common/ThemeColorPicker/ThemeColorPicker";
import {
  freeAiPrompt,
  freeAiPromptFile,
} from "../../lib/agent/kit";
import { APP_THEME_BASES, APP_THEME_TRAITS, PLUGIN_NEEDS, PLUGIN_SURFACES, THEME_BASES, THEME_SEED_KEYS, appThemeBrief, artifactPath, emptyAppThemeAnswers, emptyPluginAnswers, emptyThemeAnswers, pluginBrief, slug, themeBrief, themeSeed } from '../../lib/agent/builders';
import type { AppThemeAnswers, BuilderTarget, PluginAnswers, ThemeAnswers } from '../../lib/agent/builders';
import type { ThemeColors } from "../../lib/settings";
import { MOTION_HOLD_MS } from "../../lib/motion";
import { Button, Input } from "../../ui";

export type BuilderLaunch = {
  target: BuilderTarget;
  id: string;
  brief: string;
  output: string;
};

const COLOR_LABELS: Partial<Record<keyof ThemeColors, string>> = {
  background: "Window",
  editor: "Editor",
  text: "Body text",
  function: "Accent",
  keyword: "Keywords",
  string: "Strings",
};

const BW_ROOT = "bw-root relative overflow-hidden flex-1 min-w-0 min-h-0 flex flex-col bg-app-canvas text-app-text text-lg";
const BW_HEADER = "bw-header relative z-content h-[calc(var(--space-3xl)_+_var(--space-xl))] flex-none flex items-center justify-start gap-sm px-xl border-b border-app-border bg-app-surface text-app-secondary";
const BW_SCROLL = "bw-scroll relative z-content flex-1 min-h-0 flex overflow-y-auto overflow-x-hidden px-3xl py-2xl scrollbar-thin scrollbar-thumb-[color-mix(in_srgb,var(--app-muted)_45%,transparent)] scrollbar-track-transparent";
const BW_QUESTION = "bw-question ui-motion-panel m-auto w-full flex flex-col gap-xl";
const BW_LIST = "bw-list scrollbar-thin scrollbar-thumb-[color-mix(in_srgb,var(--app-muted)_45%,transparent)] scrollbar-track-transparent max-h-[calc(var(--space-3xl)*10)] overflow-y-auto overflow-x-hidden p-0.5 rounded-lg";
const BW_OPTIONS = "bw-options flex flex-wrap justify-center gap-sm";
const BW_OPTIONS_TARGET = "bw-options bw-options-target grid grid-cols-[repeat(auto-fit,minmax(calc(var(--space-3xl)*5_+_var(--space-xl)_+_var(--space-xs)),1fr))] gap-sm";
const BW_STACK = "bw-stack flex flex-col gap-sm";
const BW_DISABLED = "bw-disabled opacity-45 grayscale pointer-events-none transition duration-(--duration-base) ease-standard";
const BW_FOOTER = "bw-footer relative z-content h-[calc(var(--space-3xl)_+_var(--space-xl)_+_var(--space-xs))] flex-none flex items-center gap-lg px-xl border-t border-app-border bg-app-raised";
const BW_COLOR = "bw-color flex items-center gap-sm p-sm min-w-0 bg-app-raised border border-app-border-subtle rounded-xl [&_.theme-color-swatch]:transition-transform [&_.theme-color-swatch]:duration-(--duration-fast) [&_.theme-color-swatch]:ease-standard [&_.theme-color-picker]:animate-none! [&_.theme-color-picker_*]:animate-none!";
const BW_COLORS = "bw-colors grid grid-cols-[repeat(auto-fill,minmax(calc(var(--space-3xl)*6_+_var(--space-2xl)_+_var(--space-xs)),1fr))] gap-sm";
const BW_REVIEW = "bw-review flex flex-col gap-lg";
const BW_REVIEW_GRID = "bw-review-grid grid grid-cols-[repeat(auto-fit,minmax(calc(var(--space-3xl)*4_+_var(--space-2xl)_-_2px),1fr))] gap-sm";
const BW_REVIEW_ITEM = "flex items-center gap-sm min-w-0 p-sm bg-app-raised border border-app-border-subtle rounded-xl";
const BW_REVIEW_TEXT = "overflow-hidden text-ellipsis whitespace-nowrap text-md";
const BW_REVIEW_CODE = [BW_REVIEW_TEXT, "text-app-muted"].join(" ");
const BW_FREE_ACTIONS = "bw-free-actions flex flex-wrap justify-center gap-sm";
const BW_NOTE_COMMON = "flex items-center gap-sm px-lg py-sm rounded-xl leading-[calc(var(--leading-normal)_-_0.05)]";
const BW_ERROR = "bw-error bg-[color-mix(in_srgb,var(--app-error)_12%,transparent)] border border-[color-mix(in_srgb,var(--app-error)_35%,transparent)] text-app-error";
const BW_NOTE = "bw-note bg-[color-mix(in_srgb,var(--app-text)_5%,transparent)] border border-app-border text-app-secondary";
const BW_SUCCESS = "bw-success bg-[color-mix(in_srgb,var(--app-success)_10%,transparent)] border border-[color-mix(in_srgb,var(--app-success)_30%,transparent)] text-app-success";
const BW_INPUT_FIELD = "bw-input bw-input-large ui-motion-field w-full box-border px-xl py-lg [&.bw-input]:rounded-lg bg-app-raised border border-app-border text-app-text font-ui text-xl leading-normal resize-none overflow-y-auto overflow-x-hidden placeholder:text-app-muted focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 focus-visible:border-app-focus-ring";
const BW_TEXTAREA_BASE = "bw-input ui-motion-field w-full box-border px-lg py-sm rounded-lg bg-app-raised border border-app-border text-app-text leading-normal resize-none overflow-y-auto overflow-x-hidden placeholder:text-app-muted focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 focus-visible:border-app-focus-ring";
const BW_BTN_COMMON = "bw-btn inline-flex items-center gap-sm px-lg py-sm border font-ui [&.bw-btn]:rounded-xl [&.bw-btn]:text-lg";
const BW_BTN_PRIMARY = [BW_BTN_COMMON, "bw-btn-primary [&.bw-btn-primary]:border-app-accent [&.bw-btn-primary]:bg-app-accent [&.bw-btn-primary]:text-app-canvas font-medium [&.bw-btn-primary]:enabled:hover:bg-app-accent-strong [&.bw-btn-primary]:enabled:active:bg-[color-mix(in_srgb,var(--app-accent)_76%,var(--app-overlay))] [&.bw-btn-primary]:disabled:opacity-50 [&.bw-btn-primary]:disabled:cursor-default"].join(" ");
const BW_BTN_SECONDARY = [BW_BTN_COMMON, "bw-btn-secondary [&.bw-btn-secondary]:border-app-border [&.bw-btn-secondary]:bg-app-raised [&.bw-btn-secondary]:text-app-text font-normal [&.bw-btn-secondary]:hover:bg-app-hover [&.bw-btn-secondary]:disabled:cursor-pointer"].join(" ");
const BW_BTN_GHOST_IDLE = [BW_BTN_COMMON, "bw-btn-ghost self-center [&.bw-btn-ghost]:border-app-border [&.bw-btn-ghost]:bg-transparent [&.bw-btn-ghost]:text-app-secondary font-normal [&.bw-btn-ghost]:hover:bg-app-hover [&.bw-btn-ghost]:hover:text-app-text [&.bw-btn-ghost]:disabled:cursor-pointer"].join(" ");
const BW_BTN_GHOST_ACTIVE = [BW_BTN_COMMON, "bw-btn-ghost active self-center [&.bw-btn-ghost]:border-app-accent [&.bw-btn-ghost]:bg-app-selected [&.bw-btn-ghost]:text-app-text font-normal [&.bw-btn-ghost]:hover:border-app-accent [&.bw-btn-ghost]:hover:bg-app-selected [&.bw-btn-ghost]:hover:text-app-text [&.bw-btn-ghost]:disabled:cursor-pointer"].join(" ");
const BW_OPTION_COMMON = "bw-option [&.bw-option]:flex [&.bw-option]:text-lg font-normal [&.bw-option]:rounded-lg items-center gap-sm min-w-0 border cursor-pointer font-ui [&.bw-option]:disabled:cursor-default [&.bw-option]:enabled:hover:bg-app-hover [&.bw-option]:enabled:hover:text-app-text [&.bw-option]:enabled:hover:active:bg-app-hover [&_.ui-button-content]:w-full";
const BW_OPTION_IDLE = "aria-[pressed=false]:border-app-border-subtle aria-[pressed=false]:bg-app-raised aria-[pressed=false]:text-app-secondary p-lg max-w-[calc(var(--space-3xl)*8_-_var(--space-xl))] text-left [&.bw-option]:enabled:active:bg-app-raised";
const BW_OPTION_ACTIVE = "active aria-pressed:border-app-accent aria-pressed:bg-app-selected aria-pressed:text-app-text p-lg max-w-[calc(var(--space-3xl)*8_-_var(--space-xl))] text-left [&.bw-option]:enabled:active:bg-app-selected";
const BW_OPTION_IDLE_CLASS = [BW_OPTION_COMMON, BW_OPTION_IDLE].join(" ");
const BW_OPTION_ACTIVE_CLASS = [BW_OPTION_COMMON, BW_OPTION_ACTIVE].join(" ");
const BW_OPTION_TARGET = "bw-target flex-col justify-center [&.bw-option]:min-h-[calc(var(--space-3xl)*3_+_var(--space-lg)_+_2px)] [&.bw-option]:p-2xl max-w-none text-center [&_.ui-button-content]:flex-col [&_.ui-button-content]:items-center [&_.ui-button-content]:justify-center";
const BW_TARGET_IDLE = [BW_OPTION_COMMON, BW_OPTION_TARGET, "border-app-border-subtle bg-app-raised text-app-text [&.bw-option]:enabled:active:bg-app-raised"].join(" ");
const BW_TARGET_ACTIVE = [BW_OPTION_COMMON, BW_OPTION_TARGET, "active aria-pressed:border-app-accent aria-pressed:bg-app-selected aria-pressed:text-app-text [&.bw-option]:enabled:active:bg-app-selected"].join(" ");
const BW_SWATCHES = "bw-swatches inline-flex flex-none rounded-md overflow-hidden border border-app-border";
const BW_SWATCH_ITEM = "w-[calc(var(--space-lg)_+_1px)] h-[calc(var(--space-xl)_+_var(--space-xs))]";
const BW_REVIEW_LABEL = "bw-label m-0 text-app-secondary text-md font-medium";

function bwTextareaClass(brief = false) {
  return [BW_TEXTAREA_BASE, brief ? "bw-brief font-code text-md" : "font-ui text-lg"].join(" ");
}

type QuestionId =
  | "target"
  | "name"
  | "purpose"
  | "behavior"
  | "surfaces"
  | "needs"
  | "panelDetails"
  | "commands"
  | "networkUrl"
  | "files"
  | "acceptance"
  | "mode"
  | "mood"
  | "base"
  | "colors"
  | "feel"
  | "appBase"
  | "traits"
  | "notes"
  | "review";

const META: Record<QuestionId, { icon: LucideIcon; title: string }> = {
  target: { icon: Sparkles, title: "What do you want to make?" },
  name: { icon: Type, title: "Name it" },
  purpose: { icon: MessageSquareText, title: "What does it do in one line?" },
  behavior: { icon: AlignLeft, title: "Describe the behavior" },
  surfaces: { icon: LayoutPanelTop, title: "Where should it appear?" },
  needs: { icon: PlugZap, title: "What does it need?" },
  panelDetails: { icon: PanelRight, title: "Describe the panel" },
  commands: { icon: Terminal, title: "Which commands should it run?" },
  networkUrl: { icon: Network, title: "Which network service?" },
  files: { icon: FolderOpen, title: "Which files does it touch?" },
  acceptance: { icon: ListChecks, title: "How do we know it works?" },
  mode: { icon: Moon, title: "Dark or light?" },
  mood: { icon: Palette, title: "How should it feel?" },
  base: { icon: Layers, title: "Start from a base" },
  colors: { icon: SwatchBook, title: "Pick seed colors" },
  feel: { icon: Palette, title: "How should the app feel?" },
  appBase: { icon: Layers, title: "Start from a base" },
  traits: { icon: ListChecks, title: "Pick presentation traits" },
  notes: { icon: StickyNote, title: "Anything else?" },
  review: { icon: Rocket, title: "Review and launch" },
};

const MODES = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
] as const;

const TARGETS = {
  plugin: { label: "Plugin", icon: Puzzle, namePlaceholder: "Live CSS Preview", empty: emptyPluginAnswers },
  theme: { label: "Theme", icon: Palette, namePlaceholder: "Copper Dusk", empty: emptyThemeAnswers },
  "app-theme": { label: "App theme", icon: PanelsTopLeft, namePlaceholder: "Square Slate", empty: emptyAppThemeAnswers },
} satisfies Record<BuilderTarget, { label: string; icon: LucideIcon; namePlaceholder: string; empty: () => unknown }>;

export default function BuildWizard({
  initialTarget,
  onLaunch,
  onCreateStarter,
}: {
  initialTarget?: BuilderTarget;
  onLaunch: (launch: BuilderLaunch) => Promise<void> | void;
  onCreateStarter?: (answers: AppThemeAnswers) => Promise<void> | void;
}) {
  const [target, setTarget] = useState<BuilderTarget | null>(initialTarget ?? null);
  const [step, setStep] = useState(initialTarget ? 1 : 0);
  const [plugin, setPlugin] = useState<PluginAnswers>(emptyPluginAnswers);
  const [theme, setTheme] = useState<ThemeAnswers>(emptyThemeAnswers);
  const [appTheme, setAppTheme] = useState<AppThemeAnswers>(emptyAppThemeAnswers);
  const [briefDraft, setBriefDraft] = useState("");
  const [error, setError] = useState("");
  const [errorQuestion, setErrorQuestion] = useState<string>("");
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [starterSaved, setStarterSaved] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [savedPrompt, setSavedPrompt] = useState(false);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const savingPromptRef = useRef(false);

  const name = target === "plugin" ? plugin.name : target === "app-theme" ? appTheme.name : theme.name;
  const id = useMemo(() => slug(name || target || "item"), [name, target]);
  const output = target ? artifactPath(target, id) : "";


  const questions = useMemo<QuestionId[]>(() => {
    const list: QuestionId[] = ["target"];
    if (!target) return list;
    if (target === "theme") {
      return [...list, "name", "mode", "mood", "base", "colors", "notes", "review"];
    }
    if (target === "app-theme") {
      return [...list, "name", "feel", "appBase", "traits", "notes", "review"];
    }
    list.push("name", "purpose", "behavior", "surfaces", "needs");
    if (plugin.surfaces.includes("panel")) list.push("panelDetails");
    if (plugin.needs.includes("terminal") || plugin.needs.includes("process")) list.push("commands");
    if (plugin.needs.includes("network")) list.push("networkUrl");
    if (plugin.needs.includes("files")) list.push("files");
    list.push("acceptance", "review");
    return list;
  }, [target, plugin.surfaces, plugin.needs]);

  const index = Math.min(step, questions.length - 1);
  const current = questions[index];

  const updatePlugin = (patch: Partial<PluginAnswers>) => {
    setPlugin((current) => ({ ...current, ...patch }));
    if (patch.name !== undefined) clearQuestionError("name", patch.name);
    if (patch.purpose !== undefined) clearQuestionError("purpose", patch.purpose);
    setLaunched(false);
  };
  const updateTheme = (patch: Partial<ThemeAnswers>) => {
    setTheme((current) => ({ ...current, ...patch }));
    if (patch.name !== undefined) clearQuestionError("name", patch.name);
    if (patch.mood !== undefined) clearQuestionError("mood", patch.mood);
    setLaunched(false);
  };
  const updateAppTheme = (patch: Partial<AppThemeAnswers>) => {
    setAppTheme((current) => ({ ...current, ...patch }));
    if (patch.name !== undefined) clearQuestionError("name", patch.name);
    if (patch.feel !== undefined) clearQuestionError("feel", patch.feel);
    setLaunched(false);
    setStarterSaved(false);
  };
  const toggleList = (key: "surfaces" | "needs", value: string) => {
    setPlugin((current) => ({
      ...current,
      needsAuto: key === "needs" ? false : current.needsAuto,
      [key]: current[key].includes(value)
        ? current[key].filter((entry) => entry !== value)
        : [...current[key], value],
    }));
    setLaunched(false);
  };

  const chooseTarget = (next: BuilderTarget) => {
    setTarget(next);
    setError("");
    setErrorQuestion("");
    setLaunched(false);
    setStep(1);
  };

  const validate = (question: QuestionId): string => {
    if (question === "name" && !name.trim()) return "Name is required.";
    if (question === "purpose" && !plugin.purpose.trim()) return "Purpose is required.";
    if (question === "mood" && !theme.mood.trim()) return "Mood is required.";
    if (question === "feel" && !appTheme.feel.trim()) return "Feel is required.";
    return "";
  };

  const clearQuestionError = (question: QuestionId, value: string) => {
    if (errorQuestion !== question || !value.trim()) return;
    setError("");
    setErrorQuestion("");
  };

  const goNext = () => {
    if (index >= questions.length - 1) return;
    const failure = validate(current);
    if (failure) {
      setError(failure);
      setErrorQuestion(current);
      return;
    }
    setError("");
    setErrorQuestion("");
    const nextIndex = index + 1;
    if (questions[nextIndex] === "review" && target) {
      setBriefDraft(
        target === "plugin"
          ? pluginBrief(plugin, id)
          : target === "app-theme"
            ? appThemeBrief(appTheme, id)
            : themeBrief(theme, id),
      );
    }
    setStep(nextIndex);
  };

  const goBack = () => {
    if (index === 1) {
      setTarget(null);
      setPlugin(emptyPluginAnswers());
      setTheme(emptyThemeAnswers());
      setAppTheme(emptyAppThemeAnswers());
      setBriefDraft("");
      setLaunched(false);
      setError("");
      setStep(0);
      return;
    }
    setError("");
    setStep(Math.max(0, index - 1));
  };

  const copyFreePrompt = async () => {
    if (!target) return;
    const prompt = freeAiPrompt(target, briefDraft);
    try {
      await writeText(prompt);
    } catch {
      try {
        await navigator.clipboard.writeText(prompt);
      } catch (error_) {
        setError(String(error_));
        setErrorQuestion("");
        return;
      }
    }
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), MOTION_HOLD_MS);
  };

  const saveFreePrompt = async () => {
    if (!target || savingPromptRef.current) return;
    savingPromptRef.current = true;
    setSavingPrompt(true);
    const content = freeAiPrompt(target, briefDraft);
    const fileName = freeAiPromptFile(target, id);
    try {
      const path = await invoke<string | null>("save_builder_prompt", {
        fileName,
        content,
      });
      if (path) {
        setSavedPrompt(true);
        window.setTimeout(() => setSavedPrompt(false), MOTION_HOLD_MS);
      }
    } catch (error_) {
      setError(String(error_));
      setErrorQuestion("");
    } finally {
      savingPromptRef.current = false;
      setSavingPrompt(false);
    }
  };

  const createStarter = async () => {
    if (!onCreateStarter) return;
    setError("");
    setErrorQuestion("");
    try {
      await onCreateStarter(appTheme);
      setStarterSaved(true);
    } catch (error_) {
      setError(String(error_));
      setErrorQuestion("review");
    }
  };

  const launch = async () => {
    if (!target) return;
    setLaunching(true);
    setError("");
    setErrorQuestion("");
    try {
      await onLaunch({
        target,
        id,
        brief: briefDraft,
        output: artifactPath(target, id),
      });
      setLaunched(true);
    } catch (error_) {
      setError(String(error_));
      setErrorQuestion("");
    } finally {
      setLaunching(false);
    }
  };

  const renderQuestion = (question: QuestionId) => {
    const fieldA11y = {
      id: `bw-field-${question}`,
      "aria-labelledby": "bw-question-title",
      "aria-describedby": error ? "bw-error" : undefined,
    };
    const invalid = Boolean(error) || undefined;
    switch (question) {
      case "target":
        return (
          <div className={BW_OPTIONS_TARGET}>
            {(Object.keys(TARGETS) as BuilderTarget[]).map((id) => {
              const { label, icon: Icon } = TARGETS[id];
              return <Button key={id} className={BW_TARGET_IDLE} onClick={() => chooseTarget(id)}>
                <Icon size={20} className="text-app-secondary" />
                <strong className="text-xl font-medium">{label}</strong>
              </Button>;
            })}
          </div>
        );
      case "name":
        return (
          <Input
            {...fieldA11y}
            invalid={invalid}
            className={BW_INPUT_FIELD}
            value={name}
            onChange={(event) =>
              target === "plugin"
                ? updatePlugin({ name: event.target.value })
                : target === "app-theme"
                  ? updateAppTheme({ name: event.target.value })
                  : updateTheme({ name: event.target.value })
            }
            placeholder={TARGETS[target ?? "plugin"].namePlaceholder}

          />
        );
      case "purpose":
        return (
          <Input
            {...fieldA11y}
            invalid={invalid}
            className={BW_INPUT_FIELD}
            value={plugin.purpose}
            onChange={(event) => updatePlugin({ purpose: event.target.value })}
            placeholder="Preview the current file in a local browser."
          />
        );
      case "behavior":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={plugin.behavior}
            onChange={(event) => updatePlugin({ behavior: event.target.value })}
            rows={7}
            placeholder="Behavior, inputs, outputs, and what happens on errors."
          />
        );
      case "surfaces":
        return (
          <div className={BW_LIST}>
            <div className={BW_OPTIONS}>
              {PLUGIN_SURFACES.map((surface) => {
                const active = plugin.surfaces.includes(surface.id);
                return (
                  <Button
                    type="button"
                    key={surface.id}
                    className={active ? BW_OPTION_ACTIVE_CLASS : BW_OPTION_IDLE_CLASS}
                    aria-pressed={active}
                    onClick={() => toggleList("surfaces", surface.id)}
                  >
                    <span className="flex-1 min-w-0">{surface.label}</span>
                    {active && <Check size={15} className="text-app-accent" />}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      case "needs":
        return (
          <div className={BW_STACK}>
            <div className={BW_LIST}>
              <div className={[BW_OPTIONS, plugin.needsAuto ? BW_DISABLED : ""].filter(Boolean).join(" ")}>
                {PLUGIN_NEEDS.map((need) => {
                  const active = plugin.needs.includes(need.id);
                  return (
                    <Button
                      type="button"
                      key={need.id}
                      className={active ? BW_OPTION_ACTIVE_CLASS : BW_OPTION_IDLE_CLASS}
                      aria-pressed={active}
                      disabled={plugin.needsAuto}
                      onClick={() => toggleList("needs", need.id)}
                    >
                      <span className="flex-1 min-w-0">{need.label}</span>
                      {active && <Check size={15} className="text-app-accent" />}
                    </Button>
                  );
                })}
              </div>
            </div>
            <Button
              type="button"
              className={plugin.needsAuto ? BW_BTN_GHOST_ACTIVE : BW_BTN_GHOST_IDLE}
              onClick={() => {
                setPlugin((current) =>
                  current.needsAuto
                    ? { ...current, needsAuto: false }
                    : { ...current, needs: [], needsAuto: true },
                );
                setLaunched(false);
              }}
            >
              <WandSparkles size={14} />
              I don&apos;t know, choose for me
              {plugin.needsAuto && <Check size={14} />}
            </Button>
          </div>
        );
      case "panelDetails":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={plugin.panelDetails}
            onChange={(event) => updatePlugin({ panelDetails: event.target.value })}
            rows={5}
            placeholder="Buttons, lists, inputs."
          />
        );
      case "commands":
        return (
          <Input
            {...fieldA11y}
            invalid={invalid}
            className={BW_INPUT_FIELD}
            value={plugin.commands}
            onChange={(event) => updatePlugin({ commands: event.target.value })}
            placeholder="npm run dev"
          />
        );
      case "networkUrl":
        return (
          <Input
            {...fieldA11y}
            invalid={invalid}
            className={BW_INPUT_FIELD}
            value={plugin.networkUrl}
            onChange={(event) => updatePlugin({ networkUrl: event.target.value })}
            placeholder="https://api.example.com"
          />
        );
      case "files":
        return (
          <Input
            {...fieldA11y}
            invalid={invalid}
            className={BW_INPUT_FIELD}
            value={plugin.files}
            onChange={(event) => updatePlugin({ files: event.target.value })}
            placeholder="src/, package.json, the active file"
          />
        );
      case "acceptance":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={plugin.acceptance}
            onChange={(event) => updatePlugin({ acceptance: event.target.value })}
            rows={5}
            placeholder="How do we know it works?"
          />
        );
      case "mode":
        return (
          <div className={BW_OPTIONS_TARGET}>
            {MODES.map(({ value, label, icon: Icon }) => {
              const active = theme.mode === value;
              return (
                <Button
                  type="button"
                  key={value}
                  className={active ? BW_TARGET_ACTIVE : BW_TARGET_IDLE}
                  aria-pressed={active}
                  onClick={() => updateTheme({ mode: value })}
                >
                  <Icon size={20} className={active ? "text-app-accent" : "text-app-secondary"} />
                  <strong className="text-xl font-medium">{label}</strong>
                  {active && <Check size={15} className="text-app-accent" />}
                </Button>
              );
            })}
          </div>
        );
      case "mood":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={theme.mood}
            onChange={(event) => updateTheme({ mood: event.target.value })}
            rows={5}
            placeholder="Warm, low-contrast, calm. Copper accents at night."
          />
        );
      case "base":
        return (
          <div className={BW_LIST}>
            <div className={BW_OPTIONS}>
              {THEME_BASES.map((base) => {
                const active = theme.base === base.id;
                const seed = themeSeed(base.id);
                return (
                  <Button
                    type="button"
                    key={base.id}
                    className={active ? BW_OPTION_ACTIVE_CLASS : BW_OPTION_IDLE_CLASS}
                    aria-pressed={active}
                    onClick={() => {
                      setTheme((current) => ({
                        ...current,
                        base: base.id,
                        colors: themeSeed(base.id),
                      }));
                      setLaunched(false);
                    }}
                  >
                    <span className={BW_SWATCHES}>
                      <i className={BW_SWATCH_ITEM} style={{ background: seed.background }} />
                      <i className={BW_SWATCH_ITEM} style={{ background: seed.function }} />
                    </span>
                    <span className="flex-1 min-w-0">{base.label}</span>
                    {active && <Check size={15} className="text-app-accent" />}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      case "colors":
        return (
          <div className={BW_STACK}>
            <div className={[BW_COLORS, theme.autoColors ? BW_DISABLED : ""].filter(Boolean).join(" ")}>
              {THEME_SEED_KEYS.map((key) => (
                <div className={BW_COLOR} key={key}>
                  <span className="flex-1 min-w-0 text-app-secondary">{COLOR_LABELS[key] ?? key}</span>
                  <code className="text-app-muted text-md">{theme.colors[key]}</code>
                  <ThemeColorPicker
                    label={COLOR_LABELS[key] ?? key}
                    value={theme.colors[key] ?? ""}
                    disabled={theme.autoColors}
                    onChange={(value) => {
                      setTheme((current) => ({
                        ...current,
                        autoColors: false,
                        colors: { ...current.colors, [key]: value },
                      }));
                      setLaunched(false);
                    }}
                  />
                </div>
              ))}
            </div>
            <Button
              type="button"
              className={theme.autoColors ? BW_BTN_GHOST_ACTIVE : BW_BTN_GHOST_IDLE}
              onClick={() => {
                setTheme((current) => ({ ...current, autoColors: !current.autoColors }));
                setLaunched(false);
              }}
            >
              <WandSparkles size={14} />
              Choose for me
              {theme.autoColors && <Check size={14} />}
            </Button>
          </div>
        );
      case "feel":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={appTheme.feel}
            onChange={(event) => updateAppTheme({ feel: event.target.value })}
            rows={5}
            placeholder="Compact, square controls with quiet chrome and fast, subtle motion."
          />
        );
      case "appBase":
        return (
          <div className={BW_LIST}>
            <div className={BW_OPTIONS}>
              {APP_THEME_BASES.map((base) => {
                const active = appTheme.base === base.id;
                return (
                  <Button
                    type="button"
                    key={base.id}
                    className={active ? BW_OPTION_ACTIVE_CLASS : BW_OPTION_IDLE_CLASS}
                    aria-pressed={active}
                    onClick={() => updateAppTheme({ base: base.id })}
                  >
                    <span className="flex-1 min-w-0">{base.label}</span>
                    {active && <Check size={15} className="text-app-accent" />}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      case "traits":
        return (
          <div className={BW_OPTIONS}>
            {APP_THEME_TRAITS.map((trait) => {
              const active = appTheme.traits.includes(trait);
              return (
                <Button
                  type="button"
                  key={trait}
                  className={active ? BW_OPTION_ACTIVE_CLASS : BW_OPTION_IDLE_CLASS}
                  aria-pressed={active}
                  onClick={() => {
                    updateAppTheme({
                      traits: active
                        ? appTheme.traits.filter((entry) => entry !== trait)
                        : [...appTheme.traits, trait],
                    });
                  }}
                >
                  <span className="flex-1 min-w-0">{trait}</span>
                  {active && <Check size={15} className="text-app-accent" />}
                </Button>
              );
            })}
          </div>
        );
      case "notes":
        return (
          <textarea
            {...fieldA11y}
            aria-invalid={invalid}
            className={bwTextareaClass()}
            value={target === "app-theme" ? appTheme.notes : theme.notes}
            onChange={(event) =>
              target === "app-theme"
                ? updateAppTheme({ notes: event.target.value })
                : updateTheme({ notes: event.target.value })
            }
            rows={5}
            placeholder={
              target === "app-theme"
                ? "Keep the tree compact. Soften the active tab without moving it."
                : "Avoid pure white text. Accent should work for selection."
            }
          />
        );
      case "review": {
        const targetMeta = TARGETS[target ?? "plugin"];
        const TargetIcon = targetMeta.icon;
        return (
          <div className={BW_REVIEW}>
            <div className={BW_REVIEW_GRID}>
              <div className={BW_REVIEW_ITEM}>
                <TargetIcon size={15} className="flex-none text-app-secondary" />
                <span className={BW_REVIEW_TEXT}>{targetMeta.label}</span>
              </div>
              <div className={BW_REVIEW_ITEM}>
                <Type size={15} className="flex-none text-app-secondary" />
                <span className={BW_REVIEW_TEXT}>{name.trim()}</span>
              </div>
              <div className={BW_REVIEW_ITEM}>
                <FolderOpen size={15} className="flex-none text-app-secondary" />
                <code className={BW_REVIEW_CODE}>{output}</code>
              </div>
              <div className={BW_REVIEW_ITEM}>
                <Bot size={15} className="flex-none text-app-secondary" />
                <span className={BW_REVIEW_TEXT}>Agents chat</span>
              </div>
            </div>
            <div className={[BW_NOTE_COMMON, BW_NOTE].join(" ")}>
              <Info size={15} />
              <span>Launch opens a chat in Agents with these instructions in the composer. Pick a provider and model first, then send.</span>
            </div>
            <label className={BW_REVIEW_LABEL} htmlFor="bw-brief">Prompt brief</label>
            <textarea
              id="bw-brief"
              className={bwTextareaClass(true)}
              value={briefDraft}
              onChange={(event) => setBriefDraft(event.target.value)}
              rows={14}
              spellCheck={false}
            />
            <div className={BW_FREE_ACTIONS}>
              {target === "app-theme" && onCreateStarter && (
                <Button
                  type="button"
                  className={BW_BTN_SECONDARY}
                  onClick={() => void createStarter()}
                >
                  <WandSparkles size={14} />
                  {starterSaved ? "Starter created" : "Create local starter"}
                </Button>
              )}
              <Button
                type="button"
                className={BW_BTN_SECONDARY}
                onClick={() => void copyFreePrompt()}
              >
                <Copy size={14} />
                {copiedPrompt ? "Copied" : "Copy for any AI"}
              </Button>
              <Button
                type="button"
                className={BW_BTN_SECONDARY}
                disabled={savingPrompt}
                onClick={() => void saveFreePrompt()}
              >
                <Download size={14} />
                {savedPrompt ? "Saved" : "Save prompt"}
              </Button>
            </div>
            {launched && (
              <div className={[BW_NOTE_COMMON, BW_SUCCESS].join(" ")}>
                <Check size={15} />
                <span>Chat opened in Agents.</span>
              </div>
            )}
            {starterSaved && (
              <div className={[BW_NOTE_COMMON, BW_SUCCESS].join(" ")}>
                <Check size={15} />
                <span>Starter app theme created and applied.</span>
              </div>
            )}
          </div>
        );
      }
    }
  };

  const MetaIcon = META[current].icon;

  return (
    <div className={BW_ROOT}>
      <header className={BW_HEADER}>
        <Sparkles size={14} className="text-app-secondary" />
        <span className="text-app-text font-medium">Build</span>
      </header>

      <div className={BW_SCROLL}>
        <div
          key={current}
          className={[BW_QUESTION, current === "review" ? "review max-w-[calc(var(--space-3xl)*21_+_var(--space-sm))]" : "max-w-[calc(var(--space-3xl)*17_-_var(--space-xs))]"].join(" ")}
        >
          <div className="bw-qhead flex items-center justify-center gap-sm text-center">
            <MetaIcon size={18} className="text-app-secondary flex-none" />
            <h1 id="bw-question-title" className={["m-0 leading-tight font-medium", current === "review" ? "text-3xl" : "text-2xl"].join(" ")}>{META[current].title}</h1>
          </div>
          {renderQuestion(current)}
          {error && <div className={[BW_NOTE_COMMON, BW_ERROR].join(" ")} id="bw-error" role="alert">{error}</div>}
        </div>
      </div>

      <footer className={BW_FOOTER}>
        <div className="bw-progress absolute -top-px inset-x-0 h-0.5 overflow-hidden">
          <i className="block h-full rounded-r-xs bg-app-accent" style={{ transform: `scaleX(${(index + 1) / questions.length})` }} />
        </div>
        <div className="bw-nav-slot flex flex-1 items-center">
          {index > 0 && (
            <Button className={BW_BTN_SECONDARY} onClick={goBack}>
              <ArrowLeft size={14} />
              Back
            </Button>
          )}
        </div>
        <span className="bw-count text-app-muted text-md tabular-nums">{index + 1} / {questions.length}</span>
        <div className="bw-nav-slot end flex flex-1 items-center justify-end">
          {current === "review" ? (
            <Button
              className={BW_BTN_PRIMARY}
              disabled={launching}
              onClick={() => void launch()}
            >
              {launching ? <LoaderCircle size={14} className="ui-motion-spin" /> : <Rocket size={14} />}
              {launched ? "Launch again" : "Launch"}
            </Button>
          ) : current !== "target" ? (
            <Button className={BW_BTN_PRIMARY} onClick={goNext}>
              Next
              <ArrowRight size={14} />
            </Button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
