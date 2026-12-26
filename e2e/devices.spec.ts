// Every main-game screen on the devices classrooms use (REQ-100, REQ-101,
// REQ-106): iPads in both orientations, Chromebooks and phones. One real game
// runs from the lobby to the end; at each step every device looks at its
// screens. A screen fails when the page scrolls sideways, a control is cut
// off, a dialog does not fit, text is too small to read, or a control on a
// touch screen is smaller than a fingertip.
//
// It takes a few minutes, so CI skips it: run `npm run test:e2e:devices`
// (or set E2E_DEVICES=1) before changing a layout. Set DEVICE_SHOTS to a
// folder to save a screenshot of every screen there.

import { mkdirSync } from "node:fs";
import { join as joinPath } from "node:path";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";

const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

type Profile = {
  name: string;
  options: BrowserContextOptions;
  touch: boolean;
  // REQ-101: player views SHOULD work at 360 px; the teacher's console and
  // the projector are for tablets and larger.
  phone: boolean;
};

const touchDevice = (
  name: string,
  width: number,
  height: number,
  userAgent: string,
  phone = false,
): Profile => ({
  name,
  touch: true,
  phone,
  options: {
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent,
  },
});

const chromebook = (name: string, width: number, height: number): Profile => ({
  name,
  touch: false,
  phone: false,
  options: {
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
});

const PROFILES: Profile[] = [
  touchDevice("ipad-portrait", 810, 1080, IPAD_UA),
  touchDevice("ipad-landscape", 1080, 810, IPAD_UA),
  touchDevice("ipad-mini", 768, 1024, IPAD_UA),
  chromebook("chromebook-1366", 1366, 768),
  chromebook("chromebook-1280", 1280, 800),
  touchDevice("phone-390", 390, 844, IPHONE_UA, true),
  touchDevice("phone-360", 360, 740, IPHONE_UA, true),
];

// A fingertip on a touch screen (REQ-101). Elsewhere WCAG 2.2 AA's 24 px
// (REQ-106).
const TOUCH_TARGET = 44;
const POINTER_TARGET = 24;
// Tailwind's text-xs; nothing on a game screen is smaller.
const MIN_TEXT_PX = 12;

const SHOTS = process.env.DEVICE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

type Device = {
  profile: Profile;
  student: Page;
  console?: Page;
  projector?: Page;
};

// Everything on the screen that a check found wrong, as readable lines.
async function problems(
  page: Page,
  touch: boolean,
  wholeMap: boolean,
): Promise<string[]> {
  const minTarget = touch ? TOUCH_TARGET : POINTER_TARGET;
  return page.evaluate(
    ({ minTarget, minText, touch, wholeMap }) => {
      const found: string[] = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const root = document.scrollingElement ?? document.documentElement;
      if (root.scrollWidth > vw) {
        found.push(`page scrolls sideways: ${root.scrollWidth} > ${vw}`);
      }
      const describe = (el: Element) => {
        const name =
          el.getAttribute("aria-label") ??
          (el as HTMLElement).innerText?.trim().slice(0, 40) ??
          "";
        return `<${el.tagName.toLowerCase()}> "${name.replace(/\s+/g, " ")}"`;
      };
      const shown = (el: Element) => {
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") {
          return false;
        }
        const box = el.getBoundingClientRect();
        return box.width > 1 && box.height > 1;
      };
      // Inside a box that scrolls sideways on purpose (a wide table).
      const inScroller = (el: Element) => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if ((o === "auto" || o === "scroll") && p !== root) return true;
        }
        return false;
      };
      // While a modal is open, only it can be used.
      const modal = document.querySelector("dialog[open]");
      const scope: ParentNode = modal ?? document;
      const controls = scope.querySelectorAll(
        'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], summary',
      );
      for (const el of controls) {
        if (!shown(el) || el.closest("[inert]")) continue;
        const box = el.getBoundingClientRect();
        if (!inScroller(el) && (box.left < -1 || box.right > vw + 1)) {
          found.push(
            `cut off at the side: ${describe(el)} ${Math.round(box.left)}..${Math.round(box.right)} of ${vw}`,
          );
        }
        // A link inside a sentence is exempt (WCAG 2.5.8 "inline").
        const inline =
          el.tagName === "A" && getComputedStyle(el).display === "inline";
        // The teacher's map shows all 16×16 tiles at once, so its tiles
        // get WCAG's 24 px; a city's own map gets the full size.
        const min =
          wholeMap && el.tagName === "rect"
            ? Math.min(minTarget, 24)
            : minTarget;
        if (!inline && (box.width < min - 0.5 || box.height < min - 0.5)) {
          found.push(
            `too small to tap: ${describe(el)} ${Math.round(box.width)}×${Math.round(box.height)}`,
          );
        }
        // iOS Safari zooms the page into a field whose text is under 16 px.
        if (
          touch &&
          (el.tagName === "INPUT" ||
            el.tagName === "SELECT" ||
            el.tagName === "TEXTAREA") &&
          parseFloat(getComputedStyle(el).fontSize) < 16
        ) {
          found.push(
            `field text under 16 px (iOS zooms in): ${describe(el)} ${getComputedStyle(el).fontSize}`,
          );
        }
      }
      if (modal) {
        const box = modal.getBoundingClientRect();
        if (
          box.left < -1 ||
          box.top < -1 ||
          box.right > vw + 1 ||
          box.bottom > vh + 1
        ) {
          found.push(
            `dialog does not fit: ${Math.round(box.width)}×${Math.round(box.height)} at ${Math.round(box.left)},${Math.round(box.top)} in ${vw}×${vh}`,
          );
        }
      }
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      const small = new Set<string>();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!el || !node.textContent?.trim()) continue;
        if (el.closest("svg, .sr-only, [aria-hidden='true']")) continue;
        if (!shown(el)) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < minText - 0.01) {
          small.add(
            `text under ${minText} px: "${node.textContent.trim().slice(0, 30)}" ${size}px`,
          );
        }
      }
      found.push(...small);
      return found;
    },
    { minTarget, minText: MIN_TEXT_PX, touch, wholeMap },
  );
}

