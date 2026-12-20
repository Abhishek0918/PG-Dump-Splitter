// Run with node frontend/browser/large.cjs <browser-app-url>.
const { chromium } = require("@playwright/test");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");

async function verify() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(180000);
    await page.goto(process.argv[2]);
    await page.getByText(/Ready ·/).waitFor();
    await page.context().setOffline(true);
    let requests = 0;
    page.context().on("request", () => requests++);

    // Build the file in the browser to avoid Playwright's large IPC payload limit.
    async function select(extra) {
      await page.locator("input[type=file]").evaluate((input, extra) => {
        const head = "CREATE TABLE public.payload (v text);\nCOPY public.payload (v) FROM stdin;\n";
        const block = ("x".repeat(99) + "\n").repeat(10000);
        const size = 100 * 1024 * 1024 + extra;
        const tail = "y".repeat(size - head.length - block.length * 104 - 4) + "\n\\.\n";
        const transfer = new DataTransfer();
        transfer.items.add(new File([head, ...Array(104).fill(block), tail], "large.sql"));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, extra);
      await page.getByText("Process Dump").click();
    }

    await select(1);
    await page.getByText(/This file exceeds/).waitFor();
    await select(0);
    await page.locator(".next-steps").waitFor();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    const path = await (await download).path();
    execFileSync(process.env.PYTHON || "python", ["-c", `import sys,json,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    objects = json.loads(z.read('manifest/objects.json'))
    data = z.read(next(o['path'] for o in objects if o['object_type']=='data'))
    assert data.count(b'x') == 1040000 * 99 and data.endswith(bytes([92,46,10]))
    assert data in z.read('combined_restore.sql')`, path]);
    assert.equal(requests, 0);
    console.log("100 MiB COPY, combined restore, ZIP and over-limit rejection passed offline.");
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
