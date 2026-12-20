import type {Resource} from '../api/resources';
import {isWiringDiagramResource} from './resourceDisplay';

export type ResourceFilters={search:string;type:string;project:string;attachment:string;availability:string};
export const emptyResourceFilters:ResourceFilters={search:'',type:'all',project:'all',attachment:'all',availability:'all'};
export function hasResourceFilters(filters:ResourceFilters){return filters.search.trim()!==''||['type','project','attachment','availability'].some(key=>filters[key as keyof ResourceFilters]!=='all');}
export function showsOnlineOnlyResource(resource:Resource|undefined,reachable:boolean,hidden:boolean){
 return resource?.local_copy?.state!=='released'||(reachable&&!hidden);
}

// Filtering reads already-authorized records; it never fetches missing parents
// or changes grants. An unresolved/cyclic ancestry cannot match a project.
export function filterResources(rows:Resource[],notes:Array<{id:string;project_id?:string|null}>,filters:ResourceFilters,
 onlineOnly={reachable:true,hidden:false}):Resource[]{
 const resources=new Map(rows.map(row=>[row.id,row])),noteProjects=new Map(notes.map(note=>[note.id,note.project_id]));
 function context(row:Resource){
  const seen=new Set<string>();let current:Resource|undefined=row,project:string|null=null,attachment='unattached';
  while(current){
   if(seen.size>=32||seen.has(current.id))return null;seen.add(current.id);
   if(current.project_id){if(project&&project!==current.project_id)return null;project=current.project_id;attachment='project';}
   if(current.note_id){attachment='note';const noteProject=noteProjects.get(current.note_id);if(noteProject){if(project&&project!==noteProject)return null;project=noteProject;}}
   if(current.item_id)attachment='item';
   if(!current.parent_resource_id)return{project,attachment};current=resources.get(current.parent_resource_id);if(!current)return null;
  }return null;
 }
 const query=filters.search.trim().toLocaleLowerCase(),active=hasResourceFilters(filters);
 return rows.filter(row=>{
  const released=row.local_copy?.state==='released';
  if(!showsOnlineOnlyResource(row,onlineOnly.reachable,onlineOnly.hidden&&filters.availability!=='online-only'))return false;
  if(filters.availability==='online-only'&&!released)return false;
  const inventoryPhoto=(row.file_type==='image'||row.mime_type?.startsWith('image/'))&&context(row)?.attachment==='item';
  if(inventoryPhoto&&filters.attachment!=='item'&&filters.attachment!=='with-photos')return false;
  if(!active)return !row.parent_resource_id;
  if(query&&![row.name,row.original_filename,row.description,row.url,row.relative_path,...(row.tags||[])].some(value=>value?.toLocaleLowerCase().includes(query)))return false;
  if(filters.type!=='all'){
   const isVideo=row.file_type==='video'||row.file_type==='youtube'||row.mime_type?.startsWith('video/')||row.local_media_mime_type?.startsWith('video/');
   // Wiring diagrams are their own type; they are not matched by the Text filter.
   if(filters.type==='wiring'){if(!isWiringDiagramResource(row))return false;}
   else if(['file','folder','link'].includes(filters.type)?row.kind!==filters.type:filters.type==='video'?!isVideo:filters.type==='text'?(row.file_type!=='text'||isWiringDiagramResource(row)):row.file_type!==filters.type)return false;
  }
  if(filters.project!=='all'||filters.attachment!=='all'){
   const resolved=context(row);if(!resolved)return false;
   if(filters.project==='unattached'?resolved.attachment!=='unattached':filters.project!=='all'&&resolved.project!==filters.project)return false;
   if(filters.attachment!=='all'&&filters.attachment!=='with-photos'&&resolved.attachment!==filters.attachment)return false;
  }
  // Server completion metadata is not proof of a current readable PC file.
  if(filters.availability==='local'&&(released||row.local_file_available!==true))return false;
  return true;
 });
}

// Inventory photos are hidden under the default Attachment filter. This counts the ones hidden right now.
export function countHiddenInventoryPhotos(rows:Resource[],notes:Array<{id:string;project_id?:string|null}>,filters:ResourceFilters,onlineOnly={reachable:true,hidden:false}):number{
 if(filters.attachment!=='all')return 0;
 return filterResources(rows,notes,{...filters,attachment:'item'},onlineOnly).filter(row=>row.file_type==='image'||row.mime_type?.startsWith('image/')).length;
}
