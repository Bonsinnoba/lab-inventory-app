import type { ReportsOverview, ReportCount, InventoryReportCount } from './reports';

export interface FinanceExportSection {
  title: string;
  groups: Array<{ label: string; count: number; total: number | null }>;
  from?: string;
  to?: string;
}

const ink = '#1f2937';
const muted = '#5b6472';
const border = '#d1d5db';
const palette = ['#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed', '#ea580c'];
const escapeXml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);
const amount = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value) : '—';
const statusOf = (state?: string) => state === 'unavailable' ? 'Unavailable' : state === 'partial' ? 'Partial data' : 'Complete';

function text(x: number, y: number, value: unknown, size = 16, fill = ink, weight = 400): string {
  return `<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;
}
function rect(x: number, y: number, width: number, height: number, fill = '#fff', stroke = border, radius = 8): string {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}"/>`;
}

function chart(title: string, rows: ReportCount[], state: string | undefined, x: number, y: number, width: number): { svg: string; height: number } {
  const bodyRows = state === 'unavailable' ? [] : rows;
  const height = Math.max(124, 64 + bodyRows.length * 30);
  const label = (row: ReportCount) => row.status ?? row.kind ?? row.action ?? 'Unknown';
  const max = Math.max(1, ...bodyRows.map(row => Number(row.count) || 0));
  const barX = x + 230, barWidth = width - 290;
  let svg = rect(x, y, width, height);
  svg += text(x + 18, y + 28, title, 17, ink, 700);
  svg += text(x + width - 18, y + 27, statusOf(state), 11, state === 'partial' || state === 'unavailable' ? '#b45309' : muted, 600).replace('<text ', '<text text-anchor="end" ');
  if (state === 'unavailable') return { svg: svg + text(x + 18, y + 70, 'Data unavailable; totals are unknown.', 13, muted), height };
  if (!bodyRows.length) return { svg: svg + text(x + 18, y + 70, 'No records in this view.', 13, muted), height };
  bodyRows.forEach((row, index) => {
    const rowY = y + 58 + index * 30;
    svg += text(x + 18, rowY + 15, label(row), 13, ink);
    svg += `<rect x="${barX}" y="${rowY}" width="${Math.max(2, barWidth * (row.count / max))}" height="17" rx="4" fill="${palette[index % palette.length]}"/>`;
    svg += text(x + width - 18, rowY + 14, amount(row.count), 12, ink, 700).replace('<text ', '<text text-anchor="end" ');
  });
  return { svg, height };
}

function metric(label: string, value: string, note: string | undefined, x: number, y: number, width: number): string {
  return rect(x, y, width, 88) + text(x + 16, y + 25, label, 12, muted, 600) + text(x + 16, y + 57, value, 25, ink, 700) + (note ? text(x + 16, y + 76, note, 10, '#b45309') : '');
}

function inventoryTable(rows: InventoryReportCount[], state: string | undefined, x: number, y: number, width: number): { svg: string; height: number } {
  const items = state === 'unavailable' ? [] : rows;
  const height = items.length ? 78 + items.length * 28 : 112;
  let svg = rect(x, y, width, height);
  svg += text(x + 18, y + 28, 'Inventory breakdown', 17, ink, 700);
  if (state === 'unavailable') return { svg: svg + text(x + 18, y + 70, 'Inventory reporting is unavailable; quantity is unknown, not zero.', 13, muted), height };
  const headers: Array<[string, number, string?]> = [['Type', x + 18], ['Status', x + width * .33], ['Unit', x + width * .56], ['Rows', x + width * .75, 'end'], ['Quantity', x + width - 18, 'end']];
  headers.forEach(([label, tx, anchor]) => { svg += text(tx, y + 54, label, 11, muted, 700).replace('<text ', anchor ? `<text text-anchor="${anchor}" ` : '<text '); });
  if (!items.length) return { svg: svg + text(x + 18, y + 82, 'No inventory records in this view.', 13, muted), height };
  items.forEach((row, index) => {
    const ry = y + 76 + index * 28;
    svg += `<line x1="${x + 16}" y1="${ry - 17}" x2="${x + width - 16}" y2="${ry - 17}" stroke="${border}"/>`;
    svg += text(x + 18, ry, row.type.replace(/_/g, ' '), 12);
    svg += text(x + width * .33, ry, row.status.replace(/_/g, ' '), 12);
    svg += text(x + width * .56, ry, row.unit || '—', 12);
    svg += text(x + width * .75, ry, amount(row.count), 12).replace('<text ', '<text text-anchor="end" ');
    svg += text(x + width - 18, ry, amount(row.quantity), 12).replace('<text ', '<text text-anchor="end" ');
  });
  return { svg, height };
}

