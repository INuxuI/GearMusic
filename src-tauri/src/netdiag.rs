//! Native network diagnostics used by the connectivity screen and the
//! offline-support dump.
//!
//! The Electron build ran these checks in the main process (Node `dns`, `net`,
//! `tls`, `https` and `tracert`). Keeping them native means the browser's CORS
//! and certificate rules cannot hide a broken link, and the same evidence
//! (resolved address, TCP reachability, TLS certificate, traceroute) is
//! available in the Tauri build.

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::CryptoProvider;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use serde::Serialize;
use std::io::Read;
use std::net::{TcpStream, ToSocketAddrs};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

const MAX_HOSTS: usize = 5;
const MAX_TRACE_HOPS: usize = 12;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const CONTROL_TIMEOUT: Duration = Duration::from_secs(6);
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
const TRACE_TIMEOUT: Duration = Duration::from_secs(30);
const TRACE_MAX_BYTES: usize = 16 * 1024;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MainNetResult {
    dns: Vec<DnsCheck>,
    tcp: Vec<TcpCheck>,
    tls: Vec<TlsCheck>,
    controls: Vec<ControlCheck>,
    trace: Option<TraceResult>,
    platform: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct DnsCheck {
    host: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    addresses: Option<Vec<String>>,
    ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct TcpCheck {
    host: String,
    port: u16,
    ok: bool,
    ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct TlsCheck {
    host: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    protocol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    authorized: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    issuer: Option<String>,
    ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct ControlCheck {
    name: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct TraceResult {
    host: String,
    ok: bool,
    hops: Vec<String>,
    ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetProbeResult {
    internet: bool,
    youtube: bool,
    youtube_failure: Option<String>,
    country: Option<String>,
}

#[tauri::command]
pub async fn diagnose_network(hosts: Vec<String>) -> MainNetResult {
    let hosts = sanitize_hosts(hosts);
    tauri::async_runtime::spawn_blocking(move || run_diagnose(hosts))
        .await
        .unwrap_or_else(|_| MainNetResult {
            platform: platform_label(),
            ..Default::default()
        })
}

#[tauri::command]
pub async fn probe_network() -> NetProbeResult {
    tauri::async_runtime::spawn_blocking(run_probe)
        .await
        .unwrap_or_else(|_| NetProbeResult {
            internet: false,
            youtube: false,
            youtube_failure: Some("blocked".into()),
            country: None,
        })
}

fn sanitize_hosts(hosts: Vec<String>) -> Vec<String> {
    hosts
        .into_iter()
        .filter(|host| valid_host(host))
        .take(MAX_HOSTS)
        .collect()
}

fn valid_host(host: &str) -> bool {
    if host.is_empty() || host.len() > 253 {
        return false;
    }
    let bytes = host.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() || !bytes[bytes.len() - 1].is_ascii_alphanumeric() {
        return false;
    }
    bytes
        .iter()
        .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'.' || *byte == b'-')
}

fn run_diagnose(hosts: Vec<String>) -> MainNetResult {
    let trace_host = hosts.first().cloned();

    let dns_handles: Vec<_> = hosts
        .iter()
        .cloned()
        .map(|host| std::thread::spawn(move || check_dns(&host)))
        .collect();
    let tcp_handles: Vec<_> = hosts
        .iter()
        .cloned()
        .map(|host| std::thread::spawn(move || check_tcp(&host)))
        .collect();
    let tls_handles: Vec<_> = hosts
        .iter()
        .cloned()
        .map(|host| std::thread::spawn(move || check_tls(&host)))
        .collect();
    let controls_handle = std::thread::spawn(check_controls);
    let trace_handle = trace_host.map(|host| std::thread::spawn(move || check_trace(&host)));

    MainNetResult {
        dns: dns_handles
            .into_iter()
            .map(|handle| handle.join().unwrap_or_default())
            .collect(),
        tcp: tcp_handles
            .into_iter()
            .map(|handle| handle.join().unwrap_or_default())
            .collect(),
        tls: tls_handles
            .into_iter()
            .map(|handle| handle.join().unwrap_or_default())
            .collect(),
        controls: controls_handle.join().unwrap_or_default(),
        trace: trace_handle.map(|handle| handle.join().unwrap_or_default()),
        platform: platform_label(),
    }
}

fn check_dns(host: &str) -> DnsCheck {
    let start = Instant::now();
    match (host, 443u16).to_socket_addrs() {
        Ok(addresses) => {
            let mut ips: Vec<String> = Vec::new();
            for address in addresses {
                let ip = address.ip().to_string();
                if !ips.contains(&ip) {
                    ips.push(ip);
                }
            }
            DnsCheck {
                host: host.to_string(),
                ok: !ips.is_empty(),
                addresses: if ips.is_empty() { None } else { Some(ips) },
                ms: elapsed_ms(start),
                error: None,
            }
        }
        Err(err) => DnsCheck {
            host: host.to_string(),
            ok: false,
            addresses: None,
            ms: elapsed_ms(start),
            error: Some(short_error(err)),
        },
    }
}

fn check_tcp(host: &str) -> TcpCheck {
    let start = Instant::now();
    let result = (|| -> Result<(), String> {
        let addresses = (host, 443u16)
            .to_socket_addrs()
            .map_err(short_error)?
            .collect::<Vec<_>>();
        if addresses.is_empty() {
            return Err("no address".into());
        }
        let deadline = Instant::now() + CONNECT_TIMEOUT;
        let mut last_error = String::from("timed out");
        for address in addresses {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(last_error);
            }
            match TcpStream::connect_timeout(&address, remaining) {
                Ok(stream) => {
                    let _ = stream.shutdown(std::net::Shutdown::Both);
                    return Ok(());
                }
                Err(err) => last_error = short_error(err),
            }
        }
        Err(last_error)
    })();

    TcpCheck {
        host: host.to_string(),
        port: 443,
        ok: result.is_ok(),
        ms: elapsed_ms(start),
        error: result.err(),
    }
}

fn check_tls(host: &str) -> TlsCheck {
    let start = Instant::now();
    match tls_probe(host) {
        Ok((protocol, authorized, subject, issuer)) => TlsCheck {
            host: host.to_string(),
            ok: true,
            protocol,
            authorized,
            subject,
            issuer,
            ms: elapsed_ms(start),
            error: None,
        },
        Err(err) => TlsCheck {
            host: host.to_string(),
            ok: false,
            protocol: None,
            authorized: None,
            subject: None,
            issuer: None,
            ms: elapsed_ms(start),
            error: Some(short_error(err)),
        },
    }
}

fn tls_probe(
    host: &str,
) -> Result<(Option<String>, Option<bool>, Option<String>, Option<String>), String> {
    let address = (host, 443u16)
        .to_socket_addrs()
        .map_err(short_error)?
        .next()
        .ok_or_else(|| "no address".to_string())?;
    let socket = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(short_error)?;
    let _ = socket.set_read_timeout(Some(CONNECT_TIMEOUT));
    let _ = socket.set_write_timeout(Some(CONNECT_TIMEOUT));

    let provider = crypto_provider();
    let config = rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .map_err(short_error)?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(AcceptAny {
            schemes: provider
                .signature_verification_algorithms
                .supported_schemes(),
        }))
        .with_no_client_auth();
    let server_name = ServerName::try_from(host.to_string()).map_err(short_error)?;
    let connection = rustls::ClientConnection::new(Arc::new(config), server_name.clone())
        .map_err(short_error)?;
    let mut stream = rustls::StreamOwned::new(connection, socket);
    stream
        .conn
        .complete_io(&mut stream.sock)
        .map_err(short_error)?;

    let protocol = stream.conn.protocol_version().map(protocol_name);
    let certificates = stream
        .conn
        .peer_certificates()
        .map(|certs| certs.to_vec())
        .unwrap_or_default();
    let (subject, issuer) = certificates.first().map(cert_names).unwrap_or((None, None));
    let authorized = if certificates.is_empty() {
        None
    } else {
        rustls_platform_verifier::Verifier::new(provider.clone())
            .ok()
            .map(|verifier| {
                verifier
                    .verify_server_cert(
                        &certificates[0],
                        &certificates[1..],
                        &server_name,
                        &[],
                        UnixTime::now(),
                    )
                    .is_ok()
            })
    };

    Ok((protocol, authorized, subject, issuer))
}

fn crypto_provider() -> Arc<CryptoProvider> {
    CryptoProvider::get_default()
        .cloned()
        .unwrap_or_else(|| Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
}

fn protocol_name(version: rustls::ProtocolVersion) -> String {
    match version {
        rustls::ProtocolVersion::TLSv1_3 => "TLSv1.3".into(),
        rustls::ProtocolVersion::TLSv1_2 => "TLSv1.2".into(),
        other => format!("{other:?}"),
    }
}

fn cert_names(certificate: &CertificateDer<'_>) -> (Option<String>, Option<String>) {
    let Ok((_, parsed)) = x509_parser::parse_x509_certificate(certificate.as_ref()) else {
        return (None, None);
    };
    let subject = parsed
        .subject()
        .iter_common_name()
        .next()
        .and_then(|name| name.as_str().ok())
        .map(str::to_string);
    let issuer = parsed
        .issuer()
        .iter_organization()
        .next()
        .and_then(|name| name.as_str().ok())
        .or_else(|| {
            parsed
                .issuer()
                .iter_common_name()
                .next()
                .and_then(|name| name.as_str().ok())
        })
        .map(str::to_string);
    (subject, issuer)
}

#[derive(Debug)]
struct AcceptAny {
    schemes: Vec<SignatureScheme>,
}

impl ServerCertVerifier for AcceptAny {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _certificate: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _certificate: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.schemes.clone()
    }
}

fn check_controls() -> Vec<ControlCheck> {
    let client = control_client();
    vec![
        check_control(&client, "google", "https://www.google.com/generate_204"),
        check_control(
            &client,
            "cloudflare",
            "https://cloudflare.com/cdn-cgi/trace",
        ),
    ]
}

fn control_client() -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(CONTROL_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn check_control(client: &reqwest::blocking::Client, name: &str, url: &str) -> ControlCheck {
    let start = Instant::now();
    match client
        .get(url)
        .header("user-agent", "gearmusic-connectivity/1.0")
        .send()
    {
        Ok(response) => {
            let status = response.status().as_u16();
            let detail = if name == "cloudflare" && status == 200 {
                response
                    .text()
                    .ok()
                    .and_then(|body| cloudflare_detail(&body))
            } else {
                None
            };
            ControlCheck {
                name: name.to_string(),
                ok: status < 400,
                status: Some(status),
                detail,
                ms: elapsed_ms(start),
                error: None,
            }
        }
        Err(err) => ControlCheck {
            name: name.to_string(),
            ok: false,
            status: None,
            detail: None,
            ms: elapsed_ms(start),
            error: Some(short_error(err)),
        },
    }
}

fn cloudflare_detail(body: &str) -> Option<String> {
    let ip = body
        .lines()
        .find_map(|line| line.strip_prefix("ip="))
        .map(str::trim);
    let location = body
        .lines()
        .find_map(|line| line.strip_prefix("loc="))
        .map(str::trim);
    match (ip, location) {
        (Some(ip), Some(location)) => Some(format!("ip {} à {}", mask_ip(ip), location)),
        (Some(ip), None) => Some(format!("ip {}", mask_ip(ip))),
        (None, Some(location)) => Some(location.to_string()),
        (None, None) => None,
    }
}

fn mask_ip(ip: &str) -> String {
    let parts = ip.split('.').collect::<Vec<_>>();
    if parts.len() == 4 && parts.iter().all(|part| part.parse::<u8>().is_ok()) {
        return format!("{}.{}.x.x", parts[0], parts[1]);
    }
    if ip.contains(':') {
        let parts = ip.split(':').collect::<Vec<_>>();
        return format!(
            "{}:{}:x:x",
            parts.first().copied().unwrap_or("x"),
            parts.get(1).copied().unwrap_or("x")
        );
    }
    "x".into()
}

fn check_trace(host: &str) -> TraceResult {
    let start = Instant::now();
    let mut command = if cfg!(windows) {
        let mut command = Command::new("tracert");
        command.args(["-d", "-w", "1000", "-h", &MAX_TRACE_HOPS.to_string(), host]);
        command
    } else {
        let mut command = Command::new("traceroute");
        command.args([
            "-n",
            "-w",
            "1",
            "-q",
            "1",
            "-m",
            &MAX_TRACE_HOPS.to_string(),
            host,
        ]);
        command
    };
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(err) => {
            return TraceResult {
                host: host.to_string(),
                ok: false,
                hops: Vec::new(),
                ms: elapsed_ms(start),
                error: Some(if err.kind() == std::io::ErrorKind::NotFound {
                    "traceroute not installed".into()
                } else {
                    short_error(err)
                }),
            };
        }
    };

    let stdout = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut buffer = Vec::new();
        if let Some(mut stdout) = stdout {
            let mut chunk = [0u8; 2048];
            loop {
                match stdout.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(read) => {
                        if buffer.len() < TRACE_MAX_BYTES {
                            let take = read.min(TRACE_MAX_BYTES - buffer.len());
                            buffer.extend_from_slice(&chunk[..take]);
                        }
                    }
                    Err(_) => break,
                }
            }
        }
        buffer
    });

    let deadline = Instant::now() + TRACE_TIMEOUT;
    let mut timed_out = false;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() >= deadline {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(_) => break,
        }
    }

    let output = reader.join().unwrap_or_default();
    let hops = parse_trace(&String::from_utf8_lossy(&output));
    TraceResult {
        host: host.to_string(),
        ok: !hops.is_empty(),
        hops,
        ms: elapsed_ms(start),
        error: if timed_out {
            Some("timed out".into())
        } else {
            None
        },
    }
}

