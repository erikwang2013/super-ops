import { Alert } from 'antd';

const DEFAULT_URL = 'http://localhost:3001';

function resolveGrafanaUrl(raw?: string | null): { url?: string; error?: string } {
  const base = (import.meta as any).env?.VITE_GRAFANA_URL || DEFAULT_URL;
  const candidate = raw || base;
  let parsed: URL;
  let baseUrl: URL;
  try {
    parsed = new URL(candidate, window.location.origin);
    baseUrl = new URL(base, window.location.origin);
  } catch {
    return { error: 'Grafana 地址格式无效' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: '仅支持 http/https 地址' };
  }
  if (parsed.origin !== baseUrl.origin) {
    return { error: `仅允许嵌入与 Grafana 基地址同源的 URL（${baseUrl.origin}）` };
  }
  return { url: parsed.toString() };
}

// 嵌入 Grafana：基地址 VITE_GRAFANA_URL（缺省 localhost:3001），?url= 仅允许同源覆盖
export default function GrafanaPage() {
  const fromQuery = new URLSearchParams(window.location.search).get('url');
  const { url, error } = resolveGrafanaUrl(fromQuery);
  return <>
    <Alert type="info" showIcon style={{ marginBottom: 8 }}
      message={url ? `嵌入 Grafana：${url}` : 'Grafana 地址不可用'}
      description="需要 Grafana 以匿名访问或允许嵌入；可通过 VITE_GRAFANA_URL 配置基地址，?url= 仅允许同源路径覆盖" />
    {error && <Alert type="error" showIcon style={{ marginBottom: 8 }} message="Grafana 地址被拒绝" description={error} />}
    {url && <iframe title="Grafana" src={url} style={{ width: '100%', height: 'calc(100vh - 200px)', border: 0 }}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />}
  </>;
}
