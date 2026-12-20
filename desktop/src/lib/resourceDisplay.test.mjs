import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./resourceDisplay.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
const {isWiringDiagramResource,resourceDisplayName,resourceTypeLabel}=exports;
const row=(fields={})=>({id:'r',name:'file',kind:'file',file_type:'text',created_at:'',...fields});

test('wiring diagrams are recognized by the .wiring.json suffix only',()=>{
 assert.equal(isWiringDiagramResource(row({name:'Power supply.wiring.json'})),true);
 assert.equal(isWiringDiagramResource(row({name:'Power.wiring.JSON'})),true);
 assert.equal(isWiringDiagramResource(row({name:'wiring.json'})),false);
 assert.equal(isWiringDiagramResource(row({name:'notes.wiring.json.bak'})),false);
 assert.equal(isWiringDiagramResource(row({name:'diagram',original_filename:'board.wiring.json'})),true);
 assert.equal(isWiringDiagramResource(row({name:'diagram.wiring.json',original_filename:'other.txt'})),true);
});

test('display name strips only the wiring suffix and keeps every other name',()=>{
 assert.equal(resourceDisplayName(row({name:'Power supply.wiring.json'})),'Power supply');
 assert.equal(resourceDisplayName(row({name:'POWER.WIRING.JSON'})),'POWER');
 assert.equal(resourceDisplayName(row({name:'plain.txt'})),'plain.txt');
});

test('type labels cover kinds, media types and the wiring fallback',()=>{
 assert.equal(resourceTypeLabel(row({kind:'folder'})),'Folder');
 assert.equal(resourceTypeLabel(row({kind:'link'})),'Link');
 assert.equal(resourceTypeLabel(row({name:'a.wiring.json'})),'Wiring diagram');
 assert.equal(resourceTypeLabel(row({file_type:'image'})),'Image');
 assert.equal(resourceTypeLabel(row({file_type:'youtube'})),'Video');
 assert.equal(resourceTypeLabel(row({file_type:'audio'})),'Audio');
 assert.equal(resourceTypeLabel(row({file_type:'pdf'})),'PDF');
 assert.equal(resourceTypeLabel(row({file_type:'text'})),'Text');
 assert.equal(resourceTypeLabel(row({file_type:'document'})),'Document');
 assert.equal(resourceTypeLabel(row({file_type:'other'})),'File');
 assert.equal(resourceTypeLabel(row({file_type:'schematic_folder'})),'File');
});
