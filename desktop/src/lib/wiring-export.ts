import type { Resource } from '../api/resources';
import type { Board, Pin, PinRef, WiringDiagram } from './wiring-format';
import { orthogonalPathWithBridges, wireLabelAnchor, type RoutePoint } from './wiring-routing.ts';
import { guessType } from './wiring-format.ts';

export interface WiringExportLayout { width: number; height: number; sizes: Record<string, { w: number; h: number }>; routes: Map<string, RoutePoint[]> }
export interface WiringRow { from: string; to: string; color: string; label: string }

const xml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const csv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;

function pinPosition(board: Board, pin: Pin, size: { w: number; h: number }) {
  const same = board.pins.filter(p => p.side === pin.side), index = same.indexOf(pin);
  if (pin.side === 'left' || pin.side === 'right') return { x: board.x + (pin.side === 'left' ? 0 : size.w), y: board.y + 42 + index * 22, dx: pin.side === 'left' ? -1 : 1, dy: 0 };
  return { x: board.x + (index + .5) * size.w / same.length, y: board.y + (pin.side === 'top' ? 0 : size.h), dx: 0, dy: pin.side === 'top' ? -1 : 1 };
}

export function wiringRows(diagram: WiringDiagram): WiringRow[] {
  const pinName = (ref: PinRef) => diagram.boards.find(board => board.id === ref.board)?.pins.find(pin => pin.id === ref.pin)?.name ?? `${ref.board}.${ref.pin}`;
  return diagram.wires.map(wire => ({ from: `${diagram.boards.find(b => b.id === wire.from.board)?.name ?? wire.from.board}.${pinName(wire.from)}`, to: `${diagram.boards.find(b => b.id === wire.to.board)?.name ?? wire.to.board}.${pinName(wire.to)}`, color: wire.color, label: wire.label ?? '' }));
}

export function wiringSvg(diagram: WiringDiagram, layout: WiringExportLayout, title = 'Wiring diagram', date = new Date()): string {
  const header = 70, width = Math.max(640, layout.width), height = Math.max(360, layout.height + header);
  const pinName = (ref: PinRef) => diagram.boards.find(b => b.id === ref.board)?.pins.find(p => p.id === ref.pin)?.name ?? ref.pin;
  const boards = diagram.boards.map(board => {
    const size = layout.sizes[board.id] ?? { w: board.width, h: board.height };
    const pins = board.pins.map(pin => {
      const p = pinPosition(board, pin, size), tx = p.x - p.dx * 10, ty = p.y - p.dy * 14 + 4;
      const anchor = p.dx < 0 ? 'start' : p.dx > 0 ? 'end' : 'middle';
      const type = pin.type ?? guessType(pin.name);
      const fill = type === 'power' ? '#dc2626' : type === 'ground' ? '#374151' : '#9ca3af';
      const outline = type === 'ground' ? ' stroke="#f9fafb" stroke-width="1.5"' : '';
      return `<circle cx="${p.x}" cy="${p.y}" r="5" fill="${fill}"${outline}/><text x="${tx}" y="${ty}" text-anchor="${anchor}" class="pin">${xml(pin.name)}</text>`;
    }).join('');
    return `<g><rect x="${board.x}" y="${board.y}" width="${size.w}" height="${size.h}" rx="6" fill="${xml(board.color ?? '#f3f4f6')}" stroke="#374151" stroke-width="2"/><text x="${board.x + size.w / 2}" y="${board.y + 22}" text-anchor="middle" class="board-title">${xml(board.name)}</text>${pins}</g>`;
  }).join('');
  const wires = diagram.wires.map((wire, wireIndex) => {
    const points = layout.routes.get(wire.id) ?? [];
    // Match the editor: a later wire hops over earlier perpendicular wires.
    const earlier = diagram.wires.slice(0, wireIndex).map(previous => layout.routes.get(previous.id) ?? []);
    const d = points.length > 1 ? orthogonalPathWithBridges(points, earlier) : points.map((point, i) => `${i ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
    if (!d) return '';
    const mid = wireLabelAnchor(points, wire.label ?? '');
    const rotation = mid?.rotation ? ` transform="rotate(${mid.rotation} ${mid.x} ${mid.y})"` : '';
    const label = wire.label && mid ? `<text x="${mid.x}" y="${mid.y}" text-anchor="middle" class="wire-label"${rotation}>${xml(wire.label)}</text>` : '';
    const from = `${diagram.boards.find(b => b.id === wire.from.board)?.name ?? wire.from.board}.${pinName(wire.from)}`;
    const to = `${diagram.boards.find(b => b.id === wire.to.board)?.name ?? wire.to.board}.${pinName(wire.to)}`;
    return `<g><path d="${d}" fill="none" stroke="#fff" stroke-width="5"/><path d="${d}" fill="none" stroke="${xml(wire.color)}" stroke-width="2.5"/><title>${xml(`${from} to ${to}`)}</title>${label}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/><style>text{font-family:Arial,sans-serif;fill:#111827}.title{font-size:22px;font-weight:700}.date{font-size:12px;fill:#4b5563}.board-title{font-size:13px;font-weight:700}.pin{font-size:11px}.wire-label{font-size:11px;font-weight:600;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}</style><text x="24" y="30" class="title">${xml(title)}</text><text x="24" y="50" class="date">${xml(date.toLocaleDateString())}</text><g transform="translate(0 ${header})">${wires}${boards}</g></svg>`;
}

export function wiringCsv(diagram: WiringDiagram): string {
  return ['From,To,Colour,Label', ...wiringRows(diagram).map(row => [row.from, row.to, row.color, row.label].map(csv).join(','))].join('\r\n');
}

export function wiringMarkdown(diagram: WiringDiagram): string {
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  return ['| From | To | Colour | Label |', '| --- | --- | --- | --- |', ...wiringRows(diagram).map(row => `| ${[row.from, row.to, row.color, row.label].map(escape).join(' | ')} |`)].join('\n');
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function wiringPng(svg: string): Promise<Blob> {
  const source = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d'); if (!context) throw new Error('PNG export is unavailable in this runtime');
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export failed')), 'image/png'));
  } finally { URL.revokeObjectURL(source); }
}

export function printWiringSvg(svg: string): void {
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('Allow the print window to open, then try again');
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>LabOS wiring diagram</title><style>@page{size:landscape;margin:10mm}html,body{margin:0;background:#fff}svg{display:block;width:100%;height:auto;max-height:190mm;object-fit:contain}@media screen{body{padding:16px}}</style></head><body>${svg}<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),100))<\/script></body></html>`);
  popup.document.close();
}

export function wiringExportName(resource: Resource, suffix: string): string {
  return `${resource.name.replace(/\.wiring\.json$/i, '').replace(/[\\/:*?"<>|]/g, '-')}\.${suffix}`;
}
