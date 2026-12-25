// The main game with real browsers and the real server (REQ-010 – REQ-047):
// a teacher makes a game, two students play a round, and the projector watches.

import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";

const newPage = async (browser: Browser, options?: BrowserContextOptions) =>
  (await browser.newContext(options)).newPage();

// REQ-101: player views work at 360 px wide.
const PHONE = {
  viewport: { width: 360, height: 740 },
  screen: { width: 360, height: 740 },
  isMobile: true,
  hasTouch: true,
};

async function join(
  browser: Browser,
  code: string,
  name: string,
  device?: BrowserContextOptions,
) {
  const page = await newPage(browser, device);
  await page.goto(`/join?code=${code}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByTestId("pin")).toHaveText(/^\d{4}$/);
  const pin = (await page.getByTestId("pin").textContent())!;
  await page.getByRole("link", { name: "Go to my city" }).click();
  return { page, pin };
}

// REQ-106: no WCAG 2.2 AA problem that axe can find.
async function expectAccessible(...pages: Page[]) {
  for (const page of pages) {
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
      page.url(),
    ).toEqual([]);
  }
}

// The teacher's main button. It asks first when a city is not ready.
async function step(teacher: Page, name: string) {
  await teacher.getByRole("button", { name, exact: true }).click();
  const confirm = teacher.getByRole("dialog");
  await confirm
    .getByRole("button", { name, exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
}

test("a teacher customizes a game and a class plays a round", async ({
  browser,
}) => {
  const teacher = await newPage(browser);
  await teacher.goto("/teach");
  await expect(teacher.getByLabel("Email")).toBeVisible();
  await expectAccessible(teacher);
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`t${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("wrong");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await expect(teacher.getByRole("alert")).toContainText(/invite code/i);
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();

  // Two cities, one of them renamed.
  await teacher.getByRole("button", { name: "New game" }).first().click();
  for (let i = 0; i < 3; i++) {
    await teacher.getByRole("button", { name: "One city fewer" }).click();
  }
  await teacher
    .getByRole("textbox", { name: "Name of city 1" })
    .fill("Riverside");
  await expectAccessible(teacher);
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const link = teacher.getByRole("link", { name: "Open projector" });
  const projectorUrl = (await link.getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;

  // Players spread over the cities.
  const ana = await join(browser, code, "Ana");
  const ben = await join(browser, code, "Ben", PHONE);
  await expect(teacher.getByText("Players (2)")).toBeVisible();
  const projector = await newPage(browser);
  await projector.goto(projectorUrl);
  await expect(projector.getByText("Riverside").first()).toBeVisible();

  // Auction: Ana bids 1 on a lot that fits her city, alone, so her city wins it.
  await step(teacher, "Start the game");
  // REQ-038: the city view and the projector announce the new phase.
  for (const page of [ana.page, projector]) {
    await expect(
      page.getByRole("status").filter({ hasText: "Round 1" }),
    ).toContainText("Auction");
  }
  const lot = ana.page
    .getByRole("article")
    .filter({ hasNotText: "no free place" })
    .first();
  await lot.getByRole("button", { name: "More" }).click();
  await expectAccessible(teacher, ana.page, ben.page, projector);
  const building = (await lot.getAttribute("aria-label"))!;
  await expect(teacher.getByRole("tab", { name: "Auction" })).toBeVisible();
  await expect(ben.page.getByText("Riverside bid")).toHaveCount(0);
  // The bid is saved after a short pause.
  await ana.page.waitForTimeout(1500);
  await step(teacher, "Close bids");

  // Build: she places it on the first free tile.
  await ana.page.getByRole("button", { name: "Choose a place" }).click();
  // With the keyboard: the map is one Tab stop, arrow keys move in it.
  const tiles = ana.page
    .getByRole("group", { name: "Map" })
    .getByRole("button", { name: /empty/ });
  await tiles.first().focus();
  await ana.page.keyboard.press("ArrowRight");
  await expect(tiles.first()).not.toBeFocused();
  await ana.page.keyboard.press("Enter");
  await ana.page.getByRole("button", { name: "Build here" }).click();
  await expect(
    ana.page.getByRole("heading", { name: "On your map" }),
  ).toBeVisible();
  await expect(
    ana.page.getByRole("heading", { name: building }).first(),
  ).toBeVisible();
  await step(teacher, "Run the round");
  await expect(ana.page.getByText("Round 1: your city")).toBeVisible();
  // The phase bar, not the phase card that also says "Results" (REQ-038).
  await expect(
    projector.getByText("Results", { exact: true }).first(),
  ).toBeVisible();
  await expectAccessible(teacher, ana.page, ben.page, projector);
  const overflow = await ben.page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "sideways scrolling on a phone").toBeLessThanOrEqual(0);

  // REQ-004: Ben opens only the trading and gives without any approval.
  await ben.page.getByRole("button", { name: /my PIN and team/ }).click();
  await ben.page.getByRole("link", { name: "Show only trading" }).click();
  await expect(ben.page).toHaveURL(new RegExp(`/play/${code}$`));
  await expect(ben.page.getByRole("group", { name: "Map" })).toHaveCount(0);
  await ben.page.getByRole("button", { name: /^Give 1 / }).click();
  await expect(
    ana.page.getByRole("heading", { name: /^Gift from / }),
  ).toBeVisible();
  await expect(ana.page.getByText(/^You got 1 /)).toBeVisible();
  await expectAccessible(ben.page);

  // REQ-048: the raw data shows the gift, and stays shut until bids are shown.
  await teacher.getByRole("tab", { name: "Debug" }).click();
  await expect(teacher.getByText("trade.gift_sent")).toHaveCount(0);
  await teacher.getByRole("button", { name: "Show raw data and bids" }).click();
  await expect(teacher.getByText(/#\d+ trade\.gift_sent/)).toBeVisible();
  const raw = teacher
    .getByRole("group")
    .filter({ has: teacher.getByText(/^buildings/) });
  await raw.getByText(/^buildings/).click();
  await expect(raw.getByText('"city": "red"')).toBeVisible();
  await expectAccessible(teacher);

  // Ana comes back on another device; the first one stops.
  const again = await newPage(browser);
  await again.goto(`/join?code=${code}`);
  await again.getByLabel("Your name").fill("ana");
  await again.getByRole("button", { name: "Join", exact: true }).click();
  await again.getByLabel("PIN").fill(ana.pin);
  await again.getByRole("button", { name: "Come back" }).click();
  await again.getByRole("link", { name: "Go to my city" }).click();
  await expect(again.getByText("Riverside").first()).toBeVisible();
  await expect(
    ana.page.getByRole("link", { name: "Join again" }),
  ).toBeVisible();

  // The export holds the log and no names.
  const csv = await teacher.request.get(
    `/api/games/${teacher.url().split("/").pop()}/export/events.csv`,
  );
  expect(csv.status()).toBe(200);
  const text = await csv.text();
  expect(text).toContain("building.placed");
  expect(text).not.toMatch(/\bAna\b|\bBen\b/);
});