// Looks at one screen on one device: saves a picture and records what's wrong.
async function check(
  page: Page,
  profile: Profile,
  screen: string,
  wholeMap = false,
) {
  // The phase's title card covers the screen for a moment (REQ-038).
  await expect(page.locator(".animate-title-card")).toHaveCount(0, {
    timeout: 5000,
  });
  if (SHOTS) {
    await page.screenshot({
      path: joinPath(SHOTS, `${profile.name}--${screen}.png`),
      fullPage: true,
    });
  }
  expect
    .soft(
      await problems(page, profile.touch, wholeMap),
      `${profile.name}: ${screen}`,
    )
    .toEqual([]);
}

// A tap on a touch screen, a click elsewhere. Many pages are open at once;
// the one in front gets animation frames, which Playwright waits for.
async function press(profile: Profile, target: Locator) {
  await target.page().bringToFront();
  await (profile.touch ? target.tap() : target.click());
}

// The teacher's main button. It asks first when a city is not ready.
async function step(teacher: Page, name: string) {
  await teacher.getByRole("button", { name, exact: true }).first().click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
}

// The phase in the city view's top bar (REQ-024).
async function phaseShown(page: Page, phase: string) {
  await expect(page.locator("header").first()).toContainText(phase);
}

async function context(browser: Browser, profile: Profile, storage?: string) {
  return browser.newContext({
    ...profile.options,
    ...(storage ? { storageState: JSON.parse(storage) } : {}),
  });
}

test.use({ actionTimeout: 15_000 });
test.skip(
  !!process.env.CI && !process.env.E2E_DEVICES,
  "slow; run npm run test:e2e:devices",
);

