use crate::*;

#[derive(Default)]
pub(crate) struct LocalHttpServerState(pub(crate) Mutex<HashMap<String, LocalHttpServer>>);

pub(crate) struct LocalHttpServer {
    pub(crate) root: PathBuf,
    pub(crate) port: u16,
    pub(crate) stop: Arc<AtomicBool>,
    pub(crate) threads: Vec<JoinHandle<()>>,
    pub(crate) _active_connections: Arc<AtomicUsize>,
}

#[derive(Serialize, Clone)]
pub(crate) struct LocalServerInfo {
    pub(crate) root: String,
    pub(crate) url: String,
}

impl Drop for LocalHttpServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

impl Drop for LocalHttpServerState {
    fn drop(&mut self) {
        if let Ok(servers) = self.0.get_mut() {
            servers.clear();
        }
    }
}

#[tauri::command(async)]
pub(crate) fn plugin_local_server_start(
    app: tauri::AppHandle,
    state: State<'_, LocalHttpServerState>,
    plugin_id: String,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    start_local_server(&app, &state, &plugin_id, root, entry)
}

#[tauri::command(async)]
pub(crate) fn plugin_local_server_stop(
    state: State<'_, LocalHttpServerState>,
    plugin_id: String,
) -> Result<bool, String> {
    stop_local_server(&state, &plugin_id)
}

#[tauri::command(async)]
pub(crate) fn preview_server_start(
    app: tauri::AppHandle,
    state: State<'_, LocalHttpServerState>,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    start_local_server(&app, &state, "arc-preview", root, entry)
}

#[tauri::command(async)]
pub(crate) fn preview_server_stop(state: State<'_, LocalHttpServerState>) -> Result<bool, String> {
    stop_local_server(&state, "arc-preview")
}

#[tauri::command(async)]
pub(crate) async fn preview_frame_check(url: String) -> Result<bool, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http:// and https:// URLs can be previewed.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || check_frame_headers(&url))
        .await
        .map_err(|error| error.to_string())?
}

pub(crate) fn start_local_server(
    app: &tauri::AppHandle,
    state: &State<'_, LocalHttpServerState>,
    key: &str,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    let root = dunce::canonicalize(root)
        .map_err(|error| format!("Could not access local server folder: {error}"))?;
    if !root.is_dir() {
        return Err("Local server needs a folder.".to_string());
    }
    if !app.fs_scope().is_allowed(&root) {
        return Err("Local server folder is outside approved workspace access.".to_string());
    }
    if entry.contains('\\')
        || Path::new(&entry)
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err("Invalid local server entry path.".to_string());
    }

    let previous = {
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        if let Some(server) = active.get(key).filter(|server| server.root == root) {
            return Ok(local_server_info(&server.root, server.port, &entry));
        }
        active.remove(key)
    };
    drop(previous);

    let server = create_local_http_server(root)?;
    let info = local_server_info(&server.root, server.port, &entry);
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(key.to_string(), server);
    Ok(info)
}

pub(crate) fn stop_local_server(
    state: &State<'_, LocalHttpServerState>,
    key: &str,
) -> Result<bool, String> {
    let server = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(key);
    let was_running = server.is_some();
    drop(server);
    Ok(was_running)
}

pub(crate) fn check_frame_headers(url: &str) -> Result<bool, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(5))
        .redirects(3)
        .user_agent("Arc Preview")
        .build();
    match agent.get(url).call() {
        Ok(response) => Ok(response_allows_framing(&response)),
        Err(ureq::Error::Status(_, response)) => Ok(response_allows_framing(&response)),
        Err(_) => Ok(true),
    }
}

pub(crate) fn response_allows_framing(response: &ureq::Response) -> bool {
    let x_frame_options = response.header("x-frame-options");
    let csp = response.all("content-security-policy").join(", ");
    framing_allowed(
        x_frame_options,
        if csp.is_empty() { None } else { Some(&csp) },
    )
}

