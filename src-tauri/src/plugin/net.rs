use crate::*;

#[derive(Default)]
pub(crate) struct PluginSocketState(pub(crate) Mutex<HashMap<String, Arc<PluginSocket>>>);

pub(crate) struct PluginSocket {
    pub(crate) writer: Mutex<PluginSocketConnection>,
    pub(crate) closer: PluginSocketCloser,
}

pub(crate) enum PluginSocketCloser {
    Tcp(TcpStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
    None,
}

impl PluginSocketCloser {
    fn for_connection(connection: &PluginSocketConnection) -> Self {
        match connection {
            PluginSocketConnection::Tcp(stream) => {
                stream.try_clone().map(Self::Tcp).unwrap_or(Self::None)
            }
            #[cfg(unix)]
            PluginSocketConnection::Unix(stream) => {
                stream.try_clone().map(Self::Unix).unwrap_or(Self::None)
            }
            #[cfg(windows)]
            PluginSocketConnection::Pipe(_) => Self::None,
        }
    }

    fn shutdown(&self) {
        match self {
            Self::Tcp(stream) => {
                let _ = stream.shutdown(Shutdown::Both);
            }
            #[cfg(unix)]
            Self::Unix(stream) => {
                let _ = stream.shutdown(Shutdown::Both);
            }
            Self::None => {}
        }
    }
}

pub(crate) enum PluginSocketConnection {
    Tcp(TcpStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
    #[cfg(windows)]
    Pipe(std::fs::File),
}

#[derive(Default)]
pub(crate) struct PluginHttpServerState(pub(crate) Mutex<HashMap<String, PluginHttpServer>>);

pub(crate) struct PluginHttpServer {
    pub(crate) stop: Arc<AtomicBool>,
    pub(crate) pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>>,
    pub(crate) thread: Option<JoinHandle<()>>,
    pub(crate) _active_connections: Arc<AtomicUsize>,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginSocketData {
    pub(crate) id: String,
    pub(crate) data: String,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginSocketClose {
    pub(crate) id: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PluginHttpRequestEvent {
    pub(crate) id: String,
    pub(crate) request_id: String,
    pub(crate) method: String,
    pub(crate) url: String,
    pub(crate) headers: HashMap<String, String>,
    pub(crate) body: Vec<u8>,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginHttpServerInfo {
    pub(crate) id: String,
    pub(crate) url: String,
}

pub(crate) static PLUGIN_SOCKET_COUNTER: AtomicU64 = AtomicU64::new(0);
pub(crate) static PLUGIN_HTTP_COUNTER: AtomicU64 = AtomicU64::new(0);
pub(crate) static PLUGIN_REQUEST_COUNTER: AtomicU64 = AtomicU64::new(0);

impl Drop for PluginHttpServerState {
    fn drop(&mut self) {
        let Ok(servers) = self.0.get_mut() else {
            return;
        };
        for (_, mut server) in servers.drain() {
            server.stop.store(true, Ordering::Relaxed);
            if let Some(thread) = server.thread.take() {
                let _ = thread.join();
            }
        }
    }
}

#[tauri::command(async)]
pub(crate) fn plugin_socket_connect(
    app: tauri::AppHandle,
    state: State<'_, PluginSocketState>,
    plugin_id: String,
    transport: String,
    target: String,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    let id = format!(
        "{plugin_id}-{}-{}",
        now_millis(),
        PLUGIN_SOCKET_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(10_000));
    let (connection, reader): (PluginSocketConnection, Box<dyn Read + Send>) = match transport
        .as_str()
    {
        "tcp" => {
            let address = target
                .to_socket_addrs()
                .map_err(|error| error.to_string())?
                .next()
                .ok_or_else(|| "Could not resolve address.".to_string())?;
            let stream =
                TcpStream::connect_timeout(&address, timeout).map_err(|error| error.to_string())?;
            let reader = stream.try_clone().map_err(|error| error.to_string())?;
            (PluginSocketConnection::Tcp(stream), Box::new(reader))
        }
        "unix" => {
            #[cfg(unix)]
            {
                let stream = std::os::unix::net::UnixStream::connect(&target)
                    .map_err(|error| error.to_string())?;
                let reader = stream.try_clone().map_err(|error| error.to_string())?;
                (PluginSocketConnection::Unix(stream), Box::new(reader))
            }
            #[cfg(not(unix))]
            {
                return Err("Unix-domain sockets are not supported on this platform.".to_string());
            }
        }
        "pipe" => {
            #[cfg(windows)]
            {
                let file = std::fs::OpenOptions::new()
                    .read(true)
                    .write(true)
                    .open(format!(r"\\.\pipe\{target}"))
                    .map_err(|error| error.to_string())?;
                let reader = file.try_clone().map_err(|error| error.to_string())?;
                (PluginSocketConnection::Pipe(file), Box::new(reader))
            }
            #[cfg(not(windows))]
            {
                return Err("Named pipes are only supported on Windows.".to_string());
            }
        }
        _ => return Err(format!("Unsupported socket transport: {transport}")),
    };
    state.0.lock().map_err(|error| error.to_string())?.insert(
        id.clone(),
        Arc::new(PluginSocket {
            closer: PluginSocketCloser::for_connection(&connection),
            writer: Mutex::new(connection),
        }),
    );
    let read_id = id.clone();
    std::thread::spawn(move || {
        let mut reader = reader;
        let mut buffer = [0_u8; 16 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => {
                    if app
                        .emit(
                            "plugin-socket-data",
                            PluginSocketData {
                                id: read_id.clone(),
                                data: base64::engine::general_purpose::STANDARD
                                    .encode(&buffer[..length]),
                            },
                        )
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }
        let _ = app.emit(
            "plugin-socket-close",
            PluginSocketClose {
                id: read_id.clone(),
            },
        );
        if let Some(state) = app.try_state::<PluginSocketState>() {
            if let Ok(mut sockets) = state.0.lock() {
                sockets.remove(&read_id);
            }
        }
    });
    Ok(id)
}

#[tauri::command(async)]
pub(crate) fn plugin_socket_write(
    state: State<'_, PluginSocketState>,
    id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let socket = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "Socket is not connected.".to_string())?;
    let mut socket = socket.writer.lock().map_err(|error| error.to_string())?;
    match &mut *socket {
        PluginSocketConnection::Tcp(stream) => {
            stream.write_all(&data).map_err(|error| error.to_string())
        }
        #[cfg(unix)]
        PluginSocketConnection::Unix(stream) => {
            stream.write_all(&data).map_err(|error| error.to_string())
        }
        #[cfg(windows)]
        PluginSocketConnection::Pipe(file) => {
            file.write_all(&data).map_err(|error| error.to_string())
        }
    }
}

#[tauri::command(async)]
pub(crate) fn plugin_socket_close(
    state: State<'_, PluginSocketState>,
    id: String,
) -> Result<(), String> {
    let socket = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&id);
    if let Some(socket) = socket {
        socket.closer.shutdown();
    }
    Ok(())
}

const DEFAULT_REPLY_TIMEOUT_SECS: u64 = 30;
const MAX_REPLY_TIMEOUT_SECS: u64 = 900;

pub(crate) fn handle_plugin_http_connection(
    app: tauri::AppHandle,
    server_id: String,
    pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>>,
    mut stream: TcpStream,
    loopback: bool,
    reply_timeout: Duration,
) {
    let Ok((method, url, headers, body)) = read_http_request(&mut stream) else {
        return;
    };
    if !plugin_http_host_allowed(loopback, &headers) {
        let _ = write_http_response(
            &mut stream,
            HttpReply {
                status: 403,
                headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
                body: b"Host is not allowed.".to_vec(),
            },
        );
        return;
    }
    let request_id = format!(
        "request-{}",
        PLUGIN_REQUEST_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let (sender, receiver) = channel();
    if let Ok(mut waiting) = pending.lock() {
        waiting.insert(request_id.clone(), sender);
    }
    let _ = app.emit(
        "plugin-http-request",
        PluginHttpRequestEvent {
            id: server_id.clone(),
            request_id: request_id.clone(),
            method,
            url,
            headers,
            body,
        },
    );
    let reply = receiver
        .recv_timeout(reply_timeout)
        .unwrap_or_else(|_| HttpReply {
            status: 504,
            headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
            body: b"Plugin HTTP handler timed out.".to_vec(),
        });
    if let Ok(mut waiting) = pending.lock() {
        waiting.remove(&request_id);
    }
    let _ = write_http_response(&mut stream, reply);
}

#[tauri::command(async)]
pub(crate) fn plugin_http_server_start(
    app: tauri::AppHandle,
    state: State<'_, PluginHttpServerState>,
    plugin_id: String,
    host: String,
    port: u16,
    reply_timeout_secs: Option<u64>,
) -> Result<PluginHttpServerInfo, String> {
    let reply_timeout = Duration::from_secs(
        reply_timeout_secs
            .unwrap_or(DEFAULT_REPLY_TIMEOUT_SECS)
            .clamp(1, MAX_REPLY_TIMEOUT_SECS),
    );
    let listener = TcpListener::bind((host.as_str(), port)).map_err(|error| error.to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    let local_addr = listener.local_addr().map_err(|error| error.to_string())?;
    let port = local_addr.port();
    let loopback = local_addr.ip().is_loopback();
    let id = format!(
        "{plugin_id}-{}-{}",
        now_millis(),
        PLUGIN_HTTP_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let stop = Arc::new(AtomicBool::new(false));
    let pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let thread_stop = stop.clone();
    let thread_pending = pending.clone();
    let thread_id = id.clone();
    let active_connections = Arc::new(AtomicUsize::new(0));
    let thread_connections = Arc::clone(&active_connections);
    let thread = std::thread::spawn(move || {
        while !thread_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    if stream.set_nonblocking(false).is_err() {
                        continue;
                    }
                    let Some(slot) = acquire_connection_slot(&thread_connections) else {
                        let _ = write_http_response(
                            &mut stream,
                            HttpReply {
                                status: 503,
                                headers: HashMap::from([(
                                    "content-type".to_string(),
                                    "text/plain".to_string(),
                                )]),
                                body: b"Too many concurrent requests.".to_vec(),
                            },
                        );
                        continue;
                    };
                    let app = app.clone();
                    let server_id = thread_id.clone();
                    let pending = thread_pending.clone();
                    std::thread::spawn(move || {
                        let _slot = slot;
                        handle_plugin_http_connection(
                            app,
                            server_id,
                            pending,
                            stream,
                            loopback,
                            reply_timeout,
                        )
                    });
                }
                Err(ref error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(_) => break,
            }
        }
    });
    state.0.lock().map_err(|error| error.to_string())?.insert(
        id.clone(),
        PluginHttpServer {
            stop,
            pending,
            thread: Some(thread),
            _active_connections: active_connections,
        },
    );
    Ok(PluginHttpServerInfo {
        url: format!("http://{host}:{port}"),
        id,
    })
}

#[tauri::command(async)]
pub(crate) fn plugin_http_respond(
    state: State<'_, PluginHttpServerState>,
    id: String,
    request_id: String,
    status: u16,
    headers: Option<HashMap<String, String>>,
    body: Vec<u8>,
) -> Result<(), String> {
    let reply = HttpReply {
        status,
        headers: headers.unwrap_or_default(),
        body,
    };
    let servers = state.0.lock().map_err(|error| error.to_string())?;
    let server = servers
        .get(&id)
        .ok_or_else(|| "HTTP server is not running.".to_string())?;
    let sender = server
        .pending
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&request_id)
        .ok_or_else(|| "HTTP request is no longer pending.".to_string())?;
    sender.send(reply).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub(crate) fn plugin_http_server_stop(
    state: State<'_, PluginHttpServerState>,
    id: String,
) -> Result<(), String> {
    let server = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&id);
    if let Some(mut server) = server {
        server.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = server.thread.take() {
            let _ = thread.join();
        }
    }
    Ok(())
}

pub(crate) const PLUGIN_SECRET_SERVICE: &str = "dev.arc.ide.plugins";

pub(crate) fn plugin_secret_entry(plugin_id: &str, key: &str) -> Result<keyring::Entry, String> {
    if plugin_id.trim().is_empty() || key.trim().is_empty() {
        return Err("Plugin secret ID and key must not be empty.".to_string());
    }
    if plugin_id.len() > 128 || key.len() > 256 {
        return Err("Plugin secret ID or key is too long.".to_string());
    }
    let username = format!("{plugin_id}:{key}");
    keyring::Entry::new(PLUGIN_SECRET_SERVICE, &username)
        .map_err(|error| format!("OS credential store is unavailable: {error}"))
}

#[tauri::command(async)]
pub(crate) fn plugin_secret_set(
    plugin_id: String,
    key: String,
    value: String,
) -> Result<(), String> {
    plugin_secret_entry(&plugin_id, &key)?
        .set_password(&value)
        .map_err(|error| format!("Could not store plugin secret: {error}"))
}

#[tauri::command(async)]
pub(crate) fn plugin_secret_get(plugin_id: String, key: String) -> Result<Option<String>, String> {
    match plugin_secret_entry(&plugin_id, &key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("Could not read plugin secret: {error}")),
    }
}

#[tauri::command(async)]
pub(crate) fn plugin_secret_delete(plugin_id: String, key: String) -> Result<(), String> {
    match plugin_secret_entry(&plugin_id, &key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Could not delete plugin secret: {error}")),
    }
}

pub(crate) fn plugin_http_host_allowed(loopback: bool, headers: &HashMap<String, String>) -> bool {
    !loopback
        || headers
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case("host"))
            .is_some_and(|(_, value)| allowed_local_host(value))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_plugin_servers_check_the_host_header() {
        let headers = |host: &str| HashMap::from([("Host".to_string(), host.to_string())]);
        assert!(plugin_http_host_allowed(true, &headers("127.0.0.1:8080")));
        assert!(plugin_http_host_allowed(true, &headers("localhost")));
        assert!(plugin_http_host_allowed(true, &headers("[::1]:9000")));
        assert!(!plugin_http_host_allowed(
            true,
            &headers("evil.example:8080")
        ));
        assert!(!plugin_http_host_allowed(true, &HashMap::new()));
        assert!(plugin_http_host_allowed(false, &headers("evil.example")));
    }
}
