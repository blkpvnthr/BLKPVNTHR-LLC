/**
 * Minimal zero-dependency PDF writer for tabular administrative reports.
 * Produces a valid PDF 1.4 (built-in Helvetica, no font embedding) with: a title,
 * metadata lines (generation time, filters, record count, confidentiality),
 * a table with headers repeated on every page, multi-page pagination with page
 * numbers, and portrait/landscape layout. Byte offsets for the xref are tracked
 * exactly as the file is assembled.
 */
const WIN = { portrait: [612, 792], landscape: [792, 612] }; // US Letter, 72dpi

function pdfEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[\r\n\t]/g, ' ');
}
// Approx Helvetica width → max chars that fit a column (avg glyph ~0.5em).
function fit(s, width, size) {
  const max = Math.max(1, Math.floor(width / (size * 0.5)));
  s = String(s == null ? '' : s);
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// Word-wrap a paragraph to a max character width (Helvetica avg ~0.5em).
function wrap(text, width, size) {
  const max = Math.max(8, Math.floor(width / (size * 0.5)));
  const out = [];
  for (const rawLine of String(text == null ? '' : text).split(/\r?\n/)) {
    if (rawLine === '') { out.push(''); continue; }
    let line = '';
    for (const word of rawLine.split(/\s+/)) {
      if ((line + ' ' + word).trim().length <= max) line = (line ? line + ' ' : '') + word;
      else { if (line) out.push(line); line = word.length > max ? word.slice(0, max) : word; }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Prose PDF: title + heading/body per section, word-wrapped, paginated. */
export function toProsePdf(opts) {
  const { title, sections = [], confidentiality = 'Internal — BLKPVNTHR LLC' } = opts;
  const [W, H] = WIN.portrait;
  const margin = 54;
  const usable = W - margin * 2;
  const lineH = 13, bodySize = 10, headSize = 13, titleSize = 17, footerY = margin - 10;
  // Build a flat list of {text,size,bold} lines, then paginate.
  const lines = [{ text: title, size: titleSize, bold: true }, { text: '', size: bodySize }];
  for (const s of sections) {
    lines.push({ text: s.title || s.section_key || '', size: headSize, bold: true });
    for (const w of wrap(s.content, usable, bodySize)) lines.push({ text: w, size: bodySize });
    lines.push({ text: '', size: bodySize });
  }
  const topY = H - margin;
  const perPage = Math.floor((topY - (margin + 10)) / lineH);
  const pages = [];
  for (let i = 0; i < lines.length || pages.length === 0; i += perPage) pages.push(lines.slice(i, i + perPage));
  const total = pages.length;

  function esc(s) { return pdfEscape(s); }
  function content(pageLines, idx) {
    let y = topY, out = '';
    for (const ln of pageLines) {
      if (ln.text !== '') out += `BT /${ln.bold ? 'F2' : 'F1'} ${ln.size} Tf ${margin} ${y} Td (${esc(ln.text)}) Tj ET\n`;
      y -= lineH;
    }
    out += `BT /F1 7 Tf ${margin} ${footerY} Td (BLKPVNTHR LLC · ${esc(confidentiality)} · Page ${idx + 1} of ${total}) Tj ET\n`;
    return out;
  }

  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  let next = 5;
  const pairs = [];
  const kids = [];
  for (let p = 0; p < total; p++) { const pn = next++, cn = next++; kids.push(pn); pairs.push({ pn, cn, c: content(pages[p], p) }); }
  objects.push(`<< /Type /Pages /Kids [${kids.map((n) => n + ' 0 R').join(' ')}] /Count ${total} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  for (const pr of pairs) {
    objects[pr.pn - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pr.cn} 0 R >>`;
    objects[pr.cn - 1] = `<< /Length ${Buffer.byteLength(pr.c, 'latin1')} >>\nstream\n${pr.c}\nendstream`;
  }
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let n = 1; n <= objects.length; n++) { offsets[n] = Buffer.byteLength(out, 'latin1'); out += `${n} 0 obj\n${objects[n - 1]}\nendobj\n`; }
  const xrefPos = Buffer.byteLength(out, 'latin1');
  const count = objects.length + 1;
  out += `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n <= objects.length; n++) out += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
  out += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

export function toPdf(opts) {
  const { title, meta = [], header = [], rows = [], landscape = header.length > 5, confidentiality = 'Internal' } = opts;
  const [W, H] = landscape ? WIN.landscape : WIN.portrait;
  const margin = 40;
  const usable = W - margin * 2;
  const ncols = Math.max(1, header.length);
  const colW = usable / ncols;
  const titleSize = 15, metaSize = 9, headSize = 8, rowSize = 8, rowH = 14;
  const topY = H - margin;
  const headerBlock = 1; // header row
  const firstBodyTop = topY - titleSize - 6 - meta.length * (metaSize + 2) - 10;
  const bodyTopOther = topY - 10;

  // Paginate: rows per page differs on page 1 (title/meta take space).
  const footerY = margin - 6;
  function rowsFor(topYpos) {
    return Math.max(1, Math.floor((topYpos - (margin + 16) - rowH) / rowH));
  }
  const page1Cap = rowsFor(firstBodyTop);
  const pageNCap = rowsFor(bodyTopOther);

  const pages = [];
  let i = 0;
  while (i < rows.length || pages.length === 0) {
    const first = pages.length === 0;
    const cap = first ? page1Cap : pageNCap;
    pages.push(rows.slice(i, i + cap));
    i += cap;
    if (i >= rows.length) break;
  }
  const total = pages.length;

  function drawRow(cells, y, size, font) {
    let out = '';
    for (let c = 0; c < ncols; c++) {
      const x = margin + c * colW + 2;
      const txt = pdfEscape(fit(cells[c] == null ? '' : cells[c], colW - 4, size));
      out += `BT /${font} ${size} Tf ${x} ${y} Td (${txt}) Tj ET\n`;
    }
    return out;
  }

  function contentFor(pageRows, pageIndex) {
    let s = '';
    let y = topY;
    if (pageIndex === 0) {
      s += `BT /F2 ${titleSize} Tf ${margin} ${y} Td (${pdfEscape(title)}) Tj ET\n`;
      y -= titleSize + 6;
      for (const m of meta) {
        s += `BT /F1 ${metaSize} Tf ${margin} ${y} Td (${pdfEscape(m.label + ': ' + m.value)}) Tj ET\n`;
        y -= metaSize + 2;
      }
      y -= 10;
    } else {
      y = bodyTopOther;
    }
    // header row (bold) + underline
    s += drawRow(header, y, headSize, 'F2');
    s += `${margin} ${y - 3} m ${margin + usable} ${y - 3} l S\n`;
    y -= rowH;
    for (const r of pageRows) {
      s += drawRow(r.map((c) => (c && c.v !== undefined ? c.v : c)), y, rowSize, 'F1');
      y -= rowH;
    }
    // footer
    s += `BT /F1 7 Tf ${margin} ${footerY} Td (BLKPVNTHR LLC · ${pdfEscape(confidentiality)} · Page ${pageIndex + 1} of ${total}) Tj ET\n`;
    return s;
  }

  // Assemble objects. 1=Catalog 2=Pages 3=Helvetica 4=Helvetica-Bold, then per page: page obj + content obj.
  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  const pageObjNums = [];
  // reserve: pages obj is 2; fonts 3,4; page/content start at 5
  let next = 5;
  const pageContentPairs = [];
  for (let p = 0; p < total; p++) {
    const pageNum = next++;
    const contentNum = next++;
    pageObjNums.push(pageNum);
    pageContentPairs.push({ pageNum, contentNum, content: contentFor(pages[p], p) });
  }
  objects.push(`<< /Type /Pages /Kids [${pageObjNums.map((n) => n + ' 0 R').join(' ')}] /Count ${total} >>`); // 2
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4
  for (const pc of pageContentPairs) {
    objects[pc.pageNum - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pc.contentNum} 0 R >>`;
    const stream = pc.content;
    objects[pc.contentNum - 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  }

  // Serialize with exact byte offsets.
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let n = 1; n <= objects.length; n++) {
    offsets[n] = Buffer.byteLength(out, 'latin1');
    out += `${n} 0 obj\n${objects[n - 1]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(out, 'latin1');
  const count = objects.length + 1;
  out += `xref\n0 ${count}\n`;
  out += '0000000000 65535 f \n';
  for (let n = 1; n <= objects.length; n++) {
    out += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
  }
  out += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
