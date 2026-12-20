const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");

async function run() {
  const base = process.argv[2];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [], requests = [];
    page.on("pageerror", e => errors.push(e.name));
    page.context().on("request", r => requests.push([r.method(), r.url()]));
    page.setDefaultTimeout(90000);
    const button = name => page.getByRole("button", {name, exact:true});
    await page.goto(base);
    await page.getByText(/Ready ·/).waitFor();
    for (const [method,url] of requests) {
      assert.equal(method,"GET");
      assert.ok(url.startsWith(base));
    }
    await page.setViewportSize({width:360,height:760});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1440,height:900});
    await page.getByLabel("Theme").selectOption("dark");
    await button("Load bookshop sample").click();
    await page.context().setOffline(true);
    requests.length = 0;
    await button("Process Dump").click();
    await page.locator(".next-steps").waitFor();
    await button("ERD").click();
    await button("Focus shop.orders").waitFor();
    assert.equal(await page.locator(".erd-table-node").count(),3);
    await button("Output Files").click();
    const manifestDownload = page.waitForEvent("download");
    await button("Manifest").click();
    const manifest = JSON.parse(require("node:fs").readFileSync(await (await manifestDownload).path(), "utf8"));
    assert.equal(manifest.counts_by_type.tables, 3);
    assert.ok(manifest.navigator && manifest.restore.scripts.length);
    await button("Dependency Graph").click();
    await page.getByLabel("Dependency hierarchy").waitFor();
    await page.getByPlaceholder("Search objects, paths, schemas...").fill("customers");
    await button("Search").click();
    await page.locator(".search-result").filter({hasText:"shop.customers"}).first().click();
    await button("SQL Preview").click();
    await page.locator("pre").filter({hasText:"CREATE TABLE shop.customers"}).waitFor();
    await button("Schema Health").click();
    await page.locator(".health-issue").first().waitFor();
    await button("Restore Planner").click();
    await button("Preview Script").click();
    await page.locator("pre").filter({hasText:"ON_ERROR_STOP"}).waitFor();
    const download = page.waitForEvent("download");
    await button("Download").click();
    const path = await (await download).path();
    execFileSync(process.env.PYTHON || "python", ["-c", `import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    assert b"CREATE TABLE shop.customers" in z.read("combined_restore.sql")
    assert b"ON_ERROR_STOP" in z.read("restore/full_restore.sql")`, path]);
    assert.deepEqual(requests, []);
    await page.context().setOffline(false);
    await button("New split").click();
    await page.getByText(/Ready ·/).waitFor();
    await page.context().setOffline(true);
    requests.length = 0;
    await page.locator('input[type=file]').setInputFiles({
      name:"local.sql",mimeType:"text/plain",buffer:Buffer.from("CREATE TABLE demo.private_test (id int PRIMARY KEY);\nCOPY demo.private_test (id) FROM stdin;\n42\n\\.\n")
    });
    await button("Process Dump").click();
    await page.locator(".next-steps").waitFor();
    await button("ERD").click();
    await button("Focus demo.private_test").waitFor();
    assert.deepEqual(requests, []);
    const restore = page.waitForEvent("download");
    await button("Restore Planner").click();
    await button("Download Restore ZIP").click();
    execFileSync(process.env.PYTHON || "python", ["-c", `import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    sql = z.read("combined_restore.sql")
    assert b"42" in sql and b"shop.customers" not in sql`, await (await restore).path()]);
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log("Offline sample, upload, ERD, dependencies, preview, audit, restore and ZIP passed.");
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
