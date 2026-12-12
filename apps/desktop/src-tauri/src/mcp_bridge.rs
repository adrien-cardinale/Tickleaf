use std::collections::HashMap;
use std::convert::Infallible;
use std::io::ErrorKind;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use http_body_util::{BodyExt, Full, LengthLimitError, Limited};
use hyper::body::{Bytes, Incoming};
use hyper::header::{HeaderValue, ALLOW, AUTHORIZATION, CONTENT_LENGTH, CONTENT_TYPE, ORIGIN};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use hyper_util::server::graceful::GracefulShutdown;
use serde::Serialize;
use subtle::ConstantTimeEq;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

const MCP_REQUEST_EVENT: &str = "tickleaf://mcp-request";
const MCP_PATH: &str = "/mcp";
const MAX_BODY_BYTES: usize = 1024 * 1024;
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(30);
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);
const LOOPBACK_HOSTS: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

type HttpResponse = Response<Full<Bytes>>;

struct WebviewResponse {
    status: u16,
    body: Option<String>,
}

#[derive(Default)]
struct PendingRequests {
    accepting: bool,
    next_id: u64,
    senders: HashMap<String, oneshot::Sender<WebviewResponse>>,
}

struct RunningServer {
    shutdown: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

struct RequestContext {
    app: AppHandle,
    token: String,
    pending: Arc<Mutex<PendingRequests>>,
}

#[derive(Default)]
pub struct McpBridge {
    server: tokio::sync::Mutex<Option<RunningServer>>,
    pending: Arc<Mutex<PendingRequests>>,
}

#[derive(Clone, Serialize)]
struct McpRequestEvent {
    id: String,
    body: String,
}

impl McpBridge {
    fn set_accepting(&self, accepting: bool) {
        let mut pending = self.pending.lock().unwrap();
        pending.accepting = accepting;
        if !accepting {
            pending.senders.clear();
        }
    }

    fn take_sender(&self, id: &str) -> Option<oneshot::Sender<WebviewResponse>> {
        self.pending.lock().unwrap().senders.remove(id)
    }
}

impl RequestContext {
    fn register(&self) -> Option<(String, oneshot::Receiver<WebviewResponse>)> {
        let mut pending = self.pending.lock().unwrap();
        if !pending.accepting {
            return None;
        }
        pending.next_id += 1;
        let id = format!("mcp-{}", pending.next_id);
        let (sender, receiver) = oneshot::channel();
        pending.senders.insert(id.clone(), sender);
        Some((id, receiver))
    }

