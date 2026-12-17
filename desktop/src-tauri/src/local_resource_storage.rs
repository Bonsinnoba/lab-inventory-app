//! Device-only quota and conservative reclamation of proven derived copies.
//! Authored uploads, edits, recovery packages and unknown files are never swept.
use crate::{local_db,local_resource_replication as copies,local_resource_authority};
use rusqlite::{Connection,params,OptionalExtension,TransactionBehavior};
use serde_json::{Value,json};
use tauri::AppHandle;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
pub(crate) fn schema(c:&Connection)->Result<(),String>{
 copies::schema(c)?;
 crate::local_copy_retention::schema(c)?;
 c.execute_batch("CREATE TABLE IF NOT EXISTS local_resource_copy_retirement(account_id TEXT NOT NULL,resource_id TEXT NOT NULL,sha256 TEXT NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(account_id,resource_id,sha256));CREATE TABLE IF NOT EXISTS local_resource_copy_quota(account_id TEXT PRIMARY KEY,bytes INTEGER NOT NULL CHECK(bytes>=0));").map_err(err)
}
pub(crate) fn observe_visibility(c:&Connection,account:&str,visible:&std::collections::HashSet<String>,deleted:&std::collections::HashSet<String>)->Result<(),String>{
 schema(c)?;crate::local_resource_posters::schema(c)?;
 let ids={let mut stmt=c.prepare("SELECT resource_id FROM local_resource_copies WHERE account_id=?1").map_err(err)?;let rows=stmt.query_map([account],|r|r.get::<_,String>(0)).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;rows};
 for id in ids{let canonical=id.replace('-',"").to_ascii_lowercase();if !visible.contains(&canonical)||deleted.iter().any(|d|d.replace('-',"").to_ascii_lowercase()==canonical){c.execute("INSERT OR IGNORE INTO local_resource_poster_denials(account_id,resource_id) VALUES(?1,?2)",params![account,id]).map_err(err)?;}}
 Ok(())
}
pub(crate) fn reserve(c:&Connection,account:&str,id:&str,origin:&str,hash:&str,size:u64)->Result<(),String>{
 schema(c)?;let quota:i64=c.query_row("SELECT bytes FROM local_resource_copy_quota WHERE account_id=?1",[account],|r|r.get(0)).optional().map_err(err)?.unwrap_or(0);
 let allocated:i64=c.query_row("SELECT COALESCE(SUM(size_bytes),0) FROM local_resource_copies WHERE account_id=?1 AND resource_id<>?2",params![account,id],|r|r.get(0)).map_err(err)?;
 if size>i64::MAX as u64||quota>0&&(allocated as u64).checked_add(size).is_none_or(|n|n>quota as u64){return Err("Device copy quota reached; existing files and pending work are preserved. Increase the quota or review device storage.".into())}
 c.execute("INSERT OR IGNORE INTO local_resource_copy_retirement(account_id,resource_id,sha256,origin) SELECT account_id,resource_id,sha256,origin FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2 AND (sha256<>?3 OR origin<>?4)",params![account,id,hash,origin]).map_err(err)?;Ok(())
}
fn authored(c:&Connection,account:&str,id:&str)->Result<bool,String>{
 crate::local_resource_edits::schema(c)?;
 c.query_row("SELECT EXISTS(SELECT 1 FROM local_resource_uploads WHERE account_id=?1 AND resource_id=?2) OR EXISTS(SELECT 1 FROM local_resource_edits WHERE account_id=?1 AND resource_id=?2) OR EXISTS(SELECT 1 FROM sync_outbox WHERE account_id=?1 AND entity_type='resource' AND entity_id=?2 AND operation IN ('create','create_copy','edit_content')) OR EXISTS(SELECT 1 FROM sync_outbox WHERE account_id=?1 AND entity_type='resource' AND json_extract(payload_json,'$.copy.source_id')=?2)",params![account,id],|r|r.get(0)).map_err(err)
}
fn safe_file(path:&std::path::Path,root:&std::path::Path)->Result<(),String>{
 let mut node=Some(path);while let Some(p)=node{
  let meta=std::fs::symlink_metadata(p).map_err(err)?;
  #[cfg(windows)]{use std::os::windows::fs::MetadataExt;if meta.file_attributes()&0x400!=0{return Err("Reparse point is not reclaimable".into())}}
  if meta.file_type().is_symlink(){return Err("Linked storage is not reclaimable".into())}
  if p==root{return Ok(())}node=p.parent();
 }Err("Storage path escaped managed root".into())
}
fn reclaim_file(path:&std::path::Path,root:&std::path::Path,hash:&str)->Result<Option<u64>,String>{
 if !path.exists(){return Ok(Some(0))}
 if safe_file(path,root).is_err()||copies::hash_file(path).ok().as_deref()!=Some(hash){return Ok(None)}
 let bytes=std::fs::metadata(path).map_err(err)?.len();if std::fs::remove_file(path).is_err(){return Ok(None)}Ok(Some(bytes))
}
fn has_pending_work(c: &Connection, account: &str) -> Result<bool, String> {
    c.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_outbox WHERE account_id=?1 AND entity_type='resource' AND synced_at IS NULL)",
        [account], |row| row.get(0),
    ).map_err(err)
}

