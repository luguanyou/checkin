import { LoginOptions } from './QuickAccess';
import { Link } from 'react-router-dom';
import { useState, type FormEvent } from 'react';
import { LockKeyhole, UserRound } from 'lucide-react';
import { useAuth } from '../../app/auth';
import { ApiError } from '../../api/client';
import { clearRememberedLogin, readRememberedLogin, saveRememberedLogin } from './remember-password';
import { useToast } from '../../components/ToastProvider';

export function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const [saved] = useState(readRememberedLogin);
  const [username, setUsername] = useState(saved?.username ?? '');
  const [password, setPassword] = useState(saved?.password ?? '');
  const [remember, setRemember] = useState(Boolean(saved));
  const [errors, setErrors] = useState<Record<string, string>>({}); const [serverError, setServerError] = useState(''); const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); const next: Record<string, string> = {};
    if (!username.trim()) next.username = '请输入学号或账号';
    if (!password) next.password = '请输入密码';
    setErrors(next); if (Object.keys(next).length) return;
    setPending(true); setServerError('');
    try {
      await login(username.trim(), password);
      if (remember && !saveRememberedLogin(username.trim(), password)) {
        toast.show('登录成功，但浏览器未能保存账号密码，请检查浏览器存储设置。', 'error');
      }
    } catch (error) { setServerError(error instanceof ApiError ? error.message : '暂时无法登录，请稍后重试'); } finally { setPending(false); }
  }
  return <main className="auth-page"><section className="auth-panel" aria-labelledby="login-title">
    <div className="auth-brand"><span aria-hidden="true">课</span><strong>课点</strong></div>
    <div className="auth-copy"><p className="eyebrow">课堂管理与学生查询</p><h1 id="login-title">登录课点</h1><p>只看资料和作业？直接打开老师分享的学习链接，无需登录。</p></div>
    <LoginOptions>
    <form onSubmit={submit} noValidate>
      <label className="field"><span>学号 / 账号</span><span className="input-wrap"><UserRound aria-hidden="true" /><input name="username" autoComplete="username" placeholder="学生请输入学号" aria-describedby="login-account-hint" value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={Boolean(errors.username)} /></span>{errors.username && <small className="field-error">{errors.username}</small>}</label>
      <p className="form-note" id="login-account-hint">学生用学号登录，可提交实训报告、查考勤和成绩。</p>
      <label className="field"><span>密码</span><span className="input-wrap"><LockKeyhole aria-hidden="true" /><input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(errors.password)} /></span>{errors.password && <small className="field-error">{errors.password}</small>}</label>
      <label className="remember-password"><input type="checkbox" checked={remember} disabled={pending} aria-describedby="remember-password-note" onChange={(e) => {
        setRemember(e.target.checked);
        if (!e.target.checked && !clearRememberedLogin()) toast.show('未能清除已保存的账号密码，请在浏览器设置中清除此网站的数据。', 'error');
      }} /><span>记住密码</span></label>
      <p className="remember-password-note" id="remember-password-note">账号密码会保存在当前浏览器，请勿在公共设备上勾选；取消勾选可清除。</p>
      {serverError && <div className="form-alert" role="alert">{serverError}</div>}
      <button className="btn btn-primary btn-block" type="submit" disabled={pending}>{pending ? '正在登录...' : '登录'}</button>
    </form><Link className="btn btn-ghost btn-block" to="/register">学生注册</Link>
    <details className="form-note">
      <summary>忘记密码？</summary>
      <p>请向任课老师或超级管理员提供学号，核对身份后领取临时密码。老师可在班级「学生名单」中点击「重置密码」，超级管理员可在「学生账号」中重置。使用临时密码登录后，按提示设置新密码。</p>
    </details>
    </LoginOptions>
  </section></main>;
}
