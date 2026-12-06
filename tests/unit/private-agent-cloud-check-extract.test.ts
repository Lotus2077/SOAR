import { execFileSync, spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CLOUD_CHECK_BLOCK_MAX_CHARS, CLOUD_CHECK_COMMAND_MAX_BYTES, CLOUD_CHECK_EXTRACT_PY, CLOUD_CHECK_FILES_ENV, CLOUD_CHECK_MAX_BLOCKS, CLOUD_CHECK_MAX_FILES,
  CLOUD_CHECK_POSITION_MAX, CLOUD_CHECK_STDOUT_MAX_BYTES, CloudCheckExtractionSchema, cloudCheckExtractCommand, cloudCheckExtractionAlias, cloudCheckExtractionCovers, cloudCheckFormatOf,
  cloudCheckPathValid, cloudCheckSniffedExtension, isCloudCheckOversize, parseCloudCheckExtraction, type CloudCheckExtracted, type CloudCheckFile } from "../../src/main/private-agent/cloud-check-extract";
import { hasIsolatedPypdf } from "../helpers/claims-fixtures";

const cleanup: (() => void)[] = [];
afterEach(() => { for (const done of cleanup.splice(0).reverse()) done(); });

/** A temporary workspace standing in for the container's /workspace. */
function workspace(files: Record<string, string | Buffer> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "soar-cloud-check-")); cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); }
  return root;
}
/** Builds DOCX and PPTX packages in the workspace with the python stdlib: one zip per target, one part per entry. */
function writeZips(root: string, packages: Record<string, Record<string, string>>): void {
  for (const target of Object.keys(packages)) mkdirSync(dirname(join(root, target)), { recursive: true });
  execFileSync("python3", ["-I", "-c", "import json, sys, zipfile\nfor target, parts in json.load(sys.stdin).items():\n with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as z:\n  for name, data in parts.items(): z.writestr(name, data)"],
    { cwd: root, input: JSON.stringify(packages) });
}
/** The host's command, run as the container runs it: by sh, at the workspace root. */
function runCommand(root: string, files: CloudCheckFile[]) {
  return spawnSync("/bin/sh", ["-c", cloudCheckExtractCommand(files)], { cwd: root, encoding: "utf8" });
}
function extract(root: string, files: CloudCheckFile[]): CloudCheckExtracted {
  const ran = runCommand(root, files);
  expect([ran.status, ran.stderr]).toEqual([0, ""]);
  const parsed = parseCloudCheckExtraction(ran.stdout);
  if (isCloudCheckOversize(parsed)) throw new Error("unexpected oversize marker");
  return parsed;
}
const blocksOf = (extraction: CloudCheckExtracted, path: string) => extraction.documents.find(document => document.path === path)?.blocks;
const encodedFiles = (files: CloudCheckFile[]) => /^SOAR_CLOUD_CHECK_FILES='([A-Za-z0-9+/=]+)' python3 -I -c '/u.exec(cloudCheckExtractCommand(files))![1]!;
/** The script run directly by python3 with `flags`, after an optional prelude: a stand-in pypdf, or a user-site pypdf through -E. */
function runDirect(root: string, files: CloudCheckFile[], options: { prelude?: string; flags?: string[] } = {}): string {
  return execFileSync("python3", [...(options.flags ?? ["-I"]), "-c", `${options.prelude ?? ""}\n${CLOUD_CHECK_EXTRACT_PY}`],
    { cwd: root, encoding: "utf8", env: { ...process.env, [CLOUD_CHECK_FILES_ENV]: encodedFiles(files) } });
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const wp = (text: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const wtc = (texts: string[], span = 1) => `<w:tc>${span > 1 ? `<w:tcPr><w:gridSpan w:val="${span}"/></w:tcPr>` : ""}${texts.map(text => wp(text)).join("")}</w:tc>`;
const wtbl = (rows: string[]) => `<w:tbl><w:tblPr/>${rows.map(row => `<w:tr>${row}</w:tr>`).join("")}</w:tbl>`;
function docx(body: string, footnotes = "", endnotes = ""): Record<string, string> {
  return { "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ...(footnotes ? { "word/footnotes.xml": `<?xml version="1.0" encoding="UTF-8"?><w:footnotes ${W_NS}>${footnotes}</w:footnotes>` } : {}),
    ...(endnotes ? { "word/endnotes.xml": `<?xml version="1.0" encoding="UTF-8"?><w:endnotes ${W_NS}>${endnotes}</w:endnotes>` } : {}) };
}
const P_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const ap = (...runs: string[]) => `<a:p>${runs.map(run => `<a:r><a:rPr lang="en-US"/><a:t>${run}</a:t></a:r>`).join("")}<a:endParaRPr lang="en-US"/></a:p>`;
const psp = (paragraphs: string[], placeholder?: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Shape"/><p:cNvSpPr/><p:nvPr>${placeholder ? `<p:ph type="${placeholder}"/>` : ""}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paragraphs.join("")}</p:txBody></p:sp>`;
const ptbl = (rows: string[][][]) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid/>${
  rows.map(row => `<a:tr h="370840">${row.map(cell => `<a:tc><a:txBody><a:bodyPr/>${cell.map(text => ap(text)).join("")}</a:txBody></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const pslide = (shapes: string[]) => `<?xml version="1.0" encoding="UTF-8"?><p:sld ${P_NS}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${shapes.join("")}</p:spTree></p:cSld></p:sld>`;
const pnotes = (shapes: string[]) => `<?xml version="1.0" encoding="UTF-8"?><p:notes ${P_NS}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${shapes.join("")}</p:spTree></p:cSld></p:notes>`;
const notesRels = (target: string) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
  `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="${target}"/></Relationships>`;

/**
 * A stand-in pypdf, so the PDF path runs without pypdf: a "PDF" here is a JSON list of page texts, null for a page whose extraction raises.
 * Its names are prefixed: it shares the script's module namespace, and the script defines a Page of its own.
 */
const STAND_IN_PYPDF = ["import json, sys, types", "class StandInPdfPage:", " def __init__(self, text): self.text = text", " def extract_text(self):",
  "  if self.text is None: raise ValueError('page')", "  return self.text", "class StandInPdfReader:", " is_encrypted = False",
  " def __init__(self, stream): self.pages = [StandInPdfPage(text) for text in json.loads(stream.read())]",
  "stand_in = types.ModuleType('pypdf'); stand_in.PdfReader = StandInPdfReader; sys.modules['pypdf'] = stand_in"].join("\n");
/** The flags that let python3 import a real pypdf: -I where it is importable in isolated mode, else -E for a user-site install, else none. */
const PYPDF_FLAGS = hasIsolatedPypdf() ? ["-I"] : spawnSync("python3", ["-E", "-c", "import pypdf"]).status === 0 ? ["-E"] : undefined;
/** A minimal PDF, one page per entry, one Helvetica line per string, 14 points apart; " " leaves pypdf a blank line. */
const PDF_PY = String.raw`import json, sys
NL=chr(10); pages=json.load(sys.stdin); objs=['<< /Type /Catalog /Pages 2 0 R >>',None,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']; kids=[]
for lines in pages:
    ops=''.join('BT /F1 12 Tf 72 %d Td (%s) Tj ET ' % (720-14*i, t) for i, t in enumerate(lines))
    objs.append('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>' % (len(objs)+2)); kids.append(len(objs))
    objs.append('<< /Length %d >>' % len(ops)+NL+'stream'+NL+ops+NL+'endstream')
objs[1]='<< /Type /Pages /Kids [%s] /Count %d >>' % (' '.join('%d 0 R' % k for k in kids), len(kids))
out=b'%PDF-1.4'+NL.encode(); offsets=[]
for n, obj in enumerate(objs, 1):
    offsets.append(len(out)); out+=('%d 0 obj' % n+NL+obj+NL+'endobj'+NL).encode()
xref=len(out)
out+=('xref'+NL+'0 %d' % (len(objs)+1)+NL+'0000000000 65535 f '+NL).encode()+''.join('%010d 00000 n ' % o+NL for o in offsets).encode()
out+=('trailer'+NL+'<< /Size %d /Root 1 0 R >>' % (len(objs)+1)+NL+'startxref'+NL+str(xref)+NL+'%%EOF'+NL).encode()
open(sys.argv[1], 'wb').write(out)`;

describe("cloud check extraction command", () => {
  it("passes the files base64-encoded in order and quotes the script so sh hands python3 the exact text", () => {
    const files: CloudCheckFile[] = [{ path: "input/01-My file.md", role: "source" }, { path: "output/report.md", role: "deliverable" }];
    const command = cloudCheckExtractCommand(files);
    expect(JSON.parse(Buffer.from(encodedFiles(files), "base64").toString("utf8"))).toEqual(files);
    expect(command.endsWith(`'${CLOUD_CHECK_EXTRACT_PY.replace(/'/gu, "'\\''")}'`)).toBe(true);
    // The script holds many quotes of its own and no backtick, dollar-brace or NUL; sh must give python3 exactly the text python3 gets directly.
    expect(CLOUD_CHECK_EXTRACT_PY.split("'").length).toBeGreaterThan(100);
    expect(CLOUD_CHECK_EXTRACT_PY).not.toMatch(/`|\$\{|\u0000/u);
    const root = workspace({ "input/01-My file.md": "It's a source line.", "output/report.md": "It's the report." });
    const ran = runCommand(root, files);
    expect(ran.status).toBe(0);
    expect(ran.stdout).toBe(runDirect(root, files));
    expect(parseCloudCheckExtraction(ran.stdout)).toEqual({ version: 1, unreadable: [], documents: [
      { path: "input/01-My file.md", role: "source", format: "markdown", blocks: [{ type: "line", text: "It's a source line." }] },
      { path: "output/report.md", role: "deliverable", format: "markdown", blocks: [{ type: "paragraph", text: "It's the report." }] }] });
  });

  it("accepts the host's workspace names and refuses anything else, a quote in a path included", () => {
    for (const path of ["input/01-My file.docx", "output/report.md", "sources/0123456789abcdef.html", "input/02-年度报告 v2.pdf", "brief.md", "input/03-report..final.txt"]) {
      expect(() => cloudCheckExtractCommand([{ path, role: "source" }]), path).not.toThrow();
    }
    const one = (path: string) => [{ path, role: "source" as const }];
    const invalid: unknown[] = [[], Array.from({ length: CLOUD_CHECK_MAX_FILES + 1 }, (_, i) => ({ path: `input/${i}.md`, role: "source" })),
      [{ path: "a.md", role: "source" }, { path: "a.md", role: "deliverable" }], one("/etc/passwd"), one("../outside.md"), one("input/../x.md"), one("./x.md"), one("input//x.md"),
      one("input/"), one(""), one("input/it's.md"), one("input/a\\b.md"), one("input/a\nb.md"), one("input/a\u0000b.md"), one("input/$(id).md"), one("input/`id`.md"),
      one("input/a;b.md"), one(`input/${"x".repeat(235)}.md`), one(`input/${"报".repeat(78)}.md`), [{ path: "a.md", role: "reviewer" }], [{ path: "a.md", role: "source", extra: 1 }],
      [{ path: 7, role: "source" }], "a.md", undefined];
    for (const files of invalid) expect(() => cloudCheckExtractCommand(files as CloudCheckFile[]), JSON.stringify(files)).toThrow("cloud_check_extract_input_invalid");
    expect(() => cloudCheckExtractCommand(one(`input/${"x".repeat(231)}.md`))).not.toThrow();
  });

  it("keeps the worst case, 64 files of 240-byte paths, under the 60 KiB command bound", () => {
    for (const fill of ["x", "报"]) {
      const files = Array.from({ length: CLOUD_CHECK_MAX_FILES }, (_, i) => {
        const prefix = `output/${String(i).padStart(2, "0")}-`, room = 240 - Buffer.byteLength(prefix) - 3;
        return { path: `${prefix}${fill.repeat(Math.floor(room / Buffer.byteLength(fill)))}.md`, role: "deliverable" as const };
      });
      expect(Buffer.byteLength(cloudCheckExtractCommand(files))).toBeLessThanOrEqual(CLOUD_CHECK_COMMAND_MAX_BYTES);
    }
  });
});

describe("cloud check extraction of sources (passages quoted verbatim)", () => {
  it("reads text and markdown as one line per non-empty line, markup untouched", () => {
    const root = workspace({ "input/notes.txt": "\ufeffFirst line.\r\n\r\n  Second\tline with a tab.  \rThird\u0000 line.\n   \n",
      "input/02-Brief notes.MD": "# Heading kept\n- item kept\n| a | b |\n|---|---|\n" });
    expect(extract(root, [{ path: "input/notes.txt", role: "source" }, { path: "input/02-Brief notes.MD", role: "source" }])).toEqual({ version: 1, unreadable: [], documents: [
      { path: "input/notes.txt", role: "source", format: "text", blocks: ["First line.", "Second\tline with a tab.", "Third line."].map(text => ({ type: "line", text })) },
      { path: "input/02-Brief notes.MD", role: "source", format: "markdown", blocks: ["# Heading kept", "- item kept", "| a | b |", "|---|---|"].map(text => ({ type: "line", text })) }] });
  });

  it("reads CSV and TSV rows, header included, as cells joined by ' | '", () => {
    const root = workspace({ "input/data.csv": 'name,score,comment\r\nAlice,10,"Good, very"\r\n\r\nBob,,ok,,\r\n,,\r\n"Multi\nline",2,\n', "input/data.tsv": "region\tq1\n North \t5\n" });
    const result = extract(root, [{ path: "input/data.csv", role: "source" }, { path: "input/data.tsv", role: "source" }]);
    expect(blocksOf(result, "input/data.csv")).toEqual(["name | score | comment", "Alice | 10 | Good, very", "Bob |  | ok", "Multi\nline | 2"].map(text => ({ type: "line", text })));
    expect(blocksOf(result, "input/data.tsv")).toEqual(["region | q1", "North | 5"].map(text => ({ type: "line", text })));
    expect(result.documents.map(document => document.format)).toEqual(["csv", "csv"]);
  });

  it("reads HTML blocks as paragraphs and table rows, skipping script, style, head, noscript, template and svg", () => {
    const page = `<!doctype html><html><head><title>Not this</title><style>p{color:red}</style><script>var x = "<p>nor this</p>";</script></head>
<body><h1>Bravo &amp; Charlie</h1><p>Output fell by <b>12&nbsp;percent</b>
   after the outage.</p><noscript>Enable scripts</noscript><template><p>Template text</p></template>
<ul><li>Parent item<ul><li>Child item</li></ul></li><li><p>Para in item</p></li></ul>
<table><caption>Table caption</caption><tr><th>Region</th><th>Q1</th><th>Q2</th></tr><tr><td>North</td><td>5</td><td>7</td></tr><tr><td colspan="2">Wide</td><td>9</td></tr></table>
loose text<br>after a break<pre>  code line
    indented</pre><svg><text>svg text</text></svg><div>Last <span>div</span></div></body></html>`;
    expect(blocksOf(extract(workspace({ "sources/0123456789abcdef.html": page }), [{ path: "sources/0123456789abcdef.html", role: "source" }]), "sources/0123456789abcdef.html")).toEqual([
      { type: "paragraph", text: "Bravo & Charlie" }, { type: "paragraph", text: "Output fell by 12\u00a0percent after the outage." },
      { type: "paragraph", text: "Parent item" }, { type: "paragraph", text: "Child item" }, { type: "paragraph", text: "Para in item" },
      { type: "paragraph", text: "Table caption" }, { type: "table_row", text: "Region | Q1 | Q2" }, { type: "table_row", text: "North | 5 | 7" }, { type: "table_row", text: "Wide | 9" },
      { type: "paragraph", text: "loose text after a break" }, { type: "paragraph", text: "code line\n    indented" }, { type: "paragraph", text: "Last div" }]);
  });

  it("reads PDF pages as paragraphs split on blank lines, with their page, through a stand-in pypdf", () => {
    const root = workspace({ "input/paper.pdf": JSON.stringify(["First line \nsecond line\n \nPara two\r\nends here", "", "  \n", "Page four"]),
      "output/report.pdf": JSON.stringify(["Deliverable para one.\n\nPara two."]), "input/scan.pdf": JSON.stringify(["", " \n "]), "input/bad.pdf": JSON.stringify(["fine", null]),
      "input/notes.md": "Still read." });
    const files: CloudCheckFile[] = [{ path: "input/paper.pdf", role: "source" }, { path: "output/report.pdf", role: "deliverable" }, { path: "input/scan.pdf", role: "source" }, { path: "input/bad.pdf", role: "source" }];
    expect(parseCloudCheckExtraction(runDirect(root, files, { prelude: STAND_IN_PYPDF }))).toEqual({ version: 1,
      documents: [{ path: "input/paper.pdf", role: "source", format: "pdf", blocks: [{ type: "paragraph", text: "First line second line", page: 1 }, { type: "paragraph", text: "Para two ends here", page: 1 }, { type: "paragraph", text: "Page four", page: 4 }] },
        { path: "output/report.pdf", role: "deliverable", format: "pdf", blocks: [{ type: "paragraph", text: "Deliverable para one.", page: 1 }, { type: "paragraph", text: "Para two.", page: 1 }] }],
      unreadable: [{ path: "input/scan.pdf", role: "source", reason: "no_text" }, { path: "input/bad.pdf", role: "source", reason: "parse" }] });
    // Without pypdf every PDF is unreadable, and the other files still read.
    const missing = parseCloudCheckExtraction(runDirect(root, [...files, { path: "input/notes.md", role: "source" }], { prelude: "import sys\nsys.modules['pypdf'] = None" }));
    expect(missing).toEqual({ version: 1, documents: [{ path: "input/notes.md", role: "source", format: "markdown", blocks: [{ type: "line", text: "Still read." }] }],
      unreadable: files.map(file => ({ ...file, reason: "parse" })) });
  });

  it.skipIf(!PYPDF_FLAGS)("reads a real PDF through pypdf and calls a PDF whose pages hold no text no_text", () => {
    const root = workspace();
    mkdirSync(join(root, "input"));
    const pdf = (path: string, pages: string[][]) => execFileSync("python3", ["-I", "-c", PDF_PY, join(root, path)], { input: JSON.stringify(pages) });
    pdf("input/paper.pdf", [["First line of para one.", "second line of para one.", " ", "Para two starts here.", "and continues."], [], ["Page three text."]]);
    pdf("input/scan.pdf", [[], []]);
    writeFileSync(join(root, "input/broken.pdf"), "%PDF-1.4 truncated");
    const files: CloudCheckFile[] = [{ path: "input/paper.pdf", role: "source" }, { path: "input/scan.pdf", role: "source" }, { path: "input/broken.pdf", role: "deliverable" }];
    expect(parseCloudCheckExtraction(runDirect(root, files, { flags: PYPDF_FLAGS! }))).toEqual({ version: 1,
      documents: [{ path: "input/paper.pdf", role: "source", format: "pdf", blocks: [{ type: "paragraph", text: "First line of para one. second line of para one.", page: 1 },
        { type: "paragraph", text: "Para two starts here. and continues.", page: 1 }, { type: "paragraph", text: "Page three text.", page: 3 }] }],
      unreadable: [{ path: "input/scan.pdf", role: "source", reason: "no_text" }, { path: "input/broken.pdf", role: "deliverable", reason: "parse" }] });
  });
});

describe("cloud check extraction of deliverables (units the host splits and numbers)", () => {
  it("reads text as paragraphs between blank lines, lines joined, list items by marker, never splitting sentences", () => {
    const text = "Summary of findings:\n- Revenue grew 40%. Costs fell.\n  Margins held.\n* Star item\n+ Plus item\n\u2022 Bullet item\n\u2013 Dash item\n1. One\n2) Two\n" +
      "Not indented after the list.\nwrapped line\n\n    Indented first line\nsecond line\n\n-5% is not a marker\n# not a heading in text\n";
    expect(blocksOf(extract(workspace({ "output/summary.txt": text }), [{ path: "output/summary.txt", role: "deliverable" }]), "output/summary.txt")).toEqual([
      { type: "paragraph", text: "Summary of findings:" }, { type: "list_item", text: "Revenue grew 40%. Costs fell. Margins held." },
      ...["Star item", "Plus item", "Bullet item", "Dash item", "One", "Two"].map(item => ({ type: "list_item", text: item })),
      { type: "paragraph", text: "Not indented after the list. wrapped line" }, { type: "paragraph", text: "Indented first line second line" },
      { type: "paragraph", text: "-5% is not a marker # not a heading in text" }]);
  });

  it("reads markdown headings, quotes, fences, rules and GitHub tables, keeping inline markup", () => {
    const fence = "```";
    const markdown = `# Report title ##\n\nThe harbour wall was **raised**\nby [two metres](https://example.test) in 2019.\n\n- First item\n  continues here\n- Second item\nplain after the list\n\n` +
      `> Quoted line one\n> line two\n>\n> - quoted item\n\nSetext heading\n==============\n\n* * *\n\n${fence}python\ndef f():\n    return 1\n\n${fence}\n~~~\nTilde fence\n~~~\n#hashtag stays a paragraph\n\n` +
      `| Metric | 2023 | 2024 |\n|---|:--:|---:|\n| Revenue | 10 | 12 |\n| Costs | | 9 |\n| Note only | | |\n| Pipe \\| cell | a | b | extra |\n|  | 7 |\nTail paragraph.\n`;
    expect(blocksOf(extract(workspace({ "output/report.md": markdown }), [{ path: "output/report.md", role: "deliverable" }]), "output/report.md")).toEqual([
      { type: "heading", text: "Report title" }, { type: "paragraph", text: "The harbour wall was **raised** by [two metres](https://example.test) in 2019." },
      { type: "list_item", text: "First item continues here" }, { type: "list_item", text: "Second item" }, { type: "paragraph", text: "plain after the list" },
      { type: "paragraph", text: "Quoted line one line two" }, { type: "list_item", text: "quoted item" }, { type: "heading", text: "Setext heading" },
      { type: "paragraph", text: "def f(): return 1" }, { type: "paragraph", text: "Tilde fence" }, { type: "paragraph", text: "#hashtag stays a paragraph" },
      { type: "table_cell", text: "10", row: "Revenue", column: "2023" }, { type: "table_cell", text: "12", row: "Revenue", column: "2024" },
      { type: "table_cell", text: "9", row: "Costs", column: "2024" }, { type: "table_cell", text: "Note only", column: "Metric" },
      { type: "table_cell", text: "a", row: "Pipe | cell", column: "2023" }, { type: "table_cell", text: "b", row: "Pipe | cell", column: "2024" },
      { type: "table_cell", text: "7", column: "2023" }, { type: "paragraph", text: "Tail paragraph." }]);
  });

  it("applies the table rule to CSV and TSV: column headers, row headers, one column, one row", () => {
    const root = workspace({ "output/table.csv": "Metric,2023,2024\nRevenue,10,12\nCosts,,9\nNote only,,\n,7,\n", "output/list.csv": "Item\nApples\nPears\n",
      "output/one.tsv": "Alpha\tBeta\n", "output/short.csv": "\n\nName\nAlice,30,London\n" });
    const result = extract(root, ["output/table.csv", "output/list.csv", "output/one.tsv", "output/short.csv"].map(path => ({ path, role: "deliverable" as const })));
    expect(blocksOf(result, "output/table.csv")).toEqual([{ type: "table_cell", text: "10", row: "Revenue", column: "2023" }, { type: "table_cell", text: "12", row: "Revenue", column: "2024" },
      { type: "table_cell", text: "9", row: "Costs", column: "2024" }, { type: "table_cell", text: "Note only", column: "Metric" }, { type: "table_cell", text: "7", column: "2023" }]);
    expect(blocksOf(result, "output/list.csv")).toEqual([{ type: "table_cell", text: "Apples", column: "Item" }, { type: "table_cell", text: "Pears", column: "Item" }]);
    expect(blocksOf(result, "output/one.tsv")).toEqual([{ type: "table_cell", text: "Alpha" }, { type: "table_cell", text: "Beta" }]);
    expect(blocksOf(result, "output/short.csv")).toEqual([{ type: "table_cell", text: "30", row: "Alice" }, { type: "table_cell", text: "London", row: "Alice" }]);
  });

  it("reads HTML headings, list items, paragraphs and tables, with colspan keeping columns", () => {
    const page = `<html><head><title>T</title></head><body>Inline lead<h2>Results <small>2024</small></h2><p>Revenue grew<br>40%.</p>
<ul><li>Parent item<ol><li>Child item</li></ol>parent tail</li><li><p>Para in item</p></li></ul><blockquote>Quoted text</blockquote><dl><dt>Term</dt><dd>Definition</dd></dl>
<table><caption>Table caption</caption><thead><tr><th>Region</th><th>Q1</th><th>Q2</th></tr></thead><tbody><tr><th>North</th><td><p>5</p><p>units</p></td><td>7</td></tr>
<tr><td colspan="2">Wide</td><td>9</td></tr><tr><td>Only label</td><td></td><td> </td></tr></tbody></table><script>document.write("x")</script><div>Closing words</div></body></html>`;
    // A head that is never closed ends where body content starts, as a browser ends it; it does not swallow the page.
    const fragment = "<head><title>Only the title</title><meta charset=\"utf-8\"><p>Body without a body tag</p>";
    expect(blocksOf(extract(workspace({ "output/fragment.HTM": fragment }), [{ path: "output/fragment.HTM", role: "deliverable" }]), "output/fragment.HTM"))
      .toEqual([{ type: "paragraph", text: "Body without a body tag" }]);
    expect(blocksOf(extract(workspace({ "output/report.html": page }), [{ path: "output/report.html", role: "deliverable" }]), "output/report.html")).toEqual([
      { type: "paragraph", text: "Inline lead" }, { type: "heading", text: "Results 2024" }, { type: "paragraph", text: "Revenue grew 40%." },
      { type: "list_item", text: "Parent item" }, { type: "list_item", text: "Child item" }, { type: "list_item", text: "parent tail" }, { type: "list_item", text: "Para in item" },
      { type: "paragraph", text: "Quoted text" }, { type: "paragraph", text: "Term" }, { type: "paragraph", text: "Definition" }, { type: "paragraph", text: "Table caption" },
      { type: "table_cell", text: "5 units", row: "North", column: "Q1" }, { type: "table_cell", text: "7", row: "North", column: "Q2" },
      { type: "table_cell", text: "9", row: "Wide", column: "Q2" }, { type: "table_cell", text: "Only label", column: "Region" }, { type: "paragraph", text: "Closing words" }]);
  });
});

describe("cloud check extraction of DOCX and PPTX", () => {
  it("reads a DOCX in body order: passages for a source, typed units and the table rule for a deliverable, notes after the body", () => {
    const body = wp("Annual Report", '<w:pStyle w:val="Title"/>') + wp("Overview", '<w:pStyle w:val="Heading1"/>') +
      '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>Revenue grew</w:t></w:r><w:r><w:tab/><w:t>40%</w:t></w:r><w:r><w:br/><w:t>in 2024.</w:t></w:r>' +
      '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDEN</w:t></w:r><w:del w:id="1"><w:r><w:delText>DELETED</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t xml:space="preserve"> Inserted.</w:t></w:r></w:ins></w:p>' +
      wp("First bullet", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>') + wp("Second bullet", '<w:pStyle w:val="ListBullet"/>') +
      wp("Numbering removed", '<w:numPr><w:numId w:val="0"/></w:numPr>') + `<w:sdt><w:sdtPr/><w:sdtContent>${wp("Inside a content control")}</w:sdtContent></w:sdt>` + wp("") +
      wtbl([wtc(["Region"]) + wtc(["Q1"]) + wtc(["Q2"]), wtc(["North", "East"]) + wtc(["5"]) + wtc(["7"]), wtc(["Wide"], 2) + wtc(["9"])]) +
      `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><w:txbxContent>${wp("Text box line")}</w:txbxContent></w:drawing></mc:Choice>` +
      `<mc:Fallback><w:pict><w:txbxContent>${wp("Text box line")}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r><w:r><w:t>Anchor paragraph</w:t></w:r></w:p>`;
    const footnotes = '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:t>Continuation</w:t></w:r></w:p></w:footnote>' +
      `<w:footnote w:id="1">${wp("Footnote text.", '<w:numPr><w:numId w:val="3"/></w:numPr>')}</w:footnote>`;
    const root = workspace(), parts = docx(body, footnotes, `<w:endnote w:id="1">${wp("Endnote text.")}</w:endnote>`);
    writeZips(root, { "input/source.docx": parts, "output/report.docx": parts });
    const result = extract(root, [{ path: "input/source.docx", role: "source" }, { path: "output/report.docx", role: "deliverable" }]);
    expect(blocksOf(result, "input/source.docx")).toEqual([..."Annual Report|Overview|Revenue grew\t40% in 2024. Inserted.|First bullet|Second bullet|Numbering removed|Inside a content control".split("|").map(text => ({ type: "paragraph", text })),
      { type: "table_row", text: "Region | Q1 | Q2" }, { type: "table_row", text: "North East | 5 | 7" }, { type: "table_row", text: "Wide | 9" },
      ...["Anchor paragraph", "Text box line", "Footnote text.", "Endnote text."].map(text => ({ type: "paragraph", text }))]);
    expect(blocksOf(result, "output/report.docx")).toEqual([{ type: "heading", text: "Annual Report" }, { type: "heading", text: "Overview" },
      { type: "paragraph", text: "Revenue grew\t40% in 2024. Inserted." }, { type: "list_item", text: "First bullet" }, { type: "list_item", text: "Second bullet" },
      { type: "paragraph", text: "Numbering removed" }, { type: "paragraph", text: "Inside a content control" },
      { type: "table_cell", text: "5", row: "North East", column: "Q1" }, { type: "table_cell", text: "7", row: "North East", column: "Q2" }, { type: "table_cell", text: "9", row: "Wide", column: "Q2" },
      ...["Anchor paragraph", "Text box line", "Footnote text.", "Endnote text."].map(text => ({ type: "paragraph", text }))]);
  });

  it("reads PPTX slides in file-number order: text, tables and notes, never the slide number", () => {
    const slide1 = pslide([psp([ap("Quarterly ", "results")], "title"), psp(['<a:p><a:r><a:t>Line one</a:t></a:r><a:br/><a:r><a:t>line two</a:t></a:r></a:p>', ap("Second para")]),
      psp([ap("7")], "sldNum"), ptbl([[["Metric"], ["Q1"], ["Q2"]], [["Revenue"], ["10"], ["12", "est."]]]),
      `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>${psp([ap("Grouped text")])}</p:grpSp>`]);
    const parts = { "ppt/slides/slide1.xml": slide1, "ppt/slides/slide2.xml": pslide([psp([ap("Slide two text")])]),
      "ppt/slides/slide10.xml": pslide([psp(['<a:p><a:fld id="{1}" type="datetime"><a:t>6 December 2026</a:t></a:fld></a:p>'])]),
      "ppt/slides/_rels/slide1.xml.rels": notesRels("../notesSlides/notesSlide1.xml"),
      "ppt/notesSlides/notesSlide1.xml": pnotes([psp([], "sldImg"), psp([ap("Speaker note one."), ap("Speaker note two.")], "body"), psp([ap("1")], "sldNum")]),
      "ppt/slides/_rels/slide2.xml.rels": notesRels("../notesSlides/missing.xml") };
    const root = workspace();
    writeZips(root, { "input/deck.pptx": parts, "output/deck.pptx": parts });
    const result = extract(root, [{ path: "input/deck.pptx", role: "source" }, { path: "output/deck.pptx", role: "deliverable" }]);
    const head = [{ type: "slide_text", text: "Quarterly results", slide: 1 }, { type: "slide_text", text: "Line one line two", slide: 1 }, { type: "slide_text", text: "Second para", slide: 1 }];
    const tail = [{ type: "slide_text", text: "Grouped text", slide: 1 }, { type: "slide_notes", text: "Speaker note one.", slide: 1 }, { type: "slide_notes", text: "Speaker note two.", slide: 1 },
      { type: "slide_text", text: "Slide two text", slide: 2 }, { type: "slide_text", text: "6 December 2026", slide: 3 }];
    expect(blocksOf(result, "input/deck.pptx")).toEqual([...head, { type: "table_row", text: "Metric | Q1 | Q2", slide: 1 }, { type: "table_row", text: "Revenue | 10 | 12 est.", slide: 1 }, ...tail]);
    expect(blocksOf(result, "output/deck.pptx")).toEqual([...head, { type: "table_cell", text: "10", row: "Revenue", column: "Q1", slide: 1 },
      { type: "table_cell", text: "12 est.", row: "Revenue", column: "Q2", slide: 1 }, ...tail]);
  });
});

describe("cloud check extraction: unreadable files, bounds and determinism", () => {
  it("lists every file once, in input order, and names why a file is unreadable", () => {
    const root = workspace({ "input/ok.md": "Fine.", "input/a.png": "img", "input/b.xlsx": "x", "input/c.json": "{}", "input/Makefile": "all:", "input/.md": "dotfile", "input/style.CSS": "p{}",
      "input/bad.md": Buffer.from([0x66, 0xff, 0x0a]), "input/bad.csv": Buffer.from([0xc3, 0x28]), "input/bad.html": Buffer.from("<p>\xff</p>", "latin1"),
      "input/broken.docx": "not a zip", "input/broken.pptx": "PK\u0003\u0004 truncated", "input/real.txt": "Target text.", "input/one.txt": "linked twice", "input/empty.md": "", "input/blank.txt": "\n  \n" });
    writeZips(root, { "input/nodoc.docx": { "word/other.xml": "<x/>" }, "input/dtd.docx": { "word/document.xml": '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY e "boom">]><w:document><w:body/></w:document>' },
      "output/blank.docx": docx(wp("") + wp("   ")) });
    symlinkSync("real.txt", join(root, "input/link.txt")); symlinkSync("input", join(root, "linked")); linkSync(join(root, "input/one.txt"), join(root, "input/two.txt"));
    mkdirSync(join(root, "input/folder.md")); execFileSync("mkfifo", [join(root, "input/pipe.txt")]);
    const order: [string, string][] = [["input/ok.md", "document"], ["input/a.png", "format"], ["input/bad.md", "decode"], ["input/real.txt", "document"], ["input/link.txt", "parse"],
      ["linked/real.txt", "parse"], ["input/b.xlsx", "format"], ["input/c.json", "format"], ["input/Makefile", "format"], ["input/.md", "format"], ["input/style.CSS", "format"],
      ["input/bad.csv", "decode"], ["input/bad.html", "decode"], ["input/broken.docx", "parse"], ["input/broken.pptx", "parse"], ["input/nodoc.docx", "parse"], ["input/dtd.docx", "parse"],
      ["input/one.txt", "parse"], ["input/two.txt", "parse"], ["input/folder.md", "parse"], ["input/pipe.txt", "parse"], ["input/missing.md", "parse"], ["input/empty.md", "document"],
      ["input/blank.txt", "document"], ["output/blank.docx", "document"]];
    const result = extract(root, order.map(([path], i) => ({ path, role: i % 2 ? "source" as const : "deliverable" as const })));
    expect(result.documents.map(document => [document.path, document.blocks.length])).toEqual([["input/ok.md", 1], ["input/real.txt", 1], ["input/empty.md", 0], ["input/blank.txt", 0], ["output/blank.docx", 0]]);
    expect(result.unreadable.map(entry => [entry.path, entry.reason])).toEqual(order.filter(([, outcome]) => outcome !== "document"));
    expect(result.unreadable.map(entry => entry.role)).toEqual(order.flatMap(([, outcome], i) => outcome === "document" ? [] : [i % 2 ? "source" : "deliverable"]));
  });

  it("prints only the oversize marker for an answer over 200 KiB or a block the parser would refuse", () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `Line ${i} ${"x".repeat(70)}`).join("\n");
    const root = workspace({ "input/big.txt": lines, "input/small.txt": "fine", "output/edge.txt": "a".repeat(CLOUD_CHECK_BLOCK_MAX_CHARS), "output/long.txt": "a".repeat(CLOUD_CHECK_BLOCK_MAX_CHARS + 1) });
    for (const files of [[{ path: "input/small.txt", role: "source" }, { path: "input/big.txt", role: "source" }], [{ path: "output/long.txt", role: "deliverable" }]] as CloudCheckFile[][]) {
      const ran = runCommand(root, files);
      expect([ran.status, ran.stdout, ran.stderr]).toEqual([0, '{"version":1,"oversize":true}\n', ""]);
      expect(isCloudCheckOversize(parseCloudCheckExtraction(ran.stdout))).toBe(true);
    }
    expect(blocksOf(extract(root, [{ path: "output/edge.txt", role: "deliverable" }]), "output/edge.txt")).toEqual([{ type: "paragraph", text: "a".repeat(CLOUD_CHECK_BLOCK_MAX_CHARS) }]);
  });

  it("gives byte-identical answers for the same files", () => {
    const root = workspace({ "input/notes.md": "Line one.\nLine two.", "input/data.csv": "a,b\n1,2\n", "output/report.html": "<h1>Title</h1><p>Body \u00e9t\u00e9 \ud83d\ude00.</p>", "output/report.md": "# Title\n\nBody." });
    writeZips(root, { "output/report.docx": docx(wp("Para") + wtbl([wtc(["h1"]) + wtc(["h2"]), wtc(["r"]) + wtc(["v"])])),
      "input/deck.pptx": { "ppt/slides/slide1.xml": pslide([psp([ap("Hello")])]), "ppt/slides/slide2.xml": pslide([ptbl([[["a"], ["b"]], [["c"], ["d"]]])]) } });
    const files: CloudCheckFile[] = [{ path: "input/notes.md", role: "source" }, { path: "input/data.csv", role: "deliverable" }, { path: "output/report.html", role: "deliverable" },
      { path: "output/report.md", role: "deliverable" }, { path: "output/report.docx", role: "deliverable" }, { path: "input/deck.pptx", role: "source" }];
    const first = runCommand(root, files).stdout;
    expect(runCommand(root, files).stdout).toBe(first);
    expect(runDirect(root, files)).toBe(first);
    expect(first).toBe(`${JSON.stringify(parseCloudCheckExtraction(first))}\n`);
    expect(first).toContain("\u00e9t\u00e9 \ud83d\ude00");
  });
});

describe("cloud check extraction aliases", () => {
  it("names a retained source by the type its bytes show, as the claims check reads it", () => {
    expect(cloudCheckSniffedExtension(Buffer.from("%PDF-1.7\n"))).toBe(".pdf");
    expect(cloudCheckSniffedExtension(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBe(".docx");
    expect(cloudCheckSniffedExtension(Buffer.from("\uFEFF \n\t<!doctype html><p>x</p>"))).toBe(".html");
    expect(cloudCheckSniffedExtension(Buffer.from("<?xml version=\"1.0\"?><rss/>"))).toBe(".html");
    expect(cloudCheckSniffedExtension(Buffer.from("Plain facts.\n<b>later</b>"))).toBe(".txt");
    expect(cloudCheckSniffedExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(".txt");
    expect(cloudCheckSniffedExtension(Buffer.from("%PDF"))).toBe(".txt");
    expect(cloudCheckSniffedExtension(Buffer.alloc(0))).toBe(".txt");
  });
  it("keeps only what decides the format, in a name the extraction accepts", () => {
    const cases: [number, string, Buffer, string][] = [
      [0, "input/01-notes.MD", Buffer.from("x"), "files/01.md"],
      [1, "sources/0123456789abcdef.bin", Buffer.from("<html>"), "files/02.html"],
      [2, "sources/0123456789abcdef.bin", Buffer.from("%PDF-1.4"), "files/03.pdf"],
      [3, "output/Q&A (draft).md", Buffer.from("x"), "files/04.md"],
      [9, "output/data.bin", Buffer.from("<html>"), "files/10.bin"],
      [10, "output/no-extension", Buffer.from("x"), "files/11"],
      [11, "output/odd.m(d", Buffer.from("x"), "files/12"],
      [12, "output/.hidden", Buffer.from("x"), "files/13"],
      [63, "output/report.pptx", Buffer.from("x"), "files/64.pptx"]];
    for (const [index, path, bytes, alias] of cases) {
      expect(cloudCheckExtractionAlias(index, path, bytes), path).toBe(alias);
      expect(cloudCheckPathValid(alias), alias).toBe(true);
    }
    // An unknown or missing extension stays unknown, so the file is unreadable "format" rather than read as something else.
    expect(cloudCheckFormatOf("files/10.bin")).toBeUndefined(); expect(cloudCheckFormatOf("files/11")).toBeUndefined();
    expect(cloudCheckFormatOf("files/02.html")).toBe("html"); expect(cloudCheckFormatOf("files/04.md")).toBe("markdown");
  });
  it("reads aliased files through the real script", () => {
    const root = workspace({ "files/01.html": "<p>The approved budget is 30 dollars.</p>", "files/02.md": "The budget is 30 dollars.\n" });
    const extraction = extract(root, [{ path: "files/01.html", role: "source" }, { path: "files/02.md", role: "deliverable" }]);
    expect(extraction.documents.map(document => [document.path, document.format])).toEqual([["files/01.html", "html"], ["files/02.md", "markdown"]]);
    expect(blocksOf(extraction, "files/01.html")!.map(block => block.text).join(" ")).toContain("30 dollars");
  });
});

describe("cloud check extraction parser", () => {
  const valid = () => ({ version: 1, documents: [
    { path: "output/report.md", role: "deliverable", format: "markdown", blocks: [{ type: "table_cell", text: "10", row: "Revenue", column: "2024" }, { type: "heading", text: "Title" }] },
    { path: "input/deck.pptx", role: "source", format: "pptx", blocks: [{ type: "slide_text", text: "Hello", slide: 1 }, { type: "table_row", text: "a | b", slide: 2 }] },
    { path: "input/paper.pdf", role: "source", format: "pdf", blocks: [{ type: "paragraph", text: "Para", page: 2 }] }],
  unreadable: [{ path: "input/pic.png", role: "source", reason: "format" }, { path: "input/scan.pdf", role: "source", reason: "no_text" }, { path: "input/bad.html", role: "source", reason: "decode" }] });
  type Answer = ReturnType<typeof valid>;
  const parses = (value: unknown) => { try { parseCloudCheckExtraction(JSON.stringify(value)); return true; } catch (error) { expect((error as Error).message).toBe("cloud_check_extraction_invalid"); return false; } };
  const mutated = (change: (answer: Answer & Record<string, unknown>) => void) => { const answer = structuredClone(valid()) as Answer & Record<string, unknown>; change(answer); return answer; };
  const docs = (answer: Answer) => answer.documents as Record<string, unknown>[];
  const block = (answer: Answer, document: number, index = 0) => (answer.documents[document]!.blocks as Record<string, unknown>[])[index]!;

  it("accepts the answer shape and the oversize marker as distinct variants", () => {
    const answer = parseCloudCheckExtraction(JSON.stringify(valid()));
    expect(isCloudCheckOversize(answer)).toBe(false);
    expect(answer).toEqual(valid());
    expect(isCloudCheckOversize(parseCloudCheckExtraction('{"version":1,"oversize":true}\n'))).toBe(true);
    for (const marker of ['{"version":1,"oversize":false}', '{"version":2,"oversize":true}', '{"version":1,"oversize":true,"documents":[]}', '{"oversize":true}']) expect(parses(JSON.parse(marker)), marker).toBe(false);
  });

  it("refuses text that is not one JSON answer within the stdout cap", () => {
    for (const stdout of ["", "Traceback (most recent call last):", `${JSON.stringify(valid())}\n{}`, `${JSON.stringify(valid())} trailing`, "[]", "null"]) {
      expect(() => parseCloudCheckExtraction(stdout), stdout).toThrow("cloud_check_extraction_invalid");
    }
    const padded = `${JSON.stringify(valid())}${" ".repeat(CLOUD_CHECK_STDOUT_MAX_BYTES)}`;
    expect(() => parseCloudCheckExtraction(padded)).toThrow("cloud_check_extraction_invalid");
    expect(() => parseCloudCheckExtraction(42 as unknown as string)).toThrow("cloud_check_extraction_invalid");
  });

  it("refuses extra keys, unknown enums, bad positions and broken text", () => {
    const refused: [string, (answer: Answer & Record<string, unknown>) => void][] = [
      ["top-level key", answer => { answer.extra = 1; }], ["version", answer => { answer.version = 2; }], ["missing list", answer => { delete (answer as Record<string, unknown>).unreadable; }],
      ["document key", answer => { docs(answer)[0]!.extra = true; }], ["block key", answer => { block(answer, 0).note = "x"; }], ["unreadable key", answer => { (answer.unreadable[0] as Record<string, unknown>).detail = "x"; }],
      ["block type", answer => { block(answer, 0).type = "sentence"; }], ["role", answer => { docs(answer)[0]!.role = "reviewer"; }], ["format", answer => { docs(answer)[0]!.format = "rtf"; }],
      ["reason", answer => { (answer.unreadable[0] as Record<string, unknown>).reason = "too_big"; }],
      ["slide zero", answer => { block(answer, 1).slide = 0; }], ["slide fraction", answer => { block(answer, 1).slide = 1.5; }], ["slide string", answer => { block(answer, 1).slide = "1"; }],
      ["page negative", answer => { block(answer, 2).page = -1; }], ["page beyond bound", answer => { block(answer, 2).page = CLOUD_CHECK_POSITION_MAX + 1; }],
      ["empty text", answer => { block(answer, 0).text = ""; }], ["text over the bound", answer => { block(answer, 0).text = "x".repeat(CLOUD_CHECK_BLOCK_MAX_CHARS + 1); }],
      ["empty row", answer => { block(answer, 0).row = ""; }], ["column not a string", answer => { block(answer, 0).column = 2024; }],
      ["lone surrogate", answer => { block(answer, 0).text = "\ud800x"; }], ["NUL", answer => { block(answer, 0).text = "a\u0000b"; }], ["CR", answer => { block(answer, 0).text = "a\rb"; }],
      ["path", answer => { docs(answer)[0]!.path = "../report.md"; }], ["blocks not a list", answer => { docs(answer)[0]!.blocks = {}; }]];
    for (const [name, change] of refused) expect(parses(mutated(change)), name).toBe(false);
    // Text is bounded in code points, as the script counts it: an astral character is one.
    expect(parses(mutated(answer => { block(answer, 0).text = "\ud83d\ude00".repeat(40_000); }))).toBe(true);
    expect(CloudCheckExtractionSchema.safeParse(mutated(answer => { block(answer, 0).text = "\ud83d\ude00".repeat(CLOUD_CHECK_BLOCK_MAX_CHARS); })).success).toBe(true);
  });

  it("refuses counts beyond the bounds and blocks or reasons that do not fit their file", () => {
    const refused: [string, (answer: Answer & Record<string, unknown>) => void][] = [
      ["too many files", answer => { answer.unreadable = Array.from({ length: CLOUD_CHECK_MAX_FILES - 2 }, (_, i) => ({ path: `input/${i}.png`, role: "source", reason: "format" })); }],
      ["no file", answer => { answer.documents = []; answer.unreadable = []; }], ["path twice", answer => { (answer.unreadable[0] as Record<string, unknown>).path = "output/report.md"; }],
      ["format against the extension", answer => { docs(answer)[0]!.format = "text"; }], ["deliverable block in a source", answer => { block(answer, 1).type = "table_cell"; }],
      ["source block in a deliverable", answer => { block(answer, 0, 1).type = "line"; }], ["page outside a PDF", answer => { block(answer, 0, 1).page = 1; }],
      ["PDF block without a page", answer => { delete block(answer, 2).page; }], ["PPTX block without a slide", answer => { delete block(answer, 1).slide; }],
      ["row outside a table cell", answer => { block(answer, 0, 1).row = "Revenue"; }], ["format reason for a known extension", answer => { (answer.unreadable[0] as Record<string, unknown>).path = "input/pic.md"; }],
      ["no_text outside a PDF", answer => { (answer.unreadable[1] as Record<string, unknown>).path = "input/scan.docx"; }],
      ["decode for a binary format", answer => { (answer.unreadable[2] as Record<string, unknown>).path = "input/bad.docx"; }],
      ["parse for an unknown extension", answer => { (answer.unreadable[0] as Record<string, unknown>).reason = "parse"; }]];
    for (const [name, change] of refused) expect(parses(mutated(change)), name).toBe(false);
    expect(parses(mutated(answer => { answer.unreadable = Array.from({ length: CLOUD_CHECK_MAX_FILES - 3 }, (_, i) => ({ path: `input/${i}.png`, role: "source", reason: "format" })); }))).toBe(true);
    // The block bound is the schema's own: that many blocks never fit the stdout cap, so the schema is asked directly.
    const blocks = (count: number) => mutated(answer => { docs(answer)[0]!.blocks = Array.from({ length: count }, () => ({ type: "paragraph", text: "x" })); });
    expect(CloudCheckExtractionSchema.safeParse(blocks(CLOUD_CHECK_MAX_BLOCKS)).success).toBe(true);
    expect(CloudCheckExtractionSchema.safeParse(blocks(CLOUD_CHECK_MAX_BLOCKS + 1)).success).toBe(false);
  });
});

describe("cloudCheckExtractionCovers", () => {
  const doc = (path: string, role: "source" | "deliverable") => ({ path, role, format: cloudCheckFormatOf(path)!, blocks: [] });
  const asked: CloudCheckFile[] = [{ path: "input/notes.txt", role: "source" }, { path: "output/report.md", role: "deliverable" }, { path: "output/chart.png", role: "deliverable" }];
  const exact: CloudCheckExtracted = { version: 1, documents: [doc("output/report.md", "deliverable"), doc("input/notes.txt", "source")],
    unreadable: [{ path: "output/chart.png", role: "deliverable", reason: "format" }] };
  it("accepts an answer for exactly the files asked for, each once and in its role, in any order", () => {
    expect(cloudCheckExtractionCovers(asked, exact)).toBe(true);
  });
  it.each<[string, readonly CloudCheckFile[], CloudCheckExtracted]>([
    ["a dropped file", asked, { ...exact, unreadable: [] }],
    ["an added file", asked, { ...exact, documents: [...exact.documents, doc("output/extra.md", "deliverable")] }],
    ["a file in another role", asked, { ...exact, documents: [doc("output/report.md", "source"), doc("input/notes.txt", "source")] }],
    ["one file twice in place of another", asked, { ...exact, documents: [doc("output/report.md", "deliverable"), doc("output/report.md", "deliverable")] }],
    ["a request that names a file twice", [...asked.slice(0, 2), asked[0]!], { ...exact, unreadable: [] }],
  ])("refuses %s", (_name, requested, extraction) => {
    expect(cloudCheckExtractionCovers(requested, extraction)).toBe(false);
  });
});
