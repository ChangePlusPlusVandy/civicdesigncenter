// The sandbox on the devices classrooms really have: iPads (touch, portrait
// and landscape) and Chromebooks (1366×768, 1280×800, a touchpad). Phones are
// blocked on purpose (IDLE-PROTOTYPE "Devices"). For each device a teacher
// creates a game, two students join, and one student plays on that device:
// tutorial, building by tap on the 3D map and from the spot picker, every
// tab, a Town Meeting and the season report. Then the teacher console and the
// projector at the same size (REQ-100, REQ-101).
//
// Checks are soft, so one run lists every problem on every device. Each step
// saves a screenshot in the test's output folder for a person to look at.

import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

// iPadOS Safari reports itself as a Mac; only its touch points give it away.
const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const CHROMEBOOK_UA =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface Device {
  name: string;
  width: number;
  height: number;
  touch: boolean;
}

const DEVICES: Device[] = [
  { name: "ipad-portrait", width: 810, height: 1080, touch: true },
  { name: "ipad-landscape", width: 1080, height: 810, touch: true },
  { name: "ipad-mini", width: 768, height: 1024, touch: true },
  { name: "chromebook-1366", width: 1366, height: 768, touch: false },
  { name: "chromebook-1280", width: 1280, height: 800, touch: false },
];

// The devices CI plays through on every run.
const IN_CI = new Set(["ipad-portrait", "chromebook-1366"]);

// Apple's and Google's smallest comfortable touch target, in CSS px.
const TOUCH_TARGET = 44;

function contextFor(device: Device): BrowserContextOptions {
  const size = { width: device.width, height: device.height };
  return {
    viewport: size,
    screen: size,
    isMobile: device.touch,
    hasTouch: device.touch,
    userAgent: device.touch ? IPAD_UA : CHROMEBOOK_UA,
    // Headless Chromium draws WebGL on the CPU; every open map costs a lot.
    // With reduced motion a map draws only when something changes.
    reducedMotion: "reduce",
  };
}

// A control that never becomes usable fails the step, not the whole run.
test.use({ actionTimeout: 20_000 });

test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close();
});

async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

async function shot(page: Page, info: TestInfo, name: string) {
  await settle(page);
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}

// Nothing pokes out sideways: the page never scrolls left and right, and no
// visible element ends past the right edge.
async function expectNoSideways(page: Page, where: string) {
  const problems = await page.evaluate(() => {
    const width = window.innerWidth;
    const found: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > width + 1)
      found.push(`page is ${doc.scrollWidth}px wide`);
    for (const element of document.querySelectorAll<HTMLElement>(
      "main *, header *, aside *",
    )) {
      const box = element.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      // Inside something that scrolls or clips on its own: fine.
      let clipped = false;
      for (
        let parent = element.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent);
        if (
          style.overflowX !== "visible" &&
          parent.getBoundingClientRect().right <= width + 1
        ) {
          clipped = true;
          break;
        }
      }
      if (!clipped && box.right > width + 1)
        found.push(
          `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)} ends at ${Math.round(box.right)}`,
        );
    }
    return found.slice(0, 5);
  });
  expect.soft(problems, `${where}: nothing past the right edge`).toEqual([]);
}

// On touch screens every control is at least 44×44 CSS px.
async function expectTouchTargets(page: Page, device: Device, where: string) {
  if (!device.touch) return;
  const small = await page.evaluate((min) => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, textarea, [role=tab], [role=radio], [role=checkbox]",
    )) {
      const box = element.getBoundingClientRect();
      // Hidden or screen-reader-only.
      if (box.width < 2 || box.height < 2) continue;
      if (getComputedStyle(element).visibility === "hidden") continue;
      // A checkbox inside a big label is tapped through the label.
      const label = element.closest("label");
      const target = label ? label.getBoundingClientRect() : box;
      if (target.width + 0.5 < min || target.height + 0.5 < min) {
        const name =
          element.getAttribute("aria-label") ??
          element.textContent?.trim().slice(0, 30) ??
          element.tagName;
        found.push(
          `${name} (${Math.round(target.width)}×${Math.round(target.height)})`,
        );
      }
    }
    return found;
  }, TOUCH_TARGET);
  expect.soft(small, `${where}: touch targets ≥ ${TOUCH_TARGET}px`).toEqual([]);
}