    fn forget(&self, id: &str) {
        self.pending.lock().unwrap().senders.remove(id);
    }
}

fn error_response(status: StatusCode, message: &str) -> HttpResponse {
    let body = serde_json::json!({ "error": message }).to_string();
    let mut response = Response::new(Full::new(Bytes::from(body)));
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    response
}

fn method_not_allowed() -> HttpResponse {
    let mut response = error_response(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
    response
        .headers_mut()
        .insert(ALLOW, HeaderValue::from_static("POST"));
    response
}

fn webview_response(reply: WebviewResponse) -> HttpResponse {
    let Ok(status) = StatusCode::from_u16(reply.status) else {
        return error_response(StatusCode::INTERNAL_SERVER_ERROR, "invalid status");
    };
    let mut response = Response::new(Full::new(Bytes::from(
        reply.body.clone().unwrap_or_default(),
    )));
    *response.status_mut() = status;
    if reply.body.is_some() {
        response
            .headers_mut()
            .insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    }
    response
}

fn origin_host(origin: &str) -> Option<&str> {
    let (_, rest) = origin.split_once("://")?;
    let authority = rest.split('/').next()?;
    if authority.starts_with('[') {
        let end = authority.find(']')?;
        return Some(&authority[..=end]);
    }
    authority.split(':').next()
}

fn is_origin_allowed(request: &Request<Incoming>) -> bool {
    let Some(origin) = request.headers().get(ORIGIN) else {
        return true;
    };
    let Some(host) = origin.to_str().ok().and_then(origin_host) else {
        return false;
    };
    LOOPBACK_HOSTS
        .iter()
        .any(|allowed| host.eq_ignore_ascii_case(allowed))
}

fn is_authorized(request: &Request<Incoming>, token: &str) -> bool {
    let Some(value) = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
    else {
        return false;
    };
    let Some((scheme, provided)) = value.split_once(' ') else {
        return false;
    };
    scheme.eq_ignore_ascii_case("Bearer") && bool::from(provided.as_bytes().ct_eq(token.as_bytes()))
}

fn declared_length_too_large(request: &Request<Incoming>) -> bool {
    request
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .is_some_and(|length| length > MAX_BODY_BYTES as u64)
}

type HttpError = (StatusCode, &'static str);

async fn read_body(request: Request<Incoming>) -> Result<String, HttpError> {
    const TOO_LARGE: HttpError = (StatusCode::PAYLOAD_TOO_LARGE, "body too large");
    if declared_length_too_large(&request) {
        return Err(TOO_LARGE);
    }
    let collected = Limited::new(request.into_body(), MAX_BODY_BYTES)
        .collect()
        .await
        .map_err(|error| {
            if error.is::<LengthLimitError>() {
                TOO_LARGE
            } else {
                (StatusCode::BAD_REQUEST, "unreadable body")
            }
        })?;
    String::from_utf8(collected.to_bytes().to_vec())
        .map_err(|_| (StatusCode::BAD_REQUEST, "body must be UTF-8"))
}

async fn forward_to_webview(body: String, context: &RequestContext) -> HttpResponse {
    let Some((id, receiver)) = context.register() else {
        return error_response(StatusCode::SERVICE_UNAVAILABLE, "server stopping");
    };
    let event = McpRequestEvent {
        id: id.clone(),
        body,
    };
    if context.app.emit(MCP_REQUEST_EVENT, event).is_err() {
        context.forget(&id);
        return error_response(StatusCode::SERVICE_UNAVAILABLE, "app unavailable");
    }
    match tokio::time::timeout(RESPONSE_TIMEOUT, receiver).await {
        Ok(Ok(reply)) => webview_response(reply),
        Ok(Err(_)) => error_response(StatusCode::SERVICE_UNAVAILABLE, "server stopping"),
        Err(_) => {
            context.forget(&id);
            error_response(StatusCode::GATEWAY_TIMEOUT, "app did not respond in time")
        }
    }
}

async fn handle_post(request: Request<Incoming>, context: &RequestContext) -> HttpResponse {
    // The MCP Streamable HTTP spec requires validating Origin to block DNS rebinding.
    if !is_origin_allowed(&request) {
        return error_response(StatusCode::FORBIDDEN, "origin not allowed");
    }
    if !is_authorized(&request, &context.token) {
        return error_response(StatusCode::UNAUTHORIZED, "unauthorized");
    }
    match read_body(request).await {
        Ok(body) => forward_to_webview(body, context).await,
        Err((status, message)) => error_response(status, message),
    }
}

async fn handle_request(
    request: Request<Incoming>,
    context: Arc<RequestContext>,
) -> Result<HttpResponse, Infallible> {
    if request.uri().path() != MCP_PATH {
        return Ok(error_response(StatusCode::NOT_FOUND, "not found"));
    }
    if request.method() != Method::POST {
        return Ok(method_not_allowed());
    }
    Ok(handle_post(request, &context).await)
}

fn spawn_connection(stream: TcpStream, context: Arc<RequestContext>, graceful: &GracefulShutdown) {
    let service = service_fn(move |request| handle_request(request, context.clone()));
    let connection = http1::Builder::new().serve_connection(TokioIo::new(stream), service);
    let watched = graceful.watch(connection);
    tauri::async_runtime::spawn(async move {
        let _ = watched.await;
    });
}

async fn serve(
    listener: TcpListener,
    context: Arc<RequestContext>,
    mut shutdown: oneshot::Receiver<()>,
) {
    let graceful = GracefulShutdown::new();
    loop {
        tokio::select! {
            accepted = listener.accept() => {
                if let Ok((stream, _)) = accepted {
                    spawn_connection(stream, context.clone(), &graceful);
                }
            }
            _ = &mut shutdown => break,
        }
    }
    drop(listener);
    let _ = tokio::time::timeout(SHUTDOWN_GRACE, graceful.shutdown()).await;
}

async fn bind(port: u16) -> Result<TcpListener, String> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
        .await
        .map_err(|error| match error.kind() {
            ErrorKind::AddrInUse => format!("port {port} is already in use"),
            _ => format!("cannot listen on port {port}: {error}"),
        })
}

async fn stop_server(bridge: &McpBridge, server: &mut Option<RunningServer>) {
    let Some(running) = server.take() else {
        return;
    };
    let _ = running.shutdown.send(());
    bridge.set_accepting(false);
    let _ = running.task.await;
}

#[tauri::command]
pub async fn mcp_start(app: AppHandle, port: u16, token: String) -> Result<(), String> {
    if token.is_empty() {
        return Err("token is empty".into());
    }
    let bridge = app.state::<McpBridge>();
    let mut server = bridge.server.lock().await;
    stop_server(&bridge, &mut server).await;
    let listener = bind(port).await?;
    let context = Arc::new(RequestContext {
        app: app.clone(),
        token,
        pending: bridge.pending.clone(),
    });
    bridge.set_accepting(true);
    let (shutdown, shutdown_signal) = oneshot::channel();
    let task = tauri::async_runtime::spawn(serve(listener, context, shutdown_signal));
    *server = Some(RunningServer { shutdown, task });
    Ok(())
}

#[tauri::command]
pub async fn mcp_stop(app: AppHandle) {
    let bridge = app.state::<McpBridge>();
    let mut server = bridge.server.lock().await;
    stop_server(&bridge, &mut server).await;
}

#[tauri::command]
pub fn mcp_respond(bridge: State<'_, McpBridge>, id: String, status: u16, body: Option<String>) {
    if let Some(sender) = bridge.take_sender(&id) {
        let _ = sender.send(WebviewResponse { status, body });
    }
}
