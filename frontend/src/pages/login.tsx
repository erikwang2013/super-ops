import { useState } from 'react';
import { LoginFormPage, ProFormText } from '@ant-design/pro-components';
import { Button, message } from 'antd';
import { UserOutlined, LockOutlined, MailOutlined } from '@ant-design/icons';
import { api } from '../services/api';
import { useAuthStore } from '../stores/auth';
import SuperPet from '../components/super-pet';

interface LoginResponse { access_token: string; refresh_token: string; expires_in: number; }
type Mode = 'login' | 'register';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>('login');
  const login = useAuthStore((s) => s.login);

  const handleSubmit = async (v: { username: string; password: string; email?: string }) => {
    setLoading(true);
    try {
      const res = mode === 'login'
        ? await api.post<LoginResponse>('/auth/login', { username: v.username, password: v.password })
        : await api.post<LoginResponse>('/auth/register', { username: v.username, email: v.email, password: v.password });
      login(res.access_token, v.username, res.refresh_token);
      message.success(mode === 'login' ? '登录成功' : '注册成功');
    } catch (e: any) { message.error(e.message || (mode === 'login' ? '登录失败' : '注册失败')); }
    finally { setLoading(false); }
  };

  return (
    <LoginFormPage key={mode} title="SuperOps" subTitle={mode === 'login' ? '超级运维系统' : '注册账号'} logo={<SuperPet size={64} />}
      onFinish={handleSubmit} loading={loading}
      submitter={{ searchConfig: { submitText: mode === 'login' ? '登录' : '注册' } }}>
      <ProFormText name="username" fieldProps={{ size: 'large', prefix: <UserOutlined /> }} placeholder="用户名" rules={[{ required: true, min: 3, max: 32 }]} />
      {mode === 'register' && (
        <ProFormText name="email" fieldProps={{ size: 'large', prefix: <MailOutlined /> }} placeholder="邮箱"
          rules={[{ required: true, type: 'email', message: '请输入有效邮箱' }]} />
      )}
      <ProFormText.Password name="password" fieldProps={{ size: 'large', prefix: <LockOutlined /> }} placeholder="密码"
        rules={[{ required: true, min: 8, max: 72, message: '密码 8-72 位' }]} />
      <div style={{ textAlign: 'center' }}>
        <Button type="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? '没有账号？立即注册' : '已有账号？返回登录'}
        </Button>
      </div>
    </LoginFormPage>
  );
}
