import { isTauri } from "@tauri-apps/api/core";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { useCallback, useEffect, useRef } from "react";
import { errorMessage } from "../../lib/errors";
import {
  fetchRegistryIndex,
  parseMarketplaceInstallLink,
} from "../../lib/marketplace";
import type { MarketplaceEntry } from "../../lib/marketplace";

function isMarketplaceInstallUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "arc:" && parsed.hostname === "install";
  } catch {
    return false;
  }
}

export function useMarketplaceDeepLinks({
  openPluginPanel,
  installPlugin,
  installTheme,
  notify,
}: {
  openPluginPanel: () => void;
  installPlugin: (entry: MarketplaceEntry) => Promise<unknown>;
  installTheme: (entry: MarketplaceEntry) => Promise<void>;
  notify: (update: string | ((current: string) => string)) => void;
}) {
  const callbacksRef = useRef({
    openPluginPanel,
    installPlugin,
    installTheme,
    notify,
  });
  const initialHandledRef = useRef(false);

  useEffect(() => {
    callbacksRef.current = {
      openPluginPanel,
      installPlugin,
      installTheme,
      notify,
    };
  }, [openPluginPanel, installPlugin, installTheme, notify]);

  const handleUrl = useCallback(async (url: string) => {
    const link = parseMarketplaceInstallLink(url);
    if (!link) {
      if (isMarketplaceInstallUrl(url)) {
        callbacksRef.current.notify(`Invalid marketplace install link: ${url}`);
      }
      return;
    }
    const {
      openPluginPanel: openPanel,
      installPlugin: installPluginEntry,
      installTheme: installThemeEntry,
      notify: notifyMessage,
    } = callbacksRef.current;
    openPanel();
    try {
      const result = await fetchRegistryIndex();
      const entry = result.index.plugins.find(
        (candidate) => candidate.id === link.id,
      );
      if (!entry) {
        notifyMessage(`Marketplace entry “${link.id}” was not found.`);
        return;
      }
      if (entry.type === "theme") await installThemeEntry(entry);
      else await installPluginEntry(entry);
    } catch (error) {
      notifyMessage(`Could not install marketplace item: ${errorMessage(error)}`);
    }
  }, []);

  useEffect(() => {
    if (!isTauri() || initialHandledRef.current) return;
    initialHandledRef.current = true;
    void getCurrent()
      .then((urls) => {
        for (const url of urls ?? []) void handleUrl(url);
      })
      .catch((error: unknown) => {
        callbacksRef.current.notify(
          `Could not read marketplace link: ${errorMessage(error)}`,
        );
      });
  }, [handleUrl]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void onOpenUrl((urls) => {
      for (const url of urls) void handleUrl(url);
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch((error: unknown) => {
        if (!disposed) {
          callbacksRef.current.notify(
            `Could not listen for marketplace links: ${errorMessage(error)}`,
          );
        }
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [handleUrl]);
}
