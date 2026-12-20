import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SlidersHorizontal, X, LayoutGrid, List } from 'lucide-react';
import type {ResourceFilters as Filters} from '../lib/resourceFilters';
import {emptyResourceFilters,hasResourceFilters} from '../lib/resourceFilters';
import {RESOURCE_SORT_MODES,type ResourceSortMode} from '../lib/resourceSort';

const TYPES:[string,string][]=[['all','All types'],['file','Files'],['folder','Folders'],['link','Links'],['image','Images'],['video','Videos'],['audio','Audio'],['pdf','PDFs'],['text','Text'],['document','Documents'],['wiring','Wiring diagrams']];
const ATTACHMENTS:[string,string][]=[['all','All (item photos hidden)'],['with-photos','All, including item photos'],['project','Project attached'],['note','Note attached'],['item','Inventory attached'],['unattached','Unattached']];

export default function ResourceFilters({value,onChange,projects,projectError,noteError,desktop,count,total,hiddenPhotos=0,sortMode,onSortMode,viewMode,onViewMode}:{value:Filters;onChange:(filters:Filters)=>void;projects:Array<{id:string;name:string}>;projectError:boolean;noteError:boolean;desktop:boolean;count:number;total:number;hiddenPhotos?:number;sortMode?:ResourceSortMode;onSortMode?:(mode:ResourceSortMode)=>void;viewMode?:'grid'|'list';onViewMode?:(mode:'grid'|'list')=>void}){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open)return;
  const away=(event:MouseEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};
  document.addEventListener('mousedown',away);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('mousedown',away);document.removeEventListener('keydown',escape);};
 },[open]);
 const change=(field:keyof Filters,next:string)=>onChange({...value,[field]:next});
 const projectName=(id:string)=>id==='unattached'?'Unattached':projects.find(project=>project.id===id)?.name??'Project unavailable';
 // The default Attachment value already hides item photos, so it is not shown as an active filter.
 const chips:Array<{field:keyof Filters;label:string}>=[
  ...(value.type!=='all'?[{field:'type' as const,label:`Type: ${TYPES.find(([id])=>id===value.type)?.[1]??value.type}`}]:[]),
  ...(value.project!=='all'?[{field:'project' as const,label:`Project: ${projectName(value.project)}`}]:[]),
  ...(value.attachment!=='all'?[{field:'attachment' as const,label:ATTACHMENTS.find(([id])=>id===value.attachment)?.[1]??value.attachment}]:[]),
  ...(value.availability!=='all'?[{field:'availability' as const,label:value.availability==='local'?'On this PC':'Online only'}]:[]),
 ];
 const control='w-full min-w-0 rounded-sm border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent/40';
 const select=(label:string,field:keyof Filters,children:ReactNode)=><label className="block text-xs text-text-secondary">{label}<select value={value[field]} onChange={event=>change(field,event.target.value)} className={`${control} mt-1`}>{children}</select></label>;
 return <section aria-label="Resource filters" className="resource-filters mb-4 space-y-2">
  <div className="flex flex-wrap items-center gap-2">
   <label className="sr-only" htmlFor="resource-search">Search resources</label>
   <input id="resource-search" type="search" value={value.search} onChange={event=>change('search',event.target.value)} placeholder="Search name, description, tags or URL" className={`${control} flex-1 min-w-[12rem]`}/>
   <div ref={root} className="relative">
    <button type="button" aria-expanded={open} aria-controls="resource-filter-panel" onClick={()=>setOpen(current=>!current)} className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-raised px-3 py-2 text-sm hover:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40">
     <SlidersHorizontal size={16} aria-hidden/>Filters{chips.length>0&&<span className="rounded-full bg-accent px-1.5 text-xs text-bg" aria-label={`${chips.length} active`}>{chips.length}</span>}
    </button>
    {open&&<div id="resource-filter-panel" role="group" aria-label="Filter options" className="absolute right-0 z-30 mt-2 w-[min(22rem,90vw)] space-y-3 rounded-md border border-border bg-surface p-3 shadow-lg">
     {select('Type','type',TYPES.map(([id,label])=><option key={id} value={id}>{label}</option>))}
     {select('Project','project',<>
      <option value="all">All projects</option><option value="unattached">Unattached</option>
      {value.project!=='all'&&value.project!=='unattached'&&!projects.some(project=>project.id===value.project)&&<option value={value.project}>Project unavailable</option>}
      {[...projects].sort((a,b)=>a.name.localeCompare(b.name)).map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
     </>)}
     {select('Attachment','attachment',ATTACHMENTS.map(([id,label])=><option key={id} value={id}>{label}</option>))}
     {select('Availability','availability',<>
      <option value="all">All availability</option><option value="local" disabled={!desktop}>Available on this PC</option>{desktop&&<option value="online-only">Online only</option>}
     </>)}
     <div className="flex justify-between"><button type="button" onClick={()=>onChange({...emptyResourceFilters,search:value.search})} className="rounded px-2 py-1 text-xs text-accent hover:bg-surface-raised">Reset filters</button><button type="button" onClick={()=>setOpen(false)} className="rounded px-2 py-1 text-xs hover:bg-surface-raised">Done</button></div>
    </div>}
   </div>
   {sortMode&&onSortMode&&<label className="inline-flex items-center gap-2 text-xs text-text-secondary">Sort
    <select value={sortMode} onChange={event=>onSortMode(event.target.value as ResourceSortMode)} aria-label="Sort resources" className="rounded-sm border border-border bg-surface-raised px-2 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40">
     {RESOURCE_SORT_MODES.map(mode=><option key={mode.id} value={mode.id}>{mode.label}</option>)}
    </select>
   </label>}
   {viewMode&&onViewMode&&<div className="inline-flex overflow-hidden rounded-sm border border-border" role="group" aria-label="Resource view">
    <button type="button" aria-pressed={viewMode==='grid'} aria-label="Grid view" title="Grid view" onClick={()=>onViewMode('grid')} className={`p-2 ${viewMode==='grid'?'bg-surface-raised text-accent':'text-text-secondary hover:bg-surface-raised'}`}><LayoutGrid size={16} aria-hidden/></button>
    <button type="button" aria-pressed={viewMode==='list'} aria-label="List view" title="List view" onClick={()=>onViewMode('list')} className={`p-2 ${viewMode==='list'?'bg-surface-raised text-accent':'text-text-secondary hover:bg-surface-raised'}`}><List size={16} aria-hidden/></button>
   </div>}
  </div>
  {chips.length>0&&<ul className="flex flex-wrap gap-2" aria-label="Active filters">{chips.map(chip=><li key={chip.field}><button type="button" onClick={()=>change(chip.field,'all')} aria-label={`Remove filter ${chip.label}`} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-raised px-2.5 py-1 text-xs hover:border-accent">{chip.label}<X size={12} aria-hidden/></button></li>)}</ul>}
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
   <span role="status">{count} {count===1?'resource':'resources'} shown{hasResourceFilters(value)?` of ${total} including folder contents`:''}
    {hiddenPhotos>0&&<> · <button type="button" onClick={()=>change('attachment','with-photos')} className="text-accent hover:underline">{hiddenPhotos} item {hiddenPhotos===1?'photo':'photos'} hidden. Show</button></>}
   </span>
   {hasResourceFilters(value)&&<button type="button" onClick={()=>onChange({...emptyResourceFilters})} className="rounded px-2 py-1 text-accent hover:bg-surface-raised">Clear all</button>}
  </div>
  {(projectError||noteError)&&<p role="status" className="text-xs text-status-warn">{projectError?'The authorized project list is unavailable. ':''}{noteError?'Note-to-project matches may be incomplete until the local note list is available.':''} Available resources remain visible.</p>}
 </section>;
}
