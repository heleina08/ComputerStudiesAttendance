/* =====================================================================
   Export helpers: Word (.docx), Excel (.xlsx) and PDF (.pdf)
   Needs: docx (global `docx`), jsPDF + autotable (global `jspdf`), SheetJS (global `XLSX`)
   Usage: Exporter.run('docx' | 'xlsx' | 'pdf', {
            title, subtitle, filename, rows,            // rows = array of plain objects
            summary: [ ...objects ]                       // optional, Excel only (2nd sheet)
          })
   ===================================================================== */
(function () {
  'use strict';

  const SCHOOL = 'St. Louis Anne Colleges of San Pedro Laguna';
  const DEPT = 'Computer Studies';

  function saveBlob(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  const headersOf = (rows) => Object.keys(rows[0]);
  const cell = (v) => String(v ?? '');

  // ------------------------------------------------------------- Excel
  function toXlsx(o) {
    if (!window.XLSX) throw new Error('Excel library failed to load. Check your connection.');
    const headers = headersOf(o.rows);
    const wb = XLSX.utils.book_new();

    const ws = XLSX.utils.json_to_sheet(o.rows);
    ws['!cols'] = headers.map((h) => {
      const longest = Math.max(h.length, ...o.rows.map((r) => cell(r[h]).length));
      return { wch: Math.min(40, Math.max(6, longest + 2)) };
    });
    XLSX.utils.book_append_sheet(wb, ws, (o.sheetName || 'Attendance').slice(0, 31));

    if (o.summary && o.summary.length) {
      const ws2 = XLSX.utils.json_to_sheet(o.summary);
      ws2['!cols'] = Object.keys(o.summary[0]).map((h) => ({ wch: Math.max(10, h.length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws2, 'Summary');
    }
    XLSX.writeFile(wb, o.filename + '.xlsx');
  }

  // --------------------------------------------------------------- PDF
  function toPdf(o) {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library failed to load. Check your connection.');
    const { jsPDF } = window.jspdf;
    const headers = headersOf(o.rows);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    doc.setFont('times', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(155, 15, 28);
    doc.text(SCHOOL, pageW / 2, 40, { align: 'center' });

    doc.setFontSize(12);
    doc.setTextColor(60, 60, 60);
    doc.text(DEPT.toUpperCase(), pageW / 2, 58, { align: 'center' });

    doc.setDrawColor(225, 29, 46);
    doc.setLineWidth(1.2);
    doc.line(40, 68, pageW - 40, 68);

    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text(o.title, 40, 92);

    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(90, 90, 90);
    doc.text(o.subtitle, 40, 108);

    doc.autoTable({
      head: [headers],
      body: o.rows.map((r) => headers.map((h) => cell(r[h]))),
      startY: 118,
      margin: { left: 40, right: 40, bottom: 40 },
      theme: 'grid',
      styles: { font: 'times', fontSize: 9, cellPadding: 4, textColor: [20, 20, 20], lineColor: [210, 210, 210] },
      headStyles: { fillColor: [155, 15, 28], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 240, 241] },
      didDrawPage: function () {
        doc.setFont('times', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(120, 120, 120);
        doc.text('Page ' + doc.internal.getNumberOfPages(), pageW - 40, pageH - 20, { align: 'right' });
      }
    });

    doc.save(o.filename + '.pdf');
  }

  // -------------------------------------------------------------- Word
  async function toDocx(o) {
    if (!window.docx) throw new Error('Word library failed to load. Check your connection.');
    const {
      Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
      WidthType, AlignmentType, ShadingType, PageOrientation, BorderStyle
    } = window.docx;

    const headers = headersOf(o.rows);
    const FONT = 'Times New Roman';
    const border = { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' };
    const borders = { top: border, bottom: border, left: border, right: border };

    const para = (text, opts) => new Paragraph({
      alignment: opts.align || AlignmentType.LEFT,
      spacing: { after: opts.after || 0 },
      children: [new TextRun({
        text, font: FONT, size: opts.size, bold: !!opts.bold, color: opts.color || '000000'
      })]
    });

    const headRow = new TableRow({
      tableHeader: true,
      children: headers.map((h) => new TableCell({
        borders,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: '9B0F1C' },
        margins: { top: 60, bottom: 60, left: 80, right: 80 },
        children: [para(h, { size: 20, bold: true, color: 'FFFFFF' })]
      }))
    });

    const bodyRows = o.rows.map((r, i) => new TableRow({
      cantSplit: true,
      children: headers.map((h) => new TableCell({
        borders,
        shading: i % 2
          ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FAF0F1' }
          : undefined,
        margins: { top: 40, bottom: 40, left: 80, right: 80 },
        children: [para(cell(r[h]), { size: 19 })]
      }))
    }));

    const table = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [headRow, ...bodyRows]
    });

    const doc = new Document({
      creator: SCHOOL,
      title: o.title,
      sections: [{
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
        children: [
          para(SCHOOL, { size: 36, bold: true, color: '9B0F1C', align: AlignmentType.CENTER }),
          para(DEPT.toUpperCase(), { size: 24, bold: true, color: '444444', align: AlignmentType.CENTER, after: 200 }),
          para(o.title, { size: 28, bold: true, after: 60 }),
          para(o.subtitle, { size: 20, color: '555555', after: 200 }),
          table
        ]
      }]
    });

    const blob = await Packer.toBlob(doc);
    saveBlob(o.filename + '.docx', blob);
  }

  async function run(kind, o) {
    if (!o.rows || !o.rows.length) throw new Error('Nothing to export for these filters.');
    if (kind === 'xlsx') return toXlsx(o);
    if (kind === 'pdf') return toPdf(o);
    if (kind === 'docx') return toDocx(o);
    throw new Error('Unknown format: ' + kind);
  }

  window.Exporter = { run };
})();
