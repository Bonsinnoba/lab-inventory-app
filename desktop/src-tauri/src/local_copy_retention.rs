//! Explicit snapshots of ready project copies. A hold never grants file access.
use crate::{local_auth, local_db, local_projects, local_resource_authority, local_resource_posters, local_resources};
use rusqlite::{params, Connection, TransactionBehavior};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use tauri::AppHandle;

fn err(error: impl std::fmt::Display) -> String { error.to_string() }

pub(crate) fn schema(c: &Connection) -> Result<(), String> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_copy_retention_rules (
            account_id TEXT NOT NULL, project_id TEXT NOT NULL, file_group TEXT NOT NULL, expires_at INTEGER,
            scope_kind TEXT NOT NULL DEFAULT 'project', include_future INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(account_id, project_id, file_group)
        );
        CREATE TABLE IF NOT EXISTS local_copy_retention_members (
            account_id TEXT NOT NULL, project_id TEXT NOT NULL, file_group TEXT NOT NULL,
            resource_id TEXT NOT NULL, sha256 TEXT NOT NULL, origin TEXT NOT NULL, size_bytes INTEGER NOT NULL,
            PRIMARY KEY(account_id, project_id, file_group, resource_id)
        );
        CREATE INDEX IF NOT EXISTS local_copy_retention_lookup
            ON local_copy_retention_members(account_id, resource_id, sha256, origin);
        CREATE VIEW IF NOT EXISTS local_active_copy_retention AS
            SELECT m.account_id,m.resource_id,m.sha256,m.origin
            FROM local_copy_retention_members m JOIN local_copy_retention_rules r
              USING(account_id, project_id, file_group)
            WHERE (r.expires_at IS NULL OR r.expires_at > unixepoch('now'))
              AND NOT EXISTS (SELECT 1 FROM local_resource_poster_denials d
                WHERE d.account_id=m.account_id AND d.resource_id=m.resource_id);"
    ).map_err(err)?;
    for (column, definition) in [
        ("scope_kind", "TEXT NOT NULL DEFAULT 'project'"),
        ("include_future", "INTEGER NOT NULL DEFAULT 0"),
    ] {
        let exists: bool = c.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('local_copy_retention_rules') WHERE name=?1)",
            [column], |row| row.get(0),
        ).map_err(err)?;
        if !exists {
            c.execute_batch(&format!("ALTER TABLE local_copy_retention_rules ADD COLUMN {column} {definition}"))
                .map_err(err)?;
        }
    }
    Ok(())
}

fn belongs_to_project<'a>(
    mut resource: &'a local_resources::LocalResource,
    records: &HashMap<&str, &'a local_resources::LocalResource>,
    project: &str,
    note_projects: &HashMap<String,String>,
) -> bool {
    for _ in 0..32 {
        if let Some(owner) = resource.project_id.as_deref().or_else(||
            resource.note_id.as_ref().and_then(|id| note_projects.get(id)).map(String::as_str)) { return owner == project; }
        let Some(parent) = resource.parent_resource_id.as_deref().and_then(|id| records.get(id)) else {
            return false;
        };
        resource = parent;
    }
    false
}

fn project_notes(c:&Connection, resources:&[local_resources::LocalResource]) -> Result<HashMap<String,String>,String> {
    if !resources.iter().any(|resource| resource.note_id.is_some()) { return Ok(HashMap::new()); }
    Ok(crate::local_notes::load(c)?.into_iter().filter_map(|note| Some((
        note["id"].as_str()?.to_owned(), note["project_id"].as_str()?.to_owned()
    ))).collect())
}

fn in_folder<'a>(
    mut resource: &'a local_resources::LocalResource,
    records: &HashMap<&str, &'a local_resources::LocalResource>,
    folder: &str,
) -> bool {
    for _ in 0..32 {
        if resource.id == folder { return true; }
        let Some(parent) = resource.parent_resource_id.as_deref().and_then(|id| records.get(id)) else {
            return false;
        };
        resource = parent;
    }
    false
}

fn file_type(resource: &local_resources::LocalResource) -> &str {
    if resource.kind == "link" && resource.local_media_filename.is_some() { "video" }
    else { &resource.file_type }
}