// The element drawn at the centre of `locator` is the locator or inside it,
// so nothing covers it.
async function expectNotCovered(locator: Locator, where: string) {
  const covered = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    if (!top || element === top || element.contains(top)) return null;
    return `${top.tagName.toLowerCase()} "${top.textContent?.trim().slice(0, 40)}"`;
  });
  expect.soft(covered, `${where}: not covered`).toBeNull();
}

// The share of the map's canvas that is not under a panel.
async function visibleMapShare(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector("main canvas");
    if (!canvas) return 0;
    const box = canvas.getBoundingClientRect();
    let seen = 0;
    let total = 0;
    for (let i = 0.5; i < 12; i++) {
      for (let j = 0.5; j < 12; j++) {
        const x = box.left + (box.width * i) / 12;
        const y = box.top + (box.height * j) / 12;
        if (x >= window.innerWidth || y >= window.innerHeight) continue;
        total++;
        const top = document.elementFromPoint(x, y);
        // Map labels float over the map and let taps through.
        if (
          top === canvas ||
          (top && getComputedStyle(top).pointerEvents === "none")
        )
          seen++;
      }
    }
    return total ? seen / (12 * 12) : 0;
  });
}

// A dialog fits on screen and its scrolling area can reach every control.
async function expectDialogFits(dialog: Locator, page: Page, where: string) {
  const box = await dialog.boundingBox();
  const view = page.viewportSize();
  expect.soft(box, `${where}: dialog shown`).not.toBeNull();
  if (!box || !view) return;
  expect
    .soft(
      box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= view.width + 1 &&
        box.y + box.height <= view.height + 1,
      `${where}: dialog inside the screen (${JSON.stringify(box)})`,
    )
    .toBe(true);
}

async function press(locator: Locator, device: Device) {
  if (device.touch) await locator.tap();
  else await locator.click();
}

// Raw touch events go through Chromium's DevTools protocol, which other
// engines don't have; there the drag, pinch and swipe checks are skipped and
// every other check still runs.
function canSendTouches(page: Page): boolean {
  return page.context().browser()?.browserType().name() === "chromium";
}

// Touch gestures sent as real touch events (Input.dispatchTouchEvent).
async function touchGesture(
  page: Page,
  paths: { x: number; y: number }[][],
  steps = 5,
) {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) =>
    paths.map((path, id) => {
      const from = path[0] as { x: number; y: number };
      const to = path[1] as { x: number; y: number };
      return {
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps,
        id,
      };
    });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(0),
  });
  for (let step = 1; step <= steps; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(step),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

// The touch-action that applies to an element: "none" on it or on any
// element around it wins; otherwise the first value set.
async function touchActionOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    const values: string[] = [];
    for (let e: Element | null = element; e; e = e.parentElement)
      values.push(getComputedStyle(e).touchAction);
    if (values.includes("none")) return "none";
    return values.find((v) => v !== "auto") ?? "auto";
  });
}

async function canvasPixels(page: Page): Promise<Buffer> {
  await settle(page);
  await page.waitForTimeout(300);
  return page.locator("main canvas").first().screenshot();
}

