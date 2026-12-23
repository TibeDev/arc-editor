import arcLogo from "../assets/brand/arc-logo.svg";
import arcLogoDark from "../assets/brand/arc-logo-dark.svg";
import arcMark from "../assets/brand/arc-mark.svg";
import arcMarkDark from "../assets/brand/arc-mark-dark.svg";
import type { ThemeDefinition } from "../lib/settings";

export function brandAssets(lightSurface: boolean) {
  return lightSurface
    ? { mark: arcMark, logo: arcLogo }
    : { mark: arcMarkDark, logo: arcLogoDark };
}

function channel(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function isLightTheme(
  theme: Pick<ThemeDefinition, "colors">,
): boolean {
  const match = /^#([\da-f]{6})(?:[\da-f]{2})?$/i.exec(
    theme.colors.background.trim(),
  );
  if (!match) return false;
  const channels = [0, 2, 4].map((offset) =>
    Number.parseInt(match[1].slice(offset, offset + 2), 16),
  );
  const luminance =
    0.2126 * channel(channels[0]) +
    0.7152 * channel(channels[1]) +
    0.0722 * channel(channels[2]);
  return luminance > 0.5;
}
