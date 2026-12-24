import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const themes = ["classic", "modern", "light"] as const;
const surfaces = ["settings", "github", "issues", "plugins", "agents", "build", "app"] as const;
const widths = [1280, 760, 640, 480] as const;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(250);
}

function parseHex(color: string) {
  const match = /^#([\da-f]{6})/i.exec(color.trim());
  if (!match) return null;
  return [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16));
}

function linearChannel(value: number) {
  const unit = value / 255;
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: number[]) {
  return 0.2126 * linearChannel(rgb[0]) + 0.7152 * linearChannel(rgb[1]) + 0.0722 * linearChannel(rgb[2]);
}

function contrast(a: number[], b: number[]) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test("theme tokens keep readable text and visible overlays", async ({ page }) => {
  for (const theme of themes) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/?preview=settings&theme=${theme}`);
    await settle(page);
    const tokens = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>(".app-shell");
      if (!shell) throw new Error("Missing app shell");
      const style = getComputedStyle(shell);
      const read = (name: string) => style.getPropertyValue(name).trim();
      const active = document.querySelector<HTMLElement>(".theme-choice.active");
      const activeStyle = active ? getComputedStyle(active) : null;
      return {
        text: read("--app-text"),
        secondary: read("--app-secondary"),
        muted: read("--app-muted"),
        canvas: read("--app-canvas"),
        surface: read("--app-surface"),
        raised: read("--app-raised"),
        hover: read("--app-hover"),
        selected: read("--app-selected"),
        overlay: read("--app-overlay"),
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        activeBackground: activeStyle?.backgroundColor ?? "",
        activeBorder: activeStyle?.borderColor ?? "",
      };
    });
    const overlayAlpha = Number(/rgba?\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(tokens.overlay)?.[1] ?? "1");
    expect(overlayAlpha, `${theme} overlay alpha`).toBeGreaterThanOrEqual(0.35);
    expect(tokens.bodyBackground, `${theme} body backing`).not.toBe("rgba(0, 0, 0, 0)");
    expect(tokens.activeBackground, `${theme} selected card fill`).not.toBe("rgba(0, 0, 0, 0)");
    expect(tokens.activeBorder, `${theme} selected card border`).not.toBe("rgba(0, 0, 0, 0)");
    for (const token of [tokens.text, tokens.secondary, tokens.muted]) {
      const foreground = parseHex(token);
      expect(foreground, `${theme} token ${token}`).not.toBeNull();
      for (const surface of [tokens.canvas, tokens.surface, tokens.raised, tokens.hover, tokens.selected]) {
        const background = parseHex(surface);
        expect(background, `${theme} surface ${surface}`).not.toBeNull();
        expect(contrast(foreground ?? [], background ?? []), `${theme} ${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test("primary and secondary button states share scale and readable disabled state", async ({ page }) => {
  await page.goto("/?ui");
  await settle(page);
  const metrics = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".ui-gallery-section:first-of-type .action-button"));
    const read = (label: string) => {
      const button = buttons.find((entry) => entry.textContent?.trim() === label);
      if (!button) return null;
      const style = getComputedStyle(button);
      return {
        fontSize: style.fontSize,
        borderRadius: style.borderRadius,
        color: style.color,
        background: style.backgroundColor,
        opacity: style.opacity,
        ariaBusy: button.getAttribute("aria-busy"),
      };
    };
    return {
      primary: read("Primary"),
      secondary: read("Secondary"),
      loading: read("Loading"),
      small: read("Small"),
    };
  });
  expect(metrics.primary?.fontSize).toBe(metrics.secondary?.fontSize);
  expect(metrics.primary?.borderRadius).toBe(metrics.secondary?.borderRadius);
  expect(metrics.loading?.ariaBusy).toBe("true");
  expect(metrics.loading?.color).toBe("rgba(0, 0, 0, 0)");
  expect(metrics.loading?.opacity).toBe("1");
  expect(Number.parseFloat(metrics.small?.fontSize ?? "99")).toBeLessThanOrEqual(13);
});

