#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|_app| {
            // Updater and restart exist only on desktop. Mobile updates go through the store or APK.
            #[cfg(desktop)]
            {
                _app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                _app.handle().plugin(tauri_plugin_process::init())?;
            }
            #[cfg(target_os = "linux")]
            if let Some(window) = tauri::Manager::get_webview_window(_app, "main") {
                pinch::forward_to_page(&window)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// WebKitGTK zooms the whole page on pinch. Turn that off and hand the pinch to the canvas.
#[cfg(target_os = "linux")]
mod pinch {
    use gtk::glib::{self, translate::from_glib_none};
    use gtk::prelude::*;
    use std::{cell::Cell, rc::Rc};

    pub fn forward_to_page(window: &tauri::WebviewWindow) -> tauri::Result<()> {
        let page = window.clone();
        window.with_webview(move |platform| {
            let view = platform.inner();

            // SAFETY: WebKitGTK stores its own GtkGestureZoom under this key, or nothing.
            unsafe {
                let builtin = glib::gobject_ffi::g_object_get_data(
                    view.as_ptr().cast(),
                    c"wk-view-zoom-gesture".as_ptr(),
                );
                if !builtin.is_null() {
                    let builtin: gtk::EventController = from_glib_none(builtin.cast());
                    builtin.set_propagation_phase(gtk::PropagationPhase::None);
                }
            }

            let gesture = gtk::GestureZoom::new(&view);
            let last = Rc::new(Cell::new(1.0));
            let start = last.clone();
            gesture.connect_begin(move |_, _| start.set(1.0));
            gesture.connect_scale_changed(move |gesture, scale| {
                let factor = scale / last.replace(scale);
                // A sequence means fingers on a touchscreen, which the page already handles.
                if gesture.last_updated_sequence().is_some() {
                    return;
                }
                if let Some((x, y)) = gesture.bounding_box_center() {
                    let _ = page.eval(format!(
                        "window.dispatchEvent(new CustomEvent('illust:pinch',{{detail:{{factor:{factor},x:{x},y:{y}}}}}))"
                    ));
                }
            });
            // The widget does not own its gestures; keep this one for the life of the app.
            std::mem::forget(gesture);
        })
    }
}
