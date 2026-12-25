// Teacher moderation in the main game with real browsers (REQ-041,
// ARCH-042, ARCH-043): lock the room, reset a seat, kick, and move a player
// to another city. The socket tests cover the server; these cover what the
// students see.

import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close();
});

const newPage = async (browser: Browser) =>
  (await browser.newContext()).newPage();

// A signed-up teacher with a new two-city game in its lobby.
async function newGame(browser: Browser) {
  const teacher = await newPage(browser);
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher
    .getByLabel("Email")
    .fill(`m${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await teacher.getByRole("button", { name: "New game" }).first().click();
  for (let i = 0; i < 3; i++) {
    await teacher.getByRole("button", { name: "One city fewer" }).click();
  }
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const href = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(href)![1]!;
  return { teacher, code };
}

// Fills in the join form; the caller checks the outcome.
async function tryJoin(page: Page, code: string, name: string) {
  await page.goto(`/join?code=${code}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Join", exact: true }).click();
}

async function join(browser: Browser, code: string, name: string) {
  const page = await newPage(browser);
  await tryJoin(page, code, name);
  await expect(page.getByTestId("pin")).toHaveText(/^\d{4}$/);
  const pin = (await page.getByTestId("pin").textContent())!;
  await page.getByRole("link", { name: "Go to my city" }).click();
  const city = cityName(page);
  await expect(city).not.toHaveText("");
  return { page, pin, city: (await city.textContent())!.trim() };
}

// The city view's title bar; full-page messages have no header.
const cityName = (page: Page) => page.locator("header h1");

// Starts the game. The teacher is asked first when a city is not ready.
async function start(teacher: Page) {
  const name = "Start the game";
  await teacher.getByRole("button", { name, exact: true }).click();
  const confirm = teacher
    .getByRole("dialog")
    .getByRole("button", { name, exact: true });
  const started = teacher.getByRole("tab", { name: "Auction" });
  await expect(confirm.or(started).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.click();
  await expect(started).toBeVisible();
}

// Lot cards, in the auction's order (the same for every city).
const lots = (page: Page) => page.getByRole("article");
const bidInput = (lot: Locator) => lot.getByRole("textbox");

// The first lot this player's city can bid on and place. An index, since two
// lots may offer the same building.
async function biddable(page: Page): Promise<number> {
  await expect(lots(page).first()).toBeVisible();
  const cards = await lots(page).all();
  for (const [i, card] of cards.entries()) {
    const text = (await card.textContent()) ?? "";
    const more = card.getByRole("button", { name: "More" });
    if (!text.includes("no free place") && (await more.isEnabled())) return i;
  }
  throw new Error("no lot to bid on");
}

// After a reload the page shows only what the server holds.
async function expectSavedBid(page: Page, lot: number, amount: string) {
  await page.reload();
  await expect(bidInput(lots(page).nth(lot))).toHaveValue(amount);
}

// Bids are sent after a short pause. The teacher's console counts the bids
// in without showing them, so a counted bid has reached the server.
async function expectBidsIn(teacher: Page, text: string) {
  await teacher.getByRole("tab", { name: "Auction" }).click();
  await expect(teacher.getByText(text, { exact: true })).toBeVisible();
}

async function manage(teacher: Page, name: string) {
  await teacher.getByRole("button", { name: `Manage ${name}` }).click();
  return teacher.getByRole("dialog", { name });
}

test("a locked room refuses new students and keeps the class playing", async ({
  browser,
}) => {
  const { teacher, code } = await newGame(browser);
  const ana = await join(browser, code, "Ana");
  await expect(teacher.getByText("Players (1)")).toBeVisible();

  await teacher.getByRole("button", { name: "Lock room" }).click();
  await expect(teacher.getByText("Locked: nobody new can join.")).toBeVisible();

  // REQ-041: a new name is refused with a message, and nobody is added.
  const cara = await newPage(browser);
  await tryJoin(cara, code, "Cara");
  await expect(cara.getByRole("alert")).toContainText(/locked this game/i);
  await expect(cara.getByTestId("pin")).toHaveCount(0);
  await expect(teacher.getByText("Players (1)")).toBeVisible();

  // Ana, already in, still plays: her bid reaches the server.
  await start(teacher);
  const i = await biddable(ana.page);
  const lot = lots(ana.page).nth(i);
  await lot.getByRole("button", { name: "More" }).click();
  await expect(bidInput(lot)).toHaveValue("1");
  await expectBidsIn(teacher, "1 bid in");
  await expectSavedBid(ana.page, i, "1");

  // Unlocked, the room takes new students again.
  await teacher.getByRole("button", { name: "Unlock room" }).click();
  await expect(teacher.getByText("Locked: nobody new can join.")).toHaveCount(
    0,
  );
  await tryJoin(cara, code, "Cara");
  await expect(cara.getByTestId("pin")).toHaveText(/^\d{4}$/);
});

test("a reset seat signs the student out until they use the new PIN", async ({
  browser,
}) => {
  const { teacher, code } = await newGame(browser);
  const ana = await join(browser, code, "Ana");

  const dialog = await manage(teacher, "Ana");
  await dialog.getByRole("button", { name: "Reset PIN" }).click();
  const shown = dialog.getByRole("status");
  await expect(shown).toContainText(/New PIN: \d{4}/);
  const pin = /\d{4}/.exec((await shown.textContent())!)![0];
  await dialog.getByRole("button", { name: "Done" }).click();

  // ARCH-035: the old seat stops at once.
  await expect(
    ana.page.getByRole("heading", {
      name: "You're not connected here anymore",
    }),
  ).toBeVisible();
  await ana.page.getByRole("link", { name: "Join again" }).click();
  await expect(ana.page.getByLabel("Your name")).toHaveValue("Ana");
  await ana.page.getByRole("button", { name: "Join", exact: true }).click();

  // REQ-013: the old PIN no longer works; the new one does.
  await ana.page.getByLabel("PIN").fill(ana.pin === pin ? "0000" : ana.pin);
  await ana.page.getByRole("button", { name: "Come back" }).click();
  await expect(ana.page.getByRole("alert")).toContainText(/don't match/);
  await ana.page.getByLabel("PIN").fill(pin);
  await ana.page.getByRole("button", { name: "Come back" }).click();
  await ana.page.getByRole("link", { name: "Go to my city" }).click();
  await expect(cityName(ana.page)).toHaveText(ana.city);
  await expect(teacher.getByText("Players (1)")).toBeVisible();
});

test("a kicked student is disconnected and cannot join again", async ({
  browser,
}) => {
  const { teacher, code } = await newGame(browser);
  const ana = await join(browser, code, "Ana");
  const ben = await join(browser, code, "Ben");
  await start(teacher);
  await expect(
    ana.page.getByRole("button", { name: "More" }).first(),
  ).toBeVisible();

  const dialog = await manage(teacher, "Ana");
  await dialog.getByRole("button", { name: "Remove from game" }).click();
  await teacher
    .getByRole("dialog", { name: "Remove Ana?" })
    .getByRole("button", { name: "Remove player" })
    .click();
  await expect(teacher.getByText("Players (1)")).toBeVisible();

  // ARCH-042: her city view is gone, with a message in its place. The
  // wording is the general "not connected" one for now.
  await expect(cityName(ana.page)).toHaveCount(0);
  await expect(ana.page.getByRole("heading", { level: 1 })).not.toHaveText("");
  await expect(ana.page.getByRole("button", { name: "More" })).toHaveCount(0);
  await expect(ana.page.getByRole("article")).toHaveCount(0);

  // She can't come back, with or without her PIN.
  const again = await newPage(browser);
  await tryJoin(again, code, "Ana");
  await expect(again.getByRole("alert")).toContainText(/removed you/i);
  await expect(again.getByTestId("pin")).toHaveCount(0);

  // Ben is not affected.
  await expect(cityName(ben.page)).toHaveText(ben.city);
  await expect(
    ben.page.getByRole("button", { name: "More" }).first(),
  ).toBeVisible();
});

test("a student moved to another city sees only that city's bids", async ({
  browser,
}) => {
  const { teacher, code } = await newGame(browser);
  const ana = await join(browser, code, "Ana");
  const ben = await join(browser, code, "Ben");
  expect(ben.city).not.toBe(ana.city);
  await start(teacher);

  // Ben's city bids on a lot; Ana's city doesn't see it (ARCH-024).
  const i = await biddable(ben.page);
  const lot = lots(ben.page).nth(i);
  await lot.getByRole("button", { name: "More" }).click();
  await expect(bidInput(lot)).toHaveValue("1");
  await expectBidsIn(teacher, "1 bid in");
  await expectSavedBid(ben.page, i, "1");
  await expect(bidInput(lots(ana.page).nth(i))).toHaveValue("");

  // ARCH-043: the move works mid-game; Ben's view follows him (ARCH-021).
  const dialog = await manage(teacher, "Ben");
  await dialog.getByLabel("Team").selectOption({ label: ana.city });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(cityName(ben.page)).toHaveText(ana.city);
  await expect(bidInput(lots(ben.page).nth(i))).toHaveValue("");
  // After a reload too, so nothing is left from the old view.
  await ben.page.reload();
  await expect(cityName(ben.page)).toHaveText(ana.city);
  await expect(bidInput(lots(ben.page).nth(i))).toHaveValue("");

  // His new team shares bids with him: Ana's bid shows on his page.
  const j = await biddable(ana.page);
  await lots(ana.page).nth(j).getByRole("button", { name: "More" }).click();
  await expect(bidInput(lots(ben.page).nth(j))).toHaveValue("1");
});
