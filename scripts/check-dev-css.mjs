/** Check the CSS actually served by an already running Next.js dev server. */
const origin = process.env.TRACEFLOW_BASE_URL || "http://localhost:3000";
const page = await fetch(new URL("/login", origin), { cache: "no-store" });
if (!page.ok) throw new Error(`Login page returned HTTP ${page.status}`);
const html = await page.text();
const href = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/)?.[1]
  ?? html.match(/<link[^>]+href="([^"]+\.css[^"]*)"[^>]+rel="stylesheet"/)?.[1];
if (!href) throw new Error("No stylesheet link found in the rendered page.");
const cssUrl = new URL(href.replaceAll("&amp;", "&"), origin);
const css = await fetch(cssUrl, { cache: "no-store" });
const content = await css.text();
if (!css.ok || !css.headers.get("content-type")?.includes("text/css") || content.length < 1000) {
  throw new Error(`Stylesheet ${cssUrl.pathname} failed: HTTP ${css.status}, ${css.headers.get("content-type")}, ${content.length} bytes.`);
}
console.log(`PASS: ${cssUrl.pathname} HTTP ${css.status}, ${content.length} CSS bytes.`);
