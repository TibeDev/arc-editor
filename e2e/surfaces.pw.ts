import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const surfaces = ["settings", "settings-remote", "github", "plugins", "agents", "build", "app", "gallery"] as const;
const themes = ["classic", "modern", "light"] as const;
const widths = { wide: { width: 1280, height: 800 }, narrow: { width: 760, height: 800 } } as const;

const ignoredConsole = [/Failed to load resource/, /Download the React DevTools/, /arc-dev-fixture\] unmocked command/];

function urlFor(surface: (typeof surfaces)[number], theme: (typeof themes)[number]) {
  if (surface === "gallery") return `/?ui&theme=${theme}`;
  if (surface === "settings-remote") return `/?preview=settings&category=remote&theme=${theme}`;
  return `/?preview=${surface}&theme=${theme}`;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(400);
}

for (const surface of surfaces) {
  for (const theme of themes) {
    if (surface === "gallery" && theme !== "modern") continue;
    for (const [widthName, viewport] of Object.entries(widths)) {
      const name = `${surface}-${theme}-${widthName}`;
      test(name, async ({ page }, testInfo) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => {
          if (message.type() !== "error") return;
          if (ignoredConsole.some((pattern) => pattern.test(message.text()))) return;
          errors.push(message.text());
        });
        await page.route(/^(?!http:\/\/(127\.0\.0\.1|localhost)[:/]).*/, (route) =>
          route.fulfill({ status: 404, body: "" }),
        );
        await page.clock.setFixedTime(new Date("2026-11-30T10:00:00.000Z"));
        await page.setViewportSize(viewport);
        await page.goto(urlFor(surface, theme));
        await settle(page);
        if (testInfo.project.metadata.mode === "visual") {
          await expect(page).toHaveScreenshot(`${name}.png`);
        } else {
          await page.screenshot({ path: `test-results/screens/${name}.png` });
        }
        expect(errors, `console errors on ${name}`).toEqual([]);
      });
    }
  }
}
