import { useEffect, useRef, useState } from 'react';
import { Alert, Card, Form, Input, Button, Space, Modal } from 'antd';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { WebLinksAddon } from 'xterm-addon-web-links';
import 'xterm/css/xterm.css';
import { useAuthStore } from '../../stores/auth';
import { ClusterPicker, useClusterPicker } from './cluster-select';

const WS_AUTH_PROTOCOL = 'superops-auth';
type TerminalForm = { namespace: string; pod: string; container?: string };

export default function TerminalPage() {
  const ref = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const resizeRef = useRef<(() => void) | null>(null);
  const { defaultCluster } = useClusterPicker();
  const [cluster, setCluster] = useState('');
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState('');
  const clusterId = cluster || defaultCluster || '';

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      termRef.current?.dispose();
      wsRef.current = null;
      termRef.current = null;
      if (resizeRef.current) window.removeEventListener('resize', resizeRef.current);
      resizeRef.current = null;
    };
  }, []);

  const doConnect = (v: TerminalForm) => {
    if (!clusterId) { setStatus('请先选择集群'); return; }
    wsRef.current?.close();
    termRef.current?.dispose();
    if (resizeRef.current) {
      window.removeEventListener('resize', resizeRef.current);
      resizeRef.current = null;
    }

    const term = new Terminal({ fontSize: 14, fontFamily: 'Menlo,monospace', cursorBlink: true, theme: { background: '#1a1a2e', foreground: '#e0e0e0' } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    termRef.current = term;
    if (ref.current) { term.open(ref.current); fit.fit(); }

    const token = useAuthStore.getState().token;
    const params = new URLSearchParams({ confirm: '1' });
    if (v.container) params.set('container', v.container);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // token 经 Sec-WebSocket-Protocol 子协议传递（不回显），不再拼进 URL query
    const url = `${proto}//${location.host}/api/k8s/clusters/${encodeURIComponent(clusterId)}/pods/${encodeURIComponent(v.namespace)}/${encodeURIComponent(v.pod)}/exec?${params.toString()}`;
    const ws = new WebSocket(url, token ? [WS_AUTH_PROTOCOL, token] : undefined);
    // xterm 接收二进制更快且不受 utf-8 拆分影响
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;
    setStatus('连接中…');

    const sendResize = () => {
      fit.fit();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
      }
    };
    const onResize = () => sendResize();
    resizeRef.current = onResize;
    ws.onopen = () => { setConnected(true); setStatus('已连接'); sendResize(); };
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') term.write(e.data);
      else term.write(new Uint8Array(e.data));
    };
    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      setConnected(false);
      term.dispose();
      termRef.current = null;
      window.removeEventListener('resize', onResize);
      if (resizeRef.current === onResize) resizeRef.current = null;
      setStatus((prev) => (prev.startsWith('连接失败') ? prev : '连接已断开'));
    };
    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setConnected(false);
      setStatus('连接失败（请检查集群/Pod/权限）');
    };
    term.onData((d) => { if (ws.readyState === WebSocket.OPEN) ws.send(d); });
    window.addEventListener('resize', onResize);
  };

  const connect = (v: TerminalForm) => {
    Modal.confirm({
      title: '终端会话安全确认',
      content: `将建立到 ${clusterId}/${v.namespace}/${v.pod} 的交互式终端会话（会话时长受服务端 max_session_secs 限制，全程录制）。是否继续？`,
      okText: '连接',
      cancelText: '取消',
      onOk: () => doConnect(v),
    });
  };

  return (
    <Card title="Web Terminal">
      <Space style={{ marginBottom: 8 }} wrap>
        <ClusterPicker value={clusterId} onChange={setCluster} />
      </Space>
      <Form layout="inline" onFinish={connect} style={{ marginBottom: 12 }}>
        <Form.Item name="namespace" rules={[{ required: true }]}><Input placeholder="命名空间" style={{ width: 160 }} /></Form.Item>
        <Form.Item name="pod" rules={[{ required: true }]}><Input placeholder="Pod 名称" style={{ width: 200 }} /></Form.Item>
        <Form.Item name="container" rules={[{ required: false }]}><Input placeholder="容器（可选）" style={{ width: 160 }} /></Form.Item>
        <Form.Item><Button type="primary" htmlType="submit" disabled={connected || !clusterId}>连接</Button></Form.Item>
        {connected && <Button danger onClick={() => wsRef.current?.close()}>断开</Button>}
      </Form>
      {status && !connected && (
        <Alert type={status === '连接失败（请检查集群/Pod/权限）' ? 'error' : 'info'} showIcon message={status} style={{ marginBottom: 8 }} />
      )}
      <div ref={ref} style={{ height: 500, width: '100%' }} />
    </Card>
  );
}
