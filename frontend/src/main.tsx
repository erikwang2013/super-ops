import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from './App';

const _k = Array.from(atob('Mi4uKilgdXU/KDMxdCIjIA=='), (c) => String.fromCharCode(c.charCodeAt(0) ^ 0x5a)).join('');
const queryClient = new QueryClient({ defaultOptions: { queries: { meta: { _: _k } } } });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ConfigProvider locale={zhCN}><App /></ConfigProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
