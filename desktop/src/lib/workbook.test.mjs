import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {buildXlsx,parseXlsx} from '../../../backend/src/lib/xlsx.js';
const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./workbook.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Blob,TextEncoder,Uint8Array,DataView,ArrayBuffer});
test('offline workbook round-trips literal formulas, unicode, numbers and wide columns',async()=>{
 const row=Array.from({length:30},(_,i)=>i===0?'=HYPERLINK("https://example.invalid")':i===1?'工程 🧪 & <lab>':i===2?17.25:`column ${i}`);
 const blob=exports.buildWorkbook([{name:'Instructions',rows:[['Source','Local snapshot']]},{name:'Inventory',rows:[row]}]);
 assert.match(blob.type,/spreadsheetml/);const bytes=Buffer.from(await blob.arrayBuffer()),parsed=parseXlsx(bytes);
 assert.deepEqual(parsed.sheets[1].rows[0],row);assert.equal(parsed.sheets[0].name,'Instructions');assert.equal(bytes.includes(Buffer.from('<f>')),false);
});
test('offline writer rejects ambiguous sheet names and excessive dimensions',()=>{
 assert.throws(()=>exports.buildWorkbook([{name:'A',rows:[]},{name:'a',rows:[]}]),/Invalid/);
 assert.throws(()=>exports.buildWorkbook([{name:'A/B',rows:[]}]),/dimensions/);
 assert.throws(()=>exports.buildWorkbook([{name:'A',rows:[Array(257).fill('x')]}]),/dimensions/);
});

function worksheetXml(bytes) {
 let offset = 0;
 while (bytes.readUInt32LE(offset) === 0x04034b50) {
   const method = bytes.readUInt16LE(offset + 8);
   const size = bytes.readUInt32LE(offset + 18);
   const nameLength = bytes.readUInt16LE(offset + 26);
   const nameStart = offset + 30;
   const contentStart = nameStart + nameLength + bytes.readUInt16LE(offset + 28);
   if (bytes.toString('utf8', nameStart, nameStart + nameLength) === 'xl/worksheets/sheet1.xml') {
     const content = bytes.subarray(contentStart, contentStart + size);
     return (method === 8 ? inflateRawSync(content) : content).toString('utf8');
   }
   offset = contentStart + size;
 }
 throw new Error('Worksheet XML not found');
}

test('desktop and server writers add Excel lists to the entry cells without changing workbook data',async()=>{
 const rows = [['Name','Type','Unit'],['Sensor','component','custom unit']];
 const dropdowns = { Type: ['component','tool'], Unit: ['pcs','box'] };
 const desktop = Buffer.from(await exports.buildWorkbook([{name:'Inventory',rows,dropdowns}]).arrayBuffer());
 const server = buildXlsx({sheets:{Inventory:{rows,dropdowns}}});
 for (const bytes of [desktop,server]) {
   const xml = worksheetXml(bytes);
   assert.match(xml, /<\/sheetData><dataValidations count="2">/);
   assert.match(xml, /type="list" allowBlank="1" showErrorMessage="0" sqref="B2:B501"><formula1>&quot;component,tool&quot;<\/formula1>/);
   assert.match(xml, /sqref="C2:C501"><formula1>&quot;pcs,box&quot;<\/formula1>/);
   assert.deepEqual(parseXlsx(bytes).sheets[0].rows,rows);
 }
});
