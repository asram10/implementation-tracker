import PDFDocument from 'pdfkit';

export interface PdfTable {
  title?: string;
  columns: { label: string; width: number; align?: 'left' | 'right' | 'center' }[];
  rows: (string | number | null)[][];
}

export interface PdfSection {
  heading?: string;
  paragraphs?: string[];
  keyValues?: [string, string][];
  table?: PdfTable;
}

const NAVY = '#1F3864';

/** Renders a simple landscape A4 report with headings, key/value blocks and tables. */
export function renderPdf(title: string, subtitle: string, sections: PdfSection[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 20;

    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(18).text(title, left, doc.y);
    doc.fillColor('#555').font('Helvetica').fontSize(10).text(subtitle);
    doc.moveDown(0.8);

    for (const s of sections) {
      if (doc.y > bottom() - 60) doc.addPage();
      if (s.heading) {
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(s.heading, left, doc.y);
        doc.moveDown(0.3);
      }
      doc.fillColor('#111').font('Helvetica').fontSize(9.5);
      for (const p of s.paragraphs ?? []) {
        doc.text(p, left, doc.y, { width: usable });
        doc.moveDown(0.3);
      }
      if (s.keyValues?.length) {
        for (const [k, v] of s.keyValues) {
          if (doc.y > bottom()) doc.addPage();
          const y = doc.y;
          doc.font('Helvetica-Bold').text(k, left, y, { width: 160 });
          const yAfterKey = doc.y;
          doc.font('Helvetica').text(v || '-', left + 165, y, { width: usable - 165 });
          doc.y = Math.max(doc.y, yAfterKey);
        }
        doc.moveDown(0.5);
      }
      if (s.table) drawTable(s.table);
      doc.moveDown(0.8);
    }

    // Footer with page numbers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.fillColor('#888').font('Helvetica').fontSize(8);
      doc.text(`Page ${i + 1} of ${range.count}`, left, doc.page.height - doc.page.margins.bottom - 4, { width: usable, align: 'right', lineBreak: false });
    }
    doc.end();

    function drawTable(t: PdfTable) {
      const total = t.columns.reduce((a, c) => a + c.width, 0);
      const widths = t.columns.map((c) => (c.width / total) * usable);
      const pad = 3;
      const header = () => {
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(8.5);
        const h = Math.max(...t.columns.map((c, i) => doc.heightOfString(c.label, { width: widths[i] - pad * 2 }))) + pad * 2;
        doc.rect(left, y, usable, h).fill(NAVY);
        let x = left;
        doc.fillColor('#fff');
        t.columns.forEach((c, i) => {
          doc.text(c.label, x + pad, y + pad, { width: widths[i] - pad * 2, align: c.align ?? 'left' });
          x += widths[i];
        });
        doc.y = y + h;
      };
      if (t.title) {
        doc.fillColor('#333').font('Helvetica-Bold').fontSize(10).text(t.title, left, doc.y);
        doc.moveDown(0.2);
      }
      if (!t.rows.length) {
        doc.fillColor('#666').font('Helvetica-Oblique').fontSize(9).text('None', left, doc.y);
        return;
      }
      header();
      t.rows.forEach((row, ri) => {
        doc.font('Helvetica').fontSize(8.5);
        const cells = row.map((v) => (v === null || v === undefined || v === '' ? '-' : String(v)));
        const h = Math.max(...cells.map((v, i) => doc.heightOfString(v, { width: widths[i] - pad * 2 }))) + pad * 2;
        if (doc.y + h > bottom()) {
          doc.addPage();
          header();
          doc.font('Helvetica').fontSize(8.5);
        }
        const y = doc.y;
        if (ri % 2 === 1) doc.rect(left, y, usable, h).fill('#F2F5FA');
        let x = left;
        doc.fillColor('#111');
        cells.forEach((v, i) => {
          doc.text(v, x + pad, y + pad, { width: widths[i] - pad * 2, align: t.columns[i].align ?? 'left' });
          x += widths[i];
        });
        doc.y = y + h;
      });
      doc.x = left;
    }
  });
}
