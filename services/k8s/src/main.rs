mod cluster;
mod config;
mod resource;
mod service;

use ecat::App;
use ecat_registry::{Registration, Registry, ServiceInfo};
use ecat_registry_consul::ConsulRegistry;
use ecat_transport_grpc::{GrpcServer, TlsConfig};
use std::sync::{Arc, Mutex};
use superops_protos::k8s::v1::k8s_service_server::K8sServiceServer;

use crate::cluster::manager::ClusterManager;
use crate::config::Config;
use crate::service::K8sServiceImpl;

/// 约定指标/健康端口（prometheus.yml、Helm、Dockerfile 同步）
const METRICS_PORT: u16 = 9101;

fn metrics_app() -> axum::Router {
    axum::Router::new()
        .route("/health", axum::routing::get(|| async { "ok" }))
        .route("/ready", axum::routing::get(|| async { "ok" }))
        .merge(ecat_metrics::metrics_router())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let config = Config::load()?;
    let app = metrics_app();
    tokio::spawn(async move {
        let addr = std::net::SocketAddr::from(([0, 0, 0, 0], METRICS_PORT));
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => {
                if let Err(e) = axum::serve(listener, app).await {
                    tracing::warn!(error = %e, "k8s metrics/health server stopped");
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, port = METRICS_PORT, "k8s metrics/health bind failed")
            }
        }
    });
    let _otlp = match &config.otlp {
        Some(endpoint) => Some(
            ecat_tracing_otlp::init("superops-k8s", endpoint)
                .map_err(|e| anyhow::anyhow!("otlp init: {e}"))?,
        ),
        None => None,
    };
    // Phase 2 persistence：配置 database.url 时启用集群注册持久化（MySQL）；
    // 连接失败降级为纯内存模式（启动 WARN，不影响服务）
    let pool = match config.database.url.as_str() {
        url if !url.is_empty() => {
            match sqlx::mysql::MySqlPoolOptions::new()
                .max_connections(2)
                .connect(url)
                .await
            {
                Ok(p) => Some(p),
                Err(e) => {
                    tracing::warn!(error = %e, "cluster persistence db connect failed; falling back to in-memory");
                    None
                }
            }
        }
        _ => None,
    };
    let manager = ClusterManager::new(pool);
    if let Err(e) = manager.load().await {
        tracing::warn!(error = %e, "cluster load from database failed; starting with empty registry");
    }
    let auth_token = config.auth.token.clone();
    let service = K8sServiceImpl { manager };

    // P0 安全基线：配置 auth.token 时启用 Bearer 鉴权（无凭据调用被拒），未配置时 WARN 保持兼容
    let routes = if auth_token.is_empty() {
        tracing::warn!("k8s gRPC auth disabled: no auth.token configured (insecure)");
        tonic::service::Routes::new(K8sServiceServer::new(service))
    } else {
        let bearer = format!("Bearer {auth_token}");
        tonic::service::Routes::new(K8sServiceServer::with_interceptor(
            service,
            auth_interceptor(bearer),
        ))
    };
    let grpc = GrpcServer::new(format!("0.0.0.0:{}", config.server.grpc_port)).routes(routes);
    let grpc = if config.tls.enabled {
        let mut tls = TlsConfig::new(&config.tls.cert_path, &config.tls.key_path);
        if config.tls.require_client_auth
            && let Some(ca) = config.tls.ca_cert_path.as_deref().filter(|s| !s.is_empty())
        {
            tls = tls.with_client_auth(ca);
        }
        tracing::info!("k8s gRPC TLS enabled");
        grpc.tls(tls)
    } else {
        grpc
    };

    let reg_holder = Arc::new(Mutex::new(None::<Registration>));
    let reg_start = Arc::clone(&reg_holder);
    let cfg_start = config.clone();

    let mut app = App::builder()
        .name("superops-k8s")
        .version(env!("CARGO_PKG_VERSION"))
        .server(grpc)
        .on_start(move || {
            let reg = Arc::clone(&reg_start);
            let cfg = cfg_start.clone();
            async move {
                if let Some(consul) = &cfg.consul {
                    let registry = ConsulRegistry::new(&consul.address);
                    let info = ServiceInfo::new("superops-k8s", env!("CARGO_PKG_VERSION"))
                        .with_endpoint(format!("http://localhost:{}", cfg.server.grpc_port));
                    let registration = registry.register(info).await?;
                    tracing::info!(service = "superops-k8s", "registered in consul");
                    *reg.lock().unwrap() = Some(registration);
                }
                Ok::<(), Box<dyn std::error::Error + Send + Sync>>(())
            }
        })
        .build()
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    app.run().await.map_err(|e| anyhow::anyhow!("{e}"))?;

    Ok(())
}

/// Bearer 令牌校验：metadata `authorization` 恰等于 `expected`（如 "Bearer <token>"）。
fn bearer_authorized(metadata: &tonic::metadata::MetadataMap, expected: &str) -> bool {
    metadata
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .map(|a| a == expected)
        .unwrap_or(false)
}

/// 构造 Bearer 校验拦截器（result_large_err：tonic::Status 为 API 要求，无法缩小）。
/// 闭包仅捕获 String，自动实现 Clone，满足 tonic Routes 的服务 Clone 约束。
#[allow(clippy::result_large_err)]
fn auth_interceptor(
    bearer: String,
) -> impl Clone + Fn(tonic::Request<()>) -> Result<tonic::Request<()>, tonic::Status> {
    move |req: tonic::Request<()>| {
        if bearer_authorized(req.metadata(), &bearer) {
            Ok(req)
        } else {
            Err(tonic::Status::unauthenticated(
                "missing or invalid bearer token",
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::bearer_authorized;
    use tonic::metadata::MetadataMap;

    #[test]
    fn auth_rejects_missing_token() {
        assert!(!bearer_authorized(&MetadataMap::new(), "Bearer secret"));
    }

    #[test]
    fn auth_accepts_matching_bearer() {
        let mut m = MetadataMap::new();
        m.insert("authorization", "Bearer secret".parse().unwrap());
        assert!(bearer_authorized(&m, "Bearer secret"));
    }

    #[test]
    fn auth_rejects_wrong_or_malformed_token() {
        let mut m = MetadataMap::new();
        m.insert("authorization", "Bearer other".parse().unwrap());
        assert!(!bearer_authorized(&m, "Bearer secret"));
        m.insert("authorization", "secret".parse().unwrap());
        assert!(!bearer_authorized(&m, "Bearer secret"));
    }
}