fn storage_summary(c: &Connection, account: &str, reclaimed: u64, preserved: u64) -> Result<Value, String> {
    let quota: i64 = c.query_row("SELECT bytes FROM local_resource_copy_quota WHERE account_id=?1",
        [account], |row| row.get(0)).optional().map_err(err)?.unwrap_or(0);
    let (allocated, current_copies, partial_bytes): (i64, i64, i64) = c.query_row(
        "SELECT COALESCE(SUM(size_bytes),0), COUNT(*),
         COALESCE(SUM(CASE WHEN state <> 'ready' THEN size_bytes ELSE 0 END),0)
         FROM local_resource_copies WHERE account_id=?1",
        [account], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    ).map_err(err)?;
    let retirement_candidates: i64 = c.query_row(
        "SELECT COUNT(*) FROM local_resource_copy_retirement WHERE account_id=?1",
        [account], |row| row.get(0),
    ).map_err(err)?;
    Ok(json!({
        "quota_bytes": quota,
        "allocated_bytes": allocated,
        "current_copies": current_copies,
        "incomplete_copy_reserved_bytes": partial_bytes,
        "retirement_candidates": retirement_candidates,
        "reclaimed_bytes": reclaimed,
        "preserved": preserved,
        "pending_protected": has_pending_work(c, account)?,
        "scope": "Derived PC copies only. Authored work, recovery data, unknown files and partial files are retained."
    }))
}

enum Cleanup<'a> {
    Automatic,
    Preview,
    Reviewed(&'a str),
}

pub(crate) fn reconcile(app:&AppHandle,c:&mut Connection,account:&str,session:&str)->Result<Value,String>{
    reconcile_with_review(app,c,account,session,Cleanup::Automatic)
}

