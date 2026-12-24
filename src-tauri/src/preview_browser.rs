use crate::*;
use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Rect, State, Url, Webview,
    WebviewUrl,
};

#[derive(Default)]
pub(crate) struct PreviewBrowserState {
    webviews: Mutex<HashMap<String, Webview>>,
    history: Mutex<HashMap<String, PreviewHistory>>,
    loading: Mutex<HashSet<String>>,
}

#[derive(Clone, Default)]
pub(crate) struct PreviewHistory {
    entries: Vec<String>,
    index: usize,
}

impl PreviewHistory {
    fn record(&mut self, url: &str) {
        if url.is_empty() || self.entries.get(self.index) == Some(&url.to_string()) {
            return;
        }
        if self.index + 1 < self.entries.len() {
            self.entries.truncate(self.index + 1);
        }
        self.entries.push(url.to_string());
        self.index = self.entries.len() - 1;
    }

    #[cfg(any(test, not(target_os = "linux")))]
    fn move_by(&mut self, offset: isize) -> Option<String> {
        let next = self.index as isize + offset;
        if next < 0 || next as usize >= self.entries.len() {
            return None;
        }
        self.index = next as usize;
        self.entries.get(self.index).cloned()
    }

    fn flags(&self) -> (bool, bool) {
        (self.index > 0, self.index + 1 < self.entries.len())
    }
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub(crate) struct PreviewBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl PreviewBounds {
    fn rect(self) -> Result<Rect, String> {
        if ![self.x, self.y, self.width, self.height]
            .iter()
            .all(|value| value.is_finite())
            || self.width <= 0.0
            || self.height <= 0.0
            || self.width > 100_000.0
            || self.height > 100_000.0
        {
            return Err("Preview bounds are invalid.".to_string());
        }
        Ok(Rect {
            position: PhysicalPosition::new(self.x, self.y).into(),
            size: PhysicalSize::new(self.width, self.height).into(),
        })
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreviewNavigation {
    label: String,
    url: String,
    title: String,
    loading: bool,
    can_go_back: bool,
    can_go_forward: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[cfg(target_os = "linux")]
#[derive(Serialize, Clone)]
pub(crate) struct PreviewFocusUrl {
    label: String,
}

#[cfg(target_os = "linux")]
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreviewZoom {
    label: String,
    scale: f64,
}

#[cfg(test)]
pub(crate) fn sanitize_preview_label(key: &str) -> String {
    let mut label = String::from("preview-");
    for character in key.chars() {
        if character.is_ascii_alphanumeric() || matches!(character, '-' | '/' | '_') {
            label.push(character);
        } else {
            label.push('-');
        }
    }
    label
}

pub(crate) fn validate_preview_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|error| format!("Invalid preview URL: {error}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only http:// and https:// URLs can be previewed.".to_string());
    }
    Ok(url)
}

fn validate_label(label: &str) -> Result<(), String> {
    if !label.starts_with("preview-")
        || label.len() > 240
        || !label.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '/' | ':' | '_')
        })
    {
        return Err("Invalid preview webview label.".to_string());
    }
    Ok(())
}

fn history_flags(app: &AppHandle, label: &str) -> (bool, bool) {
    let state = app.state::<PreviewBrowserState>();
    let Ok(history) = state.history.lock() else {
        return (false, false);
    };
    history
        .get(label)
        .map(PreviewHistory::flags)
        .unwrap_or((false, false))
}

#[allow(clippy::too_many_arguments)]
fn emit_navigation(
    app: &AppHandle,
    label: &str,
    url: String,
    title: String,
    loading: bool,
    can_go_back: bool,
    can_go_forward: bool,
    error: Option<String>,
) {
    let _ = app.emit_to(
        "main",
        "preview:navigation",
        PreviewNavigation {
            label: label.to_string(),
            url,
            title,
            loading,
            can_go_back,
            can_go_forward,
            error,
        },
    );
}

fn set_loading(app: &AppHandle, label: &str, loading: bool) {
    let state = app.state::<PreviewBrowserState>();
    let Ok(mut active) = state.loading.lock() else {
        return;
    };
    if loading {
        active.insert(label.to_string());
    } else {
        active.remove(label);
    }
}

fn is_loading(app: &AppHandle, label: &str) -> bool {
    let state = app.state::<PreviewBrowserState>();
    state
        .loading
        .lock()
        .map(|active| active.contains(label))
        .unwrap_or(false)
}

fn record_history(app: &AppHandle, label: &str, url: &str) {
    if !matches!(
        Url::parse(url)
            .map(|url| url.scheme().to_string())
            .as_deref(),
        Ok("http" | "https")
    ) {
        return;
    }
    let state = app.state::<PreviewBrowserState>();
    let Ok(mut history) = state.history.lock() else {
        return;
    };
    history.entry(label.to_string()).or_default().record(url);
}

