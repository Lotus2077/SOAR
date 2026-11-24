// Inspect a scanner-cleared local HTML fixture. Chromium supplies layout and visibility;
// jsdom supplies original text-node locations, which Chromium does not expose.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { chromium } from "@playwright/test";

const sha = input => createHash("sha256").update(input).digest("hex");

async function inspect() {
  const bytes = readFileSync(0);
  const html = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const doc = new JSDOM(html, { includeNodeLocations: true, virtualConsole: new VirtualConsole() });
  const browser = await chromium.launch({
    executablePath: process.argv[2] || undefined, headless: true,
    args: ["--disable-background-networking", "--disable-component-update", "--disable-sync",
      "--disable-domain-reliability", "--no-first-run", "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true,
      serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    let requests = 0;
    await context.route("**/*", async route => { requests++; await route.abort(); });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const snapshot = await page.evaluate(() => {
      const body = document.body;
      const visibleNodes = [];
      const generated = [];
      const cells = [];
      const cellIDs = new Map();
      function visible(parent) {
        if (!parent || parent.closest("[hidden],template,script,style")) return false;
        if (["hidden","collapse"].includes(getComputedStyle(parent).visibility)) return false;
        for (let p = parent; p; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.display === "none" || cs.contentVisibility === "hidden" || Number(cs.opacity) === 0) return false;
        }
        return true;
      }
      function visit(node, path) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (!node.data.trim() || !visible(node.parentElement)) return;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (![...range.getClientRects()].some(r => r.width > 0 && r.height > 0)) return;
          const parent = node.parentElement;
          const cell = parent.closest("td,th");
          if (cell && !cellIDs.has(cell)) {
            cellIDs.set(cell,cells.length);
            cells.push(cell.innerText);
          }
          visibleNodes.push({ path, text:node.data, tag:parent.localName,
            context:parent.closest("td,th,caption,li,h1,h2,h3,h4,h5,h6,p,figcaption,blockquote,pre,code")?.localName ?? parent.localName,
            cell:cellIDs.get(cell) ?? null, code:Boolean(parent.closest("code,pre,kbd,samp")) });
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (visible(node)) {
          for (const side of ["::before","::after"]) {
            const content = getComputedStyle(node, side).content;
            if (content && !["none","normal",'""',"''"].includes(content)) generated.push({path,side,content});
          }
        }
        node.childNodes.forEach((child,i) => visit(child, [...path,i]));
      }
      visit(body, []);
      const rendered = body.innerText;
      const copy = document.documentElement.cloneNode(true);
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) n.data = "_";
      return { rendered, visibleNodes, generated, cells, structure:copy.outerHTML };
    });
    if (requests) throw Error("network_attempt");
    const positions = new Set();
    const records = snapshot.visibleNodes.map(item => {
      let node = doc.window.document.body;
      for (const index of item.path) node = node?.childNodes[index];
      if (!node || node.nodeType !== 3 || node.data !== item.text) throw Error("parser_disagreement");
      const span = doc.nodeLocation(node);
      if (span) {
        positions.add(span.startOffset);
        positions.add(span.endOffset);
      }
      return {...item, start:span?.startOffset, end:span?.endOffset};
    });
    let prior = 0;
    let count = 0;
    const offsets = new Map();
    for (const offset of [...positions].sort((a,b) => a-b)) {
      count += Buffer.byteLength(html.slice(prior,offset));
      offsets.set(offset,count);
      prior=offset;
    }
    for (const item of records) {
      item.start = offsets.get(item.start) ?? null;
      item.end = offsets.get(item.end) ?? null;
    }
    return {browser:browser.version(), requests, nodes:records, cells:snapshot.cells, rendered:snapshot.rendered,
      generated:snapshot.generated, structureSha256:sha(snapshot.structure)};
  } finally {
    doc.window.close();
    await browser.close();
  }
}
try {
  process.stdout.write(JSON.stringify(await inspect()));
} catch {
  process.stderr.write("document_render_failed\n");
  process.exitCode = 1;
}

