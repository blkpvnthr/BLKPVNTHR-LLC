/**
 * Zero-dependency exporters: CSV, XLSX (OOXML SpreadsheetML), DOCX (OOXML
 * WordprocessingML). XLSX/DOCX are ZIP packages of XML (see zip.js).
 *
 * Each cell is { v: string, n?: number }. `n` (when present) is emitted as a true
 * numeric cell in XLSX; CSV/DOCX use the string `v`. Active-content / formula
 * injection is neutralized on every text path (leading = + - @ TAB CR get a quote),
 * and XLSX uses inlineStr so Excel never evaluates a value as a formula.
 */
import { zipSync } from './zip.js';

const xml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// Strip control chars XML 1.0 forbids (keep tab 0x09, LF 0x0a, CR 0x0d).
const clean = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

function guardText(s) {
  s = clean(s);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

export function toCsv(header, matrix) {
  const esc = (s) => {
    s = guardText(s);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [header.map(esc).join(',')];
  for (const row of matrix) lines.push(row.map((c) => esc(c.v)).join(','));
  return '﻿' + lines.join('\r\n'); // BOM for Excel UTF-8
}

function colLetter(i) {
  let s = '';
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

export function toXlsx(header, matrix) {
  const rowsXml = [];
  rowsXml.push(
    `<row r="1">${header
      .map((h, c) => `<c r="${colLetter(c)}1" t="inlineStr"><is><t xml:space="preserve">${xml(guardText(h))}</t></is></c>`)
      .join('')}</row>`
  );
  matrix.forEach((row, ri) => {
    const r = ri + 2;
    const cells = row
      .map((cell, c) => {
        const ref = `${colLetter(c)}${r}`;
        if (cell.n !== undefined && Number.isFinite(cell.n)) return `<c r="${ref}"><v>${cell.n}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(guardText(cell.v))}</t></is></c>`;
      })
      .join('');
    rowsXml.push(`<row r="${r}">${cells}</row>`);
  });

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join('')}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Export" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  return zipSync([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/worksheets/sheet1.xml', data: sheet }
  ]);
}

export function toDocx(title, header, matrix) {
  const cellP = (t, bold) =>
    `<w:tc><w:p>${bold ? '<w:pPr><w:rPr><w:b/></w:rPr></w:pPr>' : ''}<w:r>${
      bold ? '<w:rPr><w:b/></w:rPr>' : ''
    }<w:t xml:space="preserve">${xml(guardText(t))}</w:t></w:r></w:p></w:tc>`;
  const headRow = `<w:tr>${header.map((h) => cellP(h, true)).join('')}</w:tr>`;
  const bodyRows = matrix.map((row) => `<w:tr>${row.map((c) => cellP(c.v, false)).join('')}</w:tr>`).join('');
  const titleP = `<w:p><w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${xml(clean(title))}</w:t></w:r></w:p>`;
  const tblBorders =
    '<w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders>';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${titleP}<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${tblBorders}</w:tblPr>${headRow}${bodyRows}</w:tbl><w:sectPr/></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipSync([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: doc }
  ]);
}

/** Prose DOCX: a title + heading/body paragraphs per section (for proposals). */
export function toProseDocx(title, sections) {
  const esc = (s) => xml(clean(s));
  const para = (text, opts) => {
    const o = opts || {};
    const rpr = o.bold || o.size ? `<w:rPr>${o.bold ? '<w:b/>' : ''}${o.size ? `<w:sz w:val="${o.size}"/>` : ''}</w:rPr>` : '';
    return `<w:p>${rpr ? `<w:pPr>${rpr}</w:pPr>` : ''}<w:r>${rpr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  };
  let bodyXml = para(title, { bold: true, size: 32 });
  for (const s of sections || []) {
    bodyXml += para(s.title || s.section_key || '', { bold: true, size: 26 });
    const lines = String(s.content == null ? '' : s.content).split(/\r?\n/);
    for (const ln of lines) bodyXml += para(ln || ' ', {});
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}<w:sectPr/></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipSync([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: doc }
  ]);
}

export const MIME = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf'
};
