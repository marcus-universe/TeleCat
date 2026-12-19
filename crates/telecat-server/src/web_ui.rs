//! Where the pages come from that browsers open on this server.

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderName, HeaderValue, Method, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::Router;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::client::legacy::Client;
use hyper_util::rt::TokioExecutor;
use std::path::PathBuf;
use std::sync::Arc;
use tower_http::compression::predicate::{DefaultPredicate, NotForContentType, Predicate};
use tower_http::compression::CompressionLayer;
use tower_http::services::{ServeDir, ServeFile};

pub struct Asset {
    pub bytes: Vec<u8>,
    pub mime_type: String,
}

/// Returns the file for a URL path such as `/assets/a.js`; pages of the app resolve to `index.html`
pub type AssetLookup = Arc<dyn Fn(&str) -> Option<Asset> + Send + Sync>;

#[derive(Clone)]
pub enum WebUi {
    /// Directory with the built web UI (Docker)
    Dir(PathBuf),
    /// Files built into the program (desktop app)
    Embedded(AssetLookup),
    /// A running dev server, e.g. `http://localhost:3000` (`tauri dev`)
    DevServer(String),
}

/// These belong to one connection and are not passed on (RFC 9110, 7.6.1)
const HOP_BY_HOP: [HeaderName; 5] = [header::CONNECTION, header::TRANSFER_ENCODING, header::UPGRADE, header::TE, header::TRAILER];

impl WebUi {
    /// Answers every path the API does not know
    pub(crate) fn serve(&self, app: Router) -> Router {
        let files = match self.clone() {
            WebUi::Dir(dir) => {
                // SPA: unknown paths fall back to index.html
                let index = dir.join("index.html");
                Router::new().fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)))
            }
            WebUi::Embedded(lookup) => Router::new().fallback(move |request: Request| async move { embedded(&lookup, &request) }),
            WebUi::DevServer(url) => {
                let client = Client::builder(TokioExecutor::new()).build_http();
                return app.fallback(move |request: Request| async move { forward(&client, &url, request).await });
            }
        };
        // Phones load the pages over Wi-Fi; WOFF fonts are compressed already
        let compression = CompressionLayer::new().compress_when(DefaultPredicate::new().and(NotForContentType::const_new("font/woff")));
        app.fallback_service(files.layer(middleware::from_fn(cache_control)).layer(compression))
    }
}

/// Files in `/assets` have a hash in their name and never change. Everything else is asked for
/// again each time, so browsers do not keep the old pages after an update of the app.
async fn cache_control(request: Request, next: Next) -> Response {
    let hashed = request.uri().path().starts_with("/assets/");
    let mut response = next.run(request).await;
    // An asset of another version gets the start page instead, which must not be kept in its place
    let is_page = response.headers().get(header::CONTENT_TYPE).is_none_or(|v| v.as_bytes().starts_with(b"text/html"));
    let value = if hashed && response.status().is_success() && !is_page { "public, max-age=31536000, immutable" } else { "no-cache" };
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(value));
    response
}

fn is_read(method: &Method) -> bool {
    matches!(*method, Method::GET | Method::HEAD)
}

fn embedded(lookup: &AssetLookup, request: &Request) -> Response {
    if !is_read(request.method()) {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let Some(asset) = lookup(request.uri().path()) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime_type = HeaderValue::from_str(&asset.mime_type).unwrap_or(HeaderValue::from_static("application/octet-stream"));
    ([(header::CONTENT_TYPE, mime_type)], asset.bytes).into_response()
}

async fn forward(client: &Client<HttpConnector, Body>, url: &str, mut request: Request) -> Response {
    if !is_read(request.method()) {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let path = request.uri().path_and_query().map_or("/", |p| p.as_str());
    let Ok(uri) = format!("{}{path}", url.trim_end_matches('/')).parse::<Uri>() else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    *request.uri_mut() = uri;
    // The client sets the dev server as host, which refuses names it does not know
    request.headers_mut().remove(header::HOST);
    for name in &HOP_BY_HOP {
        request.headers_mut().remove(name);
    }
    match client.request(request).await {
        Ok(mut response) => {
            for name in &HOP_BY_HOP {
                response.headers_mut().remove(name);
            }
            response.map(Body::new).into_response()
        }
        Err(e) => {
            tracing::warn!("dev server {url}: {e}");
            (StatusCode::BAD_GATEWAY, format!("The dev server {url} does not answer.")).into_response()
        }
    }
}