test("gallery dialog inherits active theme tokens and Field wires descriptions", async ({ page }) => {
  await page.goto("/?ui");
  await settle(page);
  const field = await page.evaluate(() => {
    const secret = document.querySelector<HTMLInputElement>('input[type="password"]');
    const label = secret?.closest(".ui-field")?.querySelector("label");
    const error = secret?.closest(".ui-field")?.querySelector(".ui-field-error");
    const repository = document.querySelector<HTMLInputElement>('input[placeholder="openai/whisper"]');
    const repositoryLabel = repository?.closest(".ui-field")?.querySelector("label");
    return {
      secretId: secret?.id ?? "",
      labelFor: label?.getAttribute("for") ?? "",
      describedBy: secret?.getAttribute("aria-describedby") ?? "",
      errorId: error?.id ?? "",
      invalid: secret?.getAttribute("aria-invalid"),
      repositoryId: repository?.id ?? "",
      repositoryFor: repositoryLabel?.getAttribute("for") ?? "",
    };
  });
  expect(field.secretId).toBeTruthy();
  expect(field.labelFor).toBe(field.secretId);
  expect(field.describedBy).toBe(field.errorId);
  expect(field.invalid).toBe("true");
  expect(field.repositoryId).toBeTruthy();
  expect(field.repositoryFor).toBe(field.repositoryId);
  await page.getByRole("button", { name: "Medium" }).click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toHaveCount(1);
  const matches = await dialog.evaluate((element) => {
    const shell = document.querySelector(".app-shell") as HTMLElement;
    const shellStyle = getComputedStyle(shell);
    const dialogStyle = getComputedStyle(element);
    const probe = document.createElement("span");
    probe.style.color = shellStyle.getPropertyValue("--app-surface");
    document.body.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return { dialogBackground: dialogStyle.backgroundColor, resolved };
  });
  expect(matches.dialogBackground).toBe(matches.resolved);
});

test("conditionally mounted dialogs restore focus and imperative dialogs trap focus", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?preview=app&theme=modern");
  await settle(page);
  const settingsTrigger = page.getByRole("button", { name: "Settings (Ctrl+,)" });
  await settingsTrigger.click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(settingsTrigger).toBeFocused();

  await page.goto("/?preview=agents&theme=modern");
  await settle(page);
  const projectRow = page.locator(".agents-project-row").filter({ hasText: "handbook" });
  await projectRow.hover();
  const trigger = page.getByRole("button", { name: /New chat in handbook/ });
  await trigger.click();
  const dialog = page.locator(".arc-dialog[role='dialog']");
  await expect(dialog).toHaveCount(1);
  expect(await dialog.getAttribute("aria-modal")).toBe("true");
  expect(await dialog.getAttribute("aria-labelledby")).toBeTruthy();
  expect(await dialog.getAttribute("aria-describedby")).toBeTruthy();
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".arc-dialog")))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("narrow drawers manage focus, inert background and Escape", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 800 });
  await page.goto("/?preview=agents&theme=modern&width=760");
  await settle(page);
  const toggle = page.locator(".agents-chat-sidebar-toggle");
  await toggle.click();
  await expect(page.locator(".agents-sidebar")).toHaveCount(1);
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".agents-sidebar")))).toBe(true);
  expect(await page.locator(".agents-panes").getAttribute("inert")).not.toBeNull();
  await page.keyboard.press("Escape");
  await expect(page.locator(".agents-sidebar")).toHaveCount(0);
  await expect(toggle).toBeFocused();

  await page.goto("/?preview=settings&theme=modern&width=760");
  await settle(page);
  const navToggle = page.locator(".settings-nav-toggle");
  await navToggle.click();
  await expect(page.locator(".settings-nav")).toHaveClass(/open/);
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".settings-nav")))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".settings-nav")).not.toHaveClass(/open/);
  await expect(page.locator(".settings-nav-toggle")).toBeFocused();
});

