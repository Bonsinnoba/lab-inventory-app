use serde::Serialize;

#[derive(Serialize)]
pub struct StorageStatus {
    sampled_at_ms: u64,
    cpu_percent: Option<u64>,
    disk_total_bytes: Option<u64>,
    disk_available_bytes: Option<u64>,
}

#[tauri::command]
pub async fn local_storage_status(app: tauri::AppHandle) -> Result<StorageStatus, String> {
    let path = tauri::api::path::app_data_dir(&app.config())
        .ok_or_else(|| "LabOS data directory is unavailable".to_string())?;
    crate::responsive_reads::run("local_storage_status", move || {
        let (cpu_percent, disk) = platform::sample(&path);
        let sampled_at_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|error| error.to_string())?
            .as_millis() as u64;
        Ok(StorageStatus {
            sampled_at_ms,
            cpu_percent,
            disk_total_bytes: disk.map(|(total, _)| total),
            disk_available_bytes: disk.map(|(_, available)| available),
        })
    }).await
}

#[cfg(windows)]
mod platform {
    use std::{os::windows::ffi::OsStrExt, path::Path, sync::Mutex, time::Instant};
    use windows_sys::Win32::{
        Foundation::FILETIME,
        Storage::FileSystem::GetDiskFreeSpaceExW,
        System::Threading::GetSystemTimes,
    };

    struct CpuSample {
        at: Instant,
        idle: u64,
        total: u64,
        percent: Option<u64>,
    }
    static CPU: Mutex<Option<CpuSample>> = Mutex::new(None);

    fn ticks(time: FILETIME) -> u64 {
        (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime)
    }

    fn cpu_percent() -> Option<u64> {
        let mut previous = CPU.lock().ok()?;
        if let Some(sample) = previous.as_ref() {
            if sample.at.elapsed().as_secs() < 2 {
                return sample.percent;
            }
        }
        let mut idle = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let mut kernel = idle;
        let mut user = idle;
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return None;
        }
        // Windows includes idle time in kernel time.
        let idle = ticks(idle);
        let total = ticks(kernel) + ticks(user);
        let percent = previous.as_ref().and_then(|sample| {
            let elapsed = total.checked_sub(sample.total)?;
            let idle_delta = idle.checked_sub(sample.idle)?;
            let busy = elapsed.checked_sub(idle_delta)?;
            (elapsed > 0).then(|| (100.0 * busy as f64 / elapsed as f64).round() as u64)
        });
        *previous = Some(CpuSample { at: Instant::now(), idle, total, percent });
        percent
    }

    pub fn sample(path: &Path) -> (Option<u64>, Option<(u64, u64)>) {
        let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut available = 0;
        let mut total = 0;
        let mut free = 0;
        let success = unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut available, &mut total, &mut free) };
        (cpu_percent(), (success != 0).then_some((total, available)))
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn sample(_path: &std::path::Path) -> (Option<u64>, Option<(u64, u64)>) {
        (None, None)
    }
}
