// Renders apps/web/src/world/backdrop.webp, the still picture of the join
// page's map that devices drawing WebGL on the CPU see instead of the live
// map (IDLE-PROTOTYPE "How the map draws"). Run it again after the backdrop's
// look changes, with the app running (`npm run dev`, or the built server):
//
//   node apps/web/scripts/render-backdrop.mjs http://localhost:5173
//
// It draws the real backdrop (the demo world is the same on every device) at
// its opening angle, with reduced motion so the frame holds still, in a
// 27:17 box: the backdrop's camera shows 27 by 17 tiles and crops the rest,
// so the picture with `object-fit: cover` lines up with the live map at any
// window size.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:5173";
const out = fileURLToPath(
  new URL("../src/world/backdrop.webp", import.meta.url),
);
const WIDTH = 1620;
const HEIGHT = 1020;
// WebP quality. The page lays a 70% overlay over the picture, so artefacts
// don't show and a small file matters more.
const QUALITY = 0.6;

// The full Chromium uses the graphics card where it can (Metal on a Mac);
// elsewhere it draws in software, which only takes longer.
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  reducedMotion: "reduce",
});
await page.goto(`${base}/sandbox/join?backdrop=live`);
const renderer = await page.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl");
  const names = gl?.getExtension("WEBGL_debug_renderer_info");
  return names ? gl.getParameter(names.UNMASKED_RENDERER_WEBGL) : "unknown";
});
console.log(`Renderer: ${renderer}`);

// Only the live map, filling the whole window.
await page.addStyleTag({
  content: `
    body * { visibility: hidden !important; }
    [data-backdrop], [data-backdrop] * { visibility: visible !important; }
    [data-backdrop] > img { display: none !important; }
    [data-backdrop] { position: fixed !important; inset: 0 !important;
      width: ${WIDTH}px !important; height: ${HEIGHT}px !important;
      z-index: 2147483647 !important; }
  `,
});
await page.locator("[data-backdrop] canvas").waitFor({ timeout: 60_000 });
// Shaders, the first frames and the one-second fade-in.
await page.waitForTimeout(4000);

const png = await page.screenshot({ type: "png" });
const webp = await page.evaluate(
  async ({ data, quality }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", quality).split(",")[1];
  },
  { data: png.toString("base64"), quality: QUALITY },
);
const bytes = Buffer.from(webp, "base64");
writeFileSync(out, bytes);
console.log(`Wrote ${out} (${(bytes.length / 1000).toFixed(1)} KB)`);
await browser.close();
