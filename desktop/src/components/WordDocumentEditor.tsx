import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import type { Node as EditorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import ImageExtension from '@tiptap/extension-image';
import { AlignCenter, AlignLeft, AlignRight, Bold, Image, Italic, Link, List, ListOrdered, MoreHorizontal, Redo2, Table, Type, Underline, Undo2 } from 'lucide-react';
import { createDocxDocument, getDocxHtml, saveDocxEdit, type Resource } from '../api/resources';
import { safeNoteUrl } from '../lib/noteFormatting';
import DocumentEditorFrame, { type DocumentCallbacks } from './DocumentEditorFrame';
import { EditorIsland, IslandButton } from './EditorIsland';

const imageData=/^data:image\/(?:png|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const EmbeddedImage=ImageExtension.extend({
  parseHTML(){
    return [{tag:'img[src]',getAttrs:node=>imageData.test(node.getAttribute('src')||'')?null:false}];
  },
});
const TextAlignment=Extension.create({
  name:'documentAlignment',
  addGlobalAttributes(){
    return [{types:['paragraph','heading'],attributes:{textAlign:{
      default:null,
      parseHTML:element=>['left','center','right'].includes(element.style.textAlign)?element.style.textAlign:null,
      renderHTML:attrs=>['left','center','right'].includes(attrs.textAlign)?{style:`text-align:${attrs.textAlign}`}:{},
    }}}];
  },
});

const extensions=[
  StarterKit.configure({link:{openOnClick:false,isAllowedUri:value=>!!safeNoteUrl(value)}}),
  TableKit.configure({table:{resizable:false}}),
  EmbeddedImage.configure({allowBase64:true}),
  TextAlignment,
];

export default function WordDocumentEditor({ resource, onClose, onSaved }: DocumentCallbacks & {resource?: Resource}) {
  const [loading,setLoading]=useState(!!resource);
  const [loadError,setLoadError]=useState('');
  const [notice,setNotice]=useState('');
  const [warnings,setWarnings]=useState<string[]>([]);
  const [dirty,setDirty]=useState(false);
  const [menu,setMenu]=useState<'text'|'table'|'link'|'more'|null>(null);
  const [link,setLink]=useState('');
  const filePicker=useRef<HTMLInputElement>(null);
  const revision=useRef(resource?.updated_at||'');
  const initialDocument=useRef<EditorNode|null>(null);
  const readingImage=useRef(false);
  const mounted=useRef(false);
  const editor=useEditor({
    extensions,
    content:'<p></p>',
    editorProps:{attributes:{role:'textbox','aria-label':'Word document content','aria-multiline':'true'}},
    onUpdate:({editor})=>setDirty(!initialDocument.current?.eq(editor.state.doc)),
  });

  const active=useEditorState({editor,selector:({editor})=>({
    undo:editor?.can().undo(),redo:editor?.can().redo(),bold:editor?.isActive('bold'),italic:editor?.isActive('italic'),
    underline:editor?.isActive('underline'),table:editor?.isActive('table'),
    list:editor?.isActive('bulletList'),ordered:editor?.isActive('orderedList'),
  })});

  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!editor)return;
    if(!resource){initialDocument.current=editor.state.doc;editor.commands.focus('start');return;}
    let current=true;
    if(!revision.current){setLoadError('Reload Resources to get the current document revision.');setLoading(false);return;}
    void getDocxHtml(resource.id,revision.current).then(result=>{
      if(!current)return;
      if(result.messages.some(message=>message.type==='error'))throw Error('Word could not import part of this document. Editing would leave content out.');
      editor.commands.setContent(result.html,{emitUpdate:false});
      initialDocument.current=editor.state.doc;
      setWarnings(result.messages.map(message=>message.message||'Some Word elements could not be imported.'));
    }).catch(error=>{if(current)setLoadError(error instanceof Error?error.message:'Unable to open Word document');})
      .finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[editor,resource]);

  async function insertImage(file:File | undefined){
    if(!file||!editor||readingImage.current)return;
    setNotice('');
    if(!/^image\/(png|jpeg|gif)$/.test(file.type)||file.size>2*1024*1024){
      setNotice('Choose a PNG, JPEG or GIF up to 2 MiB.');return;
    }
    const position=editor.state.selection.to;
    const original=editor.state.doc;
    readingImage.current=true;
    try{
      const src=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(file);
      });
      if(!mounted.current||editor.isDestroyed)return;
      if(!editor.isEditable||!editor.state.doc.eq(original)){
        setNotice('The document changed while the image loaded. Choose the image again.');return;
      }
      editor.chain().focus().insertContentAt(position,{type:'image',attrs:{src,alt:file.name}}).run();
    }catch{if(mounted.current)setNotice('Unable to read the image.');}
    finally{readingImage.current=false;}
  }

  function applyLink(){
    const href=safeNoteUrl(link);
    if(!href){setNotice('Enter an HTTP or HTTPS link.');return;}
    if(editor?.state.selection.empty)editor.chain().focus().insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run();
    else editor?.chain().focus().setLink({href}).run();
    setMenu(null);setNotice('');
  }
  const toggle=(value:typeof menu)=>{setMenu(menu===value?null:value);setNotice('');};

  return <DocumentEditorFrame resource={resource} format="docx" dirty={dirty} ready={!!editor&&!loading&&!loadError}
    cancelTool={menu?()=>setMenu(null):undefined}
    onClose={onClose} onSaved={onSaved} save={async(filename,check)=>{
      if(!editor)throw Error('The Word editor is still loading.');
      check();
      const html=editor.getHTML();
      return resource?saveDocxEdit(resource.id,html,revision.current):createDocxDocument(filename,html);
    }}>
    {saving=><>
      {resource&&<div className="shrink-0 border-b border-border px-4 py-2 text-xs text-text-secondary">
        Word layout, styles and advanced elements may change on save. The previous file bytes are retained.
        {!!warnings.length&&<details className="mt-1"><summary>Word import notices ({warnings.length})</summary><ul className="max-h-24 overflow-y-auto">{warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>}
      </div>}
      {loading||loadError?<div className="flex flex-1 items-center justify-center p-6 text-sm" role={loadError?'alert':'status'}>{loadError||'Opening Word document…'}</div>:<>
        <div className="document-word-scroll min-h-0 flex-1 overflow-auto bg-bg px-4 py-5">
          <div className="document-word-page note-rich-surface mx-auto max-w-3xl rounded-lg border border-border bg-surface p-6 md:p-10">
            <div ref={node=>{if(node)node.inert=saving;}}><EditorContent editor={editor}/></div>
          </div>
        </div>
        {notice&&<p role="status" className="px-4 pt-2 text-xs text-text-secondary">{notice}</p>}
        <input ref={filePicker} className="hidden" type="file" accept="image/png,image/jpeg,image/gif" onChange={event=>{void insertImage(event.target.files?.[0]);event.target.value='';}}/>
        <EditorIsland label="Word formatting" dismiss={()=>{setMenu(null);editor?.commands.focus();}} popover={menu&&!saving&&
          <div className="note-island-popover" role="group" aria-label={`Word ${menu} tools`}>
            {menu==='text'&&<div className="note-style-grid">
              <button type="button" onClick={()=>editor?.chain().focus().setParagraph().run()}>Paragraph</button>
              {([1,2,3,4,5,6] as const).map(level=><button type="button" key={level} onClick={()=>editor?.chain().focus().setHeading({level}).run()}>Heading {level}</button>)}
              {([['left',AlignLeft],['center',AlignCenter],['right',AlignRight]] as const).map(([align,Icon])=>
                <button key={align} type="button" onClick={()=>{const type=editor?.isActive('heading')?'heading':'paragraph';editor?.chain().focus().updateAttributes(type,{textAlign:align}).run();}}><Icon size={14}/> Align {align}</button>)}
            </div>}
            {menu==='table'&&<div className="note-style-grid">
              <button type="button" onClick={()=>editor?.chain().focus().addRowAfter().run()}>Add row</button>
              <button type="button" onClick={()=>editor?.chain().focus().addColumnAfter().run()}>Add column</button>
              <button type="button" onClick={()=>editor?.chain().focus().toggleHeaderRow().run()}>Toggle header row</button>
              <button type="button" onClick={()=>editor?.chain().focus().deleteRow().run()}>Delete row</button>
              <button type="button" onClick={()=>editor?.chain().focus().deleteColumn().run()}>Delete column</button>
              <button type="button" onClick={()=>{editor?.chain().focus().deleteTable().run();setMenu(null);}}>Delete table</button>
            </div>}
            {menu==='link'&&<div className="flex gap-2">
              <input aria-label="Word link URL" placeholder="https://…" value={link} onChange={event=>setLink(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')applyLink();}}/>
              <button type="button" onClick={applyLink} className="note-insert-button">Apply</button>
              <button type="button" onClick={()=>{editor?.chain().focus().extendMarkRange('link').unsetLink().run();setMenu(null);}}>Remove</button>
            </div>}
            {menu==='more'&&<div className="note-style-grid">
              <button type="button" onClick={()=>editor?.chain().focus().toggleStrike().run()}>Strikethrough</button>
              <button type="button" onClick={()=>editor?.chain().focus().toggleBlockquote().run()}>Quote</button>
              <button type="button" onClick={()=>editor?.chain().focus().setHorizontalRule().run()}>Divider</button>
              <button type="button" onClick={()=>editor?.chain().focus().toggleCodeBlock().run()}>Code block</button>
              <button type="button" onClick={()=>editor?.chain().focus().unsetAllMarks().clearNodes().run()}>Clear formatting</button>
            </div>}
          </div>}>
          <IslandButton label="Undo" disabled={saving||!active?.undo} onClick={()=>editor?.chain().focus().undo().run()}><Undo2 size={16}/></IslandButton>
          <IslandButton label="Redo" disabled={saving||!active?.redo} onClick={()=>editor?.chain().focus().redo().run()}><Redo2 size={16}/></IslandButton>
          <span className="note-island-separator"/>
          <IslandButton label="Text styles and alignment" expanded={menu==='text'} disabled={saving} onClick={()=>toggle('text')}><Type size={17}/></IslandButton>
          <IslandButton label="Bold" pressed={active?.bold} disabled={saving} onClick={()=>editor?.chain().focus().toggleBold().run()}><Bold size={16}/></IslandButton>
          <IslandButton label="Italic" pressed={active?.italic} disabled={saving} onClick={()=>editor?.chain().focus().toggleItalic().run()}><Italic size={16}/></IslandButton>
          <IslandButton label="Underline" pressed={active?.underline} disabled={saving} onClick={()=>editor?.chain().focus().toggleUnderline().run()}><Underline size={16}/></IslandButton>
          <span className="note-island-separator"/>
          <IslandButton label="Bullet list" pressed={active?.list} disabled={saving} onClick={()=>editor?.chain().focus().toggleBulletList().run()}><List size={16}/></IslandButton>
          <IslandButton label="Numbered list" pressed={active?.ordered} disabled={saving} onClick={()=>editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={16}/></IslandButton>
          <IslandButton label={active?.table?'Table tools':'Insert table'} disabled={saving} onClick={()=>active?.table?toggle('table'):editor?.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run()}><Table size={16}/></IslandButton>
          <IslandButton label="Insert image" disabled={saving} onClick={()=>filePicker.current?.click()}><Image size={16}/></IslandButton>
          <IslandButton label="Edit link" expanded={menu==='link'} disabled={saving} onClick={()=>{setLink(editor?.getAttributes('link').href||'');toggle('link');}}><Link size={16}/></IslandButton>
          <IslandButton label="More Word formatting" expanded={menu==='more'} disabled={saving} onClick={()=>toggle('more')}><MoreHorizontal size={17}/></IslandButton>
        </EditorIsland>
      </>}
    </>}
  </DocumentEditorFrame>;
}
