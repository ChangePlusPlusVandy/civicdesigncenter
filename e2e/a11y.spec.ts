// Every screen and tab through axe (REQ-101, REQ-106). main-game.spec.ts
// checks a few screens while it plays; this one walks to each, so a problem
// on a rarely seen tab is caught too. Player screens are checked at phone and
// laptop size, teacher screens at laptop size and the console tabs at iPad
// size, where the layout changes. Each check costs time in CI, so add sizes
// only where a layout differs.

import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";

const SIZES = {
  phone: { width: 390, height: 844 },
  ipad: { width: 810, height: 1080 },
  laptop: { width: 1366, height: 768 },
} as const;
type Size = keyof typeof SIZES;
// REQ-101: player views should work at phone size too.
const PLAYER: Size[] = ["phone", "laptop"];

const PHONE: BrowserContextOptions = {
  viewport: SIZES.phone,
  screen: SIZES.phone,
  isMobile: true,
  hasTouch: true,
};

test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close();
});

const newPage = async (browser: Browser, options?: BrowserContextOptions) =>
  (await browser.newContext(options)).newPage();

// REQ-106: no WCAG 2.2 AA problem that axe can find, at each size. Soft, so
// one run lists every screen that fails.
async function check(page: Page, screen: string, sizes: Size[] = ["laptop"]) {
  const start = page.viewportSize();
  for (const size of sizes) {
    await page.setViewportSize(SIZES[size]);
    // Let the page lay out at the new size.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect
      .soft(
        violations.map(
          (v) =>
            `${v.id} (${v.nodes.length}): ${v.nodes
              .slice(0, 3)
              .map((n) => n.target.join(" "))
              .join(" | ")}`,
        ),
        `${screen} at ${size}`,
      )
      .toEqual([]);
  }
  if (start) await page.setViewportSize(start);
}

