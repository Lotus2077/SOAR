// Identify source byte ranges for a decision already present in a screened report.
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const decisionHeading = /^(?:(?:today['’]s|huddle|owner|executive|staffing|operating|recommended) )?(?:the )?(?:decisions?|calls?|recommendations?|priorities|what (?:we['’]ll|to) do)(?: (?:for (?:today|the huddle)|and priorities|and rationale|needed|to make))?$/i;
const unitTags = new Set(["P", "UL", "OL", "BLOCKQUOTE", "DIV"]);
const need = (value, reason) => { if (!value) throw new Error(reason); };
const norm = value => value.replace(/\s+/g, " ").trim().replace(/[:.\s]+$/, "");

function locate(bytes) {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const dom = new JSDOM(text, { includeNodeLocations: true, virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  try {
    const titles = [...doc.body.querySelectorAll("h1")];
    need(titles.length === 1, "ambiguous_report_title");
    const title = titles[0];
    const choices = [...doc.body.querySelectorAll("h2,h3,h4,h5,h6")].filter(el =>
      decisionHeading.test(norm(el.textContent)));
    const inline = [...doc.body.querySelectorAll("p")].filter(el => {
      const label = el.firstElementChild;
      return label?.matches("strong,b") && el.firstChild?.textContent.trim() === label.textContent.trim() &&
        decisionHeading.test(norm(label.textContent)) && norm(el.textContent) !== norm(label.textContent);
    });
    choices.push(...inline);
    need(choices.length === 1, "ambiguous_decision_heading");
    const heading = choices[0];
    // Move only self-contained reviewed prose. Sibling data, numbers and actions stay in place.
    let first = heading;
    let last = heading;
    let next = inline.includes(heading) ? null : heading.nextElementSibling;
    while (next && unitTags.has(next.tagName) && !next.querySelector("h1,h2,h3,h4,h5,h6,table,section,article")) {
      last = next;
      next = next.nextElementSibling;
    }
    need((last !== heading || inline.includes(heading)) && norm(last.textContent), "missing_reviewed_decision");
    // If the entire decision lives in its own section, keep that section intact.
    const wrapper = heading.parentElement;
    if (["SECTION","DIV","ARTICLE"].includes(wrapper.tagName) && wrapper.firstElementChild === heading &&
        wrapper.lastElementChild === last) {
      first = last = wrapper;
    }
    const parent = first.parentElement;
    let anchor = title;
    while (anchor.parentElement && anchor.parentElement !== parent) anchor = anchor.parentElement;
    need(anchor.parentElement === parent && !anchor.contains(first), "unsupported_decision_layout");
    if (anchor !== title) {
      need([...anchor.querySelectorAll("h1,h2,h3,h4,h5,h6,table,section,article")].every(el => el === title),
        "title_contains_separate_sections");
    }
    need(Boolean(anchor.compareDocumentPosition(first) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING),
      "unsupported_decision_order");
    const loc = el => {
      const item = dom.nodeLocation(el);
      need(item?.startTag && item.endTag, "ambiguous_html_range");
      return item;
    };
    const pos = i => Buffer.byteLength(text.slice(0,i), "utf8");
    const range = (a,b) => [pos(loc(a).startOffset), pos(loc(b).endOffset)];
    return { title:range(title,title), anchorEnd:pos(loc(anchor).endOffset),
      decision:range(first,last), heading:range(inline.includes(heading) ? heading.firstElementChild : heading,
        inline.includes(heading) ? heading.firstElementChild : heading) };
  } finally { dom.window.close(); }
}

try {
  process.stdout.write(JSON.stringify(locate(readFileSync(0))));
} catch (error) {
  process.stderr.write(/^[a-z_]+$/.test(error.message) ? error.message : "staffing_layout_failed");
  process.exitCode = 1;
}
