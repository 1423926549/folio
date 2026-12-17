mod commands;
mod window_state;

use std::sync::Mutex;
use tauri::{Emitter, Manager, WindowEvent};
use window_state::{
    apply_window_geometry, capture_window_geometry, load_window_geometry, save_window_geometry,
    WindowGeometry,
};

struct WindowStateCache(Mutex<Option<WindowGeometry>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = commands::extract_file_args(argv.into_iter().skip(1), Some(&cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            if !files.is_empty() {
                let _ = app.emit("folio://open-files", files);
            }
        }));
    }

    builder
        .manage(WindowStateCache(Mutex::new(None)))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                if let Some(geom) = load_window_geometry(app.handle()) {
                    apply_window_geometry(&window, &geom);
                    if let Ok(mut guard) = app.state::<WindowStateCache>().0.lock() {
                        *guard = Some(geom);
                    }
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            let Some(web_win) = window.app_handle().get_webview_window("main") else {
                return;
            };
            let state = window.app_handle().state::<WindowStateCache>();

            match event {
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(captured) =
                            capture_window_geometry(&web_win, guard.as_ref())
                        {
                            *guard = Some(captured);
                        }
                    }
                }
                WindowEvent::CloseRequested { .. } => {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(captured) =
                            capture_window_geometry(&web_win, guard.as_ref())
                        {
                            *guard = Some(captured);
                        }
                        if let Some(geom) = guard.as_ref() {
                            save_window_geometry(window.app_handle(), geom);
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::read_workspace_tree,
            commands::read_text_file,
            commands::write_text_file,
            commands::create_file,
            commands::create_directory,
            commands::rename_entry,
            commands::delete_entry,
            commands::search_workspace,
            commands::get_startup_files,
            commands::get_file_mtime,
            commands::save_pasted_image,
            commands::copy_image_to_assets,
            commands::read_image_data_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