fn reconcile_with_review(app:&AppHandle,c:&mut Connection,account:&str,session:&str,mode:Cleanup<'_>)->Result<Value,String>{
 schema(c)?;crate::local_resource_posters::schema(c)?;let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;local_resource_authority::guard(&tx,account,session)?;crate::local_auth::require_local_permission(&tx,"resources.view")?;
 let pending=has_pending_work(&tx,account)?;
 // A pending move/copy may refer to a different resource's bytes. Preserve the
 // entire account's derived history until its connected intentions are settled.
 let mut reclaimed=0u64;let mut preserved=0;
 let mut planned=Vec::new();
 let directory=tauri::api::path::app_data_dir(&app.config()).ok_or("Missing managed root")?;
 let root=crate::working_store::canonical_key_root(&directory)?;
 if !pending{
  {
   let rows={let mut s=tx.prepare("SELECT p.resource_id FROM local_resource_copies p JOIN local_resource_poster_denials d ON d.account_id=p.account_id AND d.resource_id=p.resource_id WHERE p.account_id=?1").map_err(err)?;let x=s.query_map([account],|r|r.get::<_,String>(0)).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;x};
   for id in rows{if authored(&tx,account,&id)?{preserved+=1;continue}tx.execute("INSERT OR IGNORE INTO local_resource_copy_retirement SELECT account_id,resource_id,sha256,origin FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2",params![account,id]).map_err(err)?;tx.execute("DELETE FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2",params![account,id]).map_err(err)?;}
  }
  let rows={let mut s=tx.prepare("SELECT t.resource_id,t.sha256,t.origin FROM local_resource_copy_retirement t
      WHERE t.account_id=?1 AND NOT EXISTS (
        SELECT 1 FROM local_active_copy_retention h WHERE h.account_id=t.account_id
          AND h.resource_id=t.resource_id AND h.sha256=t.sha256 AND h.origin=t.origin
      ) ORDER BY t.resource_id,t.sha256 LIMIT 32").map_err(err)?;let x=s.query_map([account],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;x};
  let origin=crate::native_authorization::trusted_base().map_err(|e|e.message)?;
  let future=if rows.is_empty(){Default::default()}else{crate::local_copy_retention::future_protected_ids(&tx,account)?};
  for (id,hash,source) in rows{
   if future.contains(&id) {
       let denied: bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM local_resource_poster_denials WHERE account_id=?1 AND resource_id=?2)",params![account,id],|r|r.get(0)).map_err(err)?;
       if !denied { preserved+=1; continue; }
   }
   if source!=origin||authored(&tx,account,&id)?{preserved+=1;continue}
   let active:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2 AND (sha256=?3 OR state<>'ready'))",params![account,id,hash],|r|r.get(0)).map_err(err)?;if active{preserved+=1;continue}
   let (_,path)=copies::paths(app,account,&id,&hash)?;
   let bytes = match std::fs::symlink_metadata(&path) {
       Ok(metadata) if metadata.is_file() && safe_file(&path,&root).is_ok() => Some(metadata.len()),
       Err(error) if error.kind()==std::io::ErrorKind::NotFound => None,
       _ => { preserved+=1; continue; }
   };
   planned.push((id,hash,path,bytes));
  }
 }
 let reviewed = planned.iter().map(|(id,hash,_,bytes)| (id,hash,bytes)).collect::<Vec<_>>();
 let snapshot = local_resource_authority::confirmation_digest(&json!([account,session,reviewed]));
 match mode {
     Cleanup::Preview => {
         let estimated_bytes = planned.iter().filter_map(|(_,_,_,bytes)| *bytes).fold(0_u64,u64::saturating_add);
         let files = planned.iter().filter(|(_,_,_,bytes)| bytes.is_some()).count();
         tx.rollback().map_err(err)?;
         return Ok(json!({"snapshot":snapshot,"files":files,"estimated_bytes":estimated_bytes,"pending_protected":pending}));
     }
     Cleanup::Reviewed(expected) if pending || expected != snapshot => {
         return Err("Cleanup candidates changed. Review device copies again.".into());
     }
     _ => {}
 }
 for (id,hash,path,_) in planned {
     let Some(bytes)=reclaim_file(&path,&root,&hash)?else{preserved+=1;continue};
     reclaimed=reclaimed.saturating_add(bytes);
     tx.execute("DELETE FROM local_resource_copy_retirement WHERE account_id=?1 AND resource_id=?2 AND sha256=?3",params![account,id,hash]).map_err(err)?;
 }
 let summary=storage_summary(&tx,account,reclaimed,preserved)?;
 tx.commit().map_err(err)?;Ok(summary)
}

fn inspect_or_set_quota(c: &mut Connection, account: &str, session: &str, quota: Option<u64>) -> Result<Value, String> {
    let behavior = if quota.is_some() { TransactionBehavior::Immediate } else { TransactionBehavior::Deferred };
    let tx = c.transaction_with_behavior(behavior).map_err(err)?;
    local_resource_authority::guard(&tx, account, session)?;
    crate::local_auth::require_local_permission(&tx, "resources.view")?;
    if let Some(bytes) = quota {
        if bytes > 1024u64.pow(4) {
            return Err("Device quota must be at most 1 TiB. Zero means unlimited.".into());
        }
        tx.execute(
            "INSERT INTO local_resource_copy_quota VALUES(?1,?2)
             ON CONFLICT(account_id) DO UPDATE SET bytes=excluded.bytes",
            params![account, bytes as i64],
        ).map_err(err)?;
    }
    let summary = storage_summary(&tx, account, 0, 0)?;
    tx.commit().map_err(err)?;
    Ok(summary)
}

type CurrentCopy = (String, String, String, u64);

