import { apiFetch, getApiErrorMessage } from './http';
import { getLocalInventorySnapshot } from './local-inventory';
import { getItems, type Item } from './items';
import { captureAccountSession, isAccountSessionCurrent } from './auth';
import { writeInventoryHttp } from './inventory-http';
import { invoke } from '@tauri-apps/api/tauri';
import { isTauriRuntime } from '../lib/runtime';
import {localWorkbookTemplate,localWorkbookExport} from './local-workbooks';
import { ensureItemSku } from './item-sku';

export type InventoryImportPreview = {
  plan_id?: string;
  template: string;
  filename: string;
  total_rows: number;
  ready_rows: number;
  error_rows: number;
  creates: number;
  updates: number;
  errors: Array<{ row: number; errors: string[] }>;
  preview: Array<Record<string, unknown>>;
  valid_rows?: Array<Record<string, unknown>>;
};

const INVENTORY_HEADERS = [
  'LabOS ID', 'Name', 'Type', 'Category', 'SKU', 'Initial Quantity', 'Current Quantity',
  'Unit', 'Dimensions', 'Status', 'Condition Notes', 'Unit Cost', 'Replacement Cost',
  'Location', 'Supplier', 'Part Number', 'Manufacturer', 'Model Number', 'Serial Number',
  'Asset Tag', 'Next Maintenance Date', 'Maintenance Interval Days',
  'Calibration Interval Days', 'Next Calibration Date',
] as const;

type WorkbookRow = Array<string | number | boolean | null>;

export async function downloadInventoryTemplate(): Promise<Blob> {
  if(isTauriRuntime())return localWorkbookTemplate('inventory.import','Inventory',INVENTORY_HEADERS,[['Workflow','Fill Inventory, review the preview, then import. Leave LabOS ID blank for new items.'],['Dates','Use YYYY-MM-DD.'],['Stock','Changing current quantity requires stock adjustment permission.']]);
  const response = await apiFetch('/excel/templates/inventory');
  if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Unable to download the Excel template'));
  return response.blob();
}

export async function downloadInventoryExcel(): Promise<Blob> {
  if(isTauriRuntime())return localWorkbookExport('inventory','Inventory',INVENTORY_HEADERS,['id','name','type','category','sku','initial_quantity','current_quantity','unit','dimensions','status','condition_notes','unit_cost','replacement_cost','storage_location','supplier','part_number','manufacturer','model_number','serial_number','asset_tag','next_maintenance_date','maintenance_interval_days','calibration_interval_days','next_calibration_date']);
  const response = await apiFetch('/excel/inventory/export');
  if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Unable to export inventory to Excel'));
  return response.blob();
}

type ImportPlan={id:string;accountId:string;base:string;rows:Array<{operation:'create'|'update';record:Record<string,unknown>}>;bases:Array<{id:string;version:number}>};
const importPlans=new WeakMap<File,ImportPlan>();

export function prepareInventoryImport(rows:Array<Record<string,unknown>>,local:Item[],accountId:string):ImportPlan{
  if(!rows.length||rows.length>500)throw new Error('Import 1–500 inventory rows at a time');
  const bases:Array<{id:string;version:number}>=[];
  const planned=rows.map<ImportPlan['rows'][number]>(row=>{
    const operation=row.id?'update':'create';
    const id=row.id?String(row.id):crypto.randomUUID();
    const existing=local.find(item=>item.id===id);
    const version=operation==='create'?0:existing?.sync_version;
    if(!Number.isSafeInteger(version)||(operation==='update'&&(version??0)<1))throw new Error('Refresh inventory before reviewing this import');
    bases.push({id,version:version!});
    const suppliedSku = typeof row.sku === 'string' ? row.sku.trim() : '';
    const sku = operation === 'create'
      ? ensureItemSku(suppliedSku, String(row.name ?? ''), String(row.type ?? ''))
      : suppliedSku || existing?.sku || null;
    return {operation,record:{...row,id,sku}};
  });
  return{id:crypto.randomUUID(),accountId,base:JSON.stringify(local),rows:planned,bases};
}

export async function previewInventoryExcel(file:File):Promise<InventoryImportPreview>{
  const session=captureAccountSession();if(!session)throw new Error('Sign in before importing inventory');
  importPlans.delete(file);
  let local=await getLocalInventorySnapshot();
  if(local===null){
    if(isTauriRuntime())throw new Error('Local inventory is unavailable. Reconnect and refresh before importing.');
    local=await getItems();
  }
  const rows=await parseInventoryWorkbook(file);
  if(!isAccountSessionCurrent(session))throw new Error('Account changed while reviewing inventory');
  const result=validateLocalInventoryRows(rows,file.name,local);
  if(!result.error_rows&&result.ready_rows){
    const plan=prepareInventoryImport(result.valid_rows||[],local,session.accountId);
    importPlans.set(file,plan);
    return{...result,valid_rows:undefined,plan_id:plan.id};
  }
  return{...result,valid_rows:undefined};
}