pub(crate) fn framing_allowed(x_frame_options: Option<&str>, csp: Option<&str>) -> bool {
    if x_frame_options.is_some_and(|value| {
        value.split(',').any(|option| {
            matches!(
                option.trim().to_ascii_lowercase().as_str(),
                "deny" | "sameorigin"
            )
        })
    }) {
        return false;
    }
    let Some(csp) = csp else {
        return true;
    };
    for policy in csp.split(',') {
        for directive in policy.split(';') {
            let mut parts = directive.split_whitespace();
            if !parts
                .next()
                .is_some_and(|name| name.eq_ignore_ascii_case("frame-ancestors"))
            {
                continue;
            }
            let sources = parts.collect::<Vec<_>>();
            let allowed = sources.iter().any(|source| {
                *source == "*"
                    || source.eq_ignore_ascii_case("tauri://localhost")
                    || source.eq_ignore_ascii_case("http://tauri.localhost")
            });
            if !allowed {
                return false;
            }
        }
    }
    true
}

pub(crate) fn local_server_info(root: &Path, port: u16, entry: &str) -> LocalServerInfo {
    let encoded_entry = percent_encode_path(entry);
    let path = if encoded_entry.is_empty() {
        "/".to_string()
    } else {
        format!("/{encoded_entry}")
    };
    LocalServerInfo {
        root: root.to_string_lossy().into_owned(),
        url: format!("http://127.0.0.1:{port}{path}"),
    }
}

pub(crate) fn create_local_http_server(root: PathBuf) -> Result<LocalHttpServer, String> {
    let listener = TcpListener::bind(("127.0.0.1", 5500))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .map_err(|error| format!("Could not start local server: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Could not read local server address: {error}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("Could not configure local server: {error}"))?;

    let stop = Arc::new(AtomicBool::new(false));
    let generation = Arc::new(AtomicU64::new(local_file_signature(&root)));
    let server_stop = Arc::clone(&stop);
    let server_generation = Arc::clone(&generation);
    let server_root = root.clone();
    let active_connections = Arc::new(AtomicUsize::new(0));
    let server_connections = Arc::clone(&active_connections);
    let server_thread = thread::spawn(move || {
        while !server_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    if stream.set_nonblocking(false).is_err() {
                        continue;
                    }
                    let Some(slot) = acquire_connection_slot(&server_connections) else {
                        respond_live_request(
                            &mut stream,
                            "503 Service Unavailable",
                            "text/plain",
                            b"Too many concurrent requests.",
                            false,
                        );
                        continue;
                    };
                    let request_root = server_root.clone();
                    let request_generation = Arc::clone(&server_generation);
                    thread::spawn(move || {
                        let _slot = slot;
                        handle_local_request(stream, &request_root, &request_generation);
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(40));
                }
                Err(_) => break,
            }
        }
    });

    let watcher_thread =
        spawn_local_server_watcher(Arc::clone(&stop), Arc::clone(&generation), root.clone());

    Ok(LocalHttpServer {
        root,
        port,
        stop,
        threads: vec![server_thread, watcher_thread],
        _active_connections: active_connections,
    })
}

pub(crate) fn spawn_local_server_watcher(
    stop: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    root: PathBuf,
) -> JoinHandle<()> {
    let (send, receive) = channel::<notify_debouncer_full::DebounceEventResult>();
    let Ok(mut debouncer) = new_debouncer(WATCH_DEBOUNCE, None, send) else {
        return thread::spawn(move || run_local_server_poll(stop, generation, root));
    };
    let filter = build_local_server_filter(&root);
    let mut watched = HashSet::new();
    let mut failures = 0;
    let stalled = watch_directory_tree(
        &mut debouncer,
        &mut watched,
        &filter,
        &root,
        &root,
        &mut failures,
    );
    if !watched.contains(&root) || stalled || failures >= WATCH_MAX_FAILURES {
        return thread::spawn(move || run_local_server_poll(stop, generation, root));
    }
    thread::spawn(move || {
        run_local_server_watcher(stop, generation, root, debouncer, receive, filter, watched)
    })
}

