import { expect, test, type Browser, type Page } from "@playwright/test";

// Pages left open keep rendering in 3D and starve the next test.
test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close();
});

// Headless Chromium draws WebGL on the CPU, and every open game page draws
// its own 3D map. With reduced motion a map draws only when something
// changes, so the pages that don't need animation stop starving the others.
// One student keeps full motion, so animated drawing is still covered.
async function openPage(
  browser: Browser,
  motion: "full" | "reduced" = "reduced",
): Promise<Page> {
  const context = await browser.newContext(
    motion === "reduced" ? { reducedMotion: "reduce" } : {},
  );
  return context.newPage();
}

async function joinAs(
  browser: Browser,
  code: string,
  name: string,
  motion: "full" | "reduced" = "reduced",
): Promise<Page> {
  const page = await openPage(browser, motion);
  await page.goto(`/sandbox/join?code=${code}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page).toHaveURL(new RegExp(`/sandbox/play/${code}$`));
  await expect(page.getByText(/You're on/)).toBeVisible();
  return page;
}

test("a teacher and two students play one game together", async ({
  browser,
}) => {
  const teacher = await openPage(browser);
  await teacher.goto("/sandbox/teach");
  await teacher.getByRole("radio", { name: "2", exact: true }).click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/sandbox\/teach\/[A-Z0-9]{5}$/);
  const code =
    (await teacher.getByTestId("join-code").textContent())?.trim() ?? "";

  const ana = await joinAs(browser, code, "Ana", "full");
  const ben = await joinAs(browser, code, "Ben");
  await expect(teacher.getByText("2 students")).toBeVisible();

  await teacher.getByRole("button", { name: "Start game" }).click();
  await expect(ana.getByText(/Day [1-9]/)).toBeVisible({ timeout: 15_000 });

  // Ana follows the tutorial: two intro steps, then she builds a farm from
  // the spot picker and the tutorial moves on by itself.
  const tutorial = ana.getByRole("region", { name: "Tutorial" });
  await expect(tutorial).toContainText("Welcome to");
  await tutorial.getByRole("button", { name: "Next" }).click();
  await tutorial.getByRole("button", { name: "Next" }).click();
  await expect(tutorial).toContainText("Grow some food");
  await ana.getByRole("button", { name: /^Farm/ }).click();
  await ana
    .getByRole("button", { name: /^Build here/ })
    .first()
    .click();
  await expect(ana.getByText(/Farm built/)).toBeVisible();
  await expect(tutorial).toContainText("Make room for more people");

  // Ben skips the tutorial and gets the advisor instead.
  await ben.getByRole("button", { name: "Skip tutorial" }).click();
  await expect(ben.getByRole("region", { name: "Advisor" })).toContainText(
    /Farm/,
  );

  // Ben's own connection receives Ana's farm.
  const benDebug = await ben.context().newPage();
  await benDebug.goto(`/sandbox/debug/${code}`);
  await expect(benDebug.getByTestId("debug-status")).toHaveText("connected");
  await expect(benDebug.locator("pre")).toContainText('"kind": "farm"');
  await benDebug.close();

  // The teacher calls a Town Meeting; both students vote; the season ends.
  await teacher.getByRole("checkbox", { name: /River Protection/ }).check();
  await teacher.getByRole("button", { name: "Call a Town Meeting" }).click();
  for (const student of [ana, ben]) {
    await expect(
      student.getByRole("heading", { name: /time to vote/i }),
    ).toBeVisible();
    await student.getByRole("button", { name: /Yes/ }).click();
  }
  await expect(teacher.getByText("2 of 2 cities have voted.")).toBeVisible();
  await teacher.getByRole("button", { name: /Close voting/ }).click();
  for (const student of [ana, ben]) {
    await expect(
      student.getByRole("heading", { name: /in season 1\?/ }),
    ).toBeVisible();
  }

  // Ana answers the reflection question; the teacher reads it.
  await ana.getByLabel("Your answer").fill("We should share the river.");
  await ana.getByRole("button", { name: "Share with my teacher" }).click();
  await expect(teacher.getByText("We should share the river.")).toBeVisible();
  await expect(teacher.getByText(/Ana · .* · season 1/)).toBeVisible();

  const projector = await openPage(browser);
  await projector.goto(`/sandbox/projector/${code}`);
  await expect(
    // The Town Crier reports the vote too, so look in the results.
    projector
      .locator("section")
      .filter({
        has: projector.getByRole("heading", { name: "Season 1 vote" }),
      })
      .getByRole("listitem")
      .filter({ hasText: "River Protection" }),
    // Headless Chromium renders WebGL in software, so the first load is slow.
  ).toContainText("✅", { timeout: 20_000 });

  // On an upright screen the news sits under the title instead of over it.
  await projector.setViewportSize({ width: 768, height: 1024 });
  const crier = projector.getByRole("region", { name: "Town Crier news" });
  await expect(crier.getByRole("listitem")).toHaveCount(1);
  const news = await crier.boundingBox();
  const title = await projector
    .getByRole("heading", { name: "City Settlers" })
    .locator("..")
    .boundingBox();
  if (!news || !title) throw new Error("the news or the title isn't shown");
  expect(news.y).toBeGreaterThanOrEqual(title.y + title.height);
});

test.describe("devices", () => {
  test("phones get a friendly block instead of the game", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      screen: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto("/sandbox/join");
    await expect(page.getByTestId("device-gate")).toBeVisible();
    await expect(page.getByRole("button", { name: "Join game" })).toHaveCount(
      0,
    );
  });

  test("iPads can play", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 810, height: 1080 },
      screen: { width: 810, height: 1080 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto("/sandbox/join");
    await expect(page.getByRole("button", { name: "Join game" })).toBeVisible();
  });
});
