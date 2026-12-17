export const PDF_EDIT_LIMIT = 32 * 1024 * 1024;
export const PDF_EDIT_PAGES = 1000;
export const PDF_MARK_LIMIT = 500;

export const PDF_INK = {
  ink: { label: 'Black', css: '#161616', rgb: [0.086, 0.086, 0.086] },
  blue: { label: 'Blue', css: '#1555b6', rgb: [0.082, 0.333, 0.714] },
  red: { label: 'Red', css: '#a82323', rgb: [0.659, 0.137, 0.137] },
  yellow: { label: 'Yellow', css: '#ffdf57', rgb: [1, 0.875, 0.341] },
} as const;

export type PdfMark = { x: number; y: number; angle: number; ink: keyof typeof PDF_INK } &
  ({ kind: 'text'; value: string; size: number; bold: boolean } | { kind: 'highlight'; width: number; height: number });
export type PdfEditPage = { id: string; sourceIndex?: number; width: number; height: number; angle: number; marks: PdfMark[] };
export const blankPdfPage = (): PdfEditPage =>
  ({ id: crypto.randomUUID(), width: 595.28, height: 841.89, angle: 0, marks: [] });

export function pdfAngle(angle: number) { return ((angle % 360) + 360) % 360; }
export function rotatedPdfPoint(x: number, y: number, angle: number): [number, number] {
  switch (pdfAngle(angle)) {
    case 90: return [1-y, x];
    case 180: return [1-x, 1-y];
    case 270: return [y, 1-x];
    default: return [x,y];
  }
}
