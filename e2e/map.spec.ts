import { expect, test, type Browser, type Page } from "@playwright/test";

// The 3D map's render tier (docs/IDLE-PROTOTYPE.md) against the built client.
// Headless Chromium draws WebGL on the CPU, so it is a real slow device here.
// The map's container says which tier it draws in (data-quality).

test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close();
});

async function openStill(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  return context.newPage();
}

async function createGame(browser: Browser): Promise<string> {
  const teacher = await openStill(browser);
  await teacher.goto("/sandbox/teach");
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/sandbox\/teach\/[A-Z0-9]{5}$/);
  const code = await teacher.getByTestId("join-code").textContent();
  await teacher.context().close();
  return code?.trim() ?? "";
}

const map = (page: Page) => page.locator("[data-quality]");

test("a slow device's map steps down to low, also with reduced motion", async ({
  browser,
}) => {
  const code = await createGame(browser);
  const page = await openStill(browser);
  await page.goto(`/sandbox/projector/${code}?quality=medium`);
  await expect(map(page)).toHaveAttribute("data-quality", "medium", {
    timeout: 30_000,
  });
  await expect(map(page)).toHaveAttribute("data-quality", "low", {
    timeout: 45_000,
  });
});

test("the map still draws when its effects can't be downloaded", async ({
  browser,
}) => {
  const code = await createGame(browser);
  const page = await openStill(browser);
  let blocked = 0;
  await page.route(/\/assets\/Effects-.*\.js$/, async (route) => {
    blocked++;
    await route.abort();
  });
  await page.goto(`/sandbox/projector/${code}?quality=medium`);
  await expect.poll(() => blocked, { timeout: 30_000 }).toBeGreaterThan(0);
  // Long enough for a failed import to take the map down with it.
  await page.waitForTimeout(1_000);
  await expect(map(page).locator("canvas")).toBeVisible();
});

test("the join page's background map always draws in the low tier", async ({
  browser,
}) => {
  const page = await openStill(browser);
  await page.goto("/sandbox/join?quality=high");
  await expect(map(page)).toHaveAttribute("data-quality", "low", {
    timeout: 30_000,
  });
});

test("a second tap while the server is slow to answer builds nothing more", async ({
  browser,
}) => {
  const teacher = await openStill(browser);
  await teacher.goto("/sandbox/teach");
  await teacher.getByRole("button", { name: "Create game" }).click();
  const code = (await teacher.getByTestId("join-code").textContent())?.trim();
  const ana = await openStill(browser);
  // Everything from the server arrives 2 s late, as on a bad connection.
  await ana.routeWebSocket(/socket\.io/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      setTimeout(() => socket.send(message), 2_000);
    });
  });
  await ana.goto(`/sandbox/join?code=${code}`);
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join game" }).click();
  await expect(ana.getByText(/You're on/)).toBeVisible({ timeout: 20_000 });
  await teacher.getByRole("button", { name: "Start game" }).click();
  await ana.getByRole("button", { name: /^Farm\b/ }).click();
  const spots = ana.getByRole("button", { name: /^Build here/ });
  await spots.nth(0).click();
  await spots.nth(1).click();
  await expect(ana.getByText(/Farm built/)).toBeVisible();
  // Long enough for the answer to a second build.
  await ana.waitForTimeout(3_000);
  await expect(teacher.getByTitle("built 1×")).toBeVisible();
});