test("every main-game screen fits iPads, Chromebooks and phones (REQ-100, REQ-101)", async ({
  browser,
}) => {
  test.setTimeout(240_000);

  // The teacher makes a game; some cities get two devices.
  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`d${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await teacher.getByRole("button", { name: "New game" }).first().click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const consoleUrl = teacher.url();
  const projectorUrl = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;
  const storage = JSON.stringify(await teacherContext.storageState());

  // The pages outside a game: home, and an address that does not exist.
  for (const profile of PROFILES) {
    const page = await (await context(browser, profile)).newPage();
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Host a game/ })).toBeVisible();
    await check(page, profile, "0-home");
    await page.goto("/no-such-page");
    await expect(page.getByRole("link", { name: /the teacher/ })).toBeVisible();
    await check(page, profile, "0-not-found");
    await page.context().close();
  }

  // Lobby: each device joins with its own player.
  const devices: Device[] = [];
  for (const [i, profile] of PROFILES.entries()) {
    const student = await (await context(browser, profile)).newPage();
    await student.goto(`/join?code=${code}`);
    await expect(student.getByLabel("Your name")).toBeVisible();
    await check(student, profile, "1-join");
    await student.getByLabel("Your name").fill(`Player${i + 1}`);
    await press(
      profile,
      student.getByRole("button", { name: "Join", exact: true }),
    );
    await expect(student.getByTestId("pin")).toHaveText(/^\d{4}$/);
    await check(student, profile, "2-joined");
    await press(profile, student.getByRole("link", { name: "Go to my city" }));
    await expect(student.getByRole("group", { name: "Map" })).toBeVisible();
    await check(student, profile, "3-lobby");

    const device: Device = { profile, student };
    if (!profile.phone) {
      device.console = await (
        await context(browser, profile, storage)
      ).newPage();
      await device.console.goto(consoleUrl);
      await expect(device.console.getByText(code).first()).toBeVisible();
      await check(device.console, profile, "console-1-lobby");
      device.projector = await (await context(browser, profile)).newPage();
      await device.projector.goto(projectorUrl);
      await expect(device.projector.getByText(code).first()).toBeVisible();
      await check(device.projector, profile, "projector-1-lobby");
    }
    devices.push(device);
  }
  await expect(teacher.getByText(`Players (${PROFILES.length})`)).toBeVisible();

  // Auction: every city bids 1 on a lot, by tap.
  await step(teacher, "Start the game");
  for (const { profile, student, console, projector } of devices) {
    await phaseShown(student, "Auction");
    const lot = student
      .getByRole("article")
      .filter({ hasNotText: "no free place" })
      .first();
    await press(profile, lot.getByRole("button", { name: "More" }));
    await check(student, profile, "4-auction");
    if (console) {
      await press(profile, console.getByRole("tab", { name: "Auction" }));
      await check(console, profile, "console-2-auction");
    }
    if (projector) await check(projector, profile, "projector-2-auction");
  }
  // Each city also gets a building for each of its players to place,
  // whoever wins the bids. The scenario has fewer cities than devices.
  await teacher.getByRole("tab", { name: "Map" }).click();
  const cities = await teacher
    .getByLabel("City that gets it")
    .locator("option")
    .count();
  for (let i = 0; i < cities; i++) {
    await teacher.getByLabel("City that gets it").selectOption({ index: i });
    for (let n = 0; n < Math.ceil(PROFILES.length / cities); n++) {
      await teacher.getByRole("button", { name: "Add to storage" }).click();
    }
  }
  // The bids are saved after a short pause.
  await teacher.waitForTimeout(1500);
  await step(teacher, "Close bids");

  // Build: each player places a building with a tap on the map.
  for (const { profile, student, console, projector } of devices) {
    await phaseShown(student, "Build");
    await check(student, profile, "5-build");
    await press(
      profile,
      student.getByRole("button", { name: "Choose a place" }).first(),
    );
    const tile = student
      .getByRole("group", { name: "Map" })
      .getByRole("button", { name: /empty/ })
      .first();
    await press(profile, tile);
    const confirm = student.getByRole("dialog");
    await expect(confirm).toBeVisible();
    await check(student, profile, "6-build-confirm");
    await press(profile, confirm.getByRole("button", { name: "Build here" }));
    await expect(confirm).toBeHidden();
    await expect(
      student.getByRole("heading", { name: "On your map" }),
    ).toBeVisible();
    await check(student, profile, "7-built");

    // The player's PIN and team.
    await press(
      profile,
      student.getByRole("button", { name: /my PIN and team/ }),
    );
    const team = student.getByRole("dialog");
    await expect(team).toBeVisible();
    await check(student, profile, "8-team-dialog");
    await press(profile, team.getByRole("button", { name: "Close" }));
    await expect(team).toBeHidden();

    if (console) {
      await press(profile, console.getByRole("tab", { name: "Map" }));
      await check(console, profile, "console-3-build", true);
    }
    if (projector) await check(projector, profile, "projector-3-build");
  }

  // Results: the report, the gifts and the trade-only view.
  await step(teacher, "Run the round");
  for (const { profile, student, console, projector } of devices) {
    await expect(student.getByText("Round 1: your city")).toBeVisible();
    await check(student, profile, "9-resolve");
    await press(profile, student.getByRole("tab", { name: "Gifts" }));
    await expect(
      student.getByRole("heading", { name: "Give to another city" }),
    ).toBeVisible();
    await check(student, profile, "10-gifts");
    await student.goto(`/play/${code}`);
    await expect(
      student.getByRole("heading", { name: "Give to another city" }),
    ).toBeVisible();
    await check(student, profile, "11-trade");
    await student.goto(`/city/${code}`);
    await expect(student.getByRole("group", { name: "Map" })).toBeVisible();
    if (console) {
      await press(profile, console.getByRole("tab", { name: "Cities" }));
      await check(console, profile, "console-4-resolve");
    }
    if (projector) await check(projector, profile, "projector-4-resolve");
  }

  // The end: the summary on every screen.
  await teacher.getByRole("button", { name: "End game", exact: true }).click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name: /End/ })
    .click();
  for (const { profile, student, console, projector } of devices) {
    await expect(
      student.getByRole("heading", { name: "Your city at the end" }),
    ).toBeVisible();
    await check(student, profile, "12-ended");
    if (console) {
      await expect(console.getByText(/Game over/).first()).toBeVisible();
      await check(console, profile, "console-5-ended");
    }
    if (projector) await check(projector, profile, "projector-5-ended");
  }

  // REQ-071, REQ-072: the debrief in the console and on the projector.
  await teacher.getByRole("tab", { name: "Debrief" }).click();
  await teacher.getByRole("button", { name: "Show on projector" }).click();
  for (const { profile, console, projector } of devices) {
    if (console) {
      await press(profile, console.getByRole("tab", { name: "Debrief" }));
      await expect(
        console.getByText("The projector shows this debrief."),
      ).toBeVisible();
      await check(console, profile, "console-6-debrief");
    }
    if (projector) {
      await expect(
        projector.getByRole("heading", { name: "How nature changed" }),
      ).toBeVisible();
      // It rises in, row by row (REQ-071).
      await projector.bringToFront();
      await projector.waitForFunction(() =>
        document.getAnimations().every((a) => a.playState !== "running"),
      );
      await check(projector, profile, "projector-6-debrief");
    }
  }
});