fn current_copy_batch(app: &AppHandle, c: &Connection, account: &str, session: &str) -> Result<Vec<CurrentCopy>, String> {
    local_resource_authority::guard(c,account,session)?;
    crate::local_auth::require_local_permission(c,"resources.view")?;
    if has_pending_work(c,account)? { return Ok(Vec::new()); }
    let origin = crate::native_authorization::trusted_base().map_err(|e|e.message)?;
    let pinned = crate::local_copy_retention::future_protected_ids(c,account)?;
    let records = crate::local_resources::read_resources(c)?;
    let by_id: std::collections::HashMap<_,_> = records.iter().map(|r|(r.id.as_str(),r)).collect();
    let mut query = c.prepare(
        "SELECT p.resource_id,p.sha256,p.revision,p.size_bytes FROM local_resource_copies p
         WHERE p.account_id=?1 AND p.origin=?2 AND p.state='ready'
         AND NOT EXISTS (SELECT 1 FROM local_active_copy_retention h WHERE h.account_id=p.account_id
           AND h.resource_id=p.resource_id AND h.sha256=p.sha256 AND h.origin=p.origin)
         ORDER BY p.resource_id LIMIT 128"
    ).map_err(err)?;
    let rows = query.query_map(params![account,origin], |r| Ok((
        r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,u64>(3)?
    ))).map_err(err)?;
    let mut selected = Vec::new();
    for row in rows {
        let row = row.map_err(err)?;
        if pinned.contains(&row.0) || authored(c,account,&row.0)? { continue; }
        if let Some(record) = by_id.get(row.0.as_str()) {
            if copies::readable_record(app,c,account,record).is_ok() {
                selected.push(row);
                if selected.len() == 8 { break; }
            }
        }
    }
    Ok(selected)
}

#[tauri::command]
pub async fn release_local_resource(
    app: AppHandle, expected_account_id: String, expected_session_token: String,
    resource_id: String, server_token: String,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || tauri::async_runtime::block_on(async move {
        let _worker = copies::claim_copy_worker()?;
        let (account, session, id) = (&expected_account_id, &expected_session_token, &resource_id);
        uuid::Uuid::parse_str(id).map_err(err)?;
        let mut c = local_db::open_local_connection(&app)?;
        schema(&c)?;
        crate::local_resource_edits::schema(&c)?;
        crate::local_resource_posters::schema(&c)?;
        let origin = crate::native_authorization::trusted_base().map_err(|e| e.message)?;
        let folder = tauri::api::path::app_data_dir(&app.config()).ok_or("Missing managed root")?;
        let root = crate::working_store::canonical_key_root(&folder)?;
        let review = |c: &Connection| -> Result<_, String> {
            let revision = copies::authorize(c, account, id, Some(session))?;
            let protected: bool = c.query_row(
                "SELECT EXISTS(SELECT 1 FROM local_active_copy_retention WHERE account_id=?1 AND resource_id=?2)
                 OR EXISTS(SELECT 1 FROM local_resource_uploads WHERE account_id=?1 AND resource_id=?2 AND state='staging')
                 OR EXISTS(SELECT 1 FROM local_resource_edit_staging WHERE account_id=?1 AND resource_id=?2 AND published=0)
                 OR EXISTS(SELECT 1 FROM sync_outbox WHERE account_id=?1 AND entity_type='resource'
                    AND synced_at IS NULL AND json_extract(payload_json,'$.copy.source_id')=?2)",
                params![account,id], |row| row.get(0),
            ).map_err(err)?;
            if protected || crate::local_copy_retention::future_protected_ids(c, account)?.contains(id) {
                return Err("This file is protected by a storage rule or pending work.".into());
            }
            let (path, _, size) = crate::local_resource_uploads::resolved_file(&app,c,id)
                .map_err(|_| "A verified copy must be available on this PC before removing it.")?;
            if path.starts_with(&folder) { safe_file(&path,&folder)?; }
            else { safe_file(&path,&root)?; }
            let path = path.canonicalize().map_err(err)?;
            safe_file(&path,&root)?;
            Ok((revision,path,size))
        };
        let reviewed = review(&c)?;
        let digest = copies::hash_file(&reviewed.1)?;
        let permissions = crate::native_authorization::permissions(&server_token,account)
            .await.map_err(|e| format!("{}: {}",e.code,e.message))?;
        let client = crate::native_authorization::client().map_err(|e| e.message)?;
        if !permissions.permissions.iter().any(|p| p=="resources.view") ||
            !copies::verify_server_copy(&client,&origin,&server_token,id,&digest,reviewed.2).await? {
            return Err("LabOS could not verify the same file on the server. The PC copy was kept.".into());
        }
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
        if review(&tx)? != reviewed {
            return Err("This file changed during verification. Review it again.".into());
        }
        let duplicate: Option<String> = tx.query_row(
            "SELECT sha256 FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2 AND origin=?3 AND sha256=?4 AND state='ready'",
            params![account,id,origin,digest], |row| row.get(0),
        ).optional().map_err(err)?;
        tx.execute("INSERT OR IGNORE INTO local_resource_copy_opt_out VALUES(?1,?2)",params![account,id]).map_err(err)?;
        tx.execute("DELETE FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2 AND origin=?3 AND sha256=?4",
            params![account,id,origin,digest]).map_err(err)?;
        let mut reclaimed = 0;
        if let Some(hash) = duplicate {
            let (_,path) = copies::paths(&app,account,id,&hash)?;
            if path != reviewed.1 {
                reclaimed = reclaim_file(&path,&root,&digest)?.ok_or("Close any open copies of this file and try again.")?;
            }
        }
        reclaimed += reclaim_file(&reviewed.1,&root,&digest)?.ok_or("Close any open copies of this file and try again.")?;
        tx.commit().map_err(err)?;
        Ok(reclaimed)
    })).await.map_err(err)?
}

