#![cfg_attr(not(target_os = "windows"), allow(dead_code))]

// Windows desktop host for the Svelte bundle. prepare-windows-package.mjs
// generates site_assets.rs from compressed dist files; this module validates
// those files, serves them on loopback, and opens the browser. Request helpers
// below restrict access to local clients and prevent path traversal.

#[cfg(not(target_os = "windows"))]
compile_error!("The Neon Form Coach desktop launcher is Windows-only.");

#[path = "site_assets.rs"]
mod site_assets;

use std::io::{BufRead, BufReader, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::process::Command;
use std::thread;
use std::time::Duration;

const MAX_HEADER_BYTES: usize = 16 * 1024;
const APP_PORT: u16 = 49_731;
const APP_ID_HEADER: &str = "X-Neon-Form-Coach: NeonFormCoach";

fn main() {
    // Keep the console open after startup failures so the user can read the cause.
    if let Err(error) = run() {
        eprintln!("Neon Form Coach could not start: {error}");
        eprintln!("Press Enter to close this window.");
        let mut line = String::new();
        let _ = std::io::stdin().read_line(&mut line);
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    // Validate package contents before claiming the fixed private loopback port.
    check_embedded_app()?;
    println!("Neon Form Coach startup checks passed.");
    println!("Checking a private local address...");

    let address = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), APP_PORT);
    let listener = match TcpListener::bind(address) {
        Ok(listener) => listener,
        Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => {
            if is_existing_app(address) {
                let url = format!("http://127.0.0.1:{}/", address.port());
                println!("Neon Form Coach is already running. Opening its existing app window.");
                return open_default_browser(&url)
                    .map_err(|error| format!("Could not reopen the existing app: {error}"));
            }
            return Err(format!(
                "Local port {} is already in use by another app. Close that app and retry.",
                address.port()
            ));
        }
        Err(error) => return Err(format!("Could not open a local-only web address: {error}")),
    };
    let address = listener
        .local_addr()
        .map_err(|error| format!("Could not read the local web address: {error}"))?;
    listener
        .set_nonblocking(false)
        .map_err(|error| format!("Could not prepare the local web server: {error}"))?;

    let url = format!("http://127.0.0.1:{}/", address.port());
    println!("Starting the app at {url}");
    println!("The app is available only on this PC. Close this window to stop it.");

    let browser_url = url.clone();
    // Delay browser launch briefly so the listener is ready before navigation.
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(250));
        if let Err(error) = open_default_browser(&browser_url) {
            eprintln!("Could not open the default browser: {error}");
            eprintln!("Copy this address into your browser: {browser_url}");
        }
    });

    // Serve each local browser request on its own thread so asset transfers do
    // not block the listener from accepting the next request.
    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
                thread::spawn(move || serve(stream));
            }
            Err(error) => eprintln!("A local browser connection failed: {error}"),
        }
    }
    Ok(())
}

