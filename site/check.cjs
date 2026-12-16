// Run after npm --prefix frontend ci and installing Playwright Chromium.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { chromium } = require("node:module").createRequire(
  join(__dirname, "../frontend/package.json")
)("@playwright/test");

async function check() {
  const browser = await chromium.launch();
  try {
    const failures = [];
    const page = await browser.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.copiedText = text; } }
    }));
    page.on("pageerror", error => failures.push(error.message));
    await page.route("**/*", route => {
      const name = new URL(route.request().url()).pathname.split("/").pop() || "index.html";
      const type = { "index.html": "text/html", "style.css": "text/css", "copy.js": "text/javascript" }[name];
      if (!type) {
        failures.push(name);
        return route.abort();
      }
      return route.fulfill({ contentType: type, body: readFileSync(join(__dirname, name)) });
    });
    await page.goto("https://example.test/PG-Dump-Splitter/");
    await page.bringToFront();
    await page.getByRole("link", { name: "Run with Docker" }).press("Enter");
    await page.waitForURL("**/#install");
    await page.locator("summary").press("Enter");
    for (const width of [320, 360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "Overflow at width " + width);
    }
    for (const terminal of await page.locator(".terminal").all()) {
      await terminal.getByRole("button").press("Enter");
      await terminal.getByText("Copied to clipboard.").waitFor({ timeout: 3000 });
      assert.equal(await page.evaluate(() => window.copiedText), await terminal.locator("code").textContent());
    }
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
    await page.getByRole("button").first().click();
    await page.getByText(/copy it manually/).waitFor({ timeout: 3000 });
    assert.deepEqual(failures, []);
    console.log("Pages layout, keyboard navigation and clipboard checks passed");
  } finally {
    await browser.close();
  }
}

check().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
