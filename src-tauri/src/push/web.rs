use web_push::{
    request_builder::build_request, ContentEncoding, SubscriptionInfo, VapidSignatureBuilder,
    WebPushMessageBuilder,
};

use super::store::WebSubscription;

pub enum Delivery {
    Sent,
    Gone,
    Failed(u16),
}

pub fn send(vapid_private: &str, subscription: &WebSubscription, payload: &str) -> Delivery {
    let info = SubscriptionInfo::new(
        subscription.endpoint.as_str(),
        subscription.p256dh.as_str(),
        subscription.auth.as_str(),
    );
    let signature = match VapidSignatureBuilder::from_base64(vapid_private, &info) {
        Ok(builder) => builder.build(),
        Err(_) => return Delivery::Failed(0),
    };
    let signature = match signature {
        Ok(signature) => signature,
        Err(_) => return Delivery::Failed(0),
    };
    let mut builder = WebPushMessageBuilder::new(&info);
    builder.set_payload(ContentEncoding::Aes128Gcm, payload.as_bytes());
    builder.set_vapid_signature(signature);
    let message = match builder.build() {
        Ok(message) => message,
        Err(_) => return Delivery::Failed(0),
    };
    let request = build_request::<Vec<u8>>(message);
    let url = request.uri().to_string();
    let mut call =
        ureq::request(request.method().as_str(), &url).timeout(std::time::Duration::from_secs(15));
    for (name, value) in request.headers() {
        let name = name.as_str();
        if name.eq_ignore_ascii_case("content-length") || name.eq_ignore_ascii_case("host") {
            continue;
        }
        if let Ok(value) = value.to_str() {
            call = call.set(name, value);
        }
    }
    match call.send_bytes(request.body()) {
        Ok(_) => Delivery::Sent,
        Err(ureq::Error::Status(404 | 410, _)) => Delivery::Gone,
        Err(ureq::Error::Status(code, _)) => Delivery::Failed(code),
        Err(ureq::Error::Transport(_)) => Delivery::Failed(0),
    }
}

pub fn payload(thread_id: &str, title: &str, body: &str) -> Option<String> {
    let url = if thread_id.is_empty() {
        "/".to_string()
    } else {
        format!("/?thread={thread_id}")
    };
    serde_json::to_string(&serde_json::json!({
        "title": title,
        "body": body,
        "threadId": thread_id,
        "url": url,
    }))
    .ok()
}