pub(crate) fn run_local_server_watcher(
    stop: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    root: PathBuf,
    mut debouncer: Debouncer<RecommendedWatcher, RecommendedCache>,
    receive: std::sync::mpsc::Receiver<notify_debouncer_full::DebounceEventResult>,
    filter: ignore::gitignore::Gitignore,
    mut watched: HashSet<PathBuf>,
) {
    let mut failures = 0;
    while !stop.load(Ordering::Relaxed) {
        match receive.recv_timeout(Duration::from_millis(500)) {
            Ok(Ok(events)) => {
                let mut changed = false;
                for debounced in events {
                    let Some(mapped) = map_fs_event(&filter, &root, &debounced.event) else {
                        continue;
                    };
                    changed = true;
                    if mapped.kind != "created" || mapped.is_dir != Some(true) {
                        continue;
                    }
                    let Some(path) = mapped.paths.last().map(PathBuf::from) else {
                        continue;
                    };
                    watch_directory_tree(
                        &mut debouncer,
                        &mut watched,
                        &filter,
                        &root,
                        &path,
                        &mut failures,
                    );
                }
                if changed {
                    generation.fetch_add(1, Ordering::Relaxed);
                }
            }
            Ok(Err(_)) => {}
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

pub(crate) fn run_local_server_poll(
    stop: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    root: PathBuf,
) {
    let mut previous = generation.load(Ordering::Relaxed);
    while !stop.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(2000));
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let current = local_file_signature(&root);
        if current != previous {
            generation.store(current, Ordering::Relaxed);
            previous = current;
        }
    }
}

pub(crate) fn handle_local_request(mut stream: TcpStream, root: &Path, generation: &AtomicU64) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut request = Vec::with_capacity(1024);
    let mut buffer = [0_u8; 1024];
    while request.len() < 16 * 1024 && !request.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(length) => request.extend_from_slice(&buffer[..length]),
        }
    }
    let header_end = request
        .windows(4)
        .position(|bytes| bytes == b"\r\n\r\n")
        .unwrap_or(request.len());
    let request_line = String::from_utf8_lossy(&request[..header_end]);
    let Some(mut parts) = request_line.lines().next().map(str::split_whitespace) else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Bad request",
            false,
        );
        return;
    };
    let method = parts.next().unwrap_or("");
    let Some(raw_path) = parts.next() else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Bad request",
            false,
        );
        return;
    };
    let is_head = method == "HEAD";
    if method != "GET" && !is_head {
        respond_live_request(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            b"Method not allowed",
            false,
        );
        return;
    }

    let headers = String::from_utf8_lossy(&request[..header_end]);
    let host_allowed = headers
        .lines()
        .skip(1)
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("host"))
        .is_some_and(|(_, value)| allowed_local_host(value));
    if !host_allowed {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }

    let raw_path = raw_path.split(['?', '#']).next().unwrap_or("/");
    let Some(relative) = decode_url_path(raw_path) else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Invalid path",
            is_head,
        );
        return;
    };
    if relative == "__arc_live_reload" {
        let body = generation.load(Ordering::Relaxed).to_string();
        respond_live_request(
            &mut stream,
            "200 OK",
            "text/plain; charset=utf-8",
            body.as_bytes(),
            is_head,
        );
        return;
    }

    let relative_path = Path::new(&relative);
    if relative_path.components().any(|component| match component {
        Component::Normal(name) => name.to_string_lossy().starts_with('.'),
        _ => true,
    }) {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }
    let requested = root.join(relative_path);
    let Ok(mut path) = dunce::canonicalize(&requested) else {
        respond_live_request(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"Not found",
            is_head,
        );
        return;
    };
    if !path.starts_with(root) {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }

    if path.is_dir() {
        if let Some(index) = ["index.html", "index.htm"]
            .iter()
            .map(|name| path.join(name))
            .find(|candidate| candidate.is_file())
        {
            path = match dunce::canonicalize(&index) {
                Ok(index) if index.starts_with(root) => index,
                _ => {
                    respond_live_request(
                        &mut stream,
                        "403 Forbidden",
                        "text/plain",
                        b"Forbidden",
                        is_head,
                    );
                    return;
                }
            };
        } else {
            let body = directory_listing(root, &path);
            respond_live_request(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                body.as_bytes(),
                is_head,
            );
            return;
        }
    }

    let content_type = mime_type(&path);
    if content_type == "text/html; charset=utf-8" {
        let Ok(body) = fs::read(&path) else {
            respond_live_request(
                &mut stream,
                "404 Not Found",
                "text/plain",
                b"Not found",
                is_head,
            );
            return;
        };
        respond_live_request(
            &mut stream,
            "200 OK",
            content_type,
            &inject_live_reload(body),
            is_head,
        );
        return;
    }
    let Ok(mut file) = fs::File::open(&path) else {
        respond_live_request(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"Not found",
            is_head,
        );
        return;
    };
    let length = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    if write_live_response_header(&mut stream, "200 OK", content_type, length) && !is_head {
        let _ = std::io::copy(&mut file, &mut stream);
    }
}

