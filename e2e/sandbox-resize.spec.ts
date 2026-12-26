// The play page adapts live, not just when it loads: a student's window is
// resized and an iPad is turned mid-game, and at every size the page has no
// sideways overflow, the 3D map fills its box without stretching, the panels
// sit beside the map (landscape) or under it (portrait), the tabs and the
// city strip fit without clipping or overlapping, the stat breakdown stays
// on screen, big numbers fit their boxes, and taps still work (REQ-100,
// REQ-101).
//
// Big numbers: the test rewrites the coins in the state the server sends
// (only on this page, only for display), so the strip shows thousands and
// millions without playing for an hour.

import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1080, height: 810 },
  // Turning the iPad.
  { width: 810, height: 1080 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 810, height: 1080 },
  { width: 1080, height: 810 },
] as const;

// What the page is told the city has, while set.
let shownCoins: number | null = null;

// Rewrites `coins` in every state the server sends: 42[/ns,]["state",{...}].
async function bigNumbers(context: BrowserContext) {
  await context.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onClose(() => void server.close());
    server.onClose(() => void ws.close());
    ws.onMessage((frame) => server.send(frame));
    server.onMessage((frame) => {
      const head =
        typeof frame === "string" && /^42(\/[^,[]*,)?\["state",/.exec(frame);
      if (!head || shownCoins === null || typeof frame !== "string") {
        ws.send(frame);
        return;
      }
      const prefix = frame.slice(0, frame.indexOf("["));
      const [name, state] = JSON.parse(frame.slice(prefix.length)) as [
        string,
        { myCity?: { coins: number } },
      ];
      if (state.myCity) state.myCity.coins = shownCoins;
      ws.send(`${prefix}${JSON.stringify([name, state])}`);
    });
  });
}

async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

// Boxes that overlap by more than a pixel.
function overlapping(
  boxes: { name: string; x: number; y: number; w: number; h: number }[],
): string[] {
  const found: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (x > 1 && y > 1) found.push(`${a.name} overlaps ${b.name}`);
    }
  }
  return found;
}

async function boxesOf(locator: Locator, name: (i: number) => string) {
  const boxes = [];
  for (let i = 0; i < (await locator.count()); i++) {
    const box = await locator.nth(i).boundingBox();
    if (box)
      boxes.push({
        name: name(i),
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
      });
  }
  return boxes;
}

