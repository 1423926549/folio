use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewWindow};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

fn geometry_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("window-state.json"))
}

pub fn load_window_geometry(app: &AppHandle) -> Option<WindowGeometry> {
    let path = geometry_file_path(app)?;
    let raw = fs::read_to_string(path).ok()?;
    let geom: WindowGeometry = serde_json::from_str(&raw).ok()?;
    if geom.width < 900 || geom.height < 600 {
        return None;
    }
    Some(geom)
}

pub fn save_window_geometry(app: &AppHandle, geom: &WindowGeometry) {
    if geom.width < 900 || geom.height < 600 {
        return;
    }
    if let Some(path) = geometry_file_path(app) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(geom) {
            let _ = fs::write(path, json);
        }
    }
}

fn is_position_visible_on_monitor(window: &WebviewWindow, x: i32, y: i32) -> bool {
    let Ok(monitors) = window.available_monitors() else {
        return false;
    };
    if monitors.is_empty() {
        return false;
    }
    let test_x = x + 40;
    let test_y = y + 40;
    monitors.iter().any(|m| {
        let pos = m.position();
        let size = m.size();
        test_x >= pos.x
            && test_y >= pos.y
            && test_x < pos.x + size.width as i32
            && test_y < pos.y + size.height as i32
    })
}

pub fn apply_window_geometry(window: &WebviewWindow, geom: &WindowGeometry) {
    if geom.width >= 900 && geom.height >= 600 {
        let _ = window.set_size(Size::Physical(PhysicalSize::new(
            geom.width,
            geom.height,
        )));
    }
    if geom.x > -10000
        && geom.y > -10000
        && is_position_visible_on_monitor(window, geom.x, geom.y)
    {
        let _ = window.set_position(Position::Physical(PhysicalPosition::new(geom.x, geom.y)));
    }
    if geom.maximized {
        let _ = window.maximize();
    }
}

pub fn capture_window_geometry(
    window: &WebviewWindow,
    previous: Option<&WindowGeometry>,
) -> Option<WindowGeometry> {
    if window.is_minimized().unwrap_or(false) {
        return previous.cloned();
    }
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        if let Some(prev) = previous {
            return Some(WindowGeometry {
                maximized: true,
                ..prev.clone()
            });
        }
    }

    let pos = window.outer_position().ok()?;
    let size = window.inner_size().ok()?;
    if pos.x <= -10000 || pos.y <= -10000 || size.width < 900 || size.height < 600 {
        return previous.cloned();
    }
    Some(WindowGeometry {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    })
}
