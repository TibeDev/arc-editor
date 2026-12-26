import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useAnchoredPopover } from "../../../ui";
import "./ThemeColorPicker.css";

function rgbFromHex(hex: string) {
  const value = hex.slice(1, 7);
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
}

function hsvFromRgb([red, green, blue]: number[]) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }
  return { h: (hue + 360) % 360, s: max ? delta / max : 0, v: max };
}

function rgbFromHsv({ h, s, v }: { h: number; s: number; v: number }) {
  const chroma = v * s;
  const segment = h / 60;
  const x = chroma * (1 - Math.abs(segment % 2 - 1));
  const match = v - chroma;
  const rgb = segment < 1 ? [chroma, x, 0]
    : segment < 2 ? [x, chroma, 0]
      : segment < 3 ? [0, chroma, x]
        : segment < 4 ? [0, x, chroma]
          : segment < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return rgb.map((channel) => Math.round((channel + match) * 255));
}

function hexWithRgb(hex: string, rgb: number[]) {
  return `#${rgb.map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, "0")).join("")}${hex.length === 9 ? hex.slice(7) : ""}`;
}

export default function ThemeColorPicker({ label, value, onChange, onOpenChange, disabled = false, align = "end" }: { label: string; value: string; onChange: (value: string) => void; onOpenChange?: (open: boolean) => void; disabled?: boolean; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const [opensAbove, setOpensAbove] = useState(false);
  const [hexEdit, setHexEdit] = useState<{ value: string; draft: string } | null>(null);
  const hexDraft =
    hexEdit && hexEdit.value === value ? hexEdit.draft : value.slice(0, 7);
  const setHexDraft = (draft: string) => setHexEdit({ value, draft });
  const [hsvEdit, setHsvEdit] = useState<{
    value: string;
    hsv: ReturnType<typeof hsvFromRgb>;
  } | null>(null);
  const hsv =
    hsvEdit && hsvEdit.value === value
      ? hsvEdit.hsv
      : hsvFromRgb(rgbFromHex(value));
  const setHsv = (next: ReturnType<typeof hsvFromRgb>) =>
    setHsvEdit({ value, hsv: next });
  const anchor = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  useAnchoredPopover({
    active: open && !disabled,
    popoverRef: popover,
    anchorRef: anchor,
    placement: opensAbove
      ? align === "start" ? "top-start" : "top-end"
      : align === "start" ? "bottom-start" : "bottom-end",
  });
  useLayoutEffect(() => {
    if (!open || !anchor.current || !popover.current) return;
    const scrollContainer = anchor.current.closest<HTMLElement>(".settings-scroll, .theme-maker-scroll, .bw-scroll, .arc-plugin-scroll");
    if (!scrollContainer) return;
    const updatePlacement = () => {
      const anchorElement = anchor.current;
      const popoverElement = popover.current;
      if (!anchorElement || !popoverElement) return;
      const anchorBounds = anchorElement.getBoundingClientRect();
      const scrollBounds = scrollContainer.getBoundingClientRect();
      const popoverHeight = popoverElement.getBoundingClientRect().height;
      const spaceBelow = scrollBounds.bottom - anchorBounds.bottom;
      const spaceAbove = anchorBounds.top - scrollBounds.top;
      setOpensAbove(spaceBelow < popoverHeight && spaceAbove > spaceBelow);
    };
    updatePlacement();
    scrollContainer.addEventListener("scroll", updatePlacement);
    window.addEventListener("resize", updatePlacement);
    return () => {
      scrollContainer.removeEventListener("scroll", updatePlacement);
      window.removeEventListener("resize", updatePlacement);
    };
  }, [open]);
  const updateSv = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const next = {
      ...hsv,
      s: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      v: 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
    setHsv(next);
    onChange(hexWithRgb(value, rgbFromHsv(next)));
  };
  const updateHue = (h: number) => {
    const next = { ...hsv, h };
    setHsv(next);
    onChange(hexWithRgb(value, rgbFromHsv(next)));
  };
  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  return <div className="theme-color-picker relative flex justify-center">
    <div ref={anchor} className={`theme-color-anchor relative inline-flex ${opensAbove ? "opens-above" : ""}`} onMouseLeave={() => changeOpen(false)}>
      <button type="button" className="theme-color-swatch p-0 border rounded-sm ring-1 ring-app-overlay cursor-pointer" aria-label={`Change ${label} color`} aria-expanded={open} disabled={disabled} style={{ backgroundColor: value.slice(0, 7), borderColor: "#ffffff70" }} onClick={() => changeOpen(!open)} />
      {open && !disabled && <div ref={popover} popover="manual" className={`theme-color-popover absolute z-popover right-0 p-lg border border-app-border rounded-sm bg-app-raised text-app-text shadow-md before:absolute before:inset-x-0 before:h-sm ${opensAbove ? "top-auto bottom-2xl before:top-auto before:-bottom-sm" : "top-2xl before:-top-sm"}`}>
      <strong className="block mb-sm text-app-secondary text-sm capitalize">{label}</strong>
      <label className="theme-picker-hex grid items-center gap-sm my-sm mx-0 text-app-muted text-xs">Hex<input className="col-start-2 col-span-2 w-full h-control-sm px-sm py-0 border border-app-border rounded-xs bg-app-input text-app-text font-ui text-sm" value={hexDraft} spellCheck={false} onChange={(event) => {
        setHexDraft(event.target.value);
        if (/^#[0-9a-f]{6}$/i.test(event.target.value)) onChange(`${event.target.value}${value.length === 9 ? value.slice(7) : ""}`);
      }} /></label>
      <div className="theme-picker-sv relative w-full my-sm border border-app-border rounded-xs overflow-hidden touch-none cursor-crosshair before:absolute before:inset-0 before:pointer-events-none after:absolute after:inset-0 after:pointer-events-none" role="group" aria-label="Saturation and brightness" style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }} onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); updateSv(event); }} onPointerMove={(event) => { if (event.buttons) updateSv(event); }}>
        <i className="theme-picker-marker absolute w-lg h-lg border-2 border-app-text rounded-circle ring-1 ring-app-overlay -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <label className="theme-picker-hue grid items-center gap-sm text-app-muted text-xs"><span>Hue</span><input className="w-full min-w-0 h-lg my-xs mx-0 border-0 rounded-lg appearance-none cursor-pointer" aria-label="Hue" type="range" min="0" max="360" value={Math.round(hsv.h)} onChange={(event) => updateHue(Number(event.target.value))} /></label>
      <button type="button" className="theme-picker-done w-full h-control-sm flex items-center justify-center gap-sm mt-sm px-sm py-0 border border-app-border rounded-xs bg-app-selected text-app-text font-ui text-xs hover:bg-app-hover" onClick={() => changeOpen(false)}>Done</button>
      </div>}
    </div>
  </div>;
}
