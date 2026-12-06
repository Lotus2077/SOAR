import { z } from "zod";
import { canonical, exactText } from "./contracts";

/**
 * Cloud check extraction: a host-owned, standard-library Python reader (pypdf for PDFs only) that a host runs in an offline
 * container, at the workspace root, to turn the files a cloud check binds into visible text. A source becomes passages the checker
 * quotes verbatim, so they stay faithful to the file; a deliverable becomes units (paragraphs, headings, list items, table cells,
 * slide text), which the host itself splits into sentences and numbers. This module only extracts: it never splits sentences,
 * numbers anything or judges anything.
 *
 * The files travel base64-encoded in CLOUD_CHECK_FILES_ENV, so no path reaches the shell; the script reads each one relative to its
 * working directory, never through a symbolic link, and answers with one JSON object on stdout. Every file appears exactly once,
 * as a document or as unreadable with a reason. An answer that would exceed CLOUD_CHECK_OUTPUT_MAX_BYTES, or that would hold a
 * block the parser refuses (over CLOUD_CHECK_BLOCK_MAX_CHARS code points, over CLOUD_CHECK_MAX_BLOCKS blocks in one document, a page
 * or slide number over CLOUD_CHECK_POSITION_MAX), is replaced by the oversize marker, so the script never prints an answer
 * parseCloudCheckExtraction refuses.
 *
 * A deliverable's table follows one rule in every format: the first non-empty row names the columns; each later non-empty cell is a
 * table_cell carrying its column's header and, when the table has two columns or more, its row's first cell, which is not emitted
 * itself. A row whose only text is that first cell emits it, with its column header, so no deliverable text is dropped. A
 * single-row table emits its cells without headers. HTML colspan and DOCX gridSpan widen a cell so later cells keep their column.
 *
 * What it does not read: images, charts, SmartArt, comments, headers and footers, hidden DOCX runs (w:vanish), deleted or moved-away
 * revisions, DOCX parts that hold a DTD or are not UTF-8, HTML in another encoding than UTF-8, or encrypted PDFs that need a password.
 */
export const CLOUD_CHECK_FILES_ENV = "SOAR_CLOUD_CHECK_FILES";
export const CLOUD_CHECK_ROLES = Object.freeze(["source", "deliverable"] as const);
export type CloudCheckRole = typeof CLOUD_CHECK_ROLES[number];
export const CLOUD_CHECK_FORMATS = Object.freeze(["text", "markdown", "csv", "html", "docx", "pdf", "pptx"] as const);
export type CloudCheckFormat = typeof CLOUD_CHECK_FORMATS[number];
/** The format of each extension the reader accepts, compared without case; any other extension is unreadable "format". */
export const CLOUD_CHECK_EXTENSIONS: Readonly<Record<string, CloudCheckFormat>> = Object.freeze({
  ".txt": "text", ".text": "text", ".md": "markdown", ".markdown": "markdown", ".csv": "csv", ".tsv": "csv",
  ".html": "html", ".htm": "html", ".docx": "docx", ".pdf": "pdf", ".pptx": "pptx",
});
export const CLOUD_CHECK_BLOCK_TYPES = Object.freeze(["line", "paragraph", "heading", "list_item", "table_row", "table_cell", "slide_text", "slide_notes"] as const);
export type CloudCheckBlockType = typeof CLOUD_CHECK_BLOCK_TYPES[number];
export const CLOUD_CHECK_UNREADABLE_REASONS = Object.freeze(["format", "decode", "parse", "no_text"] as const);
export type CloudCheckUnreadableReason = typeof CLOUD_CHECK_UNREADABLE_REASONS[number];
export const CLOUD_CHECK_MAX_FILES = 64;
export const CLOUD_CHECK_MAX_BLOCKS = 20_000;
/** Bounds a block's text, row and column in code points, the unit the script counts. */
export const CLOUD_CHECK_BLOCK_MAX_CHARS = 65_536;
export const CLOUD_CHECK_POSITION_MAX = 100_000;
/** The script prints the oversize marker instead of an answer above this many UTF-8 bytes. */
export const CLOUD_CHECK_OUTPUT_MAX_BYTES = 200 * 1024;
/** The parser refuses stdout above this, the sandbox's own stdout cap. */
export const CLOUD_CHECK_STDOUT_MAX_BYTES = 256 * 1024;
/** The whole command, under the sandbox's 64 KiB command cap. */
export const CLOUD_CHECK_COMMAND_MAX_BYTES = 60 * 1024;
export const CLOUD_CHECK_PATH_MAX_BYTES = 240;
/** The sandbox's own file cap: the script reads no file, and no package part, larger than this. */
const READ_MAX_BYTES = 64 * 1024 * 1024;
const INPUT_INVALID = "cloud_check_extract_input_invalid";
const EXTRACTION_INVALID = "cloud_check_extraction_invalid";

