use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use tauri::AppHandle;
use crate::local_db::open_local_connection;
use crate::local_db;
use crate::local_auth;

const KEY_TX:&str="finance_transactions_state";
const KEY_BP:&str="finance_budget_periods_state";
const KEY_FS:&str="finance_funding_sources_state";

fn id(_: &rusqlite::Connection)->Result<String,String>{Ok(local_db::new_uuid())}
pub(crate) fn pending_ids(c:&rusqlite::Connection,entity:&str)->Result<std::collections::HashSet<String>,String>{
    let mut pending=std::collections::HashSet::new();
    let mut statement=c.prepare("SELECT entity_id,operation,payload_json,entity_type FROM active_sync_outbox WHERE synced_at IS NULL AND (entity_type=?1 OR (?1='transaction' AND entity_type='item' AND operation='purchase_import'))").map_err(|e|e.to_string())?;
    let rows=statement.query_map([entity],|r|Ok((r.get::<_,Option<String>>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?))).map_err(|e|e.to_string())?;
    for row in rows{let (id,op,raw,kind)=row.map_err(|e|e.to_string())?;
        if kind=="item"&&op=="purchase_import"{let payload:Value=serde_json::from_str(&raw).map_err(|_|"Invalid queued purchase workbook")?;for batch in payload["batches"].as_array().ok_or("Queued purchase batches missing")?{pending.insert(crate::inventory_sync_state::canonical_id(batch["transaction_id"].as_str().ok_or("Queued purchase expense ID missing")?)?);}}
        else if op=="import"&&entity=="transaction"{let payload:Value=serde_json::from_str(&raw).map_err(|_|"Invalid queued finance workbook")?;for row in payload["rows"].as_array().ok_or("Queued finance workbook rows missing")?{pending.insert(crate::inventory_sync_state::canonical_id(row["record"]["id"].as_str().ok_or("Queued finance workbook target missing")?)?);}}else if let Some(id)=id{pending.insert(id);}}
    Ok(pending)
}
fn read(conn:&rusqlite::Connection,key:&str)->Result<Vec<Value>,String>{let raw:Option<String>=conn.query_row("SELECT value FROM sync_state WHERE key=?1",[local_db::scoped_state_key(conn,key)?],|r|r.get(0)).optional().map_err(|e|e.to_string())?;Ok(raw.and_then(|s|serde_json::from_str(&s).ok()).unwrap_or_default())}
fn write(conn:&rusqlite::Connection,key:&str,v:&Vec<Value>)->Result<(),String>{let raw=serde_json::to_string(v).map_err(|e|e.to_string())?;conn.execute("INSERT INTO sync_state(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![local_db::scoped_state_key(conn,key)?,raw]).map_err(|e|e.to_string())?;Ok(())}
fn queue(conn:&rusqlite::Connection,entity:&str,entity_id:&str,op:&str,payload:&Value)->Result<(),String>{let device:String=conn.query_row("SELECT device_id FROM device_identity WHERE id=1",[],|r|r.get(0)).map_err(|e|e.to_string())?;let cid=id(conn)?;conn.execute("INSERT INTO sync_outbox(change_id,device_id,entity_type,entity_id,operation,payload_json) VALUES(?1,?2,?3,?4,?5,?6)",params![cid,device,entity,entity_id,op,payload.to_string()]).map_err(|e|e.to_string())?;Ok(())}
fn mutate(app:&AppHandle,key:&str,entity:&str,op:&str,mut value:Value)->Result<Value,String>{let mut db=open_local_connection(app)?;let conn=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(|e|e.to_string())?;let permission=if op=="delete"{"finance.delete"}else if op=="create"&&entity=="transaction"&&value.get("direction").and_then(Value::as_str)==Some("income"){"finance.create_income"}else if op=="create"&&entity=="transaction"{"finance.create_expense"}else{"finance.edit"};
local_auth::require_local_permission(&conn,permission)?;
local_auth::require_local_permission(&conn,"finance.view")?;
if entity!="transaction" || value.get("direction").and_then(Value::as_str)==Some("income"){
    local_auth::require_local_permission(&conn,"finance.view_sensitive")?;
}let mut rows=read(&conn,key)?;
if entity=="transaction" {
    if op=="create"&&!value["supplier_id"].is_null(){
        let supplier=validated_purchase_supplier(&conn,&value,&value["supplier_id"])?;
        value["supplier_id"]=supplier["id"].clone();
        value["vendor"]=supplier["name"].clone();
    }
    let target=value.get("id").and_then(Value::as_str);
    let old_income=rows.iter().any(|row|row.get("id").and_then(Value::as_str)==target && row.get("direction").and_then(Value::as_str)==Some("income"));
    if old_income || value.get("direction").and_then(Value::as_str)==Some("income"){
        local_auth::require_local_permission(&conn,"finance.view_sensitive")?;
    }
}
if entity == "funding_source" && op == "update" {
    let id = value["id"].as_str().ok_or("Funding source ID required")?;
    let mut source = rows.iter().find(|row| row["id"] == id).cloned()
        .ok_or("Funding source was not found on this PC.")?;
    for field in ["name", "source_type", "contact_info", "notes"] {
        if let Some(field_value) = value.get(field) {
            source[field] = field_value.clone();
        }
    }
    let name = source["name"].as_str().map(str::trim).filter(|name| !name.is_empty())
        .ok_or("Funding source name is required.")?;
    source["name"] = json!(name);
    if !matches!(source["source_type"].as_str(), Some("donor" | "investor" | "grant_body" | "institutional" | "other")) {
        return Err("Invalid funding source type.".into());
    }
    value = source;
}
let entity_id=value.get("id").and_then(Value::as_str).ok_or("id is required")?.to_string();if op=="delete"{rows.retain(|v|v.get("id").and_then(Value::as_str)!=Some(&entity_id));}else if let Some(old)=rows.iter_mut().find(|v|v.get("id").and_then(Value::as_str)==Some(&entity_id)){*old=value.clone();}else{rows.push(value.clone());}write(&conn,key,&rows)?;queue(&conn,entity,&entity_id,op,&value)?;conn.commit().map_err(|e|e.to_string())?;Ok(value)}
fn all(app:&AppHandle,key:&str)->Result<Vec<Value>,String>{
    let c=open_local_connection(app)?;
    local_auth::require_local_permission(&c,"finance.view")?;
    if key==KEY_TX {
        if local_auth::require_local_permission(&c,"finance.view_sensitive").is_ok(){return read(&c,key)}
        return Ok(read(&c,key)?.into_iter().filter_map(|mut row|{
            if row.get("direction").and_then(Value::as_str)!=Some("expense"){return None}
            if let Some(obj)=row.as_object_mut(){
                for field in ["funding_source_id","funding_source_name","budget_period_id","budget_period_label"]{obj.remove(field);}
            }
            Some(row)
        }).collect());
    }
    local_auth::require_local_permission(&c,"finance.view_sensitive")?;
    read(&c,key)
}
fn merge(c:&rusqlite::Connection,key:&str,entity:&str,incoming:Vec<Value>,deleted:Vec<String>)->Result<Vec<Value>,String>{let mut rows=read(c,key)?;let pending=pending_ids(c,entity)?;local_db::retain_authorized_snapshot(&mut rows,&incoming,&pending);rows.retain(|v|!deleted.contains(&v.get("id").and_then(Value::as_str).unwrap_or("").to_string())||pending.contains(v.get("id").and_then(Value::as_str).unwrap_or("")));for x in incoming{let xid=x.get("id").and_then(Value::as_str).unwrap_or("");if pending.contains(xid){continue}if let Some(old)=rows.iter_mut().find(|v|v.get("id").and_then(Value::as_str)==Some(xid)){*old=x}else{rows.push(x)}}Ok(rows)}
#[tauri::command] pub fn get_local_transactions(app:AppHandle)->Result<Vec<Value>,String>{all(&app,KEY_TX)}
#[tauri::command] pub fn create_local_transaction(app:AppHandle,transaction:Value)->Result<Value,String>{mutate(&app,KEY_TX,"transaction","create",transaction)}
fn validated_purchase_supplier(c:&rusqlite::Connection, purchase:&Value, supplier_id:&Value)->Result<Value,String>{
    local_auth::require_local_permission(c,"inventory.view")?;
    if purchase["direction"]!="expense"||purchase["type"]!="purchase"{return Err("Suppliers can only be linked to purchase expenses.".into())}
    let id=supplier_id.as_str().ok_or("Select a supplier.")?;
    crate::local_catalog::read(c,"supplier")?.into_iter().find(|supplier|supplier["id"]==id)
        .ok_or_else(||"This supplier is unavailable on this PC.".into())
}
#[tauri::command]
pub fn link_local_transaction_supplier(app:AppHandle, expected_account_id:String, transaction_id:String, supplier_id:String, expected_supplier_id:Option<String>)->Result<Value,String>{
    let mut c=open_local_connection(&app)?;
    let tx=c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(|e|e.to_string())?;
    local_db::require_sync_account(&tx,&expected_account_id)?;
    local_auth::require_local_permission(&tx,"finance.view")?;
    local_auth::require_local_permission(&tx,"finance.edit")?;
    let mut rows=read(&tx,KEY_TX)?;
    let row=rows.iter_mut().find(|row|row["id"]==transaction_id).ok_or("Transaction is unavailable on this PC.")?;
    if let Some(project)=row["project_id"].as_str().filter(|id|!id.is_empty()){
        crate::local_projects::require_cached_project_access(&tx,project,true)?;
    }
    if row["supplier_id"].as_str()!=expected_supplier_id.as_deref(){return Err("The supplier link changed. Refresh the Ledger and review it again.".into())}
    validated_purchase_supplier(&tx,row,&json!(supplier_id))?;
    row["supplier_id"]=json!(supplier_id);
    let saved=row.clone();
    write(&tx,KEY_TX,&rows)?;
    queue(&tx,"transaction",&transaction_id,"update",&json!({
        "id":transaction_id,"supplier_link":{"supplier_id":supplier_id,"expected_supplier_id":expected_supplier_id}
    }))?;
    tx.commit().map_err(|e|e.to_string())?;
    Ok(saved)
}
#[tauri::command] pub fn update_local_transaction(app:AppHandle,id:String,transaction:Value)->Result<Value,String>{let mut v=transaction;v.as_object_mut().ok_or("transaction must be object")?.insert("id".into(),json!(id));mutate(&app,KEY_TX,"transaction","update",v)}
#[tauri::command] pub fn delete_local_transaction(app:AppHandle,id:String)->Result<Value,String>{mutate(&app,KEY_TX,"transaction","delete",json!({"id":id}))}
#[tauri::command] pub fn get_local_budget_periods(app:AppHandle)->Result<Vec<Value>,String>{all(&app,KEY_BP)}
#[tauri::command] pub fn create_local_budget_period(app:AppHandle,period:Value)->Result<Value,String>{mutate(&app,KEY_BP,"budget_period","create",period)}
#[tauri::command] pub fn update_local_budget_period(app:AppHandle,id:String,period:Value)->Result<Value,String>{let mut v=period;v.as_object_mut().ok_or("period must be object")?.insert("id".into(),json!(id));mutate(&app,KEY_BP,"budget_period","update",v)}
#[tauri::command] pub fn delete_local_budget_period(app:AppHandle,id:String)->Result<Value,String>{mutate(&app,KEY_BP,"budget_period","delete",json!({"id":id}))}
#[tauri::command] pub fn get_local_funding_sources(app:AppHandle)->Result<Vec<Value>,String>{all(&app,KEY_FS)}
#[tauri::command] pub fn create_local_funding_source(app:AppHandle,source:Value)->Result<Value,String>{mutate(&app,KEY_FS,"funding_source","create",source)}
#[tauri::command] pub fn update_local_funding_source(app:AppHandle,id:String,source:Value)->Result<Value,String>{let mut v=source;v.as_object_mut().ok_or("source must be object")?.insert("id".into(),json!(id));mutate(&app,KEY_FS,"funding_source","update",v)}
#[tauri::command] pub fn delete_local_funding_source(app:AppHandle,id:String)->Result<Value,String>{mutate(&app,KEY_FS,"funding_source","delete",json!({"id":id}))}
#[tauri::command]
pub fn apply_server_finance_pull(app:AppHandle,transactions:Vec<Value>,budget_periods:Vec<Value>,funding_sources:Vec<Value>,deleted_transactions:Vec<String>,deleted_budget_periods:Vec<String>,deleted_funding_sources:Vec<String>,sensitive_access:bool,snapshot_complete:bool,expected_account_id:String)->Result<(),String>{
    if !snapshot_complete{return Err("Finance server did not provide a complete authorized snapshot".into())}
    let mut c=open_local_connection(&app)?;
    let tx=c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(|e|e.to_string())?;
    local_db::require_sync_account(&tx,&expected_account_id)?;
    local_auth::require_local_permission(&tx,"finance.view")?;
    if sensitive_access {
        local_auth::require_local_permission(&tx,"finance.view_sensitive")?;
    }else{
        // Refuse a destructive reconciliation while unsent finance edits remain.
        // They must be resolved explicitly rather than silently discarded.
        let pending:i64=tx.query_row("SELECT COUNT(*) FROM active_sync_outbox WHERE synced_at IS NULL AND entity_type IN ('transaction','budget_period','funding_source')",[],|r|r.get(0)).map_err(|e|e.to_string())?;
        if pending>0{return Err("Cannot purge restricted finance cache while finance changes are pending sync. Resolve pending changes first.".into())}
        let cleaned:Vec<Value>=transactions.into_iter().filter_map(|mut row|{
            if row.get("direction").and_then(Value::as_str)!=Some("expense"){return None}
            if let Some(obj)=row.as_object_mut(){
                for field in ["funding_source_id","funding_source_name","budget_period_id","budget_period_label"]{obj.remove(field);}
            }
            Some(row)
        }).collect();
        write(&tx,KEY_TX,&cleaned)?;
        write(&tx,KEY_BP,&Vec::new())?;
        write(&tx,KEY_FS,&Vec::new())?;
        tx.commit().map_err(|e|e.to_string())?;
        return Ok(())
    }
    let merged_transactions=merge(&tx,KEY_TX,"transaction",transactions,deleted_transactions)?;
    let merged_periods=merge(&tx,KEY_BP,"budget_period",budget_periods,deleted_budget_periods)?;
    let merged_sources=merge(&tx,KEY_FS,"funding_source",funding_sources,deleted_funding_sources)?;
    write(&tx,KEY_TX,&merged_transactions)?;
    write(&tx,KEY_BP,&merged_periods)?;
    write(&tx,KEY_FS,&merged_sources)?;
    tx.commit().map_err(|e|e.to_string())
}