fn find_webview(
    state: &State<'_, PreviewBrowserState>,
    label: &str,
) -> Result<Option<Webview>, String> {
    let webviews = state.webviews.lock().map_err(|error| error.to_string())?;
    Ok(webviews.get(label).cloned())
}

#[tauri::command]
pub(crate) async fn preview_webview_ensure(
    app: AppHandle,
    state: State<'_, PreviewBrowserState>,
    label: String,
    url: String,
    bounds: PreviewBounds,
) -> Result<(), String> {
    validate_label(&label)?;
    let rect = bounds.rect()?;
    if let Some(webview) = find_webview(&state, &label)? {
        webview
            .set_bounds(rect)
            .map_err(|error| error.to_string())?;
        if !url.is_empty() {
            navigate_webview(&app, &label, &webview, &url)?;
        }
        return Ok(());
    }
    if url.is_empty() {
        return Ok(());
    }
    let target = validate_preview_url(&url)?;

    let window = app
        .get_window("main")
        .ok_or_else(|| "Arc window is not available.".to_string())?;
    let load_app = app.clone();
    let load_label = label.clone();
    let title_app = app.clone();
    let title_label = label.clone();
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(target.clone()))
        .zoom_hotkeys_enabled(false)
        .on_navigation(|url| matches!(url.scheme(), "http" | "https" | "about"))
        .on_new_window(|_url, _features| NewWindowResponse::Allow)
        .on_page_load(move |_webview, payload| {
            let url = payload.url().to_string();
            if !matches!(payload.url().scheme(), "http" | "https") {
                return;
            }
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            set_loading(&load_app, &load_label, loading);
            if !loading {
                record_history(&load_app, &load_label, &url);
            }
            let (can_go_back, can_go_forward) = history_flags(&load_app, &load_label);
            emit_navigation(
                &load_app,
                &load_label,
                url,
                String::new(),
                loading,
                can_go_back,
                can_go_forward,
                None,
            );
        })
        .on_document_title_changed(move |webview, title| {
            let url = webview.url().map(|url| url.to_string()).unwrap_or_default();
            if !url.starts_with("http://") && !url.starts_with("https://") {
                return;
            }
            let (can_go_back, can_go_forward) = history_flags(&title_app, &title_label);
            emit_navigation(
                &title_app,
                &title_label,
                url,
                title,
                is_loading(&title_app, &title_label),
                can_go_back,
                can_go_forward,
                None,
            );
        });

    let webview = window
        .add_child(builder, rect.position, rect.size)
        .map_err(|error| error.to_string())?;
    attach_linux_listeners(&app, &label, &webview);
    record_history(&app, &label, target.as_str());
    state
        .webviews
        .lock()
        .map_err(|error| error.to_string())?
        .insert(label, webview);
    Ok(())
}

fn navigate_webview(
    app: &AppHandle,
    label: &str,
    webview: &Webview,
    raw: &str,
) -> Result<(), String> {
    let url = validate_preview_url(raw)?;
    webview
        .navigate(url.clone())
        .map_err(|error| error.to_string())?;
    record_history(app, label, url.as_str());
    Ok(())
}

