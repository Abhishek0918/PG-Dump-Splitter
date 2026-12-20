// Preserve bundled notices, including the Feather subset of Lucide.
const fs = require("node:fs");
const { packages } = require("./package-lock.json");
const lines = [];
for (const [dir, pkg] of Object.entries(packages)) {
  if (!dir) continue;
  if (dir === "node_modules/pyodide" && pkg.dev && pkg.license === "MPL-2.0") continue;
  if (!["MIT", "ISC", "BSD-3-Clause", "Apache-2.0", "CC-BY-4.0"].includes(pkg.license))
    throw new Error("Review license for " + dir);
  if (pkg.dev) continue;
  const files = fs.readdirSync(dir).filter(f => /^(licen[sc]e|notice)(\..*)?$/i.test(f));
  if (!files.length) throw new Error("Missing license for " + dir);
  lines.push(dir.slice(13) + " " + pkg.version + " (" + pkg.license + ")");
  for (const file of files) lines.push(fs.readFileSync(dir + "/" + file, "utf8"));
}
fs.writeFileSync((process.argv[2] || "dist") + "/THIRD-PARTY.txt", lines.join("\n\n"));
