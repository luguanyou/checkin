import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi, useAuth } from '../../app/auth';
import type { ReportTask } from '../../api/training-report-types';
import { ErrorState, LoadingState } from '../../components/AsyncState';
import { ReportPhotoEditor } from './ReportPhotoEditor';
import './student-reports.css';

export function StudentReports({ classId, activeTab = true }: { classId: string; activeTab?: boolean }) {
  const api = useApi();
  const { user } = useAuth();
  const key = ['student-reports', user?.id, classId];
  const tasks = useQuery({ queryKey: key, enabled: activeTab, queryFn: () => api.reports.list(classId, true), refetchInterval: 15000 });
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const data = tasks.data;
  const active = data?.items.find(task => task.id === selected);

  return <section className="panel student-reports">
    <header><h2>实训报告</h2></header>
    {!data ? (tasks.error
      ? <ErrorState message={tasks.error.message} retry={() => void tasks.refetch()} />
      : <LoadingState label="正在加载实训任务…" />) :
      !data.items.length ? <p className="muted">老师还没有发布实训任务。</p> : <>
        <label className="field">实训任务
          <select value={active?.id ?? ''} onChange={e => select(e.target.value)} disabled={busy}>
            <option value="">请选择实训任务</option>
            {data.items.map(task => <option key={task.id} value={task.id}>
              {task.title} · {task.page_count ? '已提交' : '未提交'}{task.status === 'CLOSED' ? ' · 已结束' : ''}
            </option>)}
          </select>
        </label>
        {user?.quick_until && <p className="form-note">快捷登录可首次提交报告。查看或更新已交照片请使用密码登录。</p>}
        {active && (user?.quick_until && active.version > 0
          ? <p role="status">已提交 · 共 {active.page_count} 页</p>
          : <StudentTask key={active.id} classId={classId} task={active}
          writable={data.writable && active.status === 'OPEN'} setBusy={setBusy} />)}
      </>}
  </section>;
}

function StudentTask({ classId, task, writable, setBusy }: {
  classId: string; task: ReportTask; writable: boolean; setBusy: (value: boolean) => void;
}) {
  const api = useApi();
  const { user } = useAuth();
  const queries = useQueryClient();
  const [quickSaved, setQuickSaved] = useState(false);
  const key = ['student-report-submission', user?.id, classId, task.id];
  const submission = useQuery({
    queryKey: key, queryFn: () => api.reports.submission(classId, task.id),
    refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  });
  if (quickSaved) return <p role="status">报告已提交</p>;
  if (submission.isPending) return <LoadingState label="正在读取报告…" />;
  if (submission.error) return <ErrorState message={submission.error.message} retry={() => void submission.refetch()} />;
  return <ReportPhotoEditor key={submission.data.version} classId={classId} taskId={task.id}
    submission={submission.data} writable={writable} setBusy={setBusy}
    onReload={() => { void submission.refetch(); void queries.invalidateQueries({ queryKey: ['student-reports', user?.id, classId] }); }}
    onSaved={result => {
      if (user?.quick_until) setQuickSaved(true);
      else queries.setQueryData(key, result);
      void queries.invalidateQueries({ queryKey: ['student-reports', user?.id, classId] });
    }} />;
}