export async function importInventoryExcel(file:File,preview?:InventoryImportPreview):Promise<{imported:number;created:number;updated:number}>{
  const plan=importPlans.get(file),session=captureAccountSession();
  if(!plan||preview?.plan_id!==plan.id)throw new Error('Review this workbook before importing');
  if(!session||session.accountId!==plan.accountId)throw new Error('Account changed; review the workbook again');
  let result:{imported:number;created:number;updated:number};
  if(isTauriRuntime()){
    result=await invoke('import_local_inventory_rows',{rowsJson:JSON.stringify(plan.rows),expectedSnapshotJson:plan.base,expectedAccountId:plan.accountId,changeId:plan.id});
    if(!result)throw new Error('Local import returned no result; no server fallback was attempted');
  }else{
    result=await writeInventoryHttp('/excel/inventory/import','POST',{inventory_protocol:2,rows:plan.rows,item_bases:plan.bases});
  }
  if(!isAccountSessionCurrent(session))throw new Error('Account changed while importing inventory');
  importPlans.delete(file);return result;
}

export async function parseWorkbookSheet(file: File,sheetName:string): Promise<WorkbookRow[]> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Only .xlsx Excel workbooks are supported');
  if(file.size>10*1024*1024)throw new Error('Workbook exceeds 10 MiB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = await readZip(bytes);
  const workbook = decodeText(await readZipEntry(zip, 'xl/workbook.xml'));
  const rels = decodeText(await readZipEntry(zip, 'xl/_rels/workbook.xml.rels'));
  const inventoryTarget = findInventorySheetTarget(workbook, rels,sheetName);
  const sheetPath = inventoryTarget.startsWith('xl/') ? inventoryTarget : `xl/${inventoryTarget}`;
  const sheetXml = decodeText(await readZipEntry(zip, normalizeZipPath(sheetPath)));
  const sharedStrings = zip.has('xl/sharedStrings.xml')
    ? parseSharedStrings(decodeText(await readZipEntry(zip, 'xl/sharedStrings.xml')))
    : [];
  return parseSheetRows(sheetXml, sharedStrings);
}
async function parseInventoryWorkbook(file:File):Promise<WorkbookRow[]>{return parseWorkbookSheet(file,'Inventory');}

export function validateLocalInventoryRows(rows: WorkbookRow[], filename: string, local: Item[]): InventoryImportPreview {
  const data = normalizeRows(rows);
  if(data.length>500)throw new Error('Import at most 500 rows per workbook');
  const errors: Array<{ row: number; errors: string[] }> = [];
  const valid: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();

  data.forEach((row, index) => {
    const rowNumber = index + 2;
    const rowErrors: string[] = [];
    const rawId = asText(value(row, 'LabOS ID')).replaceAll('-', '').toLowerCase();
    const id = rawId ? rawId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : null;
    if (rawId && !/^[0-9a-f]{32}$/.test(rawId)) rowErrors.push('Invalid LabOS UUID');
    const name = asText(value(row, 'Name'));
    const type = asText(value(row, 'Type'));
    if (!name) rowErrors.push('Name is required');
    if (!type) rowErrors.push('Type is required');

    const initial = asNumber(value(row, 'Initial Quantity'), 'Initial Quantity', rowErrors);
    const currentRaw = asText(value(row, 'Current Quantity'));
    const current = currentRaw ? asNumber(currentRaw, 'Current Quantity', rowErrors) : initial;
    const unitCost = asNumber(value(row, 'Unit Cost'), 'Unit Cost', rowErrors);
    const replacementCost = asNumber(value(row, 'Replacement Cost'), 'Replacement Cost', rowErrors);
    const maintenanceInterval = asNumber(value(row, 'Maintenance Interval Days'), 'Maintenance Interval Days', rowErrors, true);
    const calibrationInterval = asNumber(value(row, 'Calibration Interval Days'), 'Calibration Interval Days', rowErrors, true);
    const nextMaintenance = asDate(value(row, 'Next Maintenance Date'), 'Next Maintenance Date', rowErrors);
    const nextCalibration = asDate(value(row, 'Next Calibration Date'), 'Next Calibration Date', rowErrors);

    if (id && seen.has(id)) rowErrors.push(`Duplicate LabOS ID "${id}" in workbook`);
    if (id) seen.add(id);
    const existing = id ? local.find((item) => item.id === id) : undefined;
    if (id && !existing) rowErrors.push(`LabOS ID "${id}" does not exist in local inventory`);

    if (rowErrors.length) {
      errors.push({ row: rowNumber, errors: rowErrors });
      return;
    }

    valid.push({
      id,
      name,
      type,
      category: asText(value(row, 'Category')) || null,
      sku: asText(value(row, 'SKU')) || null,
      initial_quantity: initial ?? 0,
      current_quantity: current ?? initial ?? 0,
      unit: asText(value(row, 'Unit')) || null,
      dimensions: asText(value(row, 'Dimensions')) || null,
      status: asText(value(row, 'Status')) || 'available',
      condition_notes: asText(value(row, 'Condition Notes')) || null,
      unit_cost: unitCost,
      replacement_cost: replacementCost,
      storage_location: asText(value(row, 'Location')) || null,
      supplier: asText(value(row, 'Supplier')) || null,
      part_number: asText(value(row, 'Part Number')) || null,
      manufacturer: asText(value(row, 'Manufacturer')) || null,
      model_number: asText(value(row, 'Model Number')) || null,
      serial_number: asText(value(row, 'Serial Number')) || null,
      asset_tag: asText(value(row, 'Asset Tag')) || null,
      next_maintenance_date: nextMaintenance,
      maintenance_interval_days: maintenanceInterval,
      calibration_interval_days: calibrationInterval,
      next_calibration_date: nextCalibration,
    });
  });

  return {
    template: 'inventory-v1',
    filename,
    total_rows: data.length,
    ready_rows: valid.length,
    error_rows: errors.length,
    creates: valid.filter((row) => !row.id).length,
    updates: valid.filter((row) => !!row.id).length,
    errors,
    preview: valid.slice(0, 25),
    valid_rows: valid,
  };
}

