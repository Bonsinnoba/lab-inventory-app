use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
};
use tauri::State;

#[derive(Default)]
pub struct Manager {
    started: Arc<Mutex<Option<OwnedCompose>>>,
}

#[derive(Clone)]
struct OwnedCompose {
    root: PathBuf,
    api_port: u16,
}

#[derive(Serialize)]
pub struct StartResult {
    pub started_by_app: bool,
}

fn compose_root(root: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|_| "Choose the LabOS project folder on this device.".to_string())?;
    for relative in [
        "deploy/docker-compose.yml",
        "deploy/.env.production",
        "deploy/Dockerfile.backend",
        "backend/package.json",
    ] {
        let path = root.join(relative);
        if !path.is_file() {
            return Err(format!("The selected folder is missing {relative}."));
        }
        let canonical = path
            .canonicalize()
            .map_err(|_| format!("Could not read {relative} in the selected folder."))?;
        if !canonical.starts_with(&root) {
            return Err(format!(
                "{relative} must be inside the selected LabOS folder."
            ));
        }
    }
    Ok(root)
}

fn compose(root: &Path, api_port: u16, args: &[&str]) -> Result<std::process::Output, String> {
    let compose_file = root.join("deploy/docker-compose.yml");
    Command::new("docker")
        .args(["compose", "--project-name", "labos", "--project-directory"])
        .arg(root.join("deploy"))
        .arg("--file")
        .arg(compose_file)
        .args(args)
        // The app's temporary stack is for this PC only. Normal server
        // deployments keep the Compose default of 0.0.0.0.
        .env("LABOS_HOST_BIND", "127.0.0.1")
        .env("LABOS_HOST_PORT", api_port.to_string())
        .output()
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                "Docker Desktop was not found. Install or start Docker Desktop, then retry."
                    .to_string()
            } else {
                format!("Could not start Docker Compose: {error}")
            }
        })
}

fn output_text(output: &std::process::Output) -> String {
    String::from_utf8_lossy(&output.stderr).trim().to_string()
}

fn start_blocking(
    root: String,
    api_port: u16,
    owner: Arc<Mutex<Option<OwnedCompose>>>,
) -> Result<StartResult, String> {
    let root = compose_root(&root)?;
    if !(1..=65535).contains(&api_port) {
        return Err("The local API port is invalid.".into());
    }
    if api_port == 4010 {
        return Err("Port 4010 is reserved for the Personal LabOS server. Use a different port (e.g., 4000).".into());
    }
    if let Some(current) = owner
        .lock()
        .map_err(|_| "Container state is unavailable".to_string())?
        .as_ref()
    {
        if current.root == root && current.api_port == api_port {
            return Ok(StartResult {
                started_by_app: true,
            });
        }
        return Err(
            "LabOS already started a different local Compose project in this session.".into(),
        );
    }

    let running = compose(&root, api_port, &["ps", "--status", "running", "--quiet"])?;
    if !running.status.success() {
        return Err(if output_text(&running).is_empty() {
            "Docker could not inspect the LabOS containers. Check that Docker Desktop is running."
                .into()
        } else {
            output_text(&running)
        });
    }
    let running_ids = String::from_utf8_lossy(&running.stdout)
        .lines()
        .filter(|line| !line.trim().is_empty())
        .count();
    if running_ids == 2 {
        return Ok(StartResult {
            started_by_app: false,
        });
    }
    if running_ids > 0 {
        return Err("A partial LabOS Compose stack is already running. Resolve it in Docker Desktop, then retry.".into());
    }

    let started = compose(&root, api_port, &["up", "--detach"])?;
    if !started.status.success() {
        return Err(if output_text(&started).is_empty() {
            "Docker Compose could not start the LabOS containers.".into()
        } else {
            output_text(&started)
        });
    }
    *owner
        .lock()
        .map_err(|_| "Container state is unavailable".to_string())? =
        Some(OwnedCompose { root, api_port });
    Ok(StartResult {
        started_by_app: true,
    })
}

fn stop_blocking(owner: Arc<Mutex<Option<OwnedCompose>>>) -> Result<bool, String> {
    let owned = owner
        .lock()
        .map_err(|_| "Container state is unavailable".to_string())?
        .clone();
    let Some(owned) = owned else { return Ok(false) };
    let stopped = compose(&owned.root, owned.api_port, &["stop", "--timeout", "10"])?;
    if !stopped.status.success() {
        return Err(if output_text(&stopped).is_empty() {
            "Docker Compose could not stop the LabOS containers.".into()
        } else {
            output_text(&stopped)
        });
    }
    *owner
        .lock()
        .map_err(|_| "Container state is unavailable".to_string())? = None;
    Ok(true)
}

#[tauri::command]
pub async fn start_local_containers(
    project_root: String,
    api_port: u16,
    manager: State<'_, Manager>,
) -> Result<StartResult, String> {
    let owner = manager.started.clone();
    tauri::async_runtime::spawn_blocking(move || start_blocking(project_root, api_port, owner))
        .await
        .map_err(|error| format!("Container startup worker failed: {error}"))?
}

#[tauri::command]
pub async fn stop_local_containers(manager: State<'_, Manager>) -> Result<bool, String> {
    let owner = manager.started.clone();
    tauri::async_runtime::spawn_blocking(move || stop_blocking(owner))
        .await
        .map_err(|error| format!("Container shutdown worker failed: {error}"))?
}

pub fn stop_owned_on_exit(manager: &Manager) {
    let _ = stop_blocking(manager.started.clone());
}
