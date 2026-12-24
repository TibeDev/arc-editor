import { useEffect, useState } from "react";
import { fetchMarketplaceReadme, fetchThemeColors } from "../../../lib/marketplace";
import type { MarketplaceEntry, MarketplaceReadme, ThemeColors } from "../../../lib/marketplace";

export function useMarketplaceDetail(entry: MarketplaceEntry) {
  const isTheme = entry.type === "theme";
  const [themeAttempt, setThemeAttempt] = useState(0);
  const [themeLoading, setThemeLoading] = useState(isTheme);
  const [themeColors, setThemeColors] = useState<ThemeColors | null>(null);
  const [themeFailed, setThemeFailed] = useState(false);
  const [readmeAttempt, setReadmeAttempt] = useState(0);
  const [readmeLoading, setReadmeLoading] = useState(!isTheme);
  const [readme, setReadme] = useState<MarketplaceReadme | null>(null);
  const [readmeFailed, setReadmeFailed] = useState(false);

  useEffect(() => {
    if (!isTheme) return;
    let cancelled = false;
    fetchThemeColors(entry)
      .then((colors) => {
        if (!cancelled) setThemeColors(colors);
      })
      .catch(() => {
        if (!cancelled) setThemeFailed(true);
      })
      .finally(() => {
        if (!cancelled) setThemeLoading(false);
      });
    return () => { cancelled = true; };
  }, [entry, isTheme, themeAttempt]);

  useEffect(() => {
    if (isTheme) return;
    let cancelled = false;
    fetchMarketplaceReadme(entry)
      .then((result) => {
        if (!cancelled) setReadme(result);
      })
      .catch(() => {
        if (!cancelled) setReadmeFailed(true);
      })
      .finally(() => {
        if (!cancelled) setReadmeLoading(false);
      });
    return () => { cancelled = true; };
  }, [entry, isTheme, readmeAttempt]);

  const retryTheme = () => {
    setThemeFailed(false);
    setThemeLoading(true);
    setThemeAttempt((attempt) => attempt + 1);
  };

  const retryReadme = () => {
    setReadmeFailed(false);
    setReadmeLoading(true);
    setReadmeAttempt((attempt) => attempt + 1);
  };

  return {
    isTheme,
    themeLoading,
    themeColors,
    themeFailed,
    readmeLoading,
    readme,
    readmeFailed,
    retryTheme,
    retryReadme,
  };
}
