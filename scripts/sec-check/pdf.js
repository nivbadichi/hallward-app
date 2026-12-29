'use strict';
// A PDF of one page that does `action` when it is opened, and when its page is pressed.
module.exports = (action) => {
  const parts = [`<< /Type /Catalog /Pages 2 0 R /OpenAction ${action} >>`, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [<< /Type /Annot /Subtype /Link /Rect [0 0 200 200] /A ${action} >>] >>`];
  let text = '%PDF-1.7\n';
  const at = parts.map((p, i) => { const here = text.length; text += `${i + 1} 0 obj\n${p}\nendobj\n`; return here; });
  const x = text.length;
  return `${text}xref\n0 4\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
};
