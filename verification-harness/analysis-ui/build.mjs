import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
import fs from "node:fs"; import path from "node:path";
const SRC = "/home/claude/work/enV/src";
// collect every lucide icon name imported anywhere in src so the stub exports them all
const names = new Set(["Camera"]);
function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(tsx|ts)$/.test(f.name)) { const t = fs.readFileSync(p, "utf8"); for (const m of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) m[1].split(",").forEach((n) => { const x = n.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, ""); if (x) names.add(x); }); } } }
walk(SRC);
const lucide = `import React from "react";\n` + [...names].map((n) => `export const ${n} = (p) => React.createElement("span", { "data-icon": "${n}", "aria-hidden": "true" });`).join("\n");
const fflateNames = new Set();
(function w(d){ for (const f of fs.readdirSync(d,{withFileTypes:true})) { const p=path.join(d,f.name); if (f.isDirectory()) w(p); else if (/\.(tsx|ts)$/.test(f.name)) { for (const m of fs.readFileSync(p,"utf8").matchAll(/import\s*\{([^}]*)\}\s*from\s*["']fflate["']/g)) m[1].split(",").forEach((n)=>{const x=n.trim().split(/\s+as\s+/)[0].replace(/^type\s+/,""); if(x) fflateNames.add(x);}); } } })(SRC);
const stubs = {
  "fflate": [...fflateNames].map((n)=>`export const ${n} = () => { throw new Error("fflate stub: ${n}"); };`).join("\n"),
  "lucide-react": lucide,
  "@radix-ui/react-slot": `import React from "react"; export const Slot = React.forwardRef(({children, ...p}, ref) => React.isValidElement(children) ? React.cloneElement(children, {...p, ref}) : null);`,
};
await build({
  entryPoints: [process.argv[2] ?? "/home/claude/work/e2e-analysis/entry.tsx"], bundle: true, outfile: process.argv[3] ?? "/home/claude/work/e2e-analysis/bundle.js", format: "esm", platform: "browser", jsx: "automatic", target: "es2022", logLevel: "error",
  nodePaths: ["/opt/npm-tools/node_modules"], define: { "process.env.NODE_ENV": '"development"', "import.meta.env": '{"BASE_URL":"/","DEV":true,"PROD":false,"MODE":"development"}' },
  alias: { "@": SRC },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^(lucide-react|@radix-ui\/react-slot|fflate)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "jsx", resolveDir: "/opt/npm-tools/node_modules" }));
  } }],
});
console.log("bundle ok", (fs.statSync(process.argv[3] ?? "/home/claude/work/e2e-analysis/bundle.js").size / 1024).toFixed(0), "KB; icons stubbed:", names.size);
