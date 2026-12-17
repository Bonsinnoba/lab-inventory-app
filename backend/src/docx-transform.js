import { validateDocxHtml, DOCX_INPUT_LIMIT } from './docx-input.js';

// Called only in a dedicated child process (API IPC or native framed stdio).
export async function transformDocx(mode, input) {
  if (mode === 'render') {
    if (!Buffer.isBuffer(input) || input.length > 16 * 1024 * 1024) throw new Error('Invalid DOCX preview input');
    const {default:mammoth}=await import('mammoth');
    const alignments=['left','center','right'];
    const paragraphTags=['p','h1','h2','h3','h4','h5','h6'];
    const result = await mammoth.convertToHtml({ buffer: input }, {
      externalFileAccess: false,
      includeEmbeddedStyleMap: false,
      styleMap: ["p[style-name='Title'] => h1:fresh", "u => u", ...alignments.flatMap(alignment=>
        paragraphTags.map(tag=>`p[style-name='LabOS ${tag} ${alignment}'] => ${tag}.labos-align-${alignment}:fresh`))],
      transformDocument:mammoth.transforms.paragraph(paragraph=>{
        if(!alignments.includes(paragraph.alignment)||paragraph.numbering)return paragraph;
        const name=String(paragraph.styleName||'');
        const heading=/^Heading ([1-6])$/i.exec(name);
        const tag=heading?`h${heading[1]}`:/^Title$/i.test(name)?'h1':!name||/^Normal$/i.test(name)?'p':null;
        return tag?{...paragraph,styleName:`LabOS ${tag} ${paragraph.alignment}`}:paragraph;
      }),
    });
    const html = validateDocxHtml(result.value);
    if (Buffer.byteLength(html) > DOCX_INPUT_LIMIT) throw new Error('DOCX preview exceeds 4 MiB');
    return { html, messages: result.messages.slice(0, 100).map(item => ({
      type: item.type === 'error' ? 'error' : 'warning', message: String(item.message).slice(0, 1000),
    })) };
  }
  if (mode !== 'convert') throw new Error('Unsupported DOCX operation');
  const html=validateDocxHtml(input);
  const {default:HTMLtoDOCX}=await import('@turbodocx/html-to-docx');
  const buffer = Buffer.from(await HTMLtoDOCX(html, null, {
    table: { row: { cantSplit: true } }, preprocessing: { skipHTMLMinify: true },
    imageProcessing: { maxRetries: 0, maxImageSize: 2 * 1024 * 1024, maxCacheSize: 8 * 1024 * 1024, suppressSharpWarning: true },
  }));
  if (buffer.length > 16 * 1024 * 1024) throw new Error('Converted DOCX exceeds 16 MiB');
  return buffer;
}