pub(crate) fn write_live_response_header(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    content_length: u64,
) -> bool {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {content_length}\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(header.as_bytes()).is_ok()
}

pub(crate) fn respond_live_request(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    is_head: bool,
) {
    if write_live_response_header(stream, status, content_type, body.len() as u64) && !is_head {
        let _ = stream.write_all(body);
    }
}

pub(crate) fn decode_url_path(path: &str) -> Option<String> {
    let mut decoded = Vec::with_capacity(path.len());
    let bytes = path.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = *bytes.get(index + 1)?;
            let low = *bytes.get(index + 2)?;
            decoded.push((hex_value(high)? << 4) | hex_value(low)?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    let decoded = String::from_utf8(decoded).ok()?;
    Some(decoded.trim_start_matches('/').to_string())
}

pub(crate) fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub(crate) fn mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "txt" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "wasm" => "application/wasm",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

pub(crate) fn inject_live_reload(body: Vec<u8>) -> Vec<u8> {
    let mut html = String::from_utf8_lossy(&body).into_owned();
    let script = "<script>(()=>{let last='';const poll=async()=>{try{const response=await fetch('/__arc_live_reload',{cache:'no-store'});const next=await response.text();if(last&&next!==last)location.reload();last=next}catch{}setTimeout(poll,1000)};poll()})()</script>";
    if let Some(position) = html.rfind("</body>") {
        html.insert_str(position, script);
    } else {
        html.push_str(script);
    }
    html.into_bytes()
}

pub(crate) fn directory_listing(root: &Path, directory: &Path) -> String {
    let mut entries = fs::read_dir(directory)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let file_type = entry.file_type().ok()?;
            if file_type.is_symlink() {
                return None;
            }
            Some((
                entry.file_name().to_string_lossy().into_owned(),
                file_type.is_dir(),
            ))
        })
        .collect::<Vec<_>>();
    entries.sort_by_key(|left| left.0.to_lowercase());
    let relative = directory.strip_prefix(root).unwrap_or(Path::new(""));
    let parent = if relative.as_os_str().is_empty() {
        String::new()
    } else {
        "<li><a href='../'>..</a></li>".to_string()
    };
    let rows = entries
        .into_iter()
        .map(|(name, is_directory)| {
            let suffix = if is_directory { "/" } else { "" };
            let relative_url = relative.to_string_lossy().replace('\\', "/");
            let prefix = if relative_url.is_empty() {
                String::new()
            } else {
                format!("{}/", percent_encode_path(&relative_url))
            };
            let href = format!("/{prefix}{}{suffix}", percent_encode_path(&name));
            format!(
                "<li><a href=\"{href}\">{}{suffix}</a></li>",
                html_escape(&name)
            )
        })
        .collect::<String>();
    let title = if relative.is_empty() {
        "/"
    } else {
        relative.to_str().unwrap_or("/")
    };
    format!("<!doctype html><meta charset='utf-8'><title>Index of {}</title><h1>Index of {}</h1><ul>{parent}{rows}</ul>", html_escape(title), html_escape(title))
}

pub(crate) fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub(crate) const LOCAL_SERVER_IGNORED_NAMES: &[&str] =
    &["node_modules", ".git", "target", ".next", ".cache"];

pub(crate) fn build_local_server_filter(root: &Path) -> ignore::gitignore::Gitignore {
    let mut builder = ignore::gitignore::GitignoreBuilder::new(root);
    for name in LOCAL_SERVER_IGNORED_NAMES {
        let _ = builder.add_line(None, name);
    }
    builder.build().unwrap_or_else(|_| {
        ignore::gitignore::GitignoreBuilder::new(Path::new(""))
            .build()
            .expect("empty gitignore builder cannot fail")
    })
}