async function checkLayout(
  page: Page,
  size: { width: number; height: number },
  info: TestInfo,
  step: number,
) {
  const where = `${size.width}×${size.height}`;
  const portrait = size.height > size.width;

  // No sideways overflow.
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect
    .soft(scrollWidth, `${where}: page width`)
    .toBeLessThanOrEqual(size.width);

  // The map's canvas fills its box and keeps its proportions (the renderer
  // follows the box with a ResizeObserver, so give it a moment).
  const canvas = page.locator("main canvas").first();
  await expect
    .poll(
      () =>
        canvas.evaluate((node: HTMLCanvasElement) => {
          const box = node.parentElement?.getBoundingClientRect();
          const css = node.getBoundingClientRect();
          return (
            box !== undefined &&
            Math.abs(css.width - box.width) <= 1 &&
            Math.abs(css.height - box.height) <= 1 &&
            Math.abs(node.width / css.width - node.height / css.height) < 0.02
          );
        }),
      { message: `${where}: canvas matches its box`, timeout: 10_000 },
    )
    .toBe(true);

  // Panels: under the map when upright, beside it otherwise.
  const map = await page.locator("main > div").first().boundingBox();
  const aside = await page.locator("main > aside").boundingBox();
  expect(map && aside, `${where}: map and panels`).toBeTruthy();
  if (map && aside) {
    if (portrait) {
      expect
        .soft(aside.y, `${where}: panels under the map`)
        .toBeGreaterThanOrEqual(map.y + map.height - 1);
      expect
        .soft(aside.width, `${where}: panels full width`)
        .toBeGreaterThan(size.width - 2);
    } else {
      expect
        .soft(aside.x, `${where}: panels beside the map`)
        .toBeGreaterThanOrEqual(map.x + map.width - 1);
      expect
        .soft(aside.height, `${where}: panels full height`)
        .toBeGreaterThan(size.height - 2);
    }
    // The map keeps a useful share of the screen.
    expect
      .soft(map.width * map.height, `${where}: map area`)
      .toBeGreaterThan(size.width * size.height * 0.4);
  }

  // The five tabs fit side by side with their labels whole.
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(5);
  expect
    .soft(
      overlapping(await boxesOf(tabs, (i) => `tab ${i + 1}`)),
      `${where}: tabs`,
    )
    .toEqual([]);
  const clippedTabs = await tabs.evaluateAll((nodes) =>
    nodes
      .filter((node) => node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.textContent),
  );
  expect.soft(clippedTabs, `${where}: tab labels whole`).toEqual([]);

  // The city strip: stats don't overlap, nothing spills out of its box,
  // and the strip stays inside the screen.
  const strip = page.getByRole("group", { name: "Your city's stats" });
  const stats = strip.getByRole("button");
  // Polled: right after a resize the strip can still be reflowing, and a
  // busy machine may take more than two frames to finish.
  await expect
    .poll(
      async () => overlapping(await boxesOf(stats, (i) => `stat ${i + 1}`)),
      { message: `${where}: stats`, timeout: 3000 },
    )
    .toEqual([]);
  // Every part of a stat (icon, number, word, rate) stays inside its button.
  const spilling = await stats.evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return [...node.querySelectorAll("*")].some((part) => {
          const r = part.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          return (
            r.left < box.left - 1 ||
            r.right > box.right + 1 ||
            r.top < box.top - 1 ||
            r.bottom > box.bottom + 1
          );
        });
      })
      .map((node) => node.textContent),
  );
  expect.soft(spilling, `${where}: stat text fits`).toEqual([]);
  const stripBox = await strip.boundingBox();
  if (stripBox)
    expect
      .soft(stripBox.x + stripBox.width, `${where}: strip on screen`)
      .toBeLessThanOrEqual(size.width + 1);

  // The coins breakdown opens inside the screen, and closes.
  await stats.first().click();
  const dialog = page.getByRole("dialog", { name: /Coins/ });
  await expect(dialog).toBeVisible();
  const popover = await dialog.boundingBox();
  if (popover) {
    expect
      .soft(popover.x, `${where}: breakdown left`)
      .toBeGreaterThanOrEqual(0);
    expect.soft(popover.y, `${where}: breakdown top`).toBeGreaterThanOrEqual(0);
    expect
      .soft(popover.x + popover.width, `${where}: breakdown right`)
      .toBeLessThanOrEqual(size.width + 1);
    expect
      .soft(popover.y + popover.height, `${where}: breakdown bottom`)
      .toBeLessThanOrEqual(size.height + 1);
  }
  const path = info.outputPath(`${step}-${where}.png`);
  await settle(page);
  await page.screenshot({ path });
  await info.attach(`${step} ${where}`, { path, contentType: "image/png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test("the play page adapts live to resizing and turning", async ({
  browser,
}, info) => {
  test.slow();
  const teacher = await (
    await browser.newContext({ reducedMotion: "reduce" })
  ).newPage();
  await teacher.goto("/sandbox/teach");
  await teacher.getByRole("radio", { name: "2", exact: true }).click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/sandbox\/teach\/[A-Z0-9]{5}$/);
  const code =
    (await teacher.getByTestId("join-code").textContent())?.trim() ?? "";

  // A touch screen that is resized like a window and turned like an iPad.
  const context = await browser.newContext({
    viewport: SIZES[0],
    screen: { width: 1366, height: 1366 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await bigNumbers(context);
  const page = await context.newPage();
  await page.goto(`/sandbox/join?code=${code}`);
  await page.getByLabel("Your name").fill("Ana");
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page).toHaveURL(new RegExp(`/sandbox/play/${code}$`));
  await teacher.getByRole("button", { name: "Start game" }).click();
  await page.getByRole("button", { name: "Skip tutorial" }).click();

  // What each size does to prove taps still work: build (while the city
  // can pay), or switch tabs and open a spot on the map.
  const builds = ["Farm", "House"];
  let step = 0;
  for (const size of SIZES) {
    step += 1;
    // Thousands first, then millions.
    shownCoins = step <= 4 ? 3412.4 : 1_234_567;
    await page.setViewportSize(size);
    await settle(page);
    await checkLayout(page, size, info, step);

    await page.getByRole("tab", { name: "Build", exact: true }).click();
    const kind = builds.shift();
    if (kind) {
      await page.getByRole("button", { name: new RegExp(`^${kind}`) }).click();
      await page
        .getByRole("button", { name: /^Build here/ })
        .first()
        .click();
      await expect(
        page.getByText(new RegExp(`${kind}s? built`)).first(),
      ).toBeVisible();
      const close = page.getByRole("button", { name: "Close" });
      if (await close.count()) await close.click();
    } else {
      await page.getByRole("tab", { name: "City", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "City", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      // A tap on the middle of the map selects a spot and opens its panel.
      const canvas = page.locator("main canvas").first();
      const box = await canvas.boundingBox();
      if (box)
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const close = page.getByRole("button", { name: "Close" });
      await expect(close).toBeVisible();
      await close.click();
    }
  }
  // The strip shows the numbers compactly and in full in its name.
  await expect(
    page.getByRole("group", { name: "Your city's stats" }),
  ).toContainText("1.2M");
  await context.close();
});
