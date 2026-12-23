use crate::remote::{generation_changed, rpc, Ctx};
use crate::sync::MutexExt;
use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, Semaphore};

const MAX_CONCURRENT_REQUESTS: usize = 8;

async fn handle_text(ctx: &Ctx, token: &str, text: &str) -> String {
    let message: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(_) => return json!({ "error": "Invalid JSON." }).to_string(),
    };
    let id = message.get("id").cloned().unwrap_or(Value::Null);
    let Some(method) = message.get("method").and_then(Value::as_str) else {
        return json!({ "id": id, "error": "Missing method." }).to_string();
    };
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let (scopes, session_id) = match ctx.auth.lock_or_recover().find(token) {
        Some(session) => (session.scopes, session.id),
        None => match ctx.peer().auth_peer_token(token) {
            Ok(peer) => (
                crate::remote::auth::ALL_SCOPES
                    .iter()
                    .map(|scope| scope.to_string())
                    .collect(),
                format!("peer:{}", peer.environment_id),
            ),
            Err(_) => return json!({ "id": id, "error": "Session was revoked." }).to_string(),
        },
    };
    match rpc::dispatch(ctx, method, params, &scopes, &session_id).await {
        Ok(result) => json!({ "id": id, "result": result }).to_string(),
        Err(error) => json!({ "id": id, "error": error }).to_string(),
    }
}

fn request_id(text: &str) -> Value {
    serde_json::from_str::<Value>(text)
        .ok()
        .and_then(|message| message.get("id").cloned())
        .unwrap_or(Value::Null)
}

pub async fn run(ctx: Arc<Ctx>, socket: WebSocket, token: String) {
    let generation = *ctx.generation.borrow();
    let stopped = generation_changed(ctx.generation.subscribe(), generation);
    tokio::pin!(stopped);
    let (mut sink, mut stream) = socket.split();
    let mut events = ctx.events.subscribe();
    let mut heartbeat = tokio::time::interval(Duration::from_secs(25));
    let permits = Arc::new(Semaphore::new(MAX_CONCURRENT_REQUESTS));
    let (responses_tx, mut responses) = mpsc::channel::<String>(64);
    let session_id = ctx
        .auth
        .lock_or_recover()
        .find(&token)
        .map(|session| session.id);
    loop {
        tokio::select! {
            _ = &mut stopped => break,
            _ = heartbeat.tick() => {
                let running = ctx
                    .server
                    .lock_or_recover()
                    .is_some();
                let alive = ctx
                    .auth
                    .lock_or_recover()
                    .find(&token)
                    .is_some()
                    || ctx.peer().auth_peer_token(&token).is_ok();
                if !running || !alive || sink.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
            Some(response) = responses.recv() => {
                if sink.send(Message::Text(response.into())).await.is_err() {
                    break;
                }
            }
            incoming = stream.next() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        let Ok(permit) = permits.clone().try_acquire_owned() else {
                            let busy = json!({
                                "id": request_id(text.as_str()),
                                "error": "Too many requests in flight. Try again shortly."
                            })
                            .to_string();
                            if sink.send(Message::Text(busy.into())).await.is_err() {
                                break;
                            }
                            continue;
                        };
                        let ctx = ctx.clone();
                        let token = token.clone();
                        let responses_tx = responses_tx.clone();
                        tokio::spawn(async move {
                            let response = handle_text(&ctx, &token, text.as_str()).await;
                            drop(permit);
                            let _ = responses_tx.send(response).await;
                        });
                    }
                    Some(Ok(Message::Ping(payload))) => {
                        if sink.send(Message::Pong(payload)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Pong(_))) | Some(Ok(Message::Binary(_))) => {}
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Err(_)) => break,
                }
            }
            event = events.recv() => {
                match event {
                    Ok(text) => {
                        if sink.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                        let resync = json!({ "event": "remote://resync", "payload": {} }).to_string();
                        if sink.send(Message::Text(resync.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        }
    }
    let _ = sink.close().await;
    if let Some(session_id) = session_id {
        let app = ctx.app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            crate::stt::remote::release_session(&app, &session_id)
        })
        .await;
    }
}
