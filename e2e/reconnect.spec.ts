// Losing and regaining the network in the main game (REQ-105): a client
// that comes back resynchronizes from the full projection (ARCH-021), and a
// bid the server saved just before the drop counts exactly once. The page
// resends the cut-off bid with the same id, which the server answers from its
// log (ARCH-012).

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from "@playwright/test";

// A network the test can cut. Chromium's offline mode blocks new requests
// but leaves an open WebSocket alone, so socket.io would only notice after
// its heartbeat timeout (about 45 s). Closing the routed socket as well is
// what a dropped connection looks like to the page.
async function cuttableNetwork(context: BrowserContext) {
  const open = new Set<WebSocketRoute>();
  let offline = false;
  // Set while the test waits for the ack of one intent type.
  let armed: { type: string; ackId?: string; cut: () => void } | null = null;

  const down = async () => {
    offline = true;
    await context.setOffline(true);
    await Promise.all([...open].map((ws) => ws.close()));
  };

  await context.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (offline) {
      void ws.close();
      return;
    }
    const server = ws.connectToServer();
    open.add(ws);
    // With a handler set, each side's close must be passed on by hand.
    ws.onClose(() => {
      open.delete(ws);
      void server.close();
    });
    server.onClose(() => {
      open.delete(ws);
      void ws.close();
    });
    ws.onMessage((frame) => {
      // A socket.io event with an ack id: 42<id>["action",{...}]
      const sent = typeof frame === "string" && /^42(\d+)\[/.exec(frame);
      if (sent && armed && frame.includes(`"${armed.type}"`)) {
        armed.ackId = sent[1];
      }
      server.send(frame);
    });
    server.onMessage((frame) => {
      // Once the intent is out, nothing more reaches the page: neither the
      // new state nor the ack. The network goes down with the ack.
      if (!armed?.ackId) {
        ws.send(frame);
        return;
      }
      if (typeof frame === "string" && frame.startsWith(`43${armed.ackId}[`)) {
        const { cut } = armed;
        armed = null;
        void down().then(cut);
      }
    });
  });

  return {
    down,
    async up() {
      offline = false;
      await context.setOffline(false);
    },
    // Resolves once the server has acked the next `type` intent and the
    // network has been cut before the ack reached the page.
    cutBeforeAck(type: string): Promise<void> {
      return new Promise((resolve) => {
        armed = { type, cut: resolve };
      });
    },
  };
}

// The teacher's main button. It asks first when a city is not ready.
async function step(teacher: Page, name: string) {
  await teacher.getByRole("button", { name, exact: true }).click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
}

// A teacher with a two-city game in the auction, and Ana in Riverside.
async function auction(browser: Browser) {
  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`r${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await teacher.getByRole("button", { name: "New game" }).first().click();
  for (let i = 0; i < 3; i++) {
    await teacher.getByRole("button", { name: "One city fewer" }).click();
  }
  await teacher
    .getByRole("textbox", { name: "Name of city 1" })
    .fill("Riverside");
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const href = await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href");
  const code = /projector\/([A-Z0-9]+)/.exec(href!)![1]!;

  const anaContext = await browser.newContext();
  const anaNet = await cuttableNetwork(anaContext);
  const ana = await anaContext.newPage();
  await ana.goto(`/join?code=${code}`);
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join", exact: true }).click();
  await ana.getByRole("link", { name: "Go to my city" }).click();
  await expect(teacher.getByText("Players (1)")).toBeVisible();
  await step(teacher, "Start the game");

  // A lot that fits Ana's city.
  const lot = ana
    .getByRole("article")
    .filter({ hasNotText: "no free place" })
    .first();
  await expect(lot.getByRole("button", { name: "More" })).toBeEnabled();
  return { teacher, teacherContext, ana, anaNet, lot };
}

const bidsOnConsole = async (teacher: Page) => {
  await teacher.getByRole("tab", { name: "Auction" }).click();
  // Hidden on every load (RULE-053).
  await teacher.getByRole("button", { name: "Show bids" }).click();
  // One entry per city bid, such as "Riverside 1 wins".
  return teacher.getByText("Riverside 1", { exact: true });
};

// The accepted-action log, as the teacher exports it (EVT-001).
const bidEvents = async (teacher: Page) => {
  const gameId = teacher.url().split("/").pop();
  const csv = await teacher.request.get(
    `/api/games/${gameId}/export/events.csv`,
  );
  expect(csv.status()).toBe(200);
  return (await csv.text())
    .split("\n")
    .filter((line) => line.includes("auction.bid_changed"));
};

test("a bid saved as the network drops counts once after reconnecting", async ({
  browser,
}) => {
  const { teacher, ana, anaNet, lot } = await auction(browser);
  const offlineBanner = ana
    .getByRole("status")
    .filter({ hasText: "nothing you do counts" });

  // After its short pause the bid goes out and the server saves it, but
  // neither the new state nor the ack reaches the page.
  const cut = anaNet.cutBeforeAck("placeBid");
  await lot.getByRole("button", { name: "More" }).click();
  await cut;
  await expect(offlineBanner).toBeVisible();
  // The lost ack reads as a timeout; the page can't know the bid was saved
  // and shows the last state it has, without the bid.
  await expect(ana.getByText(/server didn't answer/)).toBeVisible();
  await expect(lot.getByRole("textbox")).toHaveValue("");

  // Back online, the full projection shows the saved bid (REQ-105).
  await anaNet.up();
  await expect(offlineBanner).toHaveCount(0, { timeout: 15_000 });
  await expect(lot.getByRole("textbox")).toHaveValue("1");

  // The teacher sees it once, and the log holds one accepted change.
  await expect(await bidsOnConsole(teacher)).toHaveCount(1);
  expect(await bidEvents(teacher)).toHaveLength(1);
});

test("the teacher's console catches up after going offline", async ({
  browser,
}) => {
  const { teacher, teacherContext, lot } = await auction(browser);
  const teacherNet = await cuttableNetwork(teacherContext);
  // The route applies to new sockets only: reload so the console uses one.
  await teacher.reload();
  const bids = await bidsOnConsole(teacher);
  await expect(teacher.getByText("No bids yet").first()).toBeVisible();

  await teacherNet.down();
  await expect(teacher.getByText("Offline, reconnecting…")).toBeVisible();
  await lot.getByRole("button", { name: "More" }).click();
  // The server has the bid while the console is still offline.
  await expect.poll(() => bidEvents(teacher)).toHaveLength(1);
  await expect(bids).toHaveCount(0);

  await teacherNet.up();
  await expect(teacher.getByText("Connected", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(bids).toHaveCount(1);
});