fn is_existing_app(address: SocketAddr) -> bool {
    // Distinguish a second launcher instance from an unrelated port collision by
    // checking the private application-identification response header.
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(1)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    let request = format!(
        "GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        address.port()
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() || !line.starts_with("HTTP/1.") {
        return false;
    }
    // Read response headers until the blank line; stop if the peer closes early.
    loop {
        line.clear();
        if reader.read_line(&mut line).is_err() || line.is_empty() || line == "\r\n" || line == "\n"
        {
            return false;
        }
        if line.split_once(':').is_some_and(|(name, value)| {
            APP_ID_HEADER
                .split_once(':')
                .is_some_and(|(expected_name, expected_value)| {
                    name.eq_ignore_ascii_case(expected_name.trim())
                        && value.trim() == expected_value.trim()
                })
        }) {
            return true;
        }
    }
}

fn check_embedded_app() -> Result<(), String> {
    // Check required runtime assets now so the user gets a build error rather
    // than a broken page after the browser opens.
    if site_assets::ASSETS.is_empty() {
        return Err("No web app files are included. Rebuild the Windows package.".into());
    }
    if site_assets::ASSETS
        .iter()
        .any(|(_, contents)| contents.is_empty())
    {
        return Err("An embedded web app file is empty. Rebuild the Windows package.".into());
    }
    if asset("index.html").is_none() {
        return Err("The app's main page is missing. Rebuild the Windows package.".into());
    }
    if asset("models/pose_landmarker_lite.task").is_none() {
        return Err("The bundled pose model is missing. Rebuild the Windows package.".into());
    }
    if !site_assets::ASSETS.iter().any(|(path, contents)| {
        path.starts_with("mediapipe/wasm/") && path.ends_with(".wasm") && !contents.is_empty()
    }) {
        return Err("The bundled pose runtime is missing. Rebuild the Windows package.".into());
    }
    for required in ["workers/pose.worker.js", "wllama/wasm/wllama.wasm"] {
        if asset(required).is_none() {
            return Err(format!(
                "A required runtime file is missing: {required}. Rebuild the Windows package."
            ));
        }
    }
    let has_speech_wasm = site_assets::ASSETS.iter().any(|(path, contents)| {
        path.starts_with("assets/") && path.ends_with(".wasm") && !contents.is_empty()
    });
    let has_voice_bank =
        asset("voice-bank/manifest.json").is_some() && asset("voice-bank/clips.pcm16").is_some();
    if !has_speech_wasm && !has_voice_bank {
        return Err(
            "The bundled local voice runtime is missing. Rebuild the Windows package.".into(),
        );
    }
    Ok(())
}

fn serve(mut stream: TcpStream) {
    // Each request passes peer, Host, method, and normalized-path gates before
    // an embedded asset can be returned.
    if !stream
        .peer_addr()
        .is_ok_and(|address| address.ip().is_loopback())
    {
        respond(
            &mut stream,
            403,
            "Forbidden",
            "text/plain; charset=utf-8",
            b"Local access only.",
            false,
            false,
        );
        return;
    }

    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err((status, message)) => {
            respond(
                &mut stream,
                status,
                reason(status),
                "text/plain; charset=utf-8",
                message.as_bytes(),
                false,
                false,
            );
            return;
        }
    };

    if !valid_host(&request.host) {
        respond(
            &mut stream,
            421,
            "Misdirected Request",
            "text/plain; charset=utf-8",
            b"Use the local app address shown in the launcher.",
            request.head_only,
            false,
        );
        return;
    }
    if request.method != "GET" && request.method != "HEAD" {
        respond(
            &mut stream,
            405,
            "Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Only GET and HEAD are supported.",
            request.head_only,
            false,
        );
        return;
    }

    let path = match normalize_path(&request.path) {
        Some(path) => path,
        None => {
            respond(
                &mut stream,
                400,
                "Bad Request",
                "text/plain; charset=utf-8",
                b"Invalid local app path.",
                request.head_only,
                false,
            );
            return;
        }
    };

    // Serve exact files; extensionless paths are SPA routes and fall back to
    // index.html, while missing file-like paths stay 404s.
    if let Some(contents) = asset(&path) {
        let content_type = content_type(&path);
        respond(
            &mut stream,
            200,
            "OK",
            content_type,
            contents,
            request.head_only,
            true,
        );
    } else if !path.rsplit('/').next().unwrap_or_default().contains('.') {
        if let Some(contents) = asset("index.html") {
            respond(
                &mut stream,
                200,
                "OK",
                "text/html; charset=utf-8",
                contents,
                request.head_only,
                true,
            );
        } else {
            respond(
                &mut stream,
                500,
                "Internal Server Error",
                "text/plain; charset=utf-8",
                b"The app page is unavailable.",
                request.head_only,
                false,
            );
        }
    } else {
        respond(
            &mut stream,
            404,
            "Not Found",
            "text/plain; charset=utf-8",
            b"App file not found.",
            request.head_only,
            false,
        );
    }
}

// Parsed subset of HTTP needed by this static asset server; request bodies are
// intentionally unused because the bundled app communicates locally in-browser.
struct Request {
    method: String,
    path: String,
    host: String,
    head_only: bool,
}

