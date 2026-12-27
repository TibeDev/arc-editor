import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Inbox, Plus, Search, Trash2, Upload } from "lucide-react";
import "../../styles/tokens.css";
import "../../styles/motion.css";
import "../../styles/styles.css";
import "../../styles/layout-overrides.css";
import "../../styles/app-themes.css";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  IconSwap,
  Input,
  Select,
  Skeleton,
  Spinner,
  ViewSwitch,
  useTransientState,
} from "../index";
import type { ViewMode } from "../ViewSwitch/ViewSwitch";
import { APP_THEMES, BUILTIN_THEMES, DEFAULT_THEME, loadSettings, themeCss } from "../../lib/settings";

function Example({ code }: { code: string }) {
  return <pre className="ui-gallery-example m-0 p-lg overflow-auto border border-app-border rounded-md bg-app-input text-app-secondary text-sm leading-normal">{code}</pre>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ui-gallery-section py-2xl border-b border-app-border">
      <h2 className="mt-0 mb-lg text-app-secondary text-lg">{title}</h2>
      {children}
    </section>
  );
}

export default function UiGallery() {
  const [settings] = useState(() => loadSettings());
  const [dialog, setDialog] = useState<"sm" | "md" | "lg" | "settings" | null>(null);
  const [select, setSelect] = useState("blue");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [iconOn, setIconOn] = useState(false);
  const { active: saved, show: showSaved } = useTransientState();
  const theme =
    BUILTIN_THEMES.find((entry) => entry.id === settings.selectedTheme) ?? DEFAULT_THEME;
  const appTheme = APP_THEMES.find((entry) => entry.id === settings.appTheme) ?? APP_THEMES[0];

  return (
    <>
      <style>{themeCss(theme, settings)}</style>
      <main className={`app-shell ui-gallery block h-auto min-h-screen overflow-auto p-3xl bg-app-canvas text-app-text app-theme-${appTheme.id}`}>
        <header className="ui-gallery-header flex items-start justify-between gap-lg pb-xl border-b border-app-border">
          <div>
            <h1 className="mt-0 mb-xs text-2xl">Arc UI gallery</h1>
            <p className="m-0 text-app-muted text-md">Dev-only. Rendered with the active app and editor theme tokens.</p>
          </div>
          <Badge tone="accent">?ui</Badge>
        </header>

        <Section title="Button">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="primary" loading>Loading</Button>
            <Button variant="secondary" disabled>Disabled</Button>
            <Button variant="primary" size="sm">Small</Button>
          </div>
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <Button variant="secondary" iconOnly aria-label="Add"><Plus size={14} /></Button>
            <Button variant="primary" iconOnly aria-label="Upload"><Upload size={14} /></Button>
          </div>
          <Example code={`<Button variant="primary">Save</Button>\n<Button variant="danger" loading>Saving</Button>\n<Button variant="secondary" iconOnly aria-label="Add"><Plus size={14} /></Button>`} />
        </Section>

        <Section title="IconButton">
          <p className="ui-gallery-note text-app-muted text-sm mb-md">Hover lights the icon only. Icon buttons never change background on hover.</p>
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <IconButton label="Add"><Plus size={15} /></IconButton>
            <IconButton label="Search" variant="secondary"><Search size={15} /></IconButton>
            <IconButton label="Delete" active><Trash2 size={15} /></IconButton>
            <IconButton label="Upload" size="sm"><Upload size={15} /></IconButton>
            <IconButton label="Disabled" disabled><Plus size={15} /></IconButton>
          </div>
          <Example code={`<IconButton label="Add"><Plus size={15} /></IconButton>\n<IconButton label="Delete" variant="secondary" active><Trash2 size={15} /></IconButton>`} />
        </Section>

        <Section title="Input and Field">
          <div className="ui-gallery-grid grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-lg mb-lg">
            <Field label="Repository" hint="Owner/name">
              <Input placeholder="openai/whisper" />
            </Field>
            <Field label="Search">
              <Input type="search" leading={<Search size={15} />} placeholder="Search files" />
            </Field>
            <Field label="Secret" error="Required">
              <Input type="password" invalid placeholder="••••••" />
            </Field>
            <Field label="Disabled">
              <Input disabled value="Read only" readOnly />
            </Field>
          </div>
          <Example code={`<Field label="Repository" hint="Owner/name" error={error}>\n  <Input leading={<Search size={15} />} invalid={invalid} />\n</Field>`} />
        </Section>

        <Section title="Select">
          <div className="ui-gallery-grid grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-lg mb-lg">
            <Field label="Branch">
              <Select
                ariaLabel="Branch"
                value={select}
                onChange={setSelect}
                options={[
                  { value: "blue", label: "feature/unified-ui" },
                  { value: "main", label: "main" },
                  { value: "disabled", label: "Unavailable", disabled: true },
                ]}
              />
            </Field>
            <Field label="Small">
              <Select ariaLabel="Size" size="sm" value="sm" onChange={() => {}} options={[{ value: "sm", label: "Small" }]} />
            </Field>
            <Field label="Invalid" error="Choose a branch">
              <Select ariaLabel="Invalid" invalid value="" onChange={() => {}} options={[{ value: "main", label: "main" }]} placeholder="Select a branch" />
            </Field>
            <Field label="Disabled">
              <Select ariaLabel="Disabled" disabled value="main" onChange={() => {}} options={[{ value: "main", label: "main" }]} />
            </Field>
          </div>
          <Example code={`<Select\n  ariaLabel="Branch"\n  value={branch}\n  onChange={setBranch}\n  options={[{ value: "main", label: "main" }]}\n  invalid={!branch}\n/>`} />
        </Section>

        <Section title="Dialog">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <Button onClick={() => setDialog("sm")}>Small</Button>
            <Button onClick={() => setDialog("md")}>Medium</Button>
            <Button onClick={() => setDialog("lg")}>Large</Button>
            <Button onClick={() => setDialog("settings")}>Settings variant</Button>
          </div>
          <Example code={`<Dialog\n  open={open}\n  title="Remove project?"\n  description="This deletes the worktree."\n  onClose={close}\n  footer={<><Button onClick={close}>Cancel</Button><Button variant="danger" onClick={remove}>Remove</Button></>}\n>\n  <p>Body</p>\n</Dialog>`} />
        </Section>

        <Section title="Badge">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <Badge>Neutral</Badge>
            <Badge tone="accent">Accent</Badge>
            <Badge tone="success" dot>Passing</Badge>
            <Badge tone="warning">Modified</Badge>
            <Badge tone="danger" dot>Failed</Badge>
          </div>
          <Example code={`<Badge tone="success" dot>Passing</Badge>`} />
        </Section>

        <Section title="ViewSwitch">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <ViewSwitch value={viewMode} onChange={setViewMode} />
            <ViewSwitch value="grid" onChange={() => undefined} />
          </div>
          <Example code={`<ViewSwitch value={view} onChange={setView} />`} />
        </Section>

        <Section title="EmptyState">
          <div className="ui-gallery-grid grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-lg mb-lg">
            <EmptyState
              icon={<Inbox size={22} />}
              title="No plugins installed"
              description="Install a plugin or import a ZIP to get started."
              action={<Button variant="primary">Browse marketplace</Button>}
            />
            <EmptyState compact title="No changes" description="Working tree is clean." />
            <EmptyState error title="Could not load" description="Check your network and retry." />
          </div>
          <Example code={`<EmptyState\n  icon={<Inbox size={22} />}\n  title="No plugins installed"\n  description="Install a plugin to get started."\n  action={<Button>Browse marketplace</Button>}\n/>`} />
        </Section>

        <Section title="Card">
          <div className="ui-gallery-grid grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-lg mb-lg">
            <Card header="Identity" actions={<Button size="sm">Edit</Button>} footer={<Button size="sm" variant="ghost">Cancel</Button>}>
              <p>user@example.com</p>
            </Card>
            <Card variant="flat" header="Flat card">Body content</Card>
            <Card variant="danger" header="Danger card" footer={<Button variant="danger" size="sm">Remove</Button>}>
              This action cannot be undone.
            </Card>
          </div>
          <Example code={`<Card header="Identity" actions={<Button size="sm">Edit</Button>} footer={footer}>\n  <p>Body</p>\n</Card>`} />
        </Section>

        <Section title="Menu pattern (CSS only)">
          <div className="ui-menu ui-gallery-menu w-[220px]" role="menu">
            <button type="button" className="ui-menu-item" role="menuitem">New file<span className="ui-menu-shortcut">Ctrl+N</span></button>
            <button type="button" className="ui-menu-item" data-selected="true" role="menuitem">Open</button>
            <button type="button" className="ui-menu-item" role="menuitem" disabled>Disabled</button>
            <div className="ui-menu-separator" role="separator" />
            <button type="button" className="ui-menu-item is-danger" role="menuitem">Delete<span className="ui-menu-shortcut">Del</span></button>
          </div>
          <Example code={`<div className="ui-menu" role="menu">\n  <button className="ui-menu-item" role="menuitem">Open</button>\n  <div className="ui-menu-separator" role="separator" />\n  <button className="ui-menu-item is-danger" role="menuitem">Delete</button>\n</div>`} />
        </Section>

        <Section title="Motion recipes">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <Spinner size="sm" />
            <Spinner />
            <Skeleton width="120px" height="20px" />
            <Button variant="secondary" onClick={() => setIconOn((value) => !value)}>
              <IconSwap stateKey={iconOn ? "on" : "off"}>
                {iconOn ? <Check size={16} /> : <Plus size={16} />}
              </IconSwap>
              {iconOn ? "Done" : "Add"}
            </Button>
            <Button variant="primary" onClick={showSaved}>{saved ? "Saved" : "Save"}</Button>
          </div>
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <div className="ui-motion-panel">Panel recipe</div>
            <div className="ui-motion-banner">Banner recipe</div>
            <div className="ui-motion-list-item">List item recipe</div>
          </div>
          <Example code={`<Spinner size="sm" />
<Skeleton width="120px" height="20px" />
<IconSwap stateKey={on ? "on" : "off"}>{on ? <Check size={16} /> : <Plus size={16} />}</IconSwap>
const { active, show } = useTransientState();`} />
        </Section>
        <Section title="Tailwind tokens">
          <div className="ui-gallery-row flex flex-wrap items-center gap-sm mb-lg">
            <button type="button" className="ui-gallery-token-smoke ui-glass flex items-center gap-sm rounded-lg border border-app-border bg-app-raised p-lg text-md text-app-text shadow-sm z-popover hover:bg-app-hover focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1" data-state="open" aria-expanded="true">
              <span className="text-app-muted">Token utilities</span>
              <span className="font-code text-sm text-app-accent">bg-app-raised</span>
            </button>
          </div>
          <Example code={`<div className="ui-glass flex items-center gap-sm rounded-lg border border-app-border bg-app-raised p-lg text-md text-app-text shadow-sm z-popover hover:bg-app-hover">...</div>`} />
        </Section>

      <Dialog
        open={dialog !== null}
        title={dialog === "settings" ? "Settings variant" : "Dialog title"}
        description="Escape, backdrop click, and focus return follow the shared dialog behavior."
        size={dialog === "settings" ? "lg" : dialog ?? "md"}
        className={dialog === "settings" ? "ui-dialog-settings-demo h-[min(600px,calc(100vh-48px))]" : undefined}
        closeButton
        onClose={() => setDialog(null)}
        footer={<><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button><Button variant="primary" onClick={() => setDialog(null)}>Confirm</Button></>}
      >
        <p>Dialog body content. The panel uses shared tokens and --z-dialog.</p>
      </Dialog>
      </main>
    </>
  );
}