/**
 * A workspace path the reader accepts: relative, at most 240 UTF-8 bytes, and every segment made of letters, digits, spaces, dots,
 * underscores and hyphens, as the host names its input copies and outputs; no empty, "." or ".." segment. A quote, a backslash or a
 * control character can never appear, so no path needs quoting anywhere.
 */
export function cloudCheckPathValid(path: unknown): path is string {
  return typeof path === "string" && path.length > 0 && Buffer.byteLength(path) <= CLOUD_CHECK_PATH_MAX_BYTES
    && path.split("/").every(part => /^[\p{L}\p{N} ._-]+$/u.test(part) && part !== "." && part !== "..");
}
/** The extension as the script computes it: the last segment from its last dot, unless that dot starts the segment; ASCII only. */
function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1), dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  return /^[\x00-\x7f]*$/u.test(extension) ? extension.toLowerCase() : "";
}
export function cloudCheckFormatOf(path: string): CloudCheckFormat | undefined {
  return Object.prototype.hasOwnProperty.call(CLOUD_CHECK_EXTENSIONS, extensionOf(path)) ? CLOUD_CHECK_EXTENSIONS[extensionOf(path)] : undefined;
}
/**
 * The type a retained public source's bytes show, as the claims check reads them: `%PDF-` is a PDF, a ZIP a DOCX, text whose first
 * visible character is `<` HTML, and anything else text (bytes that are not UTF-8 are then unreadable "decode").
 */