fn read_request(stream: &mut TcpStream) -> Result<Request, (u16, &'static str)> {
    // Parse only the request line and Host header, with a total byte cap to keep
    // this small static server bounded against oversized headers.
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader
        .read_line(&mut line)
        .map_err(|_| (400, "Could not read request."))?;
    if line.len() > MAX_HEADER_BYTES {
        return Err((431, "Request headers are too large."));
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().ok_or((400, "Invalid request."))?.to_owned();
    let raw_path = parts.next().ok_or((400, "Invalid request."))?.to_owned();
    let version = parts.next().ok_or((400, "Invalid request."))?;
    if !version.starts_with("HTTP/1.") {
        return Err((400, "Only HTTP/1.x requests are supported."));
    }
    let mut consumed = line.len();
    let mut host = String::new();
    // Continue through header lines until the HTTP blank-line terminator.
    loop {
        line.clear();
        let bytes = reader
            .read_line(&mut line)
            .map_err(|_| (400, "Could not read request headers."))?;
        consumed = consumed.saturating_add(bytes);
        if consumed > MAX_HEADER_BYTES {
            return Err((431, "Request headers are too large."));
        }
        if bytes == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("host") {
                host = value.trim().to_owned();
            }
        }
    }
    if host.is_empty() {
        return Err((400, "Host header is required."));
    }
    let path = raw_path.split(['?', '#']).next().unwrap_or("/").to_owned();
    Ok(Request {
        head_only: method == "HEAD",
        method,
        path,
        host,
    })
}

fn valid_host(host: &str) -> bool {
    // Accept only loopback names so an external Host value cannot reuse this server.
    let host = host.trim_matches(['[', ']']);
    let hostname = host.rsplit_once(':').map_or(host, |(name, _)| name);
    hostname.eq_ignore_ascii_case("127.0.0.1") || hostname.eq_ignore_ascii_case("localhost")
}

fn normalize_path(raw: &str) -> Option<String> {
    // Decode percent escapes before checking traversal, so encoded ``..`` and
    // Windows separators cannot bypass the asset-path boundary.
    let bytes = raw.as_bytes();
    if bytes.first() != Some(&b'/') {
        return None;
    }
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = hex(*bytes.get(index + 1)?)?;
            let low = hex(*bytes.get(index + 2)?)?;
            decoded.push((high << 4) | low);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    let decoded = String::from_utf8(decoded).ok()?;
    if decoded.contains(['\\', '\0']) || decoded.split('/').any(|segment| segment == "..") {
        return None;
    }
    let path = decoded.trim_start_matches('/');
    Some(if path.is_empty() {
        "index.html".to_owned()
    } else {
        path.to_owned()
    })
}

fn hex(byte: u8) -> Option<u8> {
    // Convert one ASCII hex digit for percent-decoding in normalize_path.
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn asset(path: &str) -> Option<&'static [u8]> {
    // Generated static table is the only source of bytes served by this process.
    site_assets::ASSETS
        .iter()
        .find(|(name, _)| *name == path)
        .map(|(_, bytes)| *bytes)
}

fn content_type(path: &str) -> &'static str {
    // Return browser MIME types, with binary as the safe default for unknown files.
    match path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "task" | "bin" => "application/octet-stream",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn respond(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    mime: &str,
    body: &[u8],
    head_only: bool,
    gzip_encoded: bool,
) {
    // HTML is revalidated on launch; hashed assets can be cached immutably.
    // HEAD sends identical headers but omits the body to match HTTP semantics.
    let cache = if status == 200 && mime == "text/html; charset=utf-8" {
        "no-cache"
    } else {
        "public, max-age=31536000, immutable"
    };
    let content_encoding = if gzip_encoded {
        "Content-Encoding: gzip\r\n"
    } else {
        ""
    };
    let headers = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\n{APP_ID_HEADER}\r\n{content_encoding}Cache-Control: {cache}\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\n\r\n",
        body.len()
    );
    if stream.write_all(headers.as_bytes()).is_err() || head_only {
        return;
    }
    let _ = stream.write_all(body);
}

fn reason(status: u16) -> &'static str {
    // Supply a short reason phrase for error paths generated by read_request.
    match status {
        400 => "Bad Request",
        431 => "Request Header Fields Too Large",
        _ => "Internal Server Error",
    }
}

fn open_default_browser(url: &str) -> Result<(), String> {
    // Windows shell dispatches the URL to the user's configured default browser.
    Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Windows could not open the default browser: {error}"))
}
