import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import vm from 'node:vm';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';import {MarkdownManager} from '@tiptap/markdown';
const require=createRequire(import.meta.url),formatting={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./noteFormatting.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:formatting,URL});
const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./noteEditorExtensions.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:name=>name==='./noteFormatting'?formatting:['../components/FocusedResourceMedia','../components/NoteResourceImage'].includes(name)?{default:()=>null}:require(name)});
const manager=()=>new MarkdownManager({extensions:exports.noteEditorExtensions()});
const nodes=doc=>{const found=[];function visit(node){found.push(node);node.content?.forEach(visit);}visit(doc);return found;};
test('underline and nested bold/font survive the actual editor codec',()=>{const m=manager(),parsed=m.parse('<u>**<span data-note-font="serif">selected</span>**</u>');const text=nodes(parsed).find(n=>n.text==='selected');assert.ok(text);for(const name of ['underline','bold','noteFont'])assert.ok(text.marks.some(mark=>mark.type===name));const reopened=m.parse(m.serialize(parsed));const saved=nodes(reopened).find(n=>n.text==='selected');assert.equal(saved.marks.find(mark=>mark.type==='noteFont').attrs.family,'serif');assert.ok(saved.marks.some(mark=>mark.type==='underline'));});
test('tables and checked tasks survive editor codec roundtrip',()=>{const m=manager(),reopened=m.parse(m.serialize(m.parse('| Part | Count |\n| --- | --- |\n| Resistor | 2 |\n\n- [x] Inspected')));const all=nodes(reopened);assert.ok(all.some(n=>n.type==='table'));assert.equal(all.filter(n=>n.type==='tableRow').length,2);assert.ok(all.some(n=>n.type==='taskItem'&&n.attrs.checked===true));});
test('legacy collapsible sections remain editable blocks and survive serialization',()=>{const m=manager(),reopened=m.parse(m.serialize(m.parse('<details>\n<summary>Section title</summary>\n\n**Kept content**\n\n</details>')));const all=nodes(reopened);assert.ok(all.some(n=>n.type==='detailsSummary'));assert.ok(all.some(n=>n.type==='detailsContent'));assert.ok(all.some(n=>n.text==='Kept content'&&n.marks?.some(mark=>mark.type==='bold')));});
test('video nodes retain safe source and captions through save/reopen',()=>{const m=manager(),reopened=m.parse(m.serialize(m.parse('[video: Clip](<https://example.com/movie.mp4>)')));assert.ok(nodes(reopened).some(n=>n.type==='noteVideo'&&n.attrs.src==='https://example.com/movie.mp4'));});

test('resource image roundtrip stores only a stable ID and alt text, not file URLs or image bytes',()=>{const m=manager(),doc={type:'doc',content:[{type:'noteResourceImage',attrs:{resourceId:'image-123',alt:'Screenshot'}}]};const stored=m.serialize(doc);assert.match(stored,/!\[Screenshot\]\(labos-resource:image-123\)/);assert.doesNotMatch(stored,/data:|blob:|access_token|localhost|AppData/);const reopened=m.parse(stored);assert.ok(nodes(reopened).some(n=>n.type==='noteResourceImage'&&n.attrs.resourceId==='image-123'));});

test('highlight and scientific notation marks reopen as formatting',()=>{
  const m=manager();
  const doc=m.parse('<mark>**Warning**</mark> H<sub>2</sub>O and cm<sup>2</sup>');
  const reopened=nodes(m.parse(m.serialize(doc)));
  for(const [text,mark] of [['Warning','noteHighlight'],['2','noteSubscript'],['2','noteSuperscript']]){
    assert.ok(reopened.some(node=>node.text===text&&node.marks?.some(value=>value.type===mark)),mark);
  }
});
