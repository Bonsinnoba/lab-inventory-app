/** Speak visible prose, not its Markdown/HTML representation. No HTML execution. */
export function speechText(text:string):string{return text
 .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 .replace(/^\s*(```|~~~)[^\n]*$/gm,'')
 .replace(/!\[([^\]]*)\]\([^\n]*?\)/g,'$1').replace(/\[([^\]]+)\]\([^\n]*?\)/g,'$1')
 .replace(/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/gm,'')
 .replace(/^ {0,3}#{1,6}\s+/gm,'').replace(/^\s*>\s?/gm,'').replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s*)?/gm,'')
 .replace(/(\*\*|__|~~)([\s\S]*?)\1/g,'$2').replace(/\*([^*\n]+)\*/g,'$1').replace(/`([^`\n]*)`/g,'$1')
 .replace(/<\/?(?:u|strong|em|p|div|span|br|h[1-6]|details|summary|ul|ol|li|code|pre|s|mark|sup|sub)(?:\s[^>]*)?>/gi,' ')
 .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g,value=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '})[value]||value)
 .replace(/^\s*[-*_]{3,}\s*$/gm,'').replace(/^\s*\||\|\s*$/gm,'').replace(/\s*\|\s*/g,', ')
 .replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();}