#[cfg(target_os = "linux")]
fn attach_linux_listeners(app: &AppHandle, label: &str, webview: &Webview) {
    use gdk::glib::translate::FromGlib;
    use gdk::keys::constants as key;
    use gdk::keys::Key;
    use gtk::prelude::*;
    use webkit2gtk::WebViewExt;

    let signal_app = app.clone();
    let signal_label = label.to_string();
    let key_app = app.clone();
    let key_label = label.to_string();
    let _ = webview.with_webview(move |platform| {
        let view = platform.inner();

        let emit = {
            let app = signal_app.clone();
            let label = signal_label.clone();
            move |view: &webkit2gtk::WebView, error: Option<String>| {
                emit_navigation(
                    &app,
                    &label,
                    view.uri().map(|uri| uri.to_string()).unwrap_or_default(),
                    view.title()
                        .map(|title| title.to_string())
                        .unwrap_or_default(),
                    view.is_loading(),
                    view.can_go_back(),
                    view.can_go_forward(),
                    error,
                );
            }
        };

        let uri_emit = emit.clone();
        view.connect_uri_notify(move |view| uri_emit(view, None));
        let title_emit = emit.clone();
        view.connect_title_notify(move |view| title_emit(view, None));
        let load_emit = emit.clone();
        view.connect_load_changed(move |view, event| {
            if matches!(
                event,
                webkit2gtk::LoadEvent::Started | webkit2gtk::LoadEvent::Finished
            ) {
                load_emit(view, None);
            }
        });
        let failed_emit = emit.clone();
        view.connect_load_failed(move |view, _event, _uri, error| {
            failed_emit(view, Some(error.to_string()));
            false
        });
        let crashed_emit = emit;
        view.connect_web_process_terminated(move |view, reason| {
            let message = match reason {
                webkit2gtk::WebProcessTerminationReason::Crashed => {
                    "The preview page crashed. Reload to try again."
                }
                webkit2gtk::WebProcessTerminationReason::ExceededMemoryLimit => {
                    "The preview page ran out of memory."
                }
                webkit2gtk::WebProcessTerminationReason::TerminatedByApi => {
                    "The preview page was terminated."
                }
                _ => "The preview page stopped unexpectedly.",
            };
            crashed_emit(view, Some(message.to_string()));
        });

        let controller = gtk::EventControllerKey::new(&view);
        controller.set_propagation_phase(gtk::PropagationPhase::Capture);
        let keys_view = view.clone();
        let focus_app = key_app.clone();
        let focus_label = key_label.clone();
        controller.connect_key_pressed(move |_, keyval, _, state| {
            let key = unsafe { Key::from_glib(keyval) };
            let control = state.contains(gdk::ModifierType::CONTROL_MASK);
            let alt = state.contains(gdk::ModifierType::MOD1_MASK);
            if alt && key == key::Left {
                keys_view.go_back();
                return true;
            }
            if alt && key == key::Right {
                keys_view.go_forward();
                return true;
            }
            if control && matches!(key, key::r | key::R) {
                keys_view.reload();
                return true;
            }
            if control && matches!(key, key::l | key::L) {
                let _ = focus_app.emit_to(
                    "main",
                    "preview:focus-url",
                    PreviewFocusUrl {
                        label: focus_label.clone(),
                    },
                );
                return true;
            }
            if control {
                let delta = if matches!(key, key::plus | key::equal | key::KP_Add) {
                    Some(0.1)
                } else if matches!(key, key::minus | key::KP_Subtract) {
                    Some(-0.1)
                } else if key == key::_0 {
                    Some(0.0)
                } else {
                    None
                };
                if let Some(delta) = delta {
                    let scale = if delta == 0.0 {
                        1.0
                    } else {
                        (keys_view.zoom_level() + delta).clamp(0.25, 5.0)
                    };
                    keys_view.set_zoom_level(scale);
                    let _ = focus_app.emit_to(
                        "main",
                        "preview:zoom",
                        PreviewZoom {
                            label: focus_label.clone(),
                            scale,
                        },
                    );
                    return true;
                }
            }
            false
        });
    });
}

#[cfg(not(target_os = "linux"))]
fn attach_linux_listeners(_app: &AppHandle, _label: &str, _webview: &Webview) {}

