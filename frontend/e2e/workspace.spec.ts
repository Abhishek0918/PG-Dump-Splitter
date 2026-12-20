import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const button = (page:Page,name:string) => page.getByRole("button",{name,exact:true});
async function register(page:Page) {
  await page.goto("/");
  await button(page,"Sign up").click();
  await page.locator("#auth-name").fill("Alex");
  await page.locator("#auth-email").fill(randomUUID()+"@example.org");
  await page.locator("#auth-password").fill("Bookshop!123");
  await page.locator("#auth-confirm").fill("Bookshop!123");
  await button(page,"Create Account").click();
  await expect(page.locator(".welcome")).toBeVisible();
}
async function snapshot(page:Page,name:string) {
  if (process.env.UI_REVIEW) await page.screenshot({path:"../.phase1/"+name+".png"});
}
async function sample(page:Page) {
  await button(page,"Try sample dump").first().click();
  await expect(page.locator(".drop-file-name")).toHaveText("bookshop.sql");
  await button(page,"Process Dump").click();
  await expect(page.locator(".next-steps")).toContainText("bookshop");
}
test("guided analysis, SQL navigation, export and restore", async ({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto("/login");
  await expect(button(page,"Sign up")).toBeVisible();
  await snapshot(page,"login");
  await register(page);
  await snapshot(page,"home");
  await sample(page);
  await snapshot(page,"result");
  await button(page,"ERD").click();
  await expect(page.locator(".erd-table-node")).toHaveCount(3);
  await snapshot(page,"diagram");
  const nodeX = async (id:string) => (await button(page,"Focus shop."+id).boundingBox())!.x;
  expect(await nodeX("orders")).toBeGreaterThan(await nodeX("customers"));
  expect(await nodeX("customers")).toEqual(await nodeX("notes"));
  await expect(page.locator(".relationship-layer circle")).toHaveCount(4);
  const svgDownload = page.waitForEvent("download");
  await button(page,"Export SVG").click();
  expect((await svgDownload).suggestedFilename()).toMatch(/\.svg$/);
  await button(page,"Focus shop.orders").press("Enter");
  await button(page,"References shop.customers").click();
  await button(page,"Inspect SQL").click();
  await expect(page.locator(".sql-preview")).toContainText("CREATE TABLE shop.customers");
  await button(page,"Dependency Graph").click();
  await expect(page.getByLabel("Dependency hierarchy")).toBeVisible();
  expect(await nodeX("customers")).toBeLessThan(await nodeX("orders"));
  expect(await nodeX("orders")).toBeLessThan(await nodeX("notes"));
  await page.getByLabel("Filter dependencies").fill("notes");
  await page.locator(".dependency-child .object-link").first().click();
  await expect(page.locator(".sql-preview")).toContainText("shop.notes");
  await button(page,"Schema Health").click();
  await page.getByLabel("Filter findings").selectOption("critical");
  await snapshot(page,"health");
  const issue=page.locator(".health-issue").filter({hasText:"notes"}).first();
  await issue.getByText("Inspect SQL").click();
  await expect(page.locator(".sql-preview")).toContainText("CREATE TABLE shop.notes");
  await button(page,"Restore Planner").click();
  await button(page,"Preview Script").click();
  await expect(page.locator(".restore-preview")).toContainText("ON_ERROR_STOP");
  const download=page.waitForEvent("download");
  await button(page,"Download Restore ZIP").click();
  expect(await (await download).failure()).toBeNull();
  await page.getByRole("link",{name:"Home"}).click();
  await expect(page.locator(".history-item")).toHaveCount(1);
  await page.getByLabel("Search jobs").fill("absent");
  await button(page,"Clear filters").click();
  await page.locator(".history-item").click();
  page.once("dialog",d=>d.accept());
  await page.locator(".job-delete-btn").click();
  await expect(page.locator(".job-row")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("phone layout, file validation, server error and retry",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await register(page);
  await page.getByLabel("Theme").selectOption("dark");
  await snapshot(page,"mobile");
  await button(page,"New split").click();
  const input=page.locator("#file-drop-input");
  await input.setInputFiles({name:"empty.sql",mimeType:"text/plain",buffer:Buffer.from("")});
  await button(page,"Process Dump").click();
  await expect(page.getByRole("status").filter({hasText:"non-empty"})).toBeVisible();
  await button(page,"Remove").click();
  const data=await page.evaluateHandle(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File(["CREATE TABLE public.books(id int PRIMARY KEY);"],"library.sql"));
    return dt;
  });
  await page.locator(".drag-drop-zone").dispatchEvent("drop",{dataTransfer:data});
  await page.route("**/api/jobs/upload",route=>route.fulfill({status:503,body:"busy"}),{times:1});
  await button(page,"Process Dump").click();
  await expect(page.locator(".notice").first()).toContainText("queue");
  await button(page,"Process Dump").click();
  await expect(page.locator(".next-steps")).toContainText("library");
  await snapshot(page,"mobile-result");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(page.locator(".next-steps")).toContainText("library");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
});

test("job switching, access failure, comparison and logout",async({page})=>{
  await register(page);
  await sample(page);
  await button(page,"Schema Health").click();
  await page.locator(".health-issue").first().getByText("Inspect SQL").click();
  await expect(page.locator(".sql-preview")).toContainText("shop.");
  await button(page,"New split").click();
  await page.locator("#file-drop-input").setInputFiles({
    name:"revision.sql", mimeType:"text/plain",buffer:Buffer.from("CREATE TABLE public.editions (id integer PRIMARY KEY);")
  });
  await button(page,"Process Dump").click();
  await expect(page.locator(".next-steps")).toContainText("revision");
  await button(page,"SQL Preview").click();
  await expect(page.locator(".sql-preview")).not.toContainText("shop.");
  await button(page,"Overview").click();
  await page.route("**/api/jobs/*/audit",route=>route.fulfill({status:403,body:"Denied"}),{times:1});
  await page.locator(".job-open").filter({hasText:"bookshop"}).click();
  await expect(page.getByRole("alert").filter({hasText:"health report"})).toBeVisible();
  await button(page,"Reload").click();
  await button(page,"Schema Health").click();
  await expect(page.locator(".health-panel")).toContainText("notes");
  await page.getByRole("link",{name:"Compare",exact:true}).click();
  await page.getByLabel("Base job").selectOption({index:1});
  await page.getByLabel("Target job").selectOption({index:2});
  await button(page,"Compare").click();
  await expect(page.locator(".diff-summary-grid")).toBeVisible();
  await button(page,"Log out").click();
  await expect(button(page,"Sign up")).toBeVisible();
  await register(page);
  await expect(page.locator(".history-item")).toHaveCount(0);
});
test("upload progress, cancellation and invalid dump recovery",async({page})=>{
  await register(page);
  await button(page,"Try sample dump").first().click();
  let release!:()=>void;
  const blocked=new Promise<void>(r=>{release=r});
  await page.route("**/api/jobs/upload",async route=>{await blocked;await route.abort();},{times:1});
  await button(page,"Process Dump").click();
  await expect(page.getByRole("progressbar",{name:"Uploading"})).toBeVisible();
  await button(page,"Stop upload").click();
  release();
  await expect(page.locator(".notice")).toContainText("Upload stopped");
  await page.locator("#file-drop-input").setInputFiles({name:"bad.sql",mimeType:"text/plain",
    buffer:Buffer.from("COPY public.books FROM stdin;")});
  await button(page,"Process Dump").click();
  await expect(button(page,"Retry job")).toBeVisible();
  await button(page,"Retry job").click();
  await expect(page.locator(".job-row")).toHaveCount(2);
});

test("large ERD neighborhoods, cycles and object dependencies", async ({page})=>{
  await register(page);
  await button(page,"New split").click();
  const sql = [
    "CREATE TABLE shop.hub (id int PRIMARY KEY, parent int REFERENCES shop.hub(id));",
    ...Array.from({length:105},(_,i)=>`CREATE TABLE shop.t${i} (link int REFERENCES shop.hub(id));`),
    "CREATE VIEW shop.summary AS SELECT * FROM shop.hub;"
  ].join("\n");
  await page.locator("#file-drop-input").setInputFiles({name:"large.sql",mimeType:"text/plain",buffer:Buffer.from(sql)});
  await button(page,"Process Dump").click();
  await expect(page.locator(".next-steps")).toContainText("large");
  await button(page,"ERD").click();
  await expect(page.locator(".erd-table-node")).toHaveCount(4);
  await button(page,"Next").click();
  await button(page,"Show all matches").click();
  await expect(page.locator(".erd-table-node")).toHaveCount(106);
  await page.getByLabel("Find table or column").fill("shop.t104");
  await expect(page.locator(".erd-table-node")).toHaveCount(2);
  await button(page,"Dependency Graph").click();
  await button(page,"Object dependencies").click();
  await expect(button(page,"Focus shop.summary")).toBeVisible();
});
