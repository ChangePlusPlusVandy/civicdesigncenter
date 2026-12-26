// The main-game screens adapt live to the window (REQ-100, REQ-101): a real
// game runs from the lobby to the end, and in every phase the student's city
// view, the projector and the teacher's console are resized while open,
// through Chromebook, iPad (turned both ways) and phone sizes, then back.
// Turning a tablet swaps width and height mid-phase; the page must reflow
// without a reload. At each size nothing scrolls sideways, no number or label
// spills out of its box, the map scales to its box and still takes a tap,
// dialogs and notices stay on screen, the phase card stays centred and the
// projector puts its map above the panels when the screen stands upright.
// One city's numbers are pushed into the thousands first, so the widest
// values are the ones checked.
//
// It takes about a minute, so CI skips it: run `npm run test:e2e:devices`
// (or set E2E_DEVICES=1) before changing a layout. Set RESIZE_SHOTS to a
// folder to save a screenshot of every page at every size there.

import { mkdirSync } from "node:fs";
import { join as joinPath } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";

type Size = { name: string; width: number; height: number; phone?: true };

// Landscape iPad, then the same iPad turned upright, so one step is a
// rotation; a phone only for the player views (REQ-101).
const SIZES: Size[] = [
  { name: "chromebook-1366", width: 1366, height: 768 },
  { name: "ipad-landscape", width: 1080, height: 810 },
  { name: "ipad-portrait", width: 810, height: 1080 },
  { name: "ipad-mini", width: 768, height: 1024 },
  { name: "chromebook-1280", width: 1280, height: 800 },
  { name: "phone-390", width: 390, height: 844, phone: true },
  // A Chromebook's window under the browser's own bars.
  { name: "chromebook-short", width: 1366, height: 650 },
  { name: "back-1366", width: 1366, height: 768 },
];

type Kind = "student" | "projector" | "console";
type Watched = { page: Page; kind: Kind; name: string };