fn parse_trace(stdout: &str) -> Vec<String> {
    stdout
        .lines()
        .map(|line| line.trim().chars().take(160).collect::<String>())
        .filter(|line| !line.is_empty())
        .filter(|line| !is_trace_header(line))
        .take(MAX_TRACE_HOPS + 2)
        .collect()
}

fn is_trace_header(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.starts_with("traceroute to")
        || lower.starts_with("tracepath")
        || lower.starts_with("tracing route")
        || lower.starts_with("over a maximum")
        || lower.starts_with("détermination")
        || lower.starts_with("determination")
}

fn run_probe() -> NetProbeResult {
    let client = reqwest::blocking::Client::builder()
        .timeout(PROBE_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new());
    let google = probe(&client, "https://www.google.com/generate_204", false);
    let cloudflare = probe(&client, "https://cloudflare.com/cdn-cgi/trace", true);
    let youtube = probe(&client, "https://www.youtube.com/generate_204", false);

    let internet = google.status == Some(204) || cloudflare.status == Some(200);
    let youtube_ok = youtube.status == Some(204);
    let youtube_failure = if youtube_ok {
        None
    } else if youtube.error.as_deref() == Some("timeout") {
        Some("timeout".to_string())
    } else {
        Some("blocked".to_string())
    };
    let country = if cloudflare.status == Some(200) {
        cloudflare
            .body
            .as_deref()
            .and_then(|body| body.lines().find_map(|line| line.strip_prefix("loc=")))
            .map(str::trim)
            .filter(|location| location.len() == 2)
            .map(str::to_string)
    } else {
        None
    };

    NetProbeResult {
        internet,
        youtube: youtube_ok,
        youtube_failure,
        country,
    }
}

struct ProbeOutcome {
    status: Option<u16>,
    body: Option<String>,
    error: Option<String>,
}

fn probe(client: &reqwest::blocking::Client, url: &str, read_body: bool) -> ProbeOutcome {
    match client.get(url).send() {
        Ok(response) => {
            let status = Some(response.status().as_u16());
            let body = if read_body {
                response
                    .text()
                    .ok()
                    .map(|text| text.chars().take(2048).collect())
            } else {
                None
            };
            ProbeOutcome {
                status,
                body,
                error: None,
            }
        }
        Err(err) => ProbeOutcome {
            status: None,
            body: None,
            error: Some(if err.is_timeout() {
                "timeout".into()
            } else {
                "failed".into()
            }),
        },
    }
}

fn platform_label() -> String {
    let os = match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        other => other,
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "ia32",
        other => other,
    };
    format!("{os} {arch}")
}

fn elapsed_ms(start: Instant) -> u64 {
    start.elapsed().as_millis() as u64
}

fn short_error(err: impl std::fmt::Display) -> String {
    err.to_string().chars().take(120).collect()
}