function financeTable(section: FinanceExportSection, x: number, y: number, width: number): { svg: string; height: number } {
  const rows = section.groups.slice(0, 40);
  const height = Math.max(112, 76 + rows.length * 28);
  let svg = rect(x, y, width, height) + text(x + 18, y + 28, section.title, 17, ink, 700);
  const range = section.from || section.to ? `${section.from || 'Start'} to ${section.to || 'Now'}` : 'All dates';
  svg += text(x + width - 18, y + 27, range, 11, muted).replace('<text ', '<text text-anchor="end" ');
  if (!rows.length) return { svg: svg + text(x + 18, y + 70, 'No transactions in this date range.', 13, muted), height };
  rows.forEach((row, index) => {
    const ry = y + 60 + index * 28;
    svg += `<line x1="${x + 16}" y1="${ry - 17}" x2="${x + width - 16}" y2="${ry - 17}" stroke="${border}"/>`;
    svg += text(x + 18, ry, `${row.label} (${row.count})`, 12);
    svg += text(x + width - 18, ry, row.total === null ? '—' : `GHS ${amount(row.total)}`, 12, ink, 600).replace('<text ', '<text text-anchor="end" ');
  });
  if (section.groups.length > rows.length) svg += text(x + 18, y + height - 8, `${section.groups.length - rows.length} additional groups omitted`, 10, muted);
  return { svg, height };
}

export function buildReportsSvg(data: ReportsOverview, finance: FinanceExportSection[] = [], generatedAt = new Date(data.generated_at)): string {
  const width = 1280, margin = 48, gap = 20, contentWidth = width - margin * 2;
  const cardWidth = (contentWidth - gap) / 2;
  const metrics: Array<[string, keyof Pick<ReportsOverview, 'projects' | 'inventory' | 'tasks' | 'experiments' | 'resources'>]> = [
    ['Projects', 'projects'], ['Inventory rows', 'inventory'], ['Tasks', 'tasks'], ['Experiments', 'experiments'], ['Resources', 'resources'],
  ];
  let y = 158;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="100" viewBox="0 0 ${width} 100" role="img" aria-label="LabOS reports and analytics">`;
  svg += '<rect width="100%" height="100%" fill="#ffffff"/>';
  svg += text(margin, 55, 'Reports & Analytics', 30, ink, 700);
  svg += text(margin, 86, `Generated ${generatedAt.toLocaleString()} · ${data.availability ? 'Local authorized data; may include pending changes' : 'Server report'}`, 13, muted);
  svg += '</svg>';
  const sections = [
    ['Projects by status', data.projects, 'projects'],
    ['Tasks by status', data.tasks, 'tasks'],
    ['Experiments by status', data.experiments, 'experiments'],
    ['Resources by kind', data.resources, 'resources'],
  ] as const;
  const metricWidth = (contentWidth - gap * 4) / 5;
  metrics.forEach(([label, key], index) => {
    const state = data.availability?.sections[key] ?? 'available';
    const value = state === 'available' ? data[key].reduce((sum, row) => sum + row.count, 0) : '—';
    svg = svg.replace('</svg>', metric(label, String(value), state === 'partial' ? 'Incomplete total' : state === 'unavailable' ? 'Unavailable' : undefined, margin + index * (metricWidth + gap), y, metricWidth) + '</svg>');
  });
  y += 108;
  for (let index = 0; index < sections.length; index += 2) {
    const left = chart(sections[index][0], sections[index][1], data.availability?.sections[sections[index][2]], margin, y, cardWidth);
    const right = chart(sections[index + 1][0], sections[index + 1][1], data.availability?.sections[sections[index + 1][2]], margin + cardWidth + gap, y, cardWidth);
    svg = svg.replace('</svg>', left.svg + right.svg + '</svg>');
    y += Math.max(left.height, right.height) + gap;
  }
  const inventory = inventoryTable(data.inventory, data.availability?.sections.inventory, margin, y, contentWidth);
  svg = svg.replace('</svg>', inventory.svg + '</svg>'); y += inventory.height + gap;
  finance.forEach(section => { const output = financeTable(section, margin, y, contentWidth); svg = svg.replace('</svg>', output.svg + '</svg>'); y += output.height + gap; });
  svg = svg.replace('height="100" viewBox="0 0 1280 100"', `height="${y + margin}" viewBox="0 0 1280 ${y + margin}"`);
  return svg;
}

export async function reportsSvgToPng(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d'); if (!context) throw new Error('PNG export is unavailable in this runtime');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export failed')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