const SHOTS = process.env.RESIZE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// Everything on the page that does not fit, as readable lines.
async function problems(page: Page, kind: Kind): Promise<string[]> {
  return page.evaluate((kind) => {
    const found: string[] = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > vw) {
      found.push(`page scrolls sideways: ${root.scrollWidth} > ${vw}`);
    }
    // Hidden, or shown to screen readers only (sr-only, max-sm:sr-only).
    const shown = (el: Element) => {
      if (el.closest("[hidden], [aria-hidden='true']")) return false;
      for (let p: Element | null = el; p; p = p.parentElement) {
        const r = p.getBoundingClientRect();
        if (r.width <= 1 && r.height <= 1) return false;
      }
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    };
    const quote = (s: string) =>
      `"${s.replace(/\s+/g, " ").trim().slice(0, 40)}"`;
    const box = (r: DOMRect) =>
      `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`;
    const inside = (r: DOMRect, outer: DOMRect, slack = 1) =>
      r.left >= outer.left - slack &&
      r.right <= outer.right + slack &&
      r.top >= outer.top - slack &&
      r.bottom <= outer.bottom + slack;
    const viewport = new DOMRect(0, 0, vw, vh);

    // Text that spills out of the box it is in, or is cut off by a box that
    // hides its overflow. A box that scrolls on purpose (a wide table, a
    // long list) may hold more than it shows, but each cell must still hold
    // its own text.
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    const seen = new Set<string>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      const el = node.parentElement;
      if (!el || !text.trim() || el.closest("svg, script, style")) continue;
      if (!shown(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width < 0.5) continue;
      let block: Element = el;
      while (
        block.parentElement &&
        getComputedStyle(block).display.startsWith("inline") &&
        !getComputedStyle(block).display.includes("-")
      ) {
        block = block.parentElement;
      }
      const style = getComputedStyle(block);
      const ellipsis = style.textOverflow === "ellipsis";
      const numeric = /\d/.test(text) && /^[\s\d,.+−\-%×]+$/.test(text);
      if (ellipsis && !numeric) continue;
      const b = block.getBoundingClientRect();
      if (r.right > b.right + 1 || r.left < b.left - 1) {
        seen.add(
          `text spills out of its box: ${quote(text)} ${box(r)} in <${block.tagName.toLowerCase()}> ${box(b)}`,
        );
        continue;
      }
      for (
        let p = el.parentElement;
        p && p !== document.body;
        p = p.parentElement
      ) {
        const ps = getComputedStyle(p);
        const clipsX = ps.overflowX === "hidden" || ps.overflowX === "clip";
        const clipsY = ps.overflowY === "hidden" || ps.overflowY === "clip";
        const scrolls =
          ["auto", "scroll"].includes(ps.overflowX) ||
          ["auto", "scroll"].includes(ps.overflowY);
        if (scrolls) break;
        if (!clipsX && !clipsY) continue;
        const pb = p.getBoundingClientRect();
        // Wholly outside: hidden on purpose (a row that does not fit).
        const hidden =
          r.left >= pb.right - 1 ||
          r.right <= pb.left + 1 ||
          r.top >= pb.bottom - 1 ||
          r.bottom <= pb.top + 1;
        if (
          !hidden &&
          ((clipsX && (r.right > pb.right + 1 || r.left < pb.left - 1)) ||
            (clipsY && (r.bottom > pb.bottom + 1 || r.top < pb.top - 1)))
        ) {
          seen.add(
            `text cut off: ${quote(text)} ${box(r)} by <${p.tagName.toLowerCase()} aria-label="${p.getAttribute("aria-label") ?? ""}"> ${box(pb)}`,
          );
        }
        break;
      }
    }
    found.push(...seen);

    // The projector drops a row that does not fit whole; six lots and
    // their results must fit at these sizes. Once the round resolves, the
    // cities' changes take some of that room, and the title's count tells
    // the class how many there are.
    const resolved = [...document.querySelectorAll("th")].some(
      (th) => th.textContent === "This round",
    );
    for (const row of document.querySelectorAll(
      "section[aria-label='Up for auction'] li, section[aria-label='Auction results'] li",
    )) {
      if (kind !== "projector" || resolved) break;
      const list = row.parentElement!.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (!inside(r, list)) {
        found.push(
          `row hidden: ${quote((row as HTMLElement).innerText)} ${box(r)} in ${box(list)}`,
        );
      }
    }

    // Controls and cells whose content is wider than they are.
    for (const el of document.querySelectorAll(
      "button, [role='tab'], dd, td, th, input",
    )) {
      if (!shown(el) || el.closest("svg")) continue;
      const style = getComputedStyle(el);
      if (style.display.startsWith("inline") && !style.display.includes("-")) {
        continue;
      }
      if (["auto", "scroll"].includes(style.overflowX)) continue;
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
        found.push(
          `content wider than its box: <${el.tagName.toLowerCase()}> ${quote((el as HTMLElement).innerText ?? (el as HTMLInputElement).value ?? "")} ${el.scrollWidth} > ${el.clientWidth}`,
        );
      }
    }

    // A field's value, which scrollWidth does not measure: the teacher's
    // number boxes must show "14,994" whole.
    const ruler = document.createElement("canvas").getContext("2d")!;
    for (const el of document.querySelectorAll<HTMLInputElement>(
      "input[type='text'], input:not([type])",
    )) {
      if (!shown(el) || !el.value) continue;
      const style = getComputedStyle(el);
      ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room =
        el.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      const width = ruler.measureText(el.value).width;
      if (width > room + 0.5) {
        found.push(
          `value cut off in a field: "${el.value}" ${Math.round(width)} > ${Math.round(room)}`,
        );
      }
    }

    // Dialogs and notices stay on screen, and so do the cards.
    for (const el of document.querySelectorAll("dialog[open]")) {
      const r = el.getBoundingClientRect();
      if (!inside(r, viewport)) {
        found.push(`dialog off screen: ${box(r)} in ${vw}×${vh}`);
      }
      if (r.left < 8 || r.right > vw - 8) {
        found.push(`dialog touches the screen's edge: ${box(r)} in ${vw}`);
      }
      if (el.scrollWidth > el.clientWidth + 1) {
        found.push(
          `dialog content wider than the dialog: ${el.scrollWidth} > ${el.clientWidth}`,
        );
      }
      for (const part of el.querySelectorAll("*")) {
        if (!shown(part)) continue;
        const pr = part.getBoundingClientRect();
        if (!inside(pr, r)) {
          found.push(
            `dialog content outside the dialog: <${part.tagName.toLowerCase()}> ${quote((part as HTMLElement).innerText ?? "")} ${box(pr)} in ${box(r)}`,
          );
        }
      }
    }
    for (const el of document.querySelectorAll(
      "div.fixed[aria-live] > button, [role='alert']",
    )) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (!inside(r, viewport)) {
        found.push(
          `notice off screen: ${quote((el as HTMLElement).innerText)} ${box(r)}`,
        );
      }
    }
    const card = document.querySelector(".animate-title-card");
    if (card && shown(card)) {
      const r = card.getBoundingClientRect();
      if (!inside(r, viewport)) found.push(`phase card off screen: ${box(r)}`);
      if (Math.abs(r.left + r.width / 2 - vw / 2) > 2) {
        found.push(`phase card not centred: ${box(r)} in ${vw}`);
      }
    }
    const finale = document.querySelector(
      "section[aria-labelledby='finale-title']",
    );
    if (finale && shown(finale)) {
      const r = finale.getBoundingClientRect();
      if (!inside(r, viewport))
        found.push(`finale card cut off: ${box(r)} in ${vw}×${vh}`);
      const column = finale.parentElement!.getBoundingClientRect();
      if (
        Math.abs(r.left + r.width / 2 - (column.left + column.width / 2)) > 2
      ) {
        found.push(
          `finale card not centred in its column: ${box(r)} in ${box(column)}`,
        );
      }
    }

    // The map fills its box, keeps its shape and stays big enough to tap.
    const map = document.querySelector<SVGSVGElement>("svg[aria-label='Map']");
    if (map && shown(map)) {
      const r = map.getBoundingClientRect();
      const parent = map.parentElement!.getBoundingClientRect();
      if (r.width > parent.width + 1 || r.left < parent.left - 1) {
        found.push(`map wider than its box: ${box(r)} in ${box(parent)}`);
      }
      if (r.left < -1 || r.right > vw + 1)
        found.push(`map off screen: ${box(r)}`);
      // The whole drawing is inside the box, on screen and not covered
      // by a panel, so no row or column of tiles is lost.
      const drawing = map
        .querySelector(":scope > rect")!
        .getBoundingClientRect();
      if (!inside(drawing, r) || drawing.left < -1 || drawing.right > vw + 1) {
        found.push(`map drawing cut off: ${box(drawing)} in ${box(r)}`);
      }
      if (!document.querySelector("dialog[open]")) {
        for (const [x, y] of [
          [drawing.left + 3, drawing.top + 3],
          [drawing.right - 3, drawing.top + 3],
          [drawing.left + 3, drawing.bottom - 3],
          [drawing.right - 3, drawing.bottom - 3],
        ] as const) {
          if (y < 0 || y > vh) continue; // scrolled away, not covered
          const top = document.elementFromPoint(x, y);
          if (top && !map.contains(top)) {
            found.push(
              `map covered at ${Math.round(x)},${Math.round(y)} by <${top.tagName.toLowerCase()}> ${quote((top as HTMLElement).innerText ?? "")}`,
            );
          }
        }
      }
      const tile = map.querySelector("[role='button']");
      const min = kind === "console" ? 20 : 24;
      if (tile) {
        const t = tile.getBoundingClientRect();
        if (t.width < min || t.height < min) {
          found.push(
            `map tiles too small to tap: ${Math.round(t.width)}×${Math.round(t.height)}`,
          );
        }
      }
      // The projector: an upright screen puts the map above the panels, a
      // wide one beside them. With the debrief shown, the map sits beside
      // the cities, below the debrief, on any screen (REQ-071).
      if (kind === "projector") {
        const cities = document.querySelector("section[aria-label='Cities']");
        const debrief = document
          .querySelector("#debrief-title")
          ?.closest("section");
        if (cities && debrief) {
          const c = cities.getBoundingClientRect();
          const d = debrief.getBoundingClientRect();
          if (r.top < d.bottom - 1 || c.top < d.bottom - 1) {
            found.push(
              `debrief: map ${box(r)} or cities ${box(c)} not below the debrief ${box(d)}`,
            );
          }
          if (r.right > c.left + 1) {
            found.push(
              `debrief: map ${box(r)} not beside the cities ${box(c)}`,
            );
          }
          if (r.bottom > vh + 1 || c.bottom > vh + 1) {
            found.push(
              `projector scrolls: map ${box(r)}, cities ${box(c)} in ${vw}×${vh}`,
            );
          }
        } else if (cities) {
          const c = cities.getBoundingClientRect();
          if (vh > vw && r.bottom > c.top + 1) {
            found.push(
              `portrait projector: map ${box(r)} not above the panels ${box(c)}`,
            );
          }
          if (vw > vh && r.right > c.left + 1) {
            found.push(
              `landscape projector: map ${box(r)} not beside the panels ${box(c)}`,
            );
          }
          if (r.bottom > vh + 1 || c.bottom > vh + 1) {
            found.push(
              `projector scrolls: map ${box(r)}, cities ${box(c)} in ${vw}×${vh}`,
            );
          }
        }
      }
    }
    return found;
  }, kind);
}