function normalizeRows(rows: WorkbookRow[]): WorkbookRow[] {
  const [headerRow, ...dataRows] = rows;
  const headers = (headerRow || []).map(asText);
  const missing = INVENTORY_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`This is not a LabOS Inventory template. Missing columns: ${missing.join(', ')}`);
  const indexes = Object.fromEntries(INVENTORY_HEADERS.map((header) => [header, headers.indexOf(header)]));
  return dataRows
    .map((row) => INVENTORY_HEADERS.map((header) => row[indexes[header]] ?? null))
    .filter((row) => row.some((cell) => asText(cell) !== ''));
}

function value(row: WorkbookRow, header: string): WorkbookRow[number] {
  const index = INVENTORY_HEADERS.indexOf(header as typeof INVENTORY_HEADERS[number]);
  return index < 0 ? null : row[index] ?? null;
}

function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function asNumber(value: unknown, field: string, errors: string[], integer = false): number | null {
  const text = asText(value);
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || (integer && !Number.isInteger(number))) {
    errors.push(`${field} must be ${integer ? 'a whole number ' : ''}a number >= 0`);
    return null;
  }
  return number;
}

function asDate(value: unknown, field: string, errors: string[]): string | null {
  const text = asText(value);
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    errors.push(`${field} must use YYYY-MM-DD`);
    return null;
  }
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    errors.push(`${field} is not a valid date`);
    return null;
  }
  return text;
}

type ZipEntry = { method: number; compressed: Uint8Array; size:number };