pub(crate) fn future_protected_ids(c: &Connection, account: &str) -> Result<HashSet<String>, String> {
    let mut statement = c.prepare(
        "SELECT project_id,file_group,scope_kind FROM local_copy_retention_rules
         WHERE account_id=?1 AND include_future=1 AND (expires_at IS NULL OR expires_at>unixepoch('now'))"
    ).map_err(err)?;
    let rules = statement.query_map([account], |row| Ok((
        row.get::<_,String>(0)?, row.get::<_,String>(1)?, row.get::<_,String>(2)?
    ))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
    if rules.is_empty() { return Ok(HashSet::new()); }
    let lookup: HashSet<_> = rules.iter().map(|(id,group,scope)| (id.as_str(),group.as_str(),scope.as_str())).collect();
    let resources = local_resources::read_resources(c)?;
    let by_id: HashMap<_, _> = resources.iter().map(|r| (r.id.as_str(),r)).collect();
    let notes = project_notes(c,&resources)?;
    let mut protected = HashSet::new();
    for resource in &resources {
        let group = file_type(resource);
        let mut current = resource;
        for _ in 0..32 {
            let found_folder = ["all",group].iter().any(|g| lookup.contains(&(current.id.as_str(),*g,"folder")));
            let owner = current.project_id.as_deref().or_else(||
                current.note_id.as_ref().and_then(|id|notes.get(id)).map(String::as_str));
            let found_project = owner.is_some_and(|id| {
                ["all",group].iter().any(|g| lookup.contains(&(id,*g,"project")))
            });
            if found_folder || found_project {
                protected.insert(resource.id.clone());
                break;
            }
            if owner.is_some() { break; }
            let Some(parent) = current.parent_resource_id.as_deref().and_then(|id| by_id.get(id)) else { break; };
            current = parent;
        }
    }
    Ok(protected)
}

type CopyRow = (String, String, String, i64);

fn project_copies(c: &Connection, account: &str, project: &str, group: &str, scope: &str) -> Result<Vec<CopyRow>, String> {
    if scope == "project" { local_projects::require_cached_project_access(c, project, false)?; }
    let origin = crate::native_authorization::trusted_base().map_err(|error| error.message)?;
    let resources = local_resources::read_resources(c)?;
    let by_id: HashMap<_, _> = resources.iter().map(|resource| (resource.id.as_str(), resource)).collect();
    let notes = if scope == "project" { project_notes(c,&resources)? } else { HashMap::new() };
    if scope != "project" && !by_id.get(project).is_some_and(|r| (r.kind == "folder") == (scope == "folder")) {
        return Err("This file or folder is unavailable.".into());
    }
    let mut statement = c.prepare(
        "SELECT p.resource_id,p.sha256,p.origin,p.size_bytes
         FROM local_resource_copies p WHERE p.account_id=?1 AND p.origin=?2 AND p.state='ready'
           AND NOT EXISTS(SELECT 1 FROM local_resource_poster_denials d
             WHERE d.account_id=p.account_id AND d.resource_id=p.resource_id)
         ORDER BY p.resource_id"
    ).map_err(err)?;
    let rows = statement.query_map(params![account,origin], |row| {
        Ok((row.get::<_,String>(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
    }).map_err(err)?;
    let mut selected = Vec::new();
    for row in rows {
        let row = row.map_err(err)?;
        if let Some(resource) = by_id.get(row.0.as_str()) {
            let matches_scope = match scope {
                "file" => resource.id == project,
                "folder" => in_folder(resource, &by_id, project),
                _ => belongs_to_project(resource, &by_id, project, &notes),
            };
            if (group == "all" || group == file_type(resource)) && matches_scope {
                selected.push(row);
            }
        }
    }
    Ok(selected)
}

fn rules(c: &Connection, account: &str) -> Result<Value, String> {
    let mut statement = c.prepare(
        "SELECT r.project_id,r.file_group,r.expires_at,COUNT(m.resource_id),r.scope_kind,r.include_future
         FROM local_copy_retention_rules r LEFT JOIN local_copy_retention_members m
           USING(account_id,project_id,file_group)
         WHERE r.account_id=?1 GROUP BY r.project_id,r.file_group,r.scope_kind,r.include_future ORDER BY r.project_id,r.file_group"
    ).map_err(err)?;
    let rows = statement.query_map([account], |row| Ok(json!({
        "project_id": row.get::<_,String>(0)?,
        "file_group": row.get::<_,String>(1)?,
        "expires_at": row.get::<_,Option<i64>>(2)?,
        "copies": row.get::<_,i64>(3)?,
        "scope_kind": row.get::<_,String>(4)?,
        "include_future": row.get::<_,bool>(5)?,
    }))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
    Ok(json!(rows))
}

#[tauri::command]
pub async fn manage_local_copy_retention(
    app: AppHandle, expected_account_id: String, expected_session_token: String, action: String,
    project_id: Option<String>, file_group: Option<String>, expires_at: Option<i64>, reviewed_snapshot: Option<String>,
    scope_kind: Option<String>, include_future: Option<bool>,
) -> Result<Value, String> {
    crate::responsive_reads::run("manage_local_copy_retention", move || {
        let mut c = local_db::open_local_connection(&app)?;
        crate::local_resource_storage::schema(&c)?;
        local_resource_posters::schema(&c)?;
        let behavior = if ["save","release"].contains(&action.as_str()) {
            TransactionBehavior::Immediate
        } else { TransactionBehavior::Deferred };
        let tx = c.transaction_with_behavior(behavior).map_err(err)?;
        let account = &expected_account_id;
        local_resource_authority::guard(&tx, account, &expected_session_token)?;
        local_auth::require_local_permission(&tx, "resources.view")?;
        if action == "list" { return rules(&tx, account); }
        let project = uuid::Uuid::parse_str(project_id.as_deref().unwrap_or_default()).map_err(err)?.to_string();
        let group = file_group.as_deref().filter(|group| ["all","pdf","image","video"].contains(group)).ok_or("Invalid file group")?;
        let scope = scope_kind.as_deref().unwrap_or("project");
        let future = include_future.unwrap_or(false);
        if !["project","folder","file"].contains(&scope) || (scope == "file" && (future || group != "all")) {
            return Err("Invalid retention scope.".into());
        }
        match action.as_str() {
            "release" => {
                tx.execute("DELETE FROM local_copy_retention_members WHERE account_id=?1 AND project_id=?2 AND file_group=?3", params![account,project,group]).map_err(err)?;
                tx.execute("DELETE FROM local_copy_retention_rules WHERE account_id=?1 AND project_id=?2 AND file_group=?3", params![account,project,group]).map_err(err)?;
            }
            "preview" | "save" => {
                let selected = project_copies(&tx, account, &project, group, scope)?;
                let snapshot = local_resource_authority::confirmation_digest(&json!([account,project,group,scope,future,selected]));
                if action == "preview" {
                    let bytes = selected.iter().try_fold(0_i64, |total, entry| total.checked_add(entry.3)).ok_or("Copy size exceeds the supported limit")?;
                    return Ok(json!({"copies":selected.len(),"bytes":bytes,"snapshot":snapshot}));
                }
                let now: i64 = tx.query_row("SELECT unixepoch('now')", [], |row| row.get(0)).map_err(err)?;
                if expires_at.is_some_and(|expiry| expiry <= now || expiry > 253_402_300_799) {
                    return Err("Choose a future end date or keep indefinitely.".into());
                }
                if reviewed_snapshot.as_deref() != Some(snapshot.as_str()) || (selected.is_empty() && !future) {
                    return Err("Review the current project copies before saving.".into());
                }
                tx.execute("INSERT INTO local_copy_retention_rules(account_id,project_id,file_group,expires_at,scope_kind,include_future)
                    VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(account_id,project_id,file_group)
                    DO UPDATE SET expires_at=excluded.expires_at,scope_kind=excluded.scope_kind,include_future=excluded.include_future",
                    params![account,project,group,expires_at,scope,future]).map_err(err)?;
                tx.execute("DELETE FROM local_copy_retention_members WHERE account_id=?1 AND project_id=?2 AND file_group=?3",
                    params![account,project,group]).map_err(err)?;
                for (id,hash,origin,bytes) in selected {
                    tx.execute("INSERT INTO local_copy_retention_members VALUES(?1,?2,?3,?4,?5,?6,?7)",
                        params![account,project,group,id,hash,origin,bytes]).map_err(err)?;
                }
            }
            _ => return Err("Unknown retention action".into()),
        }
        let result = rules(&tx, account)?;
        tx.commit().map_err(err)?;
        Ok(result)
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_resource_recovery::tests::{fixture, ACCOUNT};

    #[test]
    fn ready_project_copies_follow_folder_scope_and_respect_group_and_account() {
        let (c, path) = fixture();
        crate::local_resource_storage::schema(&c).unwrap();
        local_resource_posters::schema(&c).unwrap();
        c.execute("UPDATE local_users SET permissions_json=?1",
            [json!(["projects.view","resources.view"]).to_string()]).unwrap();
        let project = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let project_key = local_db::scoped_state_key(&c, "projects_state").unwrap();
        c.execute("INSERT OR REPLACE INTO sync_state(key,value) VALUES(?1,?2)",
            params![project_key,json!([{"id":project,"visibility":"lab","owner_id":ACCOUNT}]).to_string()]).unwrap();
        let resource_key = local_db::scoped_state_key(&c, "resources_state").unwrap();
        let resource = |id: &str, kind: &str, file_type: &str, project: Option<&str>, parent: Option<&str>| json!({
            "id":id,"name":id,"kind":kind,"file_type":file_type,"project_id":project,"parent_resource_id":parent,
            "tags":[],"updated_at":"","created_at":""
        });
        let resource_json = json!([
            resource("folder","folder","other",Some(&project),None),
            resource("pdf","file","pdf",None,Some("folder")),
            resource("image","file","image",Some(&project),None),
            resource("copying","file","pdf",Some(&project),None),
            resource("unrelated","file","pdf",Some(&other),None)
        ]);
        c.execute("INSERT OR REPLACE INTO sync_state(key,value) VALUES(?1,?2)",
            params![resource_key,resource_json.to_string()]).unwrap();
        let origin = crate::native_authorization::trusted_base().unwrap();
        for (account,id,state) in [(ACCOUNT,"pdf","ready"),(ACCOUNT,"image","ready"),(ACCOUNT,"copying","copying"),(ACCOUNT,"unrelated","ready"),("foreign","pdf","ready")] {
            c.execute("INSERT INTO local_resource_copies(account_id,resource_id,origin,revision,sha256,size_bytes,mime_type,state)
                VALUES(?1,?2,?3,'rev',?4,5,'application/pdf',?5)",params![account,id,origin,"a".repeat(64),state]).unwrap();
        }
        let pdf = project_copies(&c, ACCOUNT, &project, "pdf", "project").unwrap();
        assert_eq!(pdf.iter().map(|row| row.0.as_str()).collect::<Vec<_>>(), vec!["pdf"]);
        assert_eq!(project_copies(&c, ACCOUNT, &project, "all", "project").unwrap().len(), 2);
        assert!(project_copies(&c, ACCOUNT, &other, "all", "project").is_err());
        assert_eq!(project_copies(&c, ACCOUNT, "folder", "all", "folder").unwrap()[0].0,"pdf");
        assert_eq!(project_copies(&c, ACCOUNT, "image", "all", "file").unwrap()[0].0,"image");
        c.execute("INSERT INTO local_copy_retention_rules(account_id,project_id,file_group,scope_kind,include_future)
            VALUES(?1,'folder','pdf','folder',1)",[ACCOUNT]).unwrap();
        let future = future_protected_ids(&c,ACCOUNT).unwrap();
        assert!(future.contains("pdf") && !future.contains("image"));
        assert!(!future_protected_ids(&c,"foreign").unwrap().contains("pdf"));
        drop(c);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn overlapping_holds_protect_only_the_reviewed_digest_and_yield_to_denial() {
        let (c, path) = fixture();
        schema(&c).unwrap();
        local_resource_posters::schema(&c).unwrap();
        for (project, group, expiry) in [("p1","pdf",Some(1_i64)),("p2","all",None)] {
            c.execute("INSERT INTO local_copy_retention_rules(account_id,project_id,file_group,expires_at) VALUES(?1,?2,?3,?4)",params![ACCOUNT,project,group,expiry]).unwrap();
            c.execute("INSERT INTO local_copy_retention_members VALUES(?1,?2,?3,'file','hash','origin',1)",params![ACCOUNT,project,group]).unwrap();
        }
        let active = |account: &str, hash: &str| c.query_row(
            "SELECT COUNT(*) FROM local_active_copy_retention WHERE account_id=?1 AND resource_id='file' AND sha256=?2 AND origin='origin'",
            params![account,hash], |row| row.get::<_,i64>(0)).unwrap();
        assert_eq!(active(ACCOUNT,"hash"), 1);
        assert_eq!(active(ACCOUNT,"other-digest"), 0);
        assert_eq!(active("foreign","hash"), 0);
        c.execute("INSERT INTO local_resource_poster_denials VALUES(?1,'file')", [ACCOUNT]).unwrap();
        assert_eq!(active(ACCOUNT,"hash"), 0);
        drop(c);
        std::fs::remove_file(path).unwrap();
    }
}