export function cloudCheckSniffedExtension(bytes: Buffer): ".pdf" | ".docx" | ".html" | ".txt" {
  if (bytes.subarray(0, 5).equals(Buffer.from("%PDF-", "latin1"))) return ".pdf";
  if (bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return ".docx";
  return bytes.subarray(0, 4096).toString("utf8").replace(/^﻿/u, "").trimStart().startsWith("<") ? ".html" : ".txt";
}
/**
 * The name the extraction container reads the `index`th requested file under. A writer may name a deliverable with any character the
 * export allows, and the host keeps each retained public source as `sources/<hex>.bin`, so every file is read under a short safe name
 * that keeps only what decides its format: its own extension, or for a retained source the type its bytes show. The host maps each
 * name back to the workspace path before anything else reads the extraction.
 */
export function cloudCheckExtractionAlias(index: number, path: string, bytes: Buffer): string {
  const own = extensionOf(path), extension = path.startsWith("sources/") && own === ".bin" ? cloudCheckSniffedExtension(bytes) : /^\.[a-z0-9]{1,16}$/u.test(own) ? own : "";
  return `files/${String(index + 1).padStart(2, "0")}${extension}`;
}

const PathSchema = z.string().refine(cloudCheckPathValid, "invalid workspace path");
const RoleSchema = z.enum(CLOUD_CHECK_ROLES);
export const CloudCheckFilesSchema = z.array(z.object({ path: PathSchema, role: RoleSchema }).strict()).min(1).max(CLOUD_CHECK_MAX_FILES)
  .refine(files => new Set(files.map(file => file.path)).size === files.length, "paths must be unique");
export type CloudCheckFile = z.infer<typeof CloudCheckFilesSchema>[number];

const wellFormed = (value: string) => { try { exactText(value); return !value.includes("\r"); } catch { return false; } };
/** 1 to CLOUD_CHECK_BLOCK_MAX_CHARS code points, no NUL, no CR, no lone surrogate: what the script's cleaning leaves. */
const BlockTextSchema = z.string().refine(value => { const length = [...value].length; return length >= 1 && length <= CLOUD_CHECK_BLOCK_MAX_CHARS && wellFormed(value); }, "invalid block text");
const PositionSchema = z.number().int().min(1).max(CLOUD_CHECK_POSITION_MAX);
export const CloudCheckBlockSchema = z.object({ type: z.enum(CLOUD_CHECK_BLOCK_TYPES), text: BlockTextSchema, row: BlockTextSchema.optional(),
  column: BlockTextSchema.optional(), slide: PositionSchema.optional(), page: PositionSchema.optional() }).strict();
export type CloudCheckBlock = z.infer<typeof CloudCheckBlockSchema>;
const ROLE_TYPES: Readonly<Record<CloudCheckRole, readonly CloudCheckBlockType[]>> = Object.freeze({
  source: ["line", "paragraph", "table_row", "slide_text", "slide_notes"], deliverable: ["paragraph", "heading", "list_item", "table_cell", "slide_text", "slide_notes"] });
export const CloudCheckDocumentSchema = z.object({ path: PathSchema, role: RoleSchema, format: z.enum(CLOUD_CHECK_FORMATS),
  blocks: z.array(CloudCheckBlockSchema).max(CLOUD_CHECK_MAX_BLOCKS) }).strict().superRefine((document, context) => {
  if (cloudCheckFormatOf(document.path) !== document.format) context.addIssue({ code: "custom", message: "format does not match the extension" });
  for (const block of document.blocks) {
    if (!ROLE_TYPES[document.role].includes(block.type) || (block.page !== undefined) !== (document.format === "pdf") || (block.slide !== undefined) !== (document.format === "pptx")
      || (block.type !== "table_cell" && (block.row !== undefined || block.column !== undefined))) {
      context.addIssue({ code: "custom", message: "block does not fit its document" }); return;
    }
  }
});
export type CloudCheckDocument = z.infer<typeof CloudCheckDocumentSchema>;
export const CloudCheckUnreadableSchema = z.object({ path: PathSchema, role: RoleSchema, reason: z.enum(CLOUD_CHECK_UNREADABLE_REASONS) }).strict().superRefine((entry, context) => {
  const format = cloudCheckFormatOf(entry.path);
  if ((entry.reason === "format") !== (format === undefined) || (entry.reason === "decode" && !["text", "markdown", "csv", "html"].includes(format!))
    || (entry.reason === "no_text" && format !== "pdf")) context.addIssue({ code: "custom", message: "reason does not fit the file" });
});
export type CloudCheckUnreadable = z.infer<typeof CloudCheckUnreadableSchema>;
export const CloudCheckExtractedSchema = z.object({ version: z.literal(1), documents: z.array(CloudCheckDocumentSchema).max(CLOUD_CHECK_MAX_FILES),
  unreadable: z.array(CloudCheckUnreadableSchema).max(CLOUD_CHECK_MAX_FILES) }).strict().superRefine((value, context) => {
  const paths = [...value.documents, ...value.unreadable].map(entry => entry.path);
  if (!paths.length || paths.length > CLOUD_CHECK_MAX_FILES || new Set(paths).size !== paths.length) context.addIssue({ code: "custom", message: "each file appears once" });
});
export type CloudCheckExtracted = z.infer<typeof CloudCheckExtractedSchema>;
export const CloudCheckOversizeSchema = z.object({ version: z.literal(1), oversize: z.literal(true) }).strict();
export type CloudCheckOversize = z.infer<typeof CloudCheckOversizeSchema>;
export const CloudCheckExtractionSchema = z.union([CloudCheckExtractedSchema, CloudCheckOversizeSchema]);
export type CloudCheckExtraction = CloudCheckExtracted | CloudCheckOversize;
export function isCloudCheckOversize(extraction: CloudCheckExtraction): extraction is CloudCheckOversize { return "oversize" in extraction; }
/** Whether an extraction answers for exactly the files asked for, each once and in the role it was asked in. */
export function cloudCheckExtractionCovers(requested: readonly { path: string; role: CloudCheckRole }[], extraction: CloudCheckExtracted): boolean {
  const roles = new Map(requested.map(file => [file.path, file.role])), entries = [...extraction.documents, ...extraction.unreadable];
  return entries.length === requested.length && new Set(entries.map(entry => entry.path)).size === entries.length
    && entries.every(entry => roles.get(entry.path) === entry.role);
}

/** The script's stdout, refused whole unless it is one answer of the declared shape within the sandbox's stdout cap. */
export function parseCloudCheckExtraction(stdout: string): CloudCheckExtraction {
  if (typeof stdout !== "string" || Buffer.byteLength(stdout) > CLOUD_CHECK_STDOUT_MAX_BYTES) throw new Error(EXTRACTION_INVALID);
  try { return CloudCheckExtractionSchema.parse(JSON.parse(stdout)); } catch { throw new Error(EXTRACTION_INVALID); }
}

/** The files as the script reads them: base64 of their canonical JSON, in the order given. */
function encodeFiles(files: readonly CloudCheckFile[]): string {
  const parsed = CloudCheckFilesSchema.safeParse(files);
  if (!parsed.success) throw new Error(INPUT_INVALID);
  return Buffer.from(canonical(parsed.data.map(file => ({ path: file.path, role: file.role })))).toString("base64");
}
/** One sandbox command, quoted as checkCommand quotes a host check; the script is a host value, never a workspace file. */
export function cloudCheckExtractCommand(files: { path: string; role: CloudCheckRole }[]): string {
  const command = `${CLOUD_CHECK_FILES_ENV}='${encodeFiles(files)}' python3 -I -c '${exactText(CLOUD_CHECK_EXTRACT_PY).replace(/'/gu, "'\\''")}'`;
  if (Buffer.byteLength(command) > CLOUD_CHECK_COMMAND_MAX_BYTES) throw new Error(INPUT_INVALID);
  return command;
}

/**
 * The reader. Raw text: it holds no backtick (a fence's backtick is chr(96)) and no dollar-brace beyond the constants below.
 * Python 3.9 or later, standard library only; pypdf is imported only for a PDF, and its absence makes that PDF unreadable "parse".
 */
export const CLOUD_CHECK_EXTRACT_PY = String.raw`import base64, csv, io, json, logging, os, posixpath, re, stat, sys, warnings, zipfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
logging.disable(logging.CRITICAL); warnings.simplefilter('ignore')
FORMATS=${JSON.stringify(CLOUD_CHECK_EXTENSIONS)}
MAX_FILES=${CLOUD_CHECK_MAX_FILES}; MAX_BLOCKS=${CLOUD_CHECK_MAX_BLOCKS}; MAX_CHARS=${CLOUD_CHECK_BLOCK_MAX_CHARS}; MAX_POSITION=${CLOUD_CHECK_POSITION_MAX}
MAX_OUTPUT=${CLOUD_CHECK_OUTPUT_MAX_BYTES}; MAX_READ=${READ_MAX_BYTES}; TOTAL=[0]
class Oversize(Exception): pass
class Undecodable(Exception): pass
class NoText(Exception): pass
def clean(text):
 return text.encode('utf-8','replace').decode('utf-8').replace('\r\n','\n').replace('\r','\n').replace('\x00','').strip()
class Doc:
 def __init__(self): self.blocks=[]; self.size=0
 def add(self,kind,text,row=None,column=None,slide=None,page=None):
  block={'type':kind,'text':clean(text)}
  if not block['text']: return
  for key,value in (('row',row),('column',column)):
   value=clean(value or '')
   if value: block[key]=value
  for key,value in (('slide',slide),('page',page)):
   if value is not None: block[key]=value
  strings=[block[key] for key in ('text','row','column') if key in block]
  self.size+=sum(len(value.encode('utf-8')) for value in strings)
  if len(self.blocks)>=MAX_BLOCKS or max(len(value) for value in strings)>MAX_CHARS or (slide or page or 0)>MAX_POSITION or TOTAL[0]+self.size>MAX_OUTPUT: raise Oversize()
  self.blocks.append(block)
def extension(path):
 name=path.rsplit('/',1)[-1]; dot=name.rfind('.'); ext=name[dot:] if dot>0 else ''
 return ext.lower() if ext.isascii() else ''
def read(path):
 parts=path.split('/')
 if any(part in ('','.','..') for part in parts): raise ValueError('path')
 current='.'
 for index,part in enumerate(parts):
  current=os.path.join(current,part); mode=os.lstat(current).st_mode
  if index<len(parts)-1 and not stat.S_ISDIR(mode): raise ValueError('path')
 if not stat.S_ISREG(mode): raise ValueError('file')
 with os.fdopen(os.open(current,os.O_RDONLY|os.O_NOFOLLOW|getattr(os,'O_NONBLOCK',0)),'rb') as handle:
  info=os.fstat(handle.fileno())
  if not stat.S_ISREG(info.st_mode) or info.st_nlink!=1 or info.st_size>MAX_READ: raise ValueError('file')
  data=handle.read(MAX_READ+1)
 if len(data)>MAX_READ: raise ValueError('file')
 return data
def decode(data):
 try: text=data.decode('utf-8-sig')
 except UnicodeDecodeError: raise Undecodable()
 return text.replace('\r\n','\n').replace('\r','\n').replace('\x00','')
def joined(cells):
 cells=list(cells)
 while cells and not cells[-1]: cells.pop()
 return ' | '.join(cells)
def table(doc,rows,slide=None):
 rows=[row for row in rows if any(row)]
 if len(rows)==1:
  for cell in rows[0]: doc.add('table_cell',cell,slide=slide)
 if len(rows)<2: return
 head=rows[0]; wide=max(len(row) for row in rows)>1
 for row in rows[1:]:
  emitted=False
  for index,cell in enumerate(row):
   if cell and not (wide and index==0):
    doc.add('table_cell',cell,row=row[0] if wide else None,column=head[index] if index<len(head) else None,slide=slide); emitted=True
  if wide and not emitted: doc.add('table_cell',row[0],column=head[0],slide=slide)
def emit(doc,items,role):
 for item in items:
  if item[0]=='table':
   if role=='source':
    for row in item[1]: doc.add('table_row',joined(clean(text) for text,span in row),slide=item[2])
   else: table(doc,[[part for text,span in row for part in [clean(text)]+['']*(span-1)] for row in item[1]],slide=item[2])
  else: doc.add(item[1] if role=='deliverable' or item[1] in ('slide_text','slide_notes') else 'paragraph',item[2],slide=item[3])
MARK=re.compile(r'[ \t]*(?:[-*+•–]|[0-9]+[.)])[ \t]+(.*)$')
FENCE=re.compile(r' {0,3}('+chr(96)+r'{3,}|~{3,})')
QUOTE=re.compile(r'(?: {0,3}>[ \t]?)+')
HEADING=re.compile(r' {0,3}#{1,6}(?:[ \t]+|$)')
CLOSING=re.compile(r'(?:^|[ \t]+)#+[ \t]*$')
RULE=re.compile(r' {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$')
SETEXT=re.compile(r' {0,3}(?:=+|-+)[ \t]*$')
def unquote(line):
 found=QUOTE.match(line)
 return line[found.end():] if found else line
def cells(line):
 line=line.strip()
 if line.startswith('|'): line=line[1:]
 if line.endswith('|') and not line.endswith('\\|'): line=line[:-1]
 return [cell.strip().replace('\\|','|') for cell in re.split(r'(?<!\\)\|',line)]
def delimiter(line):
 return '|' in line and all(re.fullmatch(r':?-+:?',cell) for cell in cells(line))
def prose(doc,text,markdown):
 lines=text.split('\n'); i=0; kind=None; parts=[]
 def flush():
  nonlocal kind,parts
  if kind: doc.add(kind,' '.join(parts))
  kind=None; parts=[]
 while i<len(lines):
  line=lines[i]; i+=1; quoted=False
  if markdown:
   found=QUOTE.match(line)
   if found: line=line[found.end():]; quoted=True
   fence=FENCE.match(line)
   if fence:
    flush(); mark=fence.group(1); body=[]
    close=re.compile(r' {0,3}'+re.escape(mark[0])+r'{%d,}[ \t]*$' % len(mark))
    while i<len(lines):
     inner=unquote(lines[i]) if quoted else lines[i]; i+=1
     if close.match(inner): break
     body.append(inner.strip())
    doc.add('paragraph',' '.join(part for part in body if part)); continue
   if kind=='paragraph' and SETEXT.match(line): kind='heading'; flush(); continue
   if RULE.match(line): flush(); continue
   heading=HEADING.match(line)
   if heading: flush(); doc.add('heading',CLOSING.sub('',line[heading.end():])); continue
   if '|' in line and i<len(lines):
    following=unquote(lines[i]) if quoted else lines[i]; head=cells(line)
    if delimiter(following) and len(cells(following))==len(head):
     flush(); rows=[head]; i+=1
     while i<len(lines):
      row=unquote(lines[i]) if quoted else lines[i]
      if not row.strip() or '|' not in row: break
      rows.append((cells(row)+['']*len(head))[:len(head)]); i+=1
     table(doc,[[clean(cell) for cell in row] for row in rows]); continue
  if not line.strip(): flush(); continue
  marker=MARK.match(line)
  if marker: flush(); kind='list_item'; parts=[marker.group(1).strip()]
  elif kind=='list_item' and line[:1] in (' ','\t'): parts.append(line.strip())
  elif kind=='paragraph': parts.append(line.strip())
  else: flush(); kind='paragraph'; parts=[line.strip()]
 flush()
WS=re.compile(r'[ \t\n\r\f]+')
BLOCK=frozenset('address article aside blockquote body caption center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr html legend li listing main menu nav ol p plaintext pre section summary table tbody td tfoot th thead tr ul xmp'.split())
HEADINGS=frozenset('h1 h2 h3 h4 h5 h6'.split())
SKIP=frozenset('script style head noscript template svg'.split())
HEAD=frozenset('title meta link style script base noscript template'.split())
VOID=frozenset('area base br col embed hr img input link meta param source track wbr'.split())
SCOPE=frozenset('table td th caption html body'.split())
LIST_SCOPE=SCOPE|frozenset('ul ol menu'.split())
TERM_SCOPE=SCOPE|frozenset(['dl'])
TABLE_PARTS=frozenset('table caption tr td th thead tbody tfoot html body'.split())
def span(attrs):
 for key,value in attrs:
  if key=='colspan':
   try: return min(max(int(value),1),1000)
   except Exception: return 1
 return 1
class Page(HTMLParser):
 """Blocks are emitted as they close, so the output bound stops a large page early. Every stack operation is amortized constant time:
 where[tag] lists the stack positions of tag, the skip stack keeps counts, and the stacks are capped."""
 def __init__(self,doc,role):
  HTMLParser.__init__(self,convert_charrefs=True)
  self.doc=doc; self.role=role; self.stack=[]; self.where={}; self.skip=[]; self.skipped={}; self.text=[]; self.tables=[]
 def cell(self):
  current=self.tables[-1] if self.tables else None
  return current['cell'] if current is not None and not current['caption'] else None
 def boundary(self):
  cell=self.cell()
  if cell is not None: cell.append(' '); return
  text=''.join(self.text); self.text=[]
  if not (self.stack and self.stack[-1][2]): text=WS.sub(' ',text)
  if text.strip(): emit(self.doc,[('p',self.stack[-1][1] if self.stack else 'paragraph',text,None)],self.role)
 def last(self,tags):
  return max([self.where[tag][-1] for tag in tags if self.where.get(tag)] or [-1])
 def truncate(self,index):
  for entry in self.stack[index:]: self.where[entry[0]].pop()
  del self.stack[index:]
 def close_until(self,targets,limits):
  index=self.last(targets)
  if index>self.last(limits): self.truncate(index)
 def skip_push(self,tag):
  if len(self.skip)<64: self.skip.append(tag); self.skipped[tag]=self.skipped.get(tag,0)+1
 def end_cell(self,current):
  if current['cell'] is not None:
   if current['row'] is None: current['row']=[]
   current['row'].append((WS.sub(' ',''.join(current['cell'])),current['span'])); current['cell']=None
 def end_row(self,current):
  self.end_cell(current)
  if current['row'] is not None: current['rows'].append(current['row']); current['row']=None
 def end_table(self):
  current=self.tables.pop(); self.end_row(current); emit(self.doc,[('table',current['rows'],None)],self.role)
 def handle_starttag(self,tag,attrs):
  if self.skip:
   if self.skip==['head'] and tag not in HEAD: self.skip=[]; self.skipped={}
   else:
    if tag in SKIP: self.skip_push(tag)
    return
  if tag in SKIP: self.skip_push(tag); return
  if tag=='br': self.handle_data(' '); return
  if tag not in BLOCK: return
  self.boundary()
  if tag not in TABLE_PARTS: self.close_until(('p',),SCOPE)
  if tag=='li': self.close_until(('li',),LIST_SCOPE)
  elif tag in ('dd','dt'): self.close_until(('dd','dt'),TERM_SCOPE)
  elif tag in HEADINGS and self.stack and self.stack[-1][0] in HEADINGS: self.truncate(len(self.stack)-1)
  elif tag in ('tr','thead','tbody','tfoot'): self.close_until(('tr','thead','tbody','tfoot'),('table',))
  elif tag in ('td','th'): self.close_until(('td','th'),('tr','table'))
  if tag not in VOID and len(self.stack)<1024:
   parent=self.stack[-1] if self.stack else ('','paragraph',False)
   kind='heading' if tag in HEADINGS else 'list_item' if tag=='li' else 'paragraph' if tag in ('td','th','caption') else parent[1]
   self.where.setdefault(tag,[]).append(len(self.stack)); self.stack.append((tag,kind,parent[2] or tag in ('pre','listing','xmp','plaintext')))
  if tag=='table':
   if len(self.tables)<1024: self.tables.append({'rows':[],'row':None,'cell':None,'span':1,'caption':False})
  elif self.tables:
   current=self.tables[-1]
   if tag=='caption': self.end_cell(current); current['caption']=True
   elif tag in ('tr','thead','tbody','tfoot'): self.end_row(current); current['caption']=False
   elif tag in ('td','th'):
    self.end_cell(current); current['caption']=False
    if current['row'] is None: current['row']=[]
    current['cell']=[]; current['span']=span(attrs)
 def handle_endtag(self,tag):
  if self.skip:
   while self.skipped.get(tag) and self.skip:
    top=self.skip.pop(); self.skipped[top]-=1
    if top==tag: break
   return
  if tag not in BLOCK: return
  self.boundary()
  index=self.last((tag,))
  if index>=0: self.truncate(index)
  if self.tables:
   current=self.tables[-1]
   if tag in ('td','th'): self.end_cell(current)
   elif tag in ('tr','thead','tbody','tfoot'): self.end_row(current)
   elif tag=='caption': current['caption']=False
   elif tag=='table': self.end_table()
 def handle_data(self,data):
  if self.skip: return
  cell=self.cell()
  (cell if cell is not None else self.text).append(data)
 def finish(self):
  self.close()
  while self.tables: self.boundary(); self.end_table()
  self.boundary()
NAMESPACES={'http://schemas.openxmlformats.org/wordprocessingml/2006/main':'w','http://purl.oclc.org/ooxml/wordprocessingml/main':'w',
 'http://schemas.openxmlformats.org/drawingml/2006/main':'a','http://purl.oclc.org/ooxml/drawingml/main':'a',
 'http://schemas.openxmlformats.org/presentationml/2006/main':'p','http://purl.oclc.org/ooxml/presentationml/main':'p',
 'http://schemas.openxmlformats.org/markup-compatibility/2006':'mc'}
def qn(element):
 tag=element.tag
 if not isinstance(tag,str) or tag[:1]!='{': return ''
 uri,_,local=tag[1:].partition('}'); prefix=NAMESPACES.get(uri)
 return prefix+':'+local if prefix else ''
def wval(element,name):
 if element is None: return None
 for key,value in element.attrib.items():
  if key[:1]=='{':
   uri,_,local=key[1:].partition('}')
   if local==name and NAMESPACES.get(uri)=='w': return value
 return None
def child(element,name):
 if element is not None:
  for item in element:
   if qn(item)==name: return item
 return None
class Package:
 def __init__(self,data):
  self.zip=zipfile.ZipFile(io.BytesIO(data)); self.names={name.lower():name for name in self.zip.namelist()}
 def xml(self,name,optional=False):
  real=self.names.get(name.lower())
  if real is None:
   if optional: return None
   raise KeyError(name)
  if self.zip.getinfo(real).file_size>MAX_READ: raise ValueError('part')
  data=self.zip.read(real)
  if b'\x00' in data or b'<!DOCTYPE' in data or b'<!ENTITY' in data: raise ValueError('part')
  return ET.fromstring(data)
WORD_SKIP=frozenset(['w:pPr','w:rPr','w:sectPr','w:sdtPr','w:sdtEndPr','w:tblPr','w:tcPr','w:trPr','w:del','w:moveFrom','mc:Fallback'])
def word_kind(paragraph):
 props=child(paragraph,'w:pPr'); style=wval(child(props,'w:pStyle'),'val') or ''; numbered=child(props,'w:numPr')
 if style.startswith('Heading') or style=='Title': return 'heading'
 if (numbered is not None and wval(child(numbered,'w:numId'),'val')!='0') or style.startswith('List'): return 'list_item'
 return 'paragraph'
def word_runs(element,out,extra,note):
 for item in element:
  name=qn(item)
  if name=='w:t': out.append(item.text or '')
  elif name in ('w:tab','w:ptab'): out.append('\t')
  elif name in ('w:br','w:cr'): out.append(' ')
  elif name=='w:noBreakHyphen': out.append('-')
  elif name in WORD_SKIP: continue
  elif name=='w:txbxContent': word_blocks(item,extra,note)
  elif name=='w:r' and hidden(item): continue
  else: word_runs(item,out,extra,note)
def hidden(run):
 vanish=child(child(run,'w:rPr'),'w:vanish')
 return vanish is not None and wval(vanish,'val') not in ('0','false','off')
def word_blocks(element,items,note):
 for item in element:
  name=qn(item)
  if name=='w:p':
   out=[]; extra=[]; word_runs(item,out,extra,note)
   items.append(('p','paragraph' if note else word_kind(item),''.join(out),None)); items.extend(extra)
  elif name=='w:tbl': items.append(('table',word_rows(item),None))
  elif name not in WORD_SKIP: word_blocks(item,items,note)
def under(element,name):
 for item in element:
  found=qn(item)
  if found==name: yield item
  elif found in ('w:sdt','w:sdtContent','w:customXml'): yield from under(item,name)
def word_rows(element):
 rows=[]
 for tr in under(element,'w:tr'):
  row=[]
  for tc in under(tr,'w:tc'):
   items=[]; word_blocks(tc,items,True); texts=[]
   for item in items: texts.extend([clean(item[2])] if item[0]=='p' else [clean(text) for cells_ in item[1] for text,_ in cells_])
   try: width=min(max(int(wval(child(child(tc,'w:tcPr'),'w:gridSpan'),'val') or 1),1),1000)
   except Exception: width=1
   row.append((' '.join(text for text in texts if text),width))
  rows.append(row)
 return rows
def word_items(package):
 items=[]; word_blocks(package.xml('word/document.xml'),items,False)
 for part,name in (('word/footnotes.xml','w:footnote'),('word/endnotes.xml','w:endnote')):
  root=package.xml(part,True)
  for note in (root if root is not None else []):
   if qn(note)==name and wval(note,'type') in (None,'normal'): word_blocks(note,items,True)
 return items
def slide_text(paragraph):
 out=[]
 for item in paragraph:
  name=qn(item)
  if name in ('a:r','a:fld'): out.extend(t.text or '' for t in item if qn(t)=='a:t')
  elif name=='a:br': out.append(' ')
 return ''.join(out)
def placeholder(shape):
 found=child(child(child(shape,'p:nvSpPr'),'p:nvPr'),'p:ph')
 return found.get('type') if found is not None else None
def slide_rows(element):
 return [[(' '.join(text for text in (clean(slide_text(p)) for p in tc.iter() if qn(p)=='a:p') if text),1) for tc in tr if qn(tc)=='a:tc'] for tr in element if qn(tr)=='a:tr']
def slide_walk(element,items,number):
 for item in element:
  name=qn(item)
  if name=='mc:Fallback' or (name=='p:sp' and placeholder(item)=='sldNum'): continue
  if name=='a:tbl': items.append(('table',slide_rows(item),number))
  elif name=='a:p': items.append(('p','slide_text',slide_text(item),number))
  else: slide_walk(item,items,number)
def slide_items(package):
 slides=sorted((int(found.group(1)),name) for name in package.zip.namelist() for found in [re.fullmatch(r'ppt/slides/slide([0-9]+)\.xml',name,re.I)] if found)
 items=[]
 for number,(_,name) in enumerate(slides,1):
  for tree in package.xml(name).iter():
   if qn(tree)=='p:spTree': slide_walk(tree,items,number); break
  folder=posixpath.dirname(name); rels=package.xml(folder+'/_rels/'+posixpath.basename(name)+'.rels',True)
  for rel in (rels if rels is not None else []):
   if str(rel.tag).endswith('}Relationship') and (rel.get('Type') or '').endswith('/notesSlide') and rel.get('TargetMode')!='External':
    target=rel.get('Target') or ''
    notes=package.xml(target[1:] if target.startswith('/') else posixpath.normpath(posixpath.join(folder,target)),True)
    for shape in (notes.iter() if notes is not None else []):
     if qn(shape)=='p:sp' and placeholder(shape)=='body': items.extend(('p','slide_notes',slide_text(p),number) for p in shape.iter() if qn(p)=='a:p')
    break
 return items
def pdf(doc,data):
 from pypdf import PdfReader
 reader=PdfReader(io.BytesIO(data))
 if reader.is_encrypted: reader.decrypt('')
 for number,page in enumerate(reader.pages,1):
  lines=[]
  for line in ((page.extract_text() or '')+'\n').replace('\r\n','\n').replace('\r','\n').split('\n'):
   line=line.strip()
   if line: lines.append(line)
   elif lines: doc.add('paragraph',' '.join(lines),page=number); lines=[]
 if not doc.blocks: raise NoText()
def extract(path,role,form,data):
 doc=Doc()
 if form in ('text','markdown'):
  text=decode(data)
  if role=='deliverable': prose(doc,text,form=='markdown')
  else:
   for line in text.split('\n'): doc.add('line',line)
 elif form=='csv':
  csv.field_size_limit(MAX_READ)
  rows=csv.reader(io.StringIO(decode(data),newline=''),delimiter='\t' if extension(path)=='.tsv' else ',')
  if role=='deliverable': table(doc,[[clean(cell) for cell in row] for row in rows])
  else:
   for row in rows: doc.add('line',joined(clean(cell) for cell in row))
 elif form=='html':
  page=Page(doc,role); page.feed(decode(data)); page.finish()
 elif form=='docx': emit(doc,word_items(Package(data)),role)
 elif form=='pptx': emit(doc,slide_items(Package(data)),role)
 else: pdf(doc,data)
 return doc
def main():
 try:
  files=json.loads(base64.b64decode(os.environ.get('${CLOUD_CHECK_FILES_ENV}',''),validate=True).decode('utf-8'))
  valid=isinstance(files,list) and 1<=len(files)<=MAX_FILES and all(isinstance(entry,dict) and set(entry)=={'path','role'} and isinstance(entry['path'],str)
   and entry['role'] in ('source','deliverable') for entry in files) and len(set(entry['path'] for entry in files))==len(files)
 except Exception: valid=False
 if not valid: sys.stderr.write('${INPUT_INVALID}\n'); sys.exit(2)
 documents=[]; unreadable=[]
 try:
  for entry in files:
   path=entry['path']; role=entry['role']; form=FORMATS.get(extension(path)); reason=None if form else 'format'
   if form:
    try: doc=extract(path,role,form,read(path))
    except Oversize: raise
    except Undecodable: reason='decode'
    except NoText: reason='no_text'
    except Exception: reason='parse'
   if reason: unreadable.append({'path':path,'role':role,'reason':reason})
   else: TOTAL[0]+=doc.size; documents.append({'path':path,'role':role,'format':form,'blocks':doc.blocks})
  out=json.dumps({'version':1,'documents':documents,'unreadable':unreadable},ensure_ascii=False,separators=(',',':'))
  if len(out.encode('utf-8'))>MAX_OUTPUT: raise Oversize()
 except Oversize: out='{"version":1,"oversize":true}'
 sys.stdout.buffer.write(out.encode('utf-8')+b'\n')
main()
`;