// Two animation frames: the layout after the resize has been drawn.
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

// The student's map takes a tap after the resize: the tapped tile is chosen.
async function tapTile(page: Page, index: number) {
  const tiles = page
    .getByRole("region", { name: "Your map" })
    .getByRole("group", { name: "Map" })
    .getByRole("button");
  const count = await tiles.count();
  const tile = tiles.nth((index * 7) % count);
  await tile.tap();
  await expect(tile).toHaveAttribute("aria-pressed", "true");
}

// Nothing moving: phase cards, rows wiping in and cards rising are done.
const still = (page: Page) =>
  page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every(
          (a) =>
            a.playState !== "running" ||
            a.effect?.getTiming().iterations === Infinity,
        ),
    undefined,
    { timeout: 15_000 },
  );

let taps = 0;

// Resizes every watched page through every size and checks each one.
async function sweep(phase: string, pages: Watched[]) {
  for (const w of pages) {
    await w.page.bringToFront();
    await expect(w.page.locator(".animate-title-card")).toHaveCount(0, {
      timeout: 10_000,
    });
    await still(w.page);
  }
  for (const size of SIZES) {
    for (const w of pages) {
      if (size.phone && w.kind !== "student") continue;
      await w.page.bringToFront();
      await w.page.setViewportSize({ width: size.width, height: size.height });
      await settle(w.page);
      if (w.name === "student") await tapTile(w.page, taps++);
      await settle(w.page);
      if (SHOTS) {
        await w.page.screenshot({
          path: joinPath(SHOTS, `${phase}--${w.name}--${size.name}.png`),
          fullPage: true,
        });
      }
      expect
        .soft(
          await problems(w.page, w.kind),
          `${phase}: ${w.name} at ${size.name}`,
        )
        .toEqual([]);
    }
  }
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

const touchContext = (browser: Browser) =>
  browser.newContext({ hasTouch: true, viewport: SIZES[0]! });

test.use({ actionTimeout: 15_000 });
test.skip(
  !!process.env.CI && !process.env.E2E_DEVICES,
  "slow; run npm run test:e2e:devices",
);

test("every main-game screen reflows live as the window is resized and turned (REQ-100, REQ-101)", async ({
  browser,
}) => {
  test.setTimeout(300_000);

  // The teacher makes a game with the default five cities.
  const teacher = await (await browser.newContext()).newPage();
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`r${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await teacher.getByRole("button", { name: "New game" }).first().click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const projectorUrl = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;

  // A laptop, not a touch screen, whose larger smallest text fits fewer rows.
  const projector = await (
    await browser.newContext({ viewport: SIZES[0]! })
  ).newPage();
  await projector.goto(projectorUrl);
  await expect(projector.getByText(code).first()).toBeVisible();

  // Six players join; the first is the one whose screen is watched.
  const players: Page[] = [];
  for (let i = 0; i < 6; i++) {
    const page = await (await touchContext(browser)).newPage();
    await page.goto(`/join?code=${code}`);
    await page.getByLabel("Your name").fill(`Player${i + 1}`);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.getByTestId("pin")).toHaveText(/^\d{4}$/);
    await page.getByRole("link", { name: "Go to my city" }).click();
    await expect(page.getByRole("group", { name: "Map" })).toBeVisible();
    players.push(page);
  }
  const student = players[0]!;
  await expect(teacher.getByText("Players (6)")).toBeVisible();
  const watched: Watched[] = [
    { page: student, kind: "student", name: "student" },
    { page: projector, kind: "projector", name: "projector" },
    { page: teacher, kind: "console", name: "console" },
  ];
  await sweep("1-lobby", watched);

  // Auction. The watched player's city gets numbers in the thousands from
  // the teacher's own controls (RULE-131, RULE-132): wealth 12,450.
  await teacher.setViewportSize(SIZES[0]!);
  await step(teacher, "Start the game");
  // The phase card stays centred while the projector is turned (REQ-038).
  await expect(projector.locator(".animate-title-card")).toBeVisible();
  for (const size of [SIZES[1]!, SIZES[2]!]) {
    await projector.setViewportSize(size);
    await settle(projector);
    expect
      .soft(
        await problems(projector, "projector"),
        `phase card at ${size.name}`,
      )
      .toEqual([]);
  }
  const cityName = (await student
    .locator("header")
    .first()
    .getByText(/ City$/)
    .first()
    .textContent())!.trim();
  await teacher.getByRole("tab", { name: "Cities" }).click();
  for (const [key, value] of [
    ["Lumber", 9999],
    ["Clay", 2451],
    ["Copper", 0],
    ["Food", 9999],
    ["People", 9999],
    ["Happiness", 9999],
    ["Pollution", 9999],
  ] as const) {
    const cell = teacher.getByLabel(`${cityName}: ${key}`);
    await cell.fill(String(value));
    await cell.press("Enter");
  }
  await expect(
    student.getByRole("definition").filter({ hasText: "12,450" }),
  ).toBeVisible();
  await expect(projector.getByRole("cell", { name: "12,450" })).toBeVisible();

  // Six lots, the most the projector lists by name. How many a round opens
  // is random.
  await teacher.getByRole("tab", { name: "Auction" }).click();
  const title = teacher.getByText(/^Up for auction \(\d+\)$/);
  const opened = Number(/\d+/.exec((await title.textContent())!)![0]);
  for (let lots = opened + 1; lots <= 6; lots++) {
    await teacher.getByRole("button", { name: "Add to auction" }).click();
    await expect(title).toHaveText(`Up for auction (${lots})`);
  }
  await expect(projector.getByText("6 lots")).toBeVisible();

  // Every player bids 1 on a lot, if any suits the city: the lots are random.
  for (const page of players) {
    // A lot the city can pay for: the watched city has no copper now.
    const more = page
      .getByRole("article")
      .filter({ hasNotText: "no free place" })
      .getByRole("button", { name: "More" })
      .and(page.locator(":enabled"))
      .first();
    if (await more.count()) await more.click();
  }
  await sweep("2-auction", watched);

  // Each city gets a building in storage, whoever wins the bids.
  await teacher.setViewportSize(SIZES[0]!);
  await teacher.getByRole("tab", { name: "Map" }).click();
  const cities = await teacher
    .getByLabel("City that gets it")
    .locator("option")
    .count();
  for (let i = 0; i < cities; i++) {
    await teacher.getByLabel("City that gets it").selectOption({ index: i });
    await teacher.getByRole("button", { name: "Add to storage" }).click();
    await teacher.getByRole("button", { name: "Add to storage" }).click();
  }
  await teacher.waitForTimeout(1500);
  await step(teacher, "Close bids");

  // Build: the confirm dialog stays on screen through every size, then the
  // building goes on the map with a tap.
  await expect(student.locator("header").first()).toContainText("Build");
  await expect(student.locator(".animate-title-card")).toHaveCount(0, {
    timeout: 5000,
  });
  await teacher.getByRole("tab", { name: "Map" }).click();
  await sweep("3-build", watched);
  await student.setViewportSize(SIZES[2]!);
  await student.getByRole("tab", { name: "Buildings" }).click();
  await student.getByRole("button", { name: "Choose a place" }).first().click();
  await student
    .getByRole("group", { name: "Map" })
    .getByRole("button", { name: /empty/ })
    .first()
    .tap();
  const confirm = student.getByRole("dialog");
  await expect(confirm).toBeVisible();
  for (const size of SIZES) {
    await student.setViewportSize(size);
    await settle(student);
    if (SHOTS) {
      await student.screenshot({
        path: joinPath(SHOTS, `4-build-confirm--student--${size.name}.png`),
      });
    }
    expect
      .soft(await problems(student, "student"), `build confirm at ${size.name}`)
      .toEqual([]);
  }
  await confirm.getByRole("button", { name: "Build here" }).tap();
  await expect(confirm).toBeHidden();
  for (const page of players.slice(1)) {
    await page.getByRole("tab", { name: "Buildings" }).click();
    await page.getByRole("button", { name: "Choose a place" }).first().click();
    await page
      .getByRole("group", { name: "Map" })
      .getByRole("button", { name: /empty/ })
      .first()
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Build here" })
      .click();
  }

  // Results, then a gift to the watched city: its notice and the report.
  await teacher.setViewportSize(SIZES[0]!);
  await step(teacher, "Run the round");
  await expect(student.getByText("Round 1: your city")).toBeVisible();
  const giver = players.find((p) => p !== student)!;
  await giver.getByRole("tab", { name: "Gifts" }).click();
  await giver.getByRole("combobox").first().selectOption({ label: cityName });
  await giver.getByRole("button", { name: /^Give 1 / }).click();
  // The giver's notice stays on screen while that page is turned.
  await expect(
    giver.getByRole("button", { name: /^You gave 1 / }),
  ).toBeVisible();
  for (const size of [SIZES[5]!, SIZES[3]!, SIZES[1]!]) {
    await giver.setViewportSize(size);
    await settle(giver);
    if (SHOTS) {
      await giver.screenshot({
        path: joinPath(SHOTS, `5-results--gift-notice--${size.name}.png`),
      });
    }
    expect
      .soft(await problems(giver, "student"), `gift notice at ${size.name}`)
      .toEqual([]);
  }
  await expect(
    student.getByRole("heading", { name: /^Gift from / }),
  ).toBeVisible();
  await teacher.getByRole("tab", { name: "Cities" }).click();
  await sweep("5-results", watched);
  // The trade-only view.
  await student.goto(`/play/${code}`);
  await expect(
    student.getByRole("heading", { name: "Give to another city" }),
  ).toBeVisible();
  await sweep("6-trade", [{ page: student, kind: "student", name: "trade" }]);
  await student.goto(`/city/${code}`);
  await expect(student.getByRole("group", { name: "Map" })).toBeVisible();

  // The end: the closing card rises on the projector and stays in view.
  // The teacher's confirm dialog stays on screen while the console turns.
  await teacher.getByRole("button", { name: "End game", exact: true }).click();
  for (const size of SIZES.filter((s) => !s.phone)) {
    await teacher.setViewportSize(size);
    await settle(teacher);
    if (SHOTS) {
      await teacher.screenshot({
        path: joinPath(SHOTS, `7-end-confirm--console--${size.name}.png`),
      });
    }
    expect
      .soft(await problems(teacher, "console"), `end confirm at ${size.name}`)
      .toEqual([]);
  }
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name: /End/ })
    .click();
  await expect(
    student.getByRole("heading", { name: "Your city at the end" }),
  ).toBeVisible();
  await expect(projector.locator("#finale-title")).toBeVisible();
  await expect(projector.locator(".animate-title-card")).toHaveCount(0, {
    timeout: 5000,
  });
  await sweep("7-ended", watched);

  // REQ-071, REQ-072: the debrief takes the closing card's place.
  await teacher.getByRole("tab", { name: "Debrief" }).click();
  await teacher.getByRole("button", { name: "Show on projector" }).click();
  await expect(
    projector.getByRole("heading", { name: "How nature changed" }),
  ).toBeVisible();
  await sweep("8-debrief", watched);
});
