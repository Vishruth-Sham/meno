/** Made-up PDFs, small and written by hand. */
type Page = string[] | 'picture'
/** Each page is its lines, or a page that only has a picture on it, as a scan does. */
export function pdf(pages: Page[]): Buffer {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for (const [i, p] of pages.entries()) {
    const draw = p === 'picture' ? '0.2 0.2 0.8 rg 100 100 300 400 re f' : `BT /F1 12 Tf 72 740 Td ${p.map((l) => (l ? `(${l.replace(/([()\\])/g, '\\$1')}) Tj 0 -14 Td` : '0 -20 Td')).join(' ')} ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const from = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return from }), table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
