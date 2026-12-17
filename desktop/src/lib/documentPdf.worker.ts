import { degrees, PDFDocument, PDFName, PDFSignature, rgb, StandardFonts } from 'pdf-lib';
import { PDF_EDIT_LIMIT, PDF_EDIT_PAGES, PDF_INK, PDF_MARK_LIMIT, type PdfEditPage } from './documentPdf';

let source: Uint8Array | undefined;

async function loadSource(bytes=source) {
  if(!bytes)return PDFDocument.create();
  return PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
}

async function inspect() {
  const document=await loadSource();
  if(!source)return {pages:[], fixedPages:false};
  const pages=document.getPages();
  if(!pages.length||pages.length>PDF_EDIT_PAGES)throw Error('This PDF is outside the editor page limit.');
  // Reading the form may alter unsupported XFA in pdf-lib. Reject such files before touching the form.
  const formRef=document.catalog.get(PDFName.of('AcroForm'));
  const form=formRef?document.context.lookup(formRef):undefined;
  if(form&&'has' in form&&typeof form.has==='function'&&form.has(PDFName.of('XFA')))throw Error('Dynamic PDF forms require a desktop PDF editor.');
  if(document.catalog.get(PDFName.of('Perms')))throw Error('Signed or certified PDFs are read-only here.');
  const fields=formRef?document.getForm().getFields():[];
  if(fields.some(field=>field instanceof PDFSignature))throw Error('Signed PDFs are read-only here.');
  return {pages:pages.map((page,sourceIndex)=>{
    const {width,height}=page.getCropBox();
    if(!Number.isFinite(width)||!Number.isFinite(height)||Math.min(width,height)<=0)throw Error('Invalid PDF page dimensions.');
    return {id:`page-${sourceIndex}`,sourceIndex,width,height,angle:page.getRotation().angle,marks:[]};
  }),fixedPages:fields.length>0};
}

async function build(edits:PdfEditPage[],formBytes?:ArrayBuffer) {
  if(!edits.length||edits.length>PDF_EDIT_PAGES||edits.reduce((total,page)=>total+page.marks.length,0)>PDF_MARK_LIMIT)throw Error('PDF editor limits exceeded.');
  if(formBytes&&(!source||formBytes.byteLength>PDF_EDIT_LIMIT))throw Error('The edited PDF exceeds 32 MiB.');
  const document=await loadSource(formBytes?new Uint8Array(formBytes):source);
  const original=document.getPages().slice();
  const current=original.slice();
  // Keep the original catalog and objects. Moving page references preserves their contents.
  for(let index=0;index<edits.length;index++){
    const edit=edits[index];
    const originalPage=edit.sourceIndex===undefined?null:original[edit.sourceIndex];
    const existing=originalPage?current.indexOf(originalPage):-1;
    if(originalPage&&existing!==index){
      if(existing!==-1){document.removePage(existing);current.splice(existing,1);}
      current.splice(index,0,document.insertPage(index,originalPage));
    }else if(!originalPage)current.splice(index,0,document.insertPage(index,[edit.width,edit.height]));
  }
  while(document.getPageCount()>edits.length)document.removePage(document.getPageCount()-1);
  const fonts = new Map<boolean, Awaited<ReturnType<typeof document.embedFont>>>();
  for(const [index,edit] of edits.entries()){
    const page=current[index],crop=page.getCropBox();
    page.setRotation(degrees(edit.angle));
    for(const mark of edit.marks){
      const x=crop.x+mark.x*crop.width,y=crop.y+(1-mark.y)*crop.height;
      const [red,green,blue]=PDF_INK[mark.ink].rgb;
      const color=rgb(red,green,blue);
      if(mark.kind==='highlight'){
        // The rectangle extends below its visible top-left anchor.
        const angle=mark.angle*Math.PI/180;
        page.drawRectangle({x:x+Math.sin(angle)*mark.height,y:y-Math.cos(angle)*mark.height,
          width:mark.width,height:mark.height,color,opacity:0.35,rotate:degrees(mark.angle)});
      }else{
        let font=fonts.get(mark.bold);
        if(!font){font=await document.embedFont(mark.bold?StandardFonts.HelveticaBold:StandardFonts.Helvetica);fonts.set(mark.bold,font);}
        try{page.drawText(mark.value,{x,y,size:mark.size,font,color,rotate:degrees(mark.angle),lineHeight:mark.size*1.25});}
        catch{throw Error('Some characters cannot be written with the PDF text font. Remove unsupported characters and try again.');}
      }
    }
  }
  const bytes=await document.save({updateFieldAppearances:false});
  if(bytes.byteLength>PDF_EDIT_LIMIT)throw Error('The edited PDF exceeds 32 MiB.');
  return bytes;
}

self.onmessage=async({data}:{data:{id:number;kind:'inspect';bytes?:ArrayBuffer}|{id:number;kind:'build';pages:PdfEditPage[];formBytes?:ArrayBuffer}})=>{
  try {
    if(data.kind==='inspect'){
      if(data.bytes&&data.bytes.byteLength>PDF_EDIT_LIMIT)throw Error('PDF editing supports files up to 32 MiB.');
      source=data.bytes?new Uint8Array(data.bytes):undefined;
      self.postMessage({id:data.id,...await inspect()});
    }else{
      const bytes=await build(data.pages,data.formBytes);
      (self as unknown as Worker).postMessage({id:data.id,bytes},[bytes.buffer]);
    }
  }catch(error){self.postMessage({id:data.id,error:error instanceof Error?error.message:'PDF editing failed'});}
};