async function joinAs(
  browser: Browser,
  code: string,
  name: string,
  options: BrowserContextOptions = { reducedMotion: "reduce" },
): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto(`/sandbox/join?code=${code}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page).toHaveURL(new RegExp(`/sandbox/play/${code}$`));
  await expect(page.getByText(/You're on/)).toBeVisible();
  return page;
}

// Tries taps around the middle of the map, where the camera starts over the
// player's own land, until one builds. Returns whether one did.
async function buildByMapTap(page: Page, device: Device): Promise<boolean> {
  const canvas = page.locator("main canvas").first();
  const box = await canvas.boundingBox();
  if (!box) return false;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const placing = page.getByText("Placing…");
  for (let ring = 0; ring <= 3; ring++) {
    for (let k = 0; k < Math.max(1, ring * 6); k++) {
      const angle = (k / Math.max(1, ring * 6)) * Math.PI * 2;
      const x = cx + Math.cos(angle) * ring * 30;
      const y = cy + Math.sin(angle) * ring * 30;
      if (device.touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      // It says "Building…" as soon as a tap picks a spot, however slow the
      // server is to answer.
      const built = await placing
        .waitFor({ state: "hidden", timeout: 1000 })
        .then(() => true)
        .catch(() => false);
      if (built) return true;
    }
  }
  return false;
}

test.describe("sandbox on classroom devices", () => {
  test("phones get the friendly block, iPads and Chromebooks get in", async ({
    browser,
  }, info) => {
    test.slow();
    const phone = await (
      await browser.newContext({
        viewport: { width: 390, height: 844 },
        screen: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      })
    ).newPage();
    await phone.goto("/sandbox/join");
    await expect(phone.getByTestId("device-gate")).toBeVisible();
    await expect(phone.getByText(/needs a bigger screen/)).toBeVisible();
    await expectNoSideways(phone, "phone gate");
    await shot(phone, info, "phone-gate");

    for (const device of DEVICES) {
      const page = await (
        await browser.newContext(contextFor(device))
      ).newPage();
      await page.goto("/sandbox/join");
      await expect(page.getByTestId("device-gate")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Join game" }),
      ).toBeVisible();
      await expectNoSideways(page, `${device.name} join`);
      await expectTouchTargets(page, device, `${device.name} join`);
      // iOS Safari zooms into any focused field under 16 px.
      const small = await page
        .locator("input, select, textarea")
        .evaluateAll((fields) =>
          fields
            .filter((f) => parseFloat(getComputedStyle(f).fontSize) < 16)
            .map((f) => f.id || f.getAttribute("name")),
        );
      expect.soft(small, `${device.name} join: fields ≥ 16px`).toEqual([]);
      await shot(page, info, `${device.name}-join`);
      await page.context().close();
    }
  });

  // Headless Chromium draws WebGL in software (SwiftShader), like a
  // Chromebook whose graphics Chrome blocks. The join page's background then
  // shows a still picture of the map, so it can't hold up the form
  // (IDLE-PROTOTYPE "How the map draws").
  test("join page shows a still map where WebGL runs in software", async ({
    browser,
  }) => {
    const size = { width: 1366, height: 768 };
    const page = await (
      await browser.newContext({ viewport: size, screen: size })
    ).newPage();
    await page.goto("/sandbox/join");
    const backdrop = page.locator("[data-backdrop]");
    await expect(backdrop).toHaveAttribute("data-backdrop", "still");
    await expect
      .poll(() =>
        backdrop
          .locator("img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    await expect(page.locator("canvas")).toHaveCount(0);
  });

  for (const device of DEVICES) {
    test(`plays on ${device.name} (${device.width}×${device.height})`, async ({
      browser,
    }, info) => {
      // Each play-through takes about a minute on CI's software WebGL, so CI
      // plays one iPad and one Chromebook; the rest run with E2E_DEVICES=1
      // (npm run test:e2e:devices).
      test.skip(
        !!process.env.CI && !process.env.E2E_DEVICES && !IN_CI.has(device.name),
        "slow; run npm run test:e2e:devices",
      );
      // Up to four 3D maps drawn on the CPU (students, teacher, projector).
      test.slow();
      const name = device.name;
      const teacher = await (
        await browser.newContext(contextFor(device))
      ).newPage();
      await teacher.goto("/sandbox/teach");
      await expectNoSideways(teacher, `${name} teach home`);
      await expectTouchTargets(teacher, device, `${name} teach home`);
      await shot(teacher, info, `${name}-teach-home`);
      await press(
        teacher.getByRole("radio", { name: "2", exact: true }),
        device,
      );
      await press(teacher.getByRole("button", { name: "Create game" }), device);
      await expect(teacher).toHaveURL(/\/sandbox\/teach\/[A-Z0-9]{5}$/);
      const code =
        (await teacher.getByTestId("join-code").textContent())?.trim() ?? "";

      const ana = await joinAs(browser, code, "Ana", contextFor(device));
      // Ben is on the other city (two cities, sorted in turn), on a laptop.
      const ben = await joinAs(browser, code, "Ben");
      await expect(teacher.getByText("2 students")).toBeVisible();

      // Lobby: the waiting card and the tutorial don't cover each other.
      const tutorial = ana.getByRole("region", { name: "Tutorial" });
      await expect(tutorial).toContainText("Welcome to");
      await expectNotCovered(
        tutorial.getByRole("button", { name: "Next" }),
        `${name} lobby tutorial Next`,
      );
      await expectNoSideways(ana, `${name} lobby`);
      await shot(ana, info, `${name}-play-lobby`);
      await press(tutorial.getByRole("button", { name: "Next" }), device);
      await expectNotCovered(
        tutorial.getByRole("button", { name: "Next" }),
        `${name} lobby tutorial Next, step 2`,
      );
      await press(tutorial.getByRole("button", { name: "Next" }), device);

      await expectNoSideways(teacher, `${name} teacher console, lobby`);
      await shot(teacher, info, `${name}-teacher-lobby`);
      if (device.touch) {
        // The console scrolls; a swipe up over its map scrolls the page
        // instead of getting stuck in the map.
        const map = teacher.getByRole("region", { name: "Map" });
        await map.scrollIntoViewIfNeeded();
        await teacher.evaluate(() => window.scrollTo(0, 0));
        const box = await map.boundingBox();
        expect
          .soft(
            await touchActionOf(map.locator("canvas")),
            `${name} console map lets the page scroll`,
          )
          .toBe("pan-y");
        if (box && box.y < device.height - 40 && canSendTouches(teacher)) {
          const x = box.x + box.width / 2;
          const y = Math.min(box.y + box.height / 2, device.height - 20);
          await touchGesture(teacher, [
            [
              { x, y },
              { x, y: y - 200 },
            ],
          ]);
          await teacher.waitForTimeout(300);
          expect
            .soft(
              await teacher.evaluate(() => window.scrollY),
              `${name} swipe over the console map scrolls the page`,
            )
            .toBeGreaterThan(0);
        }
        await teacher.evaluate(() => window.scrollTo(0, 0));
      }
      await press(teacher.getByRole("button", { name: "Start game" }), device);
      await expect(ana.getByText(/Day [1-9]/)).toBeVisible({ timeout: 15_000 });
      await expect(tutorial).toContainText("Grow some food");

      // The map takes touch gestures itself, and the page doesn't scroll or
      // zoom with them.
      const canvas = ana.locator("main canvas").first();
      await expect(canvas).toBeVisible();
      expect
        .soft(
          await touchActionOf(canvas),
          `${name}: map canvas has touch-action none`,
        )
        .toBe("none");
      const share = await visibleMapShare(ana);
      expect
        .soft(share, `${name}: at least 40% of the map is uncovered`)
        .toBeGreaterThanOrEqual(0.4);
      await expectNoSideways(ana, `${name} play, running`);
      await expectTouchTargets(ana, device, `${name} play, build tab`);
      await shot(ana, info, `${name}-play-build`);

      if (device.touch && canSendTouches(ana)) {
        const box = await canvas.boundingBox();
        if (box) {
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          const before = await canvasPixels(ana);
          await touchGesture(ana, [
            [
              { x: cx, y: cy },
              { x: cx - 120, y: cy - 60 },
            ],
          ]);
          const dragged = await canvasPixels(ana);
          expect
            .soft(before.equals(dragged), `${name}: one-finger drag pans`)
            .toBe(false);
          await touchGesture(ana, [
            [
              { x: cx - 30, y: cy },
              { x: cx - 140, y: cy },
            ],
            [
              { x: cx + 30, y: cy },
              { x: cx + 140, y: cy },
            ],
          ]);
          const pinched = await canvasPixels(ana);
          expect
            .soft(dragged.equals(pinched), `${name}: pinch zooms the map`)
            .toBe(false);
          const page = await ana.evaluate(() => ({
            scrollX: window.scrollX,
            scrollY: window.scrollY,
            scale: window.visualViewport?.scale ?? 1,
          }));
          expect
            .soft(page, `${name}: the page itself didn't move or zoom`)
            .toEqual({ scrollX: 0, scrollY: 0, scale: 1 });
          // Put the camera back over the city for the tap test.
          await ana.reload();
          await expect(ana.getByText(/Day [1-9]/)).toBeVisible({
            timeout: 15_000,
          });
          // The tutorial carries on where it was (Safari reloads sleeping
          // tabs).
          await expect(tutorial).toContainText("Grow some food");
        }
      }

      // Build a farm by tapping the 3D map (the tutorial's step).
      await press(ana.getByRole("button", { name: /^Farm/ }), device);
      await expect(ana.getByText("Placing…")).toBeVisible();
      await expectNotCovered(
        ana.getByText(/Where should the Farm go/),
        `${name} spot picker`,
      );
      await shot(ana, info, `${name}-play-placing`);
      const tapped = await buildByMapTap(ana, device);
      expect.soft(tapped, `${name}: a tap on the 3D map builds`).toBe(true);
      if (!tapped) {
        // Fall back to the spot picker so the rest of the walk goes on.
        await press(
          ana.getByRole("button", { name: /^Build here/ }).first(),
          device,
        );
      }
      await expect(ana.getByText(/Farm built/)).toBeVisible({
        timeout: 15_000,
      });
      await expect(tutorial).toContainText("Make room for more people");
      // During the tutorial the Build list stays, so the next step's
      // Houses are right there.
      await expect(ana.getByRole("button", { name: /^House/ })).toBeVisible();

      // And a house from the spot picker.
      await press(ana.getByRole("button", { name: /^House/ }), device);
      const spot = ana.getByRole("button", { name: /^Build here/ }).first();
      await expectNotCovered(spot, `${name} spot picker cell`);
      await expectTouchTargets(ana, device, `${name} spot picker`);
      await press(spot, device);
      await expect(ana.getByText(/Houses? built/)).toBeVisible();
      // The next step points at the City tab, which is still showing.
      await expect(tutorial).toContainText("See how your city feels");
      await expect(
        ana.getByRole("tab", { name: "City", exact: true }),
      ).toBeVisible();

      // Skip the rest of the tutorial; the advisor takes over.
      await press(
        tutorial.getByRole("button", { name: "Skip tutorial" }),
        device,
      );
      // The farm's details open from "Your buildings"; close them.
      await press(
        ana.getByRole("button", { name: /^Farm, level 1, / }),
        device,
      );
      await expect(
        ana.getByRole("button", { name: /^Upgrade to level 2/ }),
      ).toBeVisible();
      await expectTouchTargets(ana, device, `${name} building details`);
      await shot(ana, info, `${name}-play-details`);
      await press(ana.getByRole("button", { name: "Close" }), device);
      const advisor = ana.getByRole("region", { name: "Advisor" });
      await expect(advisor).toBeVisible();
      // The news strip sits beside the map's turn buttons, not over them.
      const turn = await ana
        .getByRole("button", { name: "Turn map right (E)" })
        .boundingBox();
      const strip = await ana
        .getByRole("button", { name: /Town Crier/i })
        .boundingBox();
      if (!turn || !strip) throw new Error("no turn button or news strip");
      expect
        .soft(strip.x, `${name}: news strip beside the turn buttons`)
        .toBeGreaterThanOrEqual(turn.x + turn.width);
      await expectNoSideways(ana, `${name} advisor`);
      await expectTouchTargets(ana, device, `${name} advisor`);
      await shot(ana, info, `${name}-play-advisor`);

      for (const tab of ["Market", "Trade", "City"]) {
        await press(ana.getByRole("tab", { name: tab, exact: true }), device);
        await expect(ana.getByRole("tabpanel")).toHaveAccessibleName(tab);
        await expectNoSideways(ana, `${name} ${tab} tab`);
        await expectTouchTargets(ana, device, `${name} ${tab} tab`);
        await shot(ana, info, `${name}-play-${tab.toLowerCase()}`);
      }

      // A trade offer from Ana to Ben, typed on the device's keyboard.
      await press(ana.getByRole("tab", { name: "Trade", exact: true }), device);
      const small = await ana
        .locator("input, select, textarea")
        .evaluateAll((fields) =>
          fields
            .filter((f) => parseFloat(getComputedStyle(f).fontSize) < 16)
            .map((f) => f.getAttribute("aria-label") ?? f.tagName),
        );
      if (device.touch)
        expect
          .soft(small, `${name} trade: fields ≥ 16px (no iOS zoom)`)
          .toEqual([]);
      const give = ana.getByRole("group", { name: "You give" });
      await give.getByLabel("Coins").fill("5");
      const want = ana.getByRole("group", { name: "You want" });
      await want.getByLabel("Food").fill("1");
      await press(ana.getByRole("button", { name: "Send offer" }), device);
      await expect(ana.getByText("Offer sent!")).toBeVisible();

      // Town Meeting: the vote fits on screen; then the season report.
      // Three rules, the most a ballot holds, make the tallest dialog.
      for (const rule of [/River Protection/, /Clean Air/, /Forest Reserve/])
        await teacher.getByRole("checkbox", { name: rule }).check();
      await press(
        teacher.getByRole("button", { name: "Call a Town Meeting" }),
        device,
      );
      const meeting = ana.getByRole("dialog");
      await expect(
        meeting.getByRole("heading", { name: /time to vote/i }),
      ).toBeVisible();
      await expectDialogFits(meeting, ana, `${name} meeting`);
      await expectTouchTargets(ana, device, `${name} meeting`);
      await shot(ana, info, `${name}-play-meeting`);
      const yes = meeting.getByRole("button", { name: /Yes/ }).first();
      // A vote that can't reach the server says so over the dialog.
      await ana.context().setOffline(true);
      await press(yes, device);
      const failed = ana.getByText(/The server didn't answer|Not connected/);
      await expect(failed).toBeVisible({ timeout: 10_000 });
      // Messages let taps through, which would hide them from the check.
      await failed.evaluate((e) => (e.style.pointerEvents = "auto"));
      await expectNotCovered(failed, `${name} failed vote message`);
      await shot(ana, info, `${name}-play-vote-failed`);
      await ana.context().setOffline(false);
      await expect(ana.getByText("Reconnecting…")).toHaveCount(0);
      await press(yes, device);
      await expect(yes).toHaveAttribute("aria-pressed", "true");
      await ben.getByRole("button", { name: /Yes/ }).first().click();
      await expectNoSideways(teacher, `${name} teacher console, meeting`);
      await expectTouchTargets(teacher, device, `${name} teacher console`);
      await shot(teacher, info, `${name}-teacher-meeting`);
      await press(
        teacher.getByRole("button", { name: /Close voting/ }),
        device,
      );

      const report = ana.getByRole("dialog");
      await expect(
        report.getByRole("heading", { name: /in season 1\?/ }),
      ).toBeVisible();
      await expectDialogFits(report, ana, `${name} season report`);
      await expectTouchTargets(ana, device, `${name} season report`);
      await shot(ana, info, `${name}-play-report`);
      const done = report.getByRole("button", { name: /On to season 2/ });
      await done.scrollIntoViewIfNeeded();
      await expectNotCovered(done, `${name} report close button`);
      await press(done, device);
      await expect(report).toHaveCount(0);

      // Turning the iPad over lays the page out again.
      if (device.touch) {
        await ana.setViewportSize({
          width: device.height,
          height: device.width,
        });
        await expectNoSideways(ana, `${name} turned`);
        expect
          .soft(
            await visibleMapShare(ana),
            `${name} turned: at least 40% of the map is uncovered`,
          )
          .toBeGreaterThanOrEqual(0.4);
        await shot(ana, info, `${name}-play-turned`);
      }

      const projector = await (
        await browser.newContext(contextFor(device))
      ).newPage();
      await projector.goto(`/sandbox/projector/${code}`);
      await expect(
        projector.getByRole("heading", { name: "Leaderboards" }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expectNoSideways(projector, `${name} projector`);
      await shot(projector, info, `${name}-projector`);
    });
  }
});
