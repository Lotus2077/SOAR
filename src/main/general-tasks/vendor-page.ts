// The export is plain text. Its reference print layout uses portrait US Letter
// (A4 when requested), 0.75-inch margins and unscaled 11-point monospace text.
const onePage = /\b(?:one|single|1)[\s-]+page(?:r)?\b|\b(?:fit|fits|on|to|within)\s+(?:a|one)\s+(?:printed\s+)?page\b|(?:一页|一頁)(?:纸|紙|备忘录|備忘錄|以内|以內|内|簡報|简报)/iu;
const pageWaivers = [
  /\b(?:need\s+not|does\s+not\s+need\s+to|doesn't\s+need\s+to|needn't)\s+(?:fit\s+(?:on\s+)?|be\s+)(?:a\s+)?(?:one[- ]page|a page)\b/giu,
  /\b(?:no|without\s+a)\s+(?:one|single|1)[- ]page\s+(?:limit|restriction|requirement)\b/giu,
  /\b(?:do\s+not|don't)\s+(?:make|write|produce|limit|restrict|confine|keep)\s+(?:[^.!?;\n]*?\s+)?(?:one|single|1)[- ]page\b/giu,
  /\b(?:one|single|1)[- ]page\s+(?:memo|summary|limit|brief|report)\s+(?:is\s+not|isn't)\s+(?:required|needed|necessary)\b/giu,
];

export function requiresOnePageVendorMemo(goal: string): boolean {
  // Drop explicit waivers before looking for another affirmative page request.
  let request = goal.replace(/[\u2010-\u2014]/gu, "-").replace(/\u2019/gu, "'");
  for (const waiver of pageWaivers) request = request.replace(waiver, "");
  request = request.replace(/\b(?:one|single|1)[- ]page\s+(?:quotes?|bids?|attachments?|sources?)\b/giu, "");
  return onePage.test(request);
}

export function vendorPageInstructions(goal: string): string {
  if (!requiresOnePageVendorMemo(goal)) return "";
  return "\nThe complete delivered memo, including its comparison, must fit a single printed page. Lead with the decision. Give each figure and action once; keep supporting calculations in your working files. The host checks the actual wrapped text at 11 points.";
}

export async function assertVendorMemoPageFits(goal: string, text: string): Promise<void> {
  if (!requiresOnePageVendorMemo(goal)) return;
  const { WebContentsView } = await import("electron");
  const view = new WebContentsView({ webPreferences: {
    partition: "soar-vendor-page", sandbox: true, contextIsolation: true, nodeIntegration: false,
  } });
  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  // The document contains only static CSS/markup. Memo bytes enter a text node,
  // never parsed as markup, navigation, or executable content.
  const a4 = /\bA4\b/iu.test(goal);
  const width = a4 ? "210mm" : "8.5in";
  const height = a4 ? "297mm" : "11in";
  const layout = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <style>
      @page { size: ${width} ${height}; margin: 0.75in; }
      html, body, pre { margin: 0; padding: 0; }
      main { width: calc(${width} - 1.5in); height: calc(${height} - 1.5in); }
      pre { font: 11pt/1.25 Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; }
    </style><main><pre></pre></main>`;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const measure = async () => {
      await contents.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(layout));
      return contents.executeJavaScript(`(async () => {
        const page = document.querySelector("main"), body = page.querySelector("pre");
        body.textContent = ${JSON.stringify(text)};
        await document.fonts.ready;
        const pageBox = page.getBoundingClientRect(), bodyBox = body.getBoundingClientRect();
        return pageBox.width > 0 && bodyBox.height > 0 && bodyBox.height <= pageBox.height &&
          body.scrollWidth <= Math.ceil(pageBox.width);
      })()`);
    };
    const fits = await Promise.race([measure(), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("vendor_page_measurement_unavailable")), 10_000);
    })]);
    if (fits !== true) throw new Error("vendor_page_overflow");
  } finally {
    clearTimeout(timeout);
    if (!contents.isDestroyed()) contents.close();
  }
}
