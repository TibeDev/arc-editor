use std::cell::Cell;
use std::ffi::{c_char, c_int, c_void, CStr};
use std::rc::Rc;

use tauri::{Emitter, Manager};

type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
type ListUnref = unsafe extern "C" fn(*mut c_void);
type FeatureIdentifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
type SetFeatureEnabled = unsafe extern "C" fn(*mut c_void, *mut c_void, c_int);

unsafe fn symbol<T>(name: &CStr) -> Option<T> {
    let pointer = libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());
    if pointer.is_null() {
        None
    } else {
        Some(std::mem::transmute_copy(&pointer))
    }
}

fn disable_damage_compositing(settings: *mut c_void) {
    unsafe {
        let symbols: Option<(
            AllFeatures,
            ListLength,
            ListGet,
            ListUnref,
            FeatureIdentifier,
            SetFeatureEnabled,
        )> = (|| {
            Some((
                symbol(c"webkit_settings_get_all_features")?,
                symbol(c"webkit_feature_list_get_length")?,
                symbol(c"webkit_feature_list_get")?,
                symbol(c"webkit_feature_list_unref")?,
                symbol(c"webkit_feature_get_identifier")?,
                symbol(c"webkit_settings_set_feature_enabled")?,
            ))
        })();
        let Some((all_features, list_length, list_get, list_unref, identifier, set_enabled)) =
            symbols
        else {
            eprintln!("WebKit feature API unavailable; leaving compositing unchanged");
            return;
        };
        let list = all_features();
        if list.is_null() {
            eprintln!("WebKit returned no feature list; leaving compositing unchanged");
            return;
        }
        for index in 0..list_length(list) {
            let feature = list_get(list, index);
            if feature.is_null() {
                continue;
            }
            let name = identifier(feature);
            if !name.is_null() && CStr::from_ptr(name) == c"UseDamagingInformationForCompositing" {
                set_enabled(settings, feature, 0);
                break;
            }
        }
        list_unref(list);
    }
}

/// Disables WebKit damage compositing and forwards touchpad pinch and
/// Ctrl+scroll to the frontend as `pinch-zoom` events.
pub(crate) fn install(app: &tauri::App) -> tauri::Result<()> {
    use gtk::prelude::*;
    use webkit2gtk::{glib::object::ObjectType, WebViewExt};

    let handle = app.handle().clone();
    if let Some(window) = app.get_webview_window("main") {
        window.with_webview(move |webview| {
            let webview = webview.inner();
            if let Some(settings) = WebViewExt::settings(&webview) {
                disable_damage_compositing(settings.as_ptr().cast());
            }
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