async function readZip(bytes: Uint8Array): Promise<Map<string, ZipEntry>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid .xlsx workbook: ZIP directory not found');
  const count = view.getUint16(eocd + 10, true);
  const directoryOffset = view.getUint32(eocd + 16, true);
  const directorySize=view.getUint32(eocd+12,true);
  if(view.getUint16(eocd+4,true)!==0||view.getUint16(eocd+6,true)!==0||count>256||directoryOffset+directorySize>eocd)throw new Error('Unsupported or excessive XLSX archive');
  const entries = new Map<string, ZipEntry>();
  let cursor = directoryOffset,totalSize=0;
  for (let i = 0; i < count; i += 1) {
    if(cursor+46>directoryOffset+directorySize)throw new Error('Truncated XLSX directory');
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Invalid .xlsx workbook: corrupt ZIP directory');
    const flags=view.getUint16(cursor+8,true),size=view.getUint32(cursor+24,true);
    totalSize+=size;if(flags&1||size>20*1024*1024||totalSize>64*1024*1024)throw new Error('Encrypted or excessive XLSX content');
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    if(cursor+46+nameLength+extraLength+commentLength>directoryOffset+directorySize||localOffset+30>directoryOffset||view.getUint32(localOffset,true)!==0x04034b50)throw new Error('Invalid XLSX entry bounds');
    const name = decodeText(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    if(entries.has(name)||name.startsWith('/')||name.split('/').includes('..')||name.includes('\\'))throw new Error('Ambiguous XLSX entry path');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if(dataStart+compressedSize>directoryOffset||dataStart<localOffset+30)throw new Error('Invalid XLSX data bounds');
    entries.set(name, { method, compressed: bytes.slice(dataStart, dataStart + compressedSize),size });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function readZipEntry(zip: Map<string, ZipEntry>, name: string): Promise<Uint8Array> {
  const entry = zip.get(name);
  if (!entry) throw new Error(`Excel workbook is missing ${name}`);
  if (entry.method === 0) {if(entry.compressed.length!==entry.size)throw new Error('Invalid XLSX stored size');return entry.compressed;}
  if (entry.method !== 8) throw new Error('This .xlsx workbook uses an unsupported ZIP compression method');
  const DecompressionStreamCtor = (globalThis as any).DecompressionStream;
  if (!DecompressionStreamCtor) throw new Error('This desktop runtime cannot decompress this Excel workbook');
  const stream = new DecompressionStreamCtor('deflate-raw');
  const compressedBuffer = new ArrayBuffer(entry.compressed.byteLength);
  new Uint8Array(compressedBuffer).set(entry.compressed);
  const reader=new Blob([compressedBuffer]).stream().pipeThrough<Uint8Array>(stream).getReader(),chunks:Uint8Array[]=[];let length=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>entry.size||length>20*1024*1024){await reader.cancel();throw new Error('XLSX decompressed content exceeds its declared size');}chunks.push(value);}}finally{reader.releaseLock();}
  if(length!==entry.size)throw new Error('Invalid XLSX decompressed size');const result=new Uint8Array(length);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function findInventorySheetTarget(workbookXml: string, relsXml: string,sheetName='Inventory'): string {
  const workbook = new DOMParser().parseFromString(workbookXml, 'application/xml');
  const rels = new DOMParser().parseFromString(relsXml, 'application/xml');
  const sheet = Array.from(workbook.getElementsByTagNameNS('*', 'sheet')).find((node) => node.getAttribute('name')?.toLowerCase() === sheetName.toLowerCase());
  if (!sheet) throw new Error(`${sheetName} worksheet not found. Use the current LabOS template.`);
  const rid = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || sheet.getAttribute('r:id');
  const relationship = Array.from(rels.getElementsByTagNameNS('*', 'Relationship')).find((node) => node.getAttribute('Id') === rid);
  const target = relationship?.getAttribute('Target');
  if (!target||relationship?.getAttribute('TargetMode')==='External'||/^[a-z]+:/i.test(target)||target.includes('\\')) throw new Error('Excel workbook has no readable internal worksheet relationship');
  return target.replace(/^\//, '');
}

function parseSharedStrings(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.getElementsByTagNameNS('*', 'si')).map((si) =>
    Array.from(si.getElementsByTagNameNS('*', 't')).map((t) => t.textContent || '').join(''),
  );
}

function parseSheetRows(xml: string, sharedStrings: string[]): WorkbookRow[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const rows: WorkbookRow[] = [];
  for (const rowNode of Array.from(doc.getElementsByTagNameNS('*', 'row'))) {
    if(rows.length>=502)throw new Error('Review at most 500 workbook rows at a time');
    const cells: WorkbookRow = [];
    for (const cell of Array.from(rowNode.getElementsByTagNameNS('*', 'c'))) {
      const ref = cell.getAttribute('r') || '';
      const column = columnNumber(ref);
      if(column>=256)throw new Error('Workbook column exceeds the supported limit');
      if (column < 0) continue;
      while (cells.length <= column) cells.push(null);
      const type = cell.getAttribute('t');
      const valueNode = cell.getElementsByTagNameNS('*', 'v')[0];
      const raw = valueNode?.textContent ?? '';
      if (type === 's') cells[column] = sharedStrings[Number(raw)] ?? '';
      else if (type === 'inlineStr') cells[column] = Array.from(cell.getElementsByTagNameNS('*', 't')).map((t) => t.textContent || '').join('');
      else if (type === 'b') cells[column] = raw === '1';
      else if (raw !== '') cells[column] = Number.isFinite(Number(raw)) ? Number(raw) : raw;
      else cells[column] = '';
    }
    rows.push(cells);
  }
  return rows;
}

function columnNumber(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  let result = 0;
  for (const char of letters) result = result * 26 + char.charCodeAt(0) - 64;
  return result - 1;
}

function normalizeZipPath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return parts.join('/');
}