test("forms expose labels, connected errors and clear stale validation", async ({ page }) => {
  await page.goto("/?preview=build&theme=modern");
  await settle(page);
  await page.getByRole("button", { name: /Plugin/ }).first().click();
  const input = page.locator(".bw-input").first();
  expect(await input.getAttribute("aria-labelledby")).toBe("bw-question-title");
  expect(await page.locator("#bw-question-title").textContent()).toBe("Name it");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.locator("#bw-error")).toHaveText("Name is required.");
  expect(await input.getAttribute("aria-invalid")).toBe("true");
  expect(await input.getAttribute("aria-describedby")).toBe("bw-error");
  await input.fill("Live CSS Preview");
  await expect(page.locator("#bw-error")).toHaveCount(0);
  expect(await input.getAttribute("aria-invalid")).toBeNull();

  await page.goto("/?preview=agents&theme=modern");
  await settle(page);
  await page
    .getByRole("button", { name: "Show pending prompts for Add a greeting test" })
    .click();
  const prompt = page.locator(".agents-inline-prompt");
  await expect(prompt.locator(".agents-question [role='alert']")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        Boolean(document.activeElement?.closest(".agents-inline-prompt")) &&
        Boolean(document.activeElement?.classList.contains("agents-question-option")),
    ),
  ).toBe(true);
  await prompt.getByRole("button", { name: "Answer" }).click();
  const error = prompt.locator(".agents-question-error");
  await expect(error).toHaveCount(1);
  const other = prompt.getByLabel("Other answer for Test runner");
  expect(await other.getAttribute("aria-describedby")).toBe(await error.getAttribute("id"));
  expect(await other.getAttribute("aria-invalid")).toBe("true");
  await prompt.getByRole("button", { name: /^Vitest/ }).click();
  await expect(prompt.locator(".agents-question-error")).toHaveCount(0);

  await page.goto("/?preview=github&theme=modern");
  await settle(page);
  const branch = page.getByLabel("New branch name");
  await branch.press("Enter");
  const unmocked = await page.evaluate(() => (globalThis as typeof globalThis & { __arcPreviewUnmocked?: () => string[] }).__arcPreviewUnmocked?.() ?? []);
  expect(unmocked).not.toContain("github_create_branch");
});

test("pointer targets meet minimum size for sliders and remote revocation", async ({ page }) => {
  await page.goto("/?preview=settings&theme=modern");
  await settle(page);
  const slider = page.locator('.settings-row input[type="range"]').first();
  const sliderBox = await slider.boundingBox();
  expect(sliderBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  await page.goto("/?preview=settings&category=remote&theme=modern");
  await settle(page);
  const revokeBox = await page.getByRole("button", { name: "Revoke all" }).boundingBox();
  expect(revokeBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  expect(revokeBox?.width ?? 0).toBeGreaterThanOrEqual(24);
});

test("command palette and context menus support keyboard navigation and focus return", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?preview=app&theme=modern");
  await settle(page);
  const row = page.locator(".tree-row").filter({ hasText: "README.md" }).first();
  await row.click();
  await expect(page.locator(".editor-tab")).toHaveCount(1);
  const tab = page.getByRole("tab", { name: /README.md/ });
  expect(await tab.getAttribute("aria-selected")).toBe("true");
  const close = page.getByRole("button", { name: /Close README.md/ });
  expect(await close.count()).toBe(1);
  await tab.focus();
  await page.keyboard.press("Control+Shift+P");
  const palette = page.locator(".command-palette-dialog");
  await expect(palette).toHaveCount(1);
  const search = page.getByRole("combobox", { name: "Search commands" });
  await expect(search).toBeFocused();
  await search.fill("open");
  const firstActive = await search.getAttribute("aria-activedescendant");
  expect(firstActive).toBeTruthy();
  await page.keyboard.press("ArrowDown");
  expect(await search.getAttribute("aria-activedescendant")).not.toBe(firstActive);
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".command-palette-dialog")))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(tab).toBeFocused();

  await row.click({ button: "right" });
  const menu = page.locator(".context-menu[role='menu']");
  await expect(menu).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("menuitem");
  const firstFocus = await page.evaluate(() => document.activeElement?.textContent);
  await page.keyboard.press("ArrowDown");
  expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBe(firstFocus);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.classList.contains("tree-row"))).toBe(true);
});

