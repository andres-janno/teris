// src/lib/csv.ts — ühine CSV eksport kõigile registritele.
export type CsvValue = string | number | null | undefined;

/** Tekst jutumärkides, sisemine jutumärk kahekordselt; arv ja tühi väärtus ilma. */
export function csvCell(value: CsvValue): string {
  if (value == null || value === '') return '';
  return typeof value === 'number' ? String(value) : `"${value.replace(/"/g, '""')}"`;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

/** Laadib faili alla. Blob, mitte data-aadress: aadressis katkestaks # faili. BOM on Exceli täpitähtede jaoks. */
export function downloadCsv(fileName: string, headers: string[], rows: CsvValue[][]): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