#[tauri::command]
pub async fn manage_current_resource_copies(
    app:AppHandle, expected_account_id:String, expected_session_token:String, action:String,
    reviewed_snapshot:Option<String>, server_token:Option<String>,
) -> Result<Value,String> {
    tauri::async_runtime::spawn_blocking(move || tauri::async_runtime::block_on(async move {
        let account = &expected_account_id;
        let session = &expected_session_token;
        let _copy_worker = copies::claim_copy_worker()?;
        let mut c = local_db::open_local_connection(&app)?;
        schema(&c)?;
        crate::local_resource_posters::schema(&c)?;
        local_resource_authority::guard(&c,account,session)?;
        crate::local_auth::require_local_permission(&c,"resources.view")?;
        if action == "resume" {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
            local_resource_authority::guard(&tx,account,session)?;
            tx.execute("DELETE FROM local_resource_copy_opt_out WHERE account_id=?1",[account]).map_err(err)?;
            tx.commit().map_err(err)?;
            return Ok(json!({"resumed":true}));
        }
        let batch = current_copy_batch(&app,&c,account,session)?;
        let snapshot = local_resource_authority::confirmation_digest(&json!([account,session,batch]));
        if action == "preview" {
            return Ok(json!({"snapshot":snapshot,"files":batch.len(),
                "estimated_bytes":batch.iter().map(|row|row.3).fold(0_u64,u64::saturating_add)}));
        }
        if action != "remove" || reviewed_snapshot.as_deref() != Some(snapshot.as_str()) || batch.is_empty() {
            return Err("Review the current PC copies before removal.".into());
        }
        let token = server_token.as_deref().filter(|t| !t.is_empty() && !t.starts_with("local:"))
            .ok_or("Connect and sign in online to verify server copies.")?;
        let permissions = crate::native_authorization::permissions(token,account).await.map_err(|e|e.message)?;
        if !permissions.permissions.iter().any(|p|p=="resources.view") {
            return Err("Current server permission is required.".into());
        }
        let origin = crate::native_authorization::trusted_base().map_err(|e|e.message)?;
        let client = crate::native_authorization::client().map_err(|e|e.message)?;
        let mut verified = Vec::new();
        for (id,hash,revision,size) in &batch {
            if copies::verify_server_copy(&client,&origin,token,id,hash,*size).await? {
                verified.push((id,hash,revision,size));
            }
        }
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
        if current_copy_batch(&app,&tx,account,session)? != batch {
            return Err("PC copies or retention changed. Review the current copies again.".into());
        }
        let directory = tauri::api::path::app_data_dir(&app.config()).ok_or("Missing managed root")?;
        let root = crate::working_store::canonical_key_root(&directory)?;
        let mut removed = 0_u64;
        let mut reclaimed = 0_u64;
        for (id,hash,_,_) in verified {
            let (_,path) = copies::paths(&app,account,id,hash)?;
            let Some(bytes) = reclaim_file(&path,&root,hash)? else { continue; };
            tx.execute("INSERT OR IGNORE INTO local_resource_copy_opt_out VALUES(?1,?2)",params![account,id]).map_err(err)?;
            tx.execute("DELETE FROM local_resource_copies WHERE account_id=?1 AND resource_id=?2",params![account,id]).map_err(err)?;
            removed += 1;
            reclaimed = reclaimed.saturating_add(bytes);
        }
        tx.commit().map_err(err)?;
        Ok(json!({"removed":removed,"reclaimed_bytes":reclaimed,"skipped":batch.len() as u64-removed}))
    })).await.map_err(err)?
}

