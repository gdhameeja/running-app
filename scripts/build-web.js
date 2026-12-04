// Copies the static web app into www/, which Capacitor bundles into the Android app:
// index.html, everything it loads (read from its <script> and <link> tags, so the
// list lives in one place) and vendor/.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "www");

function pageFiles() {
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const loaded = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map(m => m[1]);
    return ["index.html", ...new Set(loaded.filter(f => !f.startsWith("vendor/")))];
}

if (require.main === module) {
    const files = pageFiles();
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out);
    for (const f of files) fs.copyFileSync(path.join(root, f), path.join(out, f));
    fs.cpSync(path.join(root, "vendor"), path.join(out, "vendor"), { recursive: true });
    console.log(`Copied ${files.length} files and vendor/ to www/`);
}

module.exports = { pageFiles };