test("agents popovers manage focus and accessible search", async ({ page }) => {
  await page.goto("/?preview=agents&theme=modern");
  await settle(page);
  const modeTrigger = page.locator(".agents-mode-trigger");
  await modeTrigger.click();
  const modeMenu = page.locator(".agents-mode-popover");
  await expect(modeMenu).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("menuitemradio");
  const firstMode = await page.evaluate(() => document.activeElement?.textContent);
  await page.keyboard.press("ArrowDown");
  expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBe(firstMode);
  await page.keyboard.press("Escape");
  await expect(modeMenu).toHaveCount(0);
  await expect(modeTrigger).toBeFocused();

  const modelTrigger = page.locator(".agents-model-picker .agents-model-trigger");
  await modelTrigger.click();
  const modelSearch = page.getByLabel("Search models");
  await expect(modelSearch).toHaveCount(1);
  await expect(modelSearch).toBeFocused();
  await page.keyboard.press("ArrowDown");
  expect(await page.evaluate(() => document.activeElement?.classList.contains("agents-model-option"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".agents-model-popover")).toHaveCount(0);
  await expect(modelTrigger).toBeFocused();
});

test("plugin tabs, filter states and marketplace errors are accessible", async ({ page }) => {
  await page.route(/^(?!http:\/\/(127\.0\.0\.1|localhost)[:/]).*/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/?preview=plugins&theme=modern");
  await settle(page);
  const installed = page.getByRole("tab", { name: "Installed" });
  const marketplaceTab = page.getByRole("tab", { name: "Marketplace" });
  expect(await installed.getAttribute("tabindex")).toBe("0");
  expect(await marketplaceTab.getAttribute("tabindex")).toBe("-1");
  expect(await page.locator('[role="tabpanel"][aria-labelledby="plugin-tab-installed"]').count()).toBe(1);
  await installed.focus();
  await page.keyboard.press("ArrowRight");
  await expect(marketplaceTab).toHaveAttribute("aria-selected", "true");
  await expect(marketplaceTab).toBeFocused();
  await expect(page.locator('[role="alert"]')).toContainText("Couldn't load the marketplace");
  expect(await page.getByRole("button", { name: "Retry" }).count()).toBe(1);
  expect(await page.locator("body").innerText()).not.toContain("Failed to fetch");

  await installed.click();
  const search = page.getByLabel("Search installed");
  await search.fill("zzzz");
  await expect(page.locator(".ui-empty-state")).toContainText("No entries match");
  await expect(page.locator(".ui-empty-state")).toContainText("Try a different search");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("");
});

test("issues radiogroups use roving tabindex and arrow selection", async ({ page }) => {
  await page.goto("/?preview=issues&theme=modern");
  await settle(page);
  await page.getByRole("button", { name: /Start chat/ }).first().click();
  const radios = page.locator('.issues-chat-dialog [role="radiogroup"]').first().locator('[role="radio"]');
  expect(await radios.count()).toBeGreaterThan(1);
  await radios.first().focus();
  expect(await radios.nth(0).getAttribute("aria-checked")).toBe("true");
  expect(await radios.nth(0).getAttribute("tabindex")).toBe("0");
  expect(await radios.nth(1).getAttribute("tabindex")).toBe("-1");
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(1)).toHaveAttribute("aria-checked", "true");
  await expect(radios.nth(1)).toBeFocused();
  expect(await radios.nth(0).getAttribute("tabindex")).toBe("-1");
});

for (const theme of themes) {
  test(`preview surfaces stay responsive without horizontal overflow (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const surface of surfaces) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/?preview=${surface}&theme=${theme}&width=${width}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector(".app-shell", { timeout: 10_000 });
        await page.waitForTimeout(120);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${surface} ${theme} ${width}`).toBeLessThanOrEqual(1);
      }
    }
  });
}
