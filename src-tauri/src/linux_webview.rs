use std::cell::Cell;
use std::rc::Rc;

use tauri::{Emitter, Manager};

pub(crate) fn install(app: &tauri::App) -> tauri::Result<()> {
    use gtk::prelude::*;

    crate::linux_vblank::capture_refresh_rate();
    let handle = app.handle().clone();
    if let Some(window) = app.get_webview_window("main") {
        window.with_webview(move |webview| {
            let webview = webview.inner();
            let previous_scale = Rc::new(Cell::new(1.0_f64));
            webview.connect_event(move |_, event| {
                if let Some(pinch) = event.downcast_ref::<gdk::EventTouchpadPinch>() {
                    let scale = pinch.scale();
                    let factor = if (scale - 1.0).abs() < f64::EPSILON {
                        1.0
                    } else {
                        scale / previous_scale.get()
                    };
                    previous_scale.set(scale);
                    let _ = handle.emit("pinch-zoom", factor);
                    return gtk::glib::Propagation::Stop;
                }
                if let Some(scroll) = event.downcast_ref::<gdk::EventScroll>() {
                    if scroll.state().contains(gdk::ModifierType::CONTROL_MASK) {
                        let (_, dy) = scroll.delta();
                        let _ = handle.emit("pinch-zoom", (-dy * 0.08).exp());
                        return gtk::glib::Propagation::Stop;
                    }
                }
                gtk::glib::Propagation::Proceed
            });
        })?;
    }
    Ok(())
}
