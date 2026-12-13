import jsPDF from 'jspdf';

const optionLabel = (i) => String.fromCharCode(65 + i); // 0→A, 1→B …

const formatDuration = (minutes) => {
  if (!minutes) return '0m';
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${minutes}m`;
};

/** Build plain-text lines for one question in the requested format */
function questionLines(q, index) {
  const lines = [];
  lines.push(`${index + 1}. ${q.text}`);

  if (q.code) {
    q.code.split('\n').forEach((l) => lines.push(`    ${l}`));
  }

  if (q.type === 'mcq' || !q.type) {
    (q.options || []).forEach((opt, j) => {
      lines.push(`${optionLabel(j)}. ${opt}`);
    });
    const correct = q.options?.[q.correctIndex];
    if (correct !== undefined) {
      lines.push(`Answer: ${optionLabel(q.correctIndex)}`);
    }
  } else if (q.type === 'truefalse') {
    lines.push('A. True');
    lines.push('B. False');
    lines.push(`Answer: ${q.correctIndex === 0 ? 'A' : 'B'}`);
  } else if (q.type === 'short') {
    lines.push(`Answer: ${q.correctText || '(open)'}`);
  } else if (q.type === 'essay') {
    lines.push(`Rubric: ${q.correctText || '(manual grading)'}`);
  }

  return lines;
}

// ─── PDF ─────────────────────────────────────────────────────────────────────

export function exportPDF(form) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const usableW = pageW - margin * 2;
  const lh = 6;
  let y = 20;

  const write = (text, style = 'normal', size = 11, indent = 0) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, usableW - indent);
    if (y + lines.length * lh > 280) { doc.addPage(); y = 20; }
    doc.text(lines, margin + indent, y);
    y += lines.length * lh;
  };

  // Header
  write(form.title || 'Untitled Exam', 'bold', 16);
  y += 1;
  write(`${form.subject || ''} • ${form.department || 'All'} • Duration: ${formatDuration(form.duration)} • Pass: ${form.passingScore}%`);
  if (form.description) write(form.description, 'italic', 10);
  y += 4;

  form.questions.forEach((q, i) => {
    const lines = questionLines(q, i);
    lines.forEach((line, li) => {
      const isAnswer = line.startsWith('Answer:') || line.startsWith('Rubric:');
      const isOption = /^[A-D]\. /.test(line);
      const isQuestion = li === 0;
      write(
        line,
        isAnswer ? 'bold' : isQuestion ? 'bold' : 'normal',
        isQuestion ? 11 : isAnswer ? 10 : 10,
        isOption || isAnswer ? 4 : 0,
      );
    });
    y += 3;
  });

  const safe = (form.title || 'exam').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'exam';
  doc.save(`${safe}-questions.pdf`);
}

// ─── DOCX ─────────────────────────────────────────────────────────────────────
// Pure Open XML / OOXML — no extra package needed.
// A .docx is a ZIP; we build the XML by hand and use JSZip-style blobs.
// Since we don't have JSZip either, we use a tiny self-contained ZIP writer below.

export function exportDOCX(form) {
  const paragraphs = [];

  const p = (text, { bold = false, size = 24, indent = 0, spacing = 100 } = {}) => {
    const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
    const pPr = `<w:pPr>
      <w:spacing w:after="${spacing}"/>
      ${indent ? `<w:ind w:left="${indent}"/>` : ''}
    </w:pPr>`;
    // escape XML special chars
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    // handle newlines inside text (code blocks)
    const runs = esc(text).split('&#10;').map((line) =>
      `<w:r>${rPr}<w:rPr><w:sz w:val="${size}"/>${bold ? '<w:b/>' : ''}</w:rPr><w:t xml:space="preserve">${line}</w:t></w:r><w:r><w:br/></w:r>`
    );
    return `<w:p>${pPr}${runs.join('')}</w:p>`;
  };

  // Title
  paragraphs.push(p(form.title || 'Untitled Exam', { bold: true, size: 32, spacing: 120 }));
  paragraphs.push(p(
    `${form.subject || ''} • ${form.department || 'All'} • Duration: ${formatDuration(form.duration)} • Pass: ${form.passingScore}%`,
    { size: 20, spacing: 80 }
  ));
  if (form.description) paragraphs.push(p(form.description, { size: 20, spacing: 80 }));
  paragraphs.push(p('', { spacing: 60 }));

  form.questions.forEach((q, i) => {
    const lines = questionLines(q, i);
    lines.forEach((line, li) => {
      const isAnswer = line.startsWith('Answer:') || line.startsWith('Rubric:');
      const isOption = /^[A-D]\. /.test(line);
      const isQuestion = li === 0;
      paragraphs.push(p(line, {
        bold: isAnswer || isQuestion,
        size: isQuestion ? 24 : 22,
        indent: isOption || isAnswer ? 360 : 0,
        spacing: isAnswer ? 160 : 60,
      }));
    });
    paragraphs.push(p('', { spacing: 60 }));
  });

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const wordRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  // Build a minimal ZIP in memory using the tiny zip writer
  const zip = new TinyZip();
  zip.add('[Content_Types].xml', contentTypesXml);
  zip.add('_rels/.rels', relsXml);
  zip.add('word/document.xml', docXml);
  zip.add('word/_rels/document.xml.rels', wordRelsXml);

  const blob = zip.toBlob('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const safe = (form.title || 'exam').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'exam';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safe}-questions.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Tiny ZIP writer ──────────────────────────────────────────────────────────
// Implements just enough of the ZIP spec (STORE method, no compression) to
// produce a valid .docx without any external dependency.

class TinyZip {
  constructor() {
    this.files = [];
  }

  add(name, content) {
    const enc = new TextEncoder();
    const data = enc.encode(content);
    this.files.push({ name, data });
  }

  toBlob(mimeType) {
    const parts = [];
    const centralDir = [];
    let offset = 0;

    for (const file of this.files) {
      const nameBytes = new TextEncoder().encode(file.name);
      const crc = crc32(file.data);
      const size = file.data.length;

      // Local file header
      const local = new Uint8Array(30 + nameBytes.length + size);
      const dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true);  // signature
      dv.setUint16(4, 20, true);           // version needed
      dv.setUint16(6, 0, true);            // flags
      dv.setUint16(8, 0, true);            // compression (STORE)
      dv.setUint16(10, 0, true);           // mod time
      dv.setUint16(12, 0, true);           // mod date
      dv.setUint32(14, crc, true);         // crc32
      dv.setUint32(18, size, true);        // compressed size
      dv.setUint32(22, size, true);        // uncompressed size
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);           // extra length
      local.set(nameBytes, 30);
      local.set(file.data, 30 + nameBytes.length);
      parts.push(local);

      // Central directory entry
      const cd = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(cd.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, 0, true);
      cdv.setUint16(14, 0, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, size, true);
      cdv.setUint32(24, size, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      centralDir.push(cd);

      offset += local.length;
    }

    const cdOffset = offset;
    const cdSize = centralDir.reduce((s, c) => s + c.length, 0);

    // End of central directory
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, this.files.length, true);
    ev.setUint16(10, this.files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdOffset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...parts, ...centralDir, eocd], { type: mimeType });
  }
}

// CRC-32 implementation (standard polynomial 0xEDB88320)
function crc32(data) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
