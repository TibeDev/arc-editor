use crate::*;

pub(crate) struct HttpReply {
    pub(crate) status: u16,
    pub(crate) headers: HashMap<String, String>,
    pub(crate) body: Vec<u8>,
}

/// Upper bound on concurrently handled HTTP connections per embedded server.
pub(crate) const MAX_SERVER_CONNECTIONS: usize = 64;

pub(crate) struct ConnectionSlot(pub(crate) Arc<AtomicUsize>);

impl Drop for ConnectionSlot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

pub(crate) fn acquire_connection_slot(active: &Arc<AtomicUsize>) -> Option<ConnectionSlot> {
    if active.fetch_add(1, Ordering::AcqRel) >= MAX_SERVER_CONNECTIONS {
        active.fetch_sub(1, Ordering::AcqRel);
        return None;
    }
    Some(ConnectionSlot(Arc::clone(active)))
}

pub(crate) type HttpRequestParts = (String, String, HashMap<String, String>, Vec<u8>);

pub(crate) fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequestParts, String> {
    const MAX_HTTP_BODY: usize = 16 * 1024 * 1024;
    stream
        .set_read_timeout(Some(Duration::from_secs(15)))
        .map_err(|error| error.to_string())?;
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 4096];
    let header_end = loop {
        let length = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if length == 0 {
            return Err("Connection closed before request headers.".to_string());
        }
        buffer.extend_from_slice(&chunk[..length]);
        if let Some(index) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            break index + 4;
        }
        if buffer.len() > 64 * 1024 {
            return Err("Request headers are too large.".to_string());
        }
    };
    let header_text = String::from_utf8_lossy(&buffer[..header_end]).into_owned();
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().unwrap_or_default();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET").to_string();
    let url = parts.next().unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            headers.insert(key.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_HTTP_BODY {
        let _ = write_http_response(
            stream,
            HttpReply {
                status: 413,
                headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
                body: b"Request body is too large.".to_vec(),
            },
        );
        return Err("Request body is too large.".to_string());
    }
    let mut body = buffer[header_end..].to_vec();
    while body.len() < content_length {
        let length = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if length == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..length]);
    }
    body.truncate(content_length);
    Ok((method, url, headers, body))
}

pub(crate) fn http_reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        201 => "Created",
        202 => "Accepted",
        204 => "No Content",
        301 => "Moved Permanently",
        302 => "Found",
        304 => "Not Modified",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        504 => "Gateway Timeout",
        _ => "OK",
    }
}

pub(crate) fn write_http_response(stream: &mut TcpStream, reply: HttpReply) -> Result<(), String> {
    let mut headers = reply.headers;
    headers
        .entry("content-length".to_string())
        .or_insert_with(|| reply.body.len().to_string());
    let mut response = format!(
        "HTTP/1.1 {} {}\r\n",
        reply.status,
        http_reason(reply.status)
    );
    for (key, value) in &headers {
        response.push_str(&format!("{key}: {value}\r\n"));
    }
    response.push_str("connection: close\r\n\r\n");
    stream
        .write_all(response.as_bytes())
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&reply.body)
        .map_err(|error| error.to_string())
}

pub(crate) fn allowed_local_host(value: &str) -> bool {
    let host = value.trim().to_ascii_lowercase();
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.chars().all(|character| character.is_ascii_digit()) => name,
        _ => host.as_str(),
    };
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

/// Content type for a static file served by the preview and remote servers.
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounds_concurrent_server_connections() {
        let active = Arc::new(AtomicUsize::new(0));
        let slots: Vec<_> = (0..MAX_SERVER_CONNECTIONS)
            .map(|_| acquire_connection_slot(&active).expect("slot available"))
            .collect();
        assert!(acquire_connection_slot(&active).is_none());
        drop(slots);
        assert!(acquire_connection_slot(&active).is_some());
    }

    #[test]
    fn maps_http_reason_phrases() {
        assert_eq!(http_reason(200), "OK");
        assert_eq!(http_reason(404), "Not Found");
        assert_eq!(http_reason(413), "Payload Too Large");
        assert_eq!(http_reason(500), "Internal Server Error");
    }

    #[test]
    fn rejects_oversize_http_bodies_with_413() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(
                stream,
                "POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n",
                17 * 1024 * 1024
            )
            .unwrap();
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            response
        });
        let (mut server, _) = listener.accept().unwrap();
        assert!(read_http_request(&mut server).is_err());
        drop(server);
        assert!(client
            .join()
            .unwrap()
            .starts_with("HTTP/1.1 413 Payload Too Large"));
    }

    #[test]
    fn accepted_streams_block_after_nonblocking_accept() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            thread::sleep(Duration::from_millis(150));
            stream.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
        });
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut stream = loop {
            match listener.accept() {
                Ok((stream, _)) => break stream,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    assert!(Instant::now() < deadline);
                    thread::sleep(Duration::from_millis(10));
                }
                Err(error) => panic!("{error}"),
            }
        };
        stream.set_nonblocking(false).unwrap();
        let mut buffer = [0_u8; 18];
        stream.read_exact(&mut buffer).unwrap();
        assert_eq!(&buffer, b"GET / HTTP/1.1\r\n\r\n");
        client.join().unwrap();
    }
}
