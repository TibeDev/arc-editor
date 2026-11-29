use crate::remote::{rpc, Ctx};
use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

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
    let scopes = ctx
        .auth
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .find(token)
        .map(|session| session.scopes);
    let Some(scopes) = scopes else {
        return json!({ "id": id, "error": "Session was revoked." }).to_string();
    };
    match rpc::dispatch(ctx, method, params, &scopes).await {
        Ok(result) => json!({ "id": id, "result": result }).to_string(),
        Err(error) => json!({ "id": id, "error": error }).to_string(),
    }
}

pub async fn run(ctx: Arc<Ctx>, socket: WebSocket, token: String) {
    let (mut sink, mut stream) = socket.split();
    let mut events = ctx.events.subscribe();
    let mut heartbeat = tokio::time::interval(Duration::from_secs(25));
    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                let alive = ctx
                    .auth
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .find(&token)
                    .is_some();
                if !alive || sink.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
            incoming = stream.next() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        let response = handle_text(&ctx, &token, text.as_str()).await;
                        if sink.send(Message::Text(response.into())).await.is_err() {
                            break;
                        }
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
}
