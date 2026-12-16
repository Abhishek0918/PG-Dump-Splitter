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
    const live = process.argv.includes("--live");
    const files = ["index.html", "copy.js", "style.css", "diagram.png", "health.png", "restore.png"];
    const root = (live ? "https://abhishek0918.github.io" : "https://example.test") + "/PG-Dump-Splitter/";
    if (live) {
      for (const file of files) {
        const res = await page.request.get(root + (file === "index.html" ? "" : file));
        assert.equal(res.status(), 200);
        const body = await res.body();
        const expected = readFileSync(join(__dirname, file));
        assert.ok(file.endsWith(".png") ? body.equals(expected) :
          body.toString().replaceAll("\r","") === expected.toString().replaceAll("\r",""), file);
      }
    } else await page.route("**/*", route => {
      const name = new URL(route.request().url()).pathname.split("/").pop() || "index.html";
      const type = name.endsWith(".png") && files.includes(name) ? "image/png" :
        { "index.html": "text/html", "style.css": "text/css", "copy.js": "text/javascript" }[name];
      if (!type) {
        failures.push(name);
        return route.abort();
      }
      return route.fulfill({ contentType: type, body: readFileSync(join(__dirname, name)) });
    });
    await page.goto(root);
    await page.bringToFront();
    await page.getByRole("link", { name: "Run with Docker" }).press("Enter");
    await page.waitForURL("**/#install");
    await page.locator("summary").first().press("Enter");
    const readme = readFileSync(join(__dirname,"../README.md"),"utf8");
    assert.ok(readme.includes(await page.locator(".terminal code").first().textContent()));
    assert.equal(await page.locator(".choices button").count(), 3);
    for (const item of await page.locator(".choices button").all()) {
      await item.press("Enter");
      const image = page.locator("article:visible img");
      await image.evaluate(img => img.decode());
      assert.equal(await image.evaluate(img => img.naturalWidth), 1440);
      assert.equal(await item.getAttribute("aria-controls"), await page.locator("article:visible").getAttribute("id"));
    }
    for (const section of await page.locator(".manual details").all()) {
      if (!await section.evaluate(el => el.open)) await section.locator("summary").click();
    }
    assert.ok(await page.evaluate(() => [...document.links].every(a => !a.hash || a.origin !== location.origin || document.getElementById(a.hash.slice(1)))));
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