#[tauri::command]
pub(crate) fn preview_webview_set_bounds(
    state: State<'_, PreviewBrowserState>,
    label: String,
    bounds: PreviewBounds,
) -> Result<(), String> {
    validate_label(&label)?;
    let rect = bounds.rect()?;
    if let Some(webview) = find_webview(&state, &label)? {
        webview
            .set_bounds(rect)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_webview_set_visible(
    app: AppHandle,
    state: State<'_, PreviewBrowserState>,
    label: String,
    visible: bool,
) -> Result<(), String> {
    validate_label(&label)?;
    if let Some(webview) = find_webview(&state, &label)? {
        if visible {
            webview.show().map_err(|error| error.to_string())?;
        } else {
            webview.hide().map_err(|error| error.to_string())?;
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_focus();
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_webview_navigate(
    app: AppHandle,
    state: State<'_, PreviewBrowserState>,
    label: String,
    url: String,
) -> Result<(), String> {
    validate_label(&label)?;
    if let Some(webview) = find_webview(&state, &label)? {
        navigate_webview(&app, &label, &webview, &url)?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_webview_action(
    app: AppHandle,
    state: State<'_, PreviewBrowserState>,
    label: String,
    action: String,
) -> Result<(), String> {
    validate_label(&label)?;
    #[cfg(target_os = "linux")]
    let _ = &app;
    let Some(webview) = find_webview(&state, &label)? else {
        return Ok(());
    };
    match action.as_str() {
        "reload" => webview.reload().map_err(|error| error.to_string())?,
        "stop" => {
            webview
                .eval("window.stop()")
                .map_err(|error| error.to_string())?;
            set_loading(&app, &label, false);
            let (can_go_back, can_go_forward) = history_flags(&app, &label);
            emit_navigation(
                &app,
                &label,
                webview.url().map(|url| url.to_string()).unwrap_or_default(),
                String::new(),
                false,
                can_go_back,
                can_go_forward,
                None,
            );
        }
        "back" | "forward" => {
            #[cfg(target_os = "linux")]
            use webkit2gtk::WebViewExt;
            let offset = if action == "back" { -1 } else { 1 };
            #[cfg(target_os = "linux")]
            if action == "back" {
                webview
                    .with_webview(|platform| platform.inner().go_back())
                    .map_err(|error| error.to_string())?;
            } else {
                webview
                    .with_webview(|platform| platform.inner().go_forward())
                    .map_err(|error| error.to_string())?;
            }
            #[cfg(not(target_os = "linux"))]
            {
                webview
                    .eval(if offset < 0 {
                        "history.back()"
                    } else {
                        "history.forward()"
                    })
                    .map_err(|error| error.to_string())?;
                let target = {
                    let state = app.state::<PreviewBrowserState>();
                    let Ok(mut history) = state.history.lock() else {
                        return Ok(());
                    };
                    history
                        .get_mut(&label)
                        .and_then(|history| history.move_by(offset))
                };
                let (can_go_back, can_go_forward) = history_flags(&app, &label);
                emit_navigation(
                    &app,
                    &label,
                    target.unwrap_or_default(),
                    String::new(),
                    true,
                    can_go_back,
                    can_go_forward,
                    None,
                );
            }
            #[cfg(target_os = "linux")]
            let _ = offset;
        }
        other => return Err(format!("Unknown preview action: {other}")),
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_webview_set_zoom(
    state: State<'_, PreviewBrowserState>,
    label: String,
    scale: f64,
) -> Result<(), String> {
    validate_label(&label)?;
    if !scale.is_finite() || !(0.25..=5.0).contains(&scale) {
        return Err("Preview zoom must be between 0.25 and 5.".to_string());
    }
    if let Some(webview) = find_webview(&state, &label)? {
        webview.set_zoom(scale).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_webview_close(
    state: State<'_, PreviewBrowserState>,
    label: String,
) -> Result<(), String> {
    validate_label(&label)?;
    let webview = state
        .webviews
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&label);
    if let Ok(mut history) = state.history.lock() {
        history.remove(&label);
    }
    if let Ok(mut active) = state.loading.lock() {
        active.remove(&label);
    }
    if let Some(webview) = webview {
        webview.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "perf benchmark"]
    fn perf_preview_bounds_and_history() {
        let bounds = PreviewBounds {
            x: 10.0,
            y: 20.0,
            width: 640.0,
            height: 480.0,
        };
        let mut samples = crate::perf::PerfSamples::new();
        for _ in 0..9 {
            samples.time(|| {
                let mut history = PreviewHistory::default();
                for index in 0..2000 {
                    let rect = bounds.rect().unwrap();
                    std::hint::black_box(rect);
                    history.record(&format!("http://127.0.0.1/{index}"));
                }
                std::hint::black_box(history.flags());
            });
        }
        samples.report(
            "preview",
            "bounds validation + history record x2000",
            "src-tauri/src/preview_browser.rs PreviewBounds::rect + PreviewHistory::record",
            2,
            7,
        );
    }

    #[test]
    fn sanitizes_preview_labels() {
        assert_eq!(
            sanitize_preview_label("internal:preview:1760000000000-1"),
            "preview-internal-preview-1760000000000-1"
        );
        assert_eq!(sanitize_preview_label("a b/c"), "preview-a-b/c");
    }

    #[test]
    fn validates_preview_urls() {
        assert!(validate_preview_url("http://localhost:5173").is_ok());
        assert!(validate_preview_url("https://example.com").is_ok());
        assert!(validate_preview_url("file:///etc/passwd").is_err());
        assert!(validate_preview_url("javascript:alert(1)").is_err());
        assert!(validate_preview_url("not a url").is_err());
    }

    #[test]
    fn checks_preview_labels() {
        assert!(validate_label("preview-internal:preview:1-1").is_ok());
        assert!(validate_label("internal:preview:1-1").is_err());
        assert!(validate_label("preview-with space").is_err());
    }

    #[test]
    fn validates_preview_bounds() {
        let bounds = PreviewBounds {
            x: 10.0,
            y: 20.0,
            width: 640.0,
            height: 480.0,
        };
        assert!(bounds.rect().is_ok());
        assert!(PreviewBounds {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 10.0,
        }
        .rect()
        .is_err());
        assert!(PreviewBounds {
            x: f64::NAN,
            y: 0.0,
            width: 10.0,
            height: 10.0,
        }
        .rect()
        .is_err());
    }

    #[test]
    fn tracks_preview_history() {
        let mut history = PreviewHistory::default();
        history.record("https://a.test");
        history.record("https://b.test");
        assert_eq!(history.flags(), (true, false));
        assert_eq!(history.move_by(-1).as_deref(), Some("https://a.test"));
        assert_eq!(history.flags(), (false, true));
        history.record("https://c.test");
        assert_eq!(history.entries, vec!["https://a.test", "https://c.test"]);
    }
}