pub(crate) fn local_file_signature(root: &Path) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let mut pending = vec![root.to_path_buf()];
    let mut count = 0;
    while let Some(directory) = pending.pop() {
        let Ok(entries) = fs::read_dir(directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let name = entry.file_name();
            if file_type.is_dir() {
                if name
                    .to_str()
                    .map(|name| LOCAL_SERVER_IGNORED_NAMES.contains(&name))
                    .unwrap_or(false)
                {
                    continue;
                }
                pending.push(path.clone());
            }
            path.strip_prefix(root)
                .unwrap_or(&path)
                .as_os_str()
                .hash(&mut hasher);
            if let Ok(metadata) = entry.metadata() {
                metadata.len().hash(&mut hasher);
                metadata
                    .modified()
                    .unwrap_or(SystemTime::UNIX_EPOCH)
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
                    .hash(&mut hasher);
            }
            count += 1;
            if count >= 20_000 {
                // shortcut: entries past 20,000 are not in the signature, so their
                // changes do not trigger the polling reload; upgrade to an ordered
                // full-tree hash if large workspaces need live reload.
                return hasher.finish();
            }
        }
    }
    hasher.finish()
}

// ---------- Workspace file watcher ----------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::*;

    #[test]
    fn local_server_serves_files_blocks_traversal_and_reloads() {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("arc-local-server-{suffix}"));
        fs::create_dir_all(&root).unwrap();
        // Callers pass a canonical root; Windows CI temp dirs use 8.3 names (RUNNER~1).
        let root = dunce::canonicalize(&root).unwrap();
        fs::write(root.join("index.html"), "<!doctype html><body>hello</body>").unwrap();
        fs::write(root.join(".env"), "SECRET=1").unwrap();
        let server = create_local_http_server(root.clone()).unwrap();

        let page = request(server.port, "/");
        assert!(page.starts_with("HTTP/1.1 200 OK"));
        assert!(page.contains("hello"));
        assert!(page.contains("__arc_live_reload"));
        assert!(request(server.port, "/..%2Fsecret").starts_with("HTTP/1.1 403 Forbidden"));
        assert!(request(server.port, "/.env").starts_with("HTTP/1.1 403 Forbidden"));
        assert!(request_with_host(server.port, "/", "evil.example")
            .starts_with("HTTP/1.1 403 Forbidden"));
        assert!(
            request_with_host(server.port, "/", "localhost:5500").starts_with("HTTP/1.1 200 OK")
        );

        let before = request(server.port, "/__arc_live_reload")
            .split("\r\n\r\n")
            .nth(1)
            .unwrap()
            .to_string();
        fs::write(root.join("style.css"), "body { color: red; }").unwrap();
        let css = request(server.port, "/style.css");
        assert!(css.starts_with("HTTP/1.1 200 OK"));
        assert!(css.ends_with("body { color: red; }"));
        thread::sleep(Duration::from_millis(900));
        let after = request(server.port, "/__arc_live_reload")
            .split("\r\n\r\n")
            .nth(1)
            .unwrap()
            .to_string();
        assert_ne!(before, after);

        drop(server);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn frame_check_blocks_framing_headers() {
        assert!(framing_allowed(None, None));
        assert!(!framing_allowed(Some("DENY"), None));
        assert!(!framing_allowed(Some("SAMEORIGIN"), None));
        assert!(!framing_allowed(None, Some("frame-ancestors 'self'")));
        assert!(framing_allowed(None, Some("frame-ancestors *")));
        assert!(framing_allowed(
            None,
            Some("frame-ancestors tauri://localhost")
        ));
        assert!(framing_allowed(None, Some("default-src 'self'")));
    }

    #[test]
    fn local_server_encodes_file_urls() {
        assert_eq!(
            percent_encode_path("folder/a file.html"),
            "folder/a%20file.html"
        );
        assert_eq!(
            decode_url_path("/folder/a%20file.html").as_deref(),
            Some("folder/a file.html")
        );
    }
}
