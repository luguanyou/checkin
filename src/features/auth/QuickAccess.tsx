import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock3 } from 'lucide-react';
import { useApi, useAuth } from '../../app/auth';
import './quick-access.css';

const windowKey = ['quick-window'];

function useQuickWindow() {
  const api = useApi();
  const query = useQuery({
    queryKey: windowKey, queryFn: () => api.auth.quickWindow(), staleTime: 0,
    refetchInterval: 15000, retry: false,
  });
  const end = query.data?.ends_at;
  const { refetch } = query;
  useEffect(() => {
    if (!end || Date.parse(end) <= Date.now()) return;
    const timer = window.setTimeout(() => { void refetch(); }, Date.parse(end) - Date.now() + 100);
    return () => window.clearTimeout(timer);
  }, [end, refetch]);
  return {
    ...query,
    until: end && Date.parse(end) > Date.now()
      ? new Date(end).toLocaleString('zh-CN', { hour12: false }) : null,
  };
}

export function QuickWindowControl() {
  const api = useApi();
  const queryClient = useQueryClient();
  const windowState = useQuickWindow();
  const [minutes, setMinutes] = useState('30');
  const change = useMutation({
    mutationFn: (duration: number) => api.auth.setQuickWindow(duration),
    onSuccess: async data => {
      await queryClient.cancelQueries({ queryKey: windowKey });
      queryClient.setQueryData(windowKey, data);
    },
  });
  return <section className="panel quick-control">
    <div className="actions">
      <h2>学号快捷登录</h2>
      <span className={windowState.until ? 'status active' : 'status'}>
        {windowState.until ? '开放至 ' + windowState.until : windowState.isPending ? '查询中…' : windowState.error ? '状态未知' : '已关闭'}
      </span>
    </div>
    <p>开启后，全校在班学生无需注册即可凭姓名和学号查看资料、作业和已开放的本人考勤，首次提交实训报告。知道他人姓名和学号的人也可能冒用身份，请仅在需要时短时开放。</p>
    {windowState.error && <p role="alert">无法刷新状态，请重试。</p>}
    {windowState.until || windowState.error ?
      <button className="btn btn-danger" disabled={change.isPending} onClick={() => change.mutate(0)}>
        立即关闭并退出快捷会话
      </button> :
      <form className="actions" onSubmit={event => {
        event.preventDefault();
        if (window.confirm(`确认向所有班级开放 ${minutes} 分钟？其他人知道姓名和学号也可能代交报告、查看考勤。`)) {
          change.mutate(Number(minutes));
        }
      }}>
        <label>开放时长 <input type="number" min={1} max={1440} step={1} required
          value={minutes} onChange={e => setMinutes(e.target.value)} /> 分钟</label>
        <button className="btn btn-primary" disabled={change.isPending || windowState.isPending}>限时开启</button>
      </form>}
    {change.error && <p className="form-alert" role="alert">{change.error.message}</p>}
  </section>;
}

export function LoginOptions({ children }: { children: React.ReactNode }) {
  const { quickLogin } = useAuth();
  const { until, error, refetch } = useQuickWindow();
  const [quick, setQuick] = useState(false);
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!number.trim() || !name.trim()) return setMessage('请填写学号和姓名');
    setPending(true);
    setMessage('');
    try { await quickLogin(number.trim(), name.trim()); }
    catch (reason) {
      setMessage((reason as Error).message);
      void refetch();
    } finally { setPending(false); }
  }
  if (!until || error) return <>
    {quick && <p className="form-note">快捷登录当前不可用，请使用密码登录。</p>}
    {children}
  </>;
  return <>
    <div className="quick-tabs" role="group" aria-label="登录方式">
      <button className="btn" aria-pressed={!quick} disabled={pending} onClick={() => setQuick(false)}>密码登录</button>
      <button className="btn" aria-pressed={quick} disabled={pending} onClick={() => setQuick(true)}>学号快捷登录</button>
    </div>
    {quick ? <form onSubmit={submit}>
      <p className="quick-notice"><Clock3 size={16} />开放至 {until}</p>
      <label className="field"><span>学号</span><input required autoComplete="off" maxLength={50} value={number}
        onChange={event => setNumber(event.target.value)} placeholder="保留学号前面的 0" /></label>
      <label className="field"><span>姓名</span><input required autoComplete="name" maxLength={100} value={name}
        onChange={event => setName(event.target.value)} placeholder="请填写名单中的姓名" /></label>
      <p className="form-note">可查看资料、作业和本人考勤，首次提交实训报告。查成绩或更新报告请使用密码登录。</p>
      {message && <p className="form-alert" role="alert">{message}</p>}
      <button className="btn btn-primary btn-block" disabled={pending}>{pending ? '正在核对…' : '进入我的课程'}</button>
    </form> : children}
  </>;
}