#[tauri::command]
pub async fn manage_local_resource_storage(app:AppHandle,expected_account_id:String,expected_session_token:String,quota_bytes:Option<u64>,reclaim:bool,reclaim_preview:Option<bool>,reviewed_cleanup:Option<String>)->Result<Value,String>{
 if reclaim || reclaim_preview == Some(true) {
     if quota_bytes.is_some() || (reclaim && reclaim_preview == Some(true)) {
         return Err("Save the quota and reclaim copies as separate actions.".into());
     }
     return tauri::async_runtime::spawn_blocking(move || {
         let mut c = local_db::open_local_connection(&app)?;
         let mode = if reclaim {
             Cleanup::Reviewed(reviewed_cleanup.as_deref().ok_or("Review cleanup candidates first.")?)
         } else { Cleanup::Preview };
         reconcile_with_review(&app, &mut c, &expected_account_id, &expected_session_token, mode)
     }).await.map_err(err)?;
 }
 crate::responsive_reads::run("manage_local_resource_storage", move || {
     let mut c = local_db::open_local_connection(&app)?;
     schema(&c)?;
     inspect_or_set_quota(&mut c, &expected_account_id, &expected_session_token, quota_bytes)
 }).await
}
#[cfg(test)]mod tests{
 use super::*;use crate::local_resource_recovery::tests::{fixture,ACCOUNT};
 #[test]
 fn inspect_and_quota_save_leave_retirement_and_copy_records_untouched() {
    let (mut c, path) = fixture();
    schema(&c).unwrap();
    let id = uuid::Uuid::new_v4().to_string();
    let hash = "a".repeat(64);
    c.execute("INSERT INTO local_resource_copies(account_id,resource_id,origin,revision,sha256,size_bytes,mime_type,state)
               VALUES(?1,?2,'origin','rev',?3,128,'text/plain','ready')",
              params![ACCOUNT,id,hash]).unwrap();
    c.execute("INSERT INTO local_resource_copy_retirement VALUES(?1,?2,?3,'origin')",
              params![ACCOUNT,id,"b".repeat(64)]).unwrap();
    c.execute("INSERT INTO local_resource_copy_retirement VALUES('another-account',?1,?2,'origin')",
              params![id,hash]).unwrap();
    let inspected = inspect_or_set_quota(&mut c, ACCOUNT, "session", None).unwrap();
    assert_eq!(inspected["retirement_candidates"], 1);
    assert_eq!(inspected["allocated_bytes"], 128);
    assert!(inspect_or_set_quota(&mut c, ACCOUNT, "stale-session", Some(50)).is_err());
    let saved = inspect_or_set_quota(&mut c, ACCOUNT, "session", Some(50)).unwrap();
    assert_eq!(saved["quota_bytes"], 50);
    assert_eq!(saved["allocated_bytes"], 128);
    assert_eq!(saved["reclaimed_bytes"], 0);
    assert_eq!(c.query_row("SELECT COUNT(*) FROM local_resource_copy_retirement", [], |row| row.get::<_, i64>(0)).unwrap(), 2);
    assert_eq!(c.query_row("SELECT COUNT(*) FROM local_resource_copies", [], |row| row.get::<_, i64>(0)).unwrap(), 1);
    drop(c);
    std::fs::remove_file(path).unwrap();
 }
 #[test]fn quota_reservation_is_account_scoped_preserves_old_manifests_and_does_not_evict_work(){
  let(c,path)=fixture();schema(&c).unwrap();let id=uuid::Uuid::new_v4().to_string();let other=uuid::Uuid::new_v4().to_string();
  c.execute("INSERT INTO local_resource_copy_quota VALUES(?1,10)",[ACCOUNT]).unwrap();
  c.execute("INSERT INTO local_resource_copies(account_id,resource_id,origin,revision,sha256,size_bytes,mime_type,state) VALUES(?1,?2,'origin','rev',?3,6,'text/plain','ready')",params![ACCOUNT,id,"a".repeat(64)]).unwrap();
  assert!(reserve(&c,ACCOUNT,&other,"origin",&"b".repeat(64),5).is_err());assert!(reserve(&c,ACCOUNT,&id,"origin",&"b".repeat(64),10).is_ok());
  assert_eq!(c.query_row("SELECT sha256 FROM local_resource_copies",[],|r|r.get::<_,String>(0)).unwrap(),"a".repeat(64));assert_eq!(c.query_row("SELECT count(*) FROM local_resource_copy_retirement",[],|r|r.get::<_,i64>(0)).unwrap(),1);
  assert!(!authored(&c,ACCOUNT,&id).unwrap());let device:String=c.query_row("SELECT device_id FROM device_identity WHERE id=1",[],|r|r.get(0)).unwrap();c.execute("INSERT INTO sync_outbox(change_id,device_id,entity_type,entity_id,operation,payload_json) VALUES('copy-proof',?1,'resource',?2,'create_copy',?3)",params![device,other,json!({"copy":{"source_id":id}}).to_string()]).unwrap();assert!(authored(&c,ACCOUNT,&id).unwrap());
  drop(c);std::fs::remove_file(path).unwrap();
 }
 #[test]fn derived_file_reclamation_verifies_bytes_and_never_removes_unknown_or_escaped_files(){
  use sha2::{Digest,Sha256};let root=std::env::temp_dir().join(format!("labos-derived-retention-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&root).unwrap();let child=root.join("copy");std::fs::write(&child,b"verified derived bytes").unwrap();let hash=format!("{:x}",Sha256::digest(b"verified derived bytes"));
  assert_eq!(reclaim_file(&child,&root,&"0".repeat(64)).unwrap(),None);assert!(child.exists());assert_eq!(reclaim_file(&child,&root,&hash).unwrap(),Some(22));assert!(!child.exists());assert_eq!(reclaim_file(&child,&root,&hash).unwrap(),Some(0));
  let outside=root.with_extension("outside");std::fs::write(&outside,b"verified derived bytes").unwrap();assert_eq!(reclaim_file(&outside,&root,&hash).unwrap(),None);assert!(outside.exists());std::fs::remove_file(outside).unwrap();std::fs::remove_dir(root).unwrap();
 }

 #[test]fn complete_visibility_removal_marks_copies_even_after_the_resource_row_was_removed_locally(){
  let(c,path)=fixture();schema(&c).unwrap();let id=uuid::Uuid::new_v4().to_string();let foreign=uuid::Uuid::new_v4().to_string();
  for(account,resource)in [(ACCOUNT,id.as_str()),("foreign-account",foreign.as_str())]{c.execute("INSERT INTO local_resource_copies(account_id,resource_id,origin,revision,sha256,size_bytes,mime_type,state) VALUES(?1,?2,'origin','rev',?3,3,'text/plain','ready')",params![account,resource,"a".repeat(64)]).unwrap();}
  observe_visibility(&c,ACCOUNT,&std::collections::HashSet::new(),&std::collections::HashSet::new()).unwrap();assert_eq!(c.query_row("SELECT resource_id FROM local_resource_poster_denials",[],|r|r.get::<_,String>(0)).unwrap(),id);assert_eq!(c.query_row("SELECT count(*) FROM local_resource_copies",[],|r|r.get::<_,i64>(0)).unwrap(),2);assert_eq!(c.query_row("SELECT count(*) FROM sync_outbox",[],|r|r.get::<_,i64>(0)).unwrap(),0);drop(c);std::fs::remove_file(path).unwrap();
 }

}