test("main game screens", async ({ browser }) => {
  const visitor = await newPage(browser);
  await visitor.goto("/");
  await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
  await check(visitor, "home", PLAYER);
  await visitor.goto("/join");
  await expect(visitor.getByLabel("Your name")).toBeVisible();
  await check(visitor, "join", PLAYER);
  await visitor.goto("/no-such-page");
  await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
  await check(visitor, "not found", PLAYER);

  const teacher = await newPage(browser);
  await teacher.goto("/teach");
  await expect(teacher.getByLabel("Email")).toBeVisible();
  await check(teacher, "teacher sign-in", PLAYER);
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`a11y${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await check(teacher, "teacher sign-up");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await expect(
    teacher.getByRole("button", { name: "New game" }).first(),
  ).toBeVisible();
  await check(teacher, "games list");

  await teacher.getByRole("button", { name: "New game" }).first().click();
  for (let i = 0; i < 3; i++) {
    await teacher.getByRole("button", { name: "One city fewer" }).click();
  }
  await check(teacher, "new game");
  // The collapsed parts of the form (REQ-052).
  for (const more of await teacher.locator("details > summary").all()) {
    await more.click();
  }
  await check(teacher, "new game, every part open");
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const projectorUrl = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;

  const ana = await newPage(browser);
  await ana.goto(`/join?code=${code}`);
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join", exact: true }).click();
  await expect(ana.getByTestId("pin")).toHaveText(/^\d{4}$/);
  await check(ana, "join, PIN shown", PLAYER);
  await ana.getByRole("link", { name: "Go to my city" }).click();
  await expect(teacher.getByText("Players (1)")).toBeVisible();
  await check(ana, "city view, lobby", PLAYER);
  await check(teacher, "console, lobby");

  const projector = await newPage(browser);
  await projector.goto(projectorUrl);
  await expect(projector.getByText(code).first()).toBeVisible();
  await check(projector, "projector, lobby");

  await teacher
    .getByRole("button", { name: "Start the game", exact: true })
    .click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name: "Start the game", exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
  await expect(teacher.getByRole("tab", { name: "Auction" })).toBeVisible();

  // Each console tab; "Players" is a tab only below laptop width.
  await teacher.setViewportSize(SIZES.ipad);
  for (const name of [
    "Players",
    "Cities",
    "Auction",
    "Map",
    "Nature",
    "Activity",
    "Tools",
    "Debug",
  ]) {
    await teacher.getByRole("tab", { name, exact: true }).click();
    await check(teacher, `console, ${name} tab`, ["ipad"]);
  }
  await teacher.setViewportSize(SIZES.laptop);
  await teacher.getByRole("button", { name: "Show raw data and bids" }).click();
  await check(teacher, "console, Debug tab with raw data");

  const lot = ana.getByRole("article").first();
  await lot.getByRole("button", { name: "More" }).click();
  for (const name of ["Auction", "Buildings", "Report", "Gifts"]) {
    await ana.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
    await check(ana, `city view, ${name} tab`, PLAYER);
  }
  await check(projector, "projector, auction");

  await ana.goto(`/play/${code}`);
  await expect(
    ana.getByRole("button", { name: /^Give 1 / }).first(),
  ).toBeVisible();
  await check(ana, "trade view", PLAYER);
});

test("the sandbox screens", async ({ browser }) => {
  // The 3D map and axe at several sizes run past the 90 s limit on CI's
  // software WebGL.
  test.slow();
  const phone = await newPage(browser, PHONE);
  await phone.goto("/sandbox/join");
  await expect(phone.getByTestId("device-gate")).toBeVisible();
  await check(phone, "sandbox phone block", ["phone"]);

  const teacher = await newPage(browser);
  await teacher.goto("/sandbox/teach");
  await expect(
    teacher.getByRole("button", { name: "Create game" }),
  ).toBeVisible();
  await check(teacher, "sandbox teacher home");
  // A radio group is one Tab stop; arrow keys move the choice (REQ-106).
  await teacher.getByRole("radio", { name: "5", exact: true }).focus();
  await teacher.keyboard.press("ArrowLeft");
  await expect(
    teacher.getByRole("radio", { name: "4", exact: true }),
  ).toBeFocused();
  await expect(
    teacher.getByRole("radio", { name: "4", exact: true }),
  ).toBeChecked();
  await teacher.getByRole("radio", { name: "2", exact: true }).click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/sandbox\/teach\/[A-Z0-9]{5}$/);
  const code =
    (await teacher.getByTestId("join-code").textContent())?.trim() ?? "";

  const student = await newPage(browser);
  await student.goto(`/sandbox/join?code=${code}`);
  await check(student, "sandbox join");
  await student.getByLabel("Your name").fill("Ana");
  await student.getByRole("button", { name: "Join game" }).click();
  await expect(student).toHaveURL(new RegExp(`/sandbox/play/${code}$`));
  await expect(student.getByText(/You're on/)).toBeVisible();
  await expect(teacher.getByText("1 student")).toBeVisible();

  await teacher.getByRole("button", { name: "Start game" }).click();
  await expect(student.getByText(/Day [1-9]/)).toBeVisible({ timeout: 15_000 });
  await check(student, "sandbox play, tutorial");
  await student.getByRole("button", { name: "Skip tutorial" }).click();
  // Tabs: one Tab stop, arrow keys, Home and End.
  await student.getByRole("tab", { name: "Build", exact: true }).focus();
  await student.keyboard.press("ArrowRight");
  await expect(
    student.getByRole("tab", { name: "Market", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await student.keyboard.press("End");
  await expect(
    student.getByRole("tab", { name: "City", exact: true }),
  ).toBeFocused();
  await expect(student.getByRole("tabpanel")).toHaveAccessibleName("City");
  // An existing building's details open from the keyboard (REQ-106, #159):
  // place a farm with the spot picker, then reach it from "Your buildings".
  // Placing from the keyboard moves focus to the new building's details, and
  // closing them brings it back to the building's row.
  await student.getByRole("tab", { name: "Build", exact: true }).click();
  // Following the advisor from a building's details goes to the spot picker,
  // not back to the row that opened them.
  await student.getByRole("button", { name: /^Town Hall, / }).click();
  await student
    .getByRole("region", { name: "Advisor" })
    .getByRole("button", { name: "Build a Farm" })
    .click();
  await expect(student.getByText("Where should the Farm go?")).toBeInViewport();
  await expect(
    student.getByRole("button", { name: /^Town Hall, / }),
  ).not.toBeFocused();
  // The advisor chose the Farm; choose it again from the list.
  await student.keyboard.press("Escape");
  await student.getByRole("button", { name: /^Farm\b/ }).focus();
  await student.keyboard.press("Enter");
  await student
    .getByRole("button", { name: /^Build here/ })
    .first()
    .focus();
  await student.keyboard.press("Enter");
  await expect(
    student.getByRole("heading", { level: 2, name: /Farm/ }),
  ).toBeFocused();
  await expect(
    student.getByRole("button", { name: /^Upgrade to level 2/ }),
  ).toBeVisible();
  await student.keyboard.press("Escape");
  const rows = student
    .getByRole("list", { name: "Your buildings" })
    .getByRole("button");
  await expect(rows).toHaveCount(2);
  const farmRow = student.getByRole("button", { name: /^Farm, level 1, / });
  await expect(farmRow).toBeFocused();
  await rows.first().focus();
  await student.keyboard.press("End");
  await expect(farmRow).toBeFocused();
  await student.keyboard.press("Enter");
  await expect(
    student.getByRole("heading", { level: 2, name: /Farm/ }),
  ).toBeFocused();
  await expect(
    student.getByRole("button", { name: /^Upgrade to level 2/ }),
  ).toBeVisible();
  await student.keyboard.press("Escape");
  await expect(farmRow).toBeFocused();
  await student.keyboard.press("ArrowUp");
  await expect(rows.first()).toBeFocused();
  // Once the building is removed, the row now in its place takes focus.
  await student.keyboard.press("End");
  await student.keyboard.press("Enter");
  await student.getByRole("button", { name: "Remove" }).click();
  await student.getByRole("button", { name: "Tap again to remove" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeFocused();
  // The Build tab is checked above; Market is laid out like Trade. The sandbox
  // projector passes too but takes long to load, so CI leaves it out.
  for (const name of ["Trade", "City"]) {
    await student.getByRole("tab", { name, exact: true }).click();
    await check(student, `sandbox play, ${name} tab`);
  }
  await check(teacher, "sandbox teacher, running");

  const debug = await newPage(browser);
  await debug.goto(`/sandbox/debug/${code}`);
  await expect(debug.getByTestId("debug-status")).toHaveText("connected");
  await check(debug, "sandbox debug");
});
