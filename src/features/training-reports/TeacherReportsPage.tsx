import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Plus } from 'lucide-react';
import { useApi, useAuth } from '../../app/auth';
import type { ReportTask } from '../../api/training-report-types';
import { Dialog } from '../../components/Dialog';
import { ErrorState, LoadingState } from '../../components/AsyncState';
import { useToast } from '../../components/ToastProvider';
import { SubmissionRoster } from './SubmissionRoster';
import './teacher-reports.css';

const labels = { DRAFT: '草稿', OPEN: '收取中', CLOSED: '已结束' };
const colors = { DRAFT: 'draft', OPEN: 'active', CLOSED: 'pending' };

export function TeacherReportsPage() {
  const { classId = '' } = useParams();
  const { user } = useAuth();
  return <Reports key={classId + user?.id} classId={classId} teacherId={user?.id} />;
}

type Action = { kind: 'create'; title: string } | { kind: 'preset' }
  | { kind: 'publish'; ids: string[] } | { kind: 'close'; id: string };

function Reports({ classId, teacherId }: { classId: string; teacherId?: string }) {
  const { reports } = useApi();
  const cache = useQueryClient();
  const toast = useToast();
  const key = ['teacher-reports', teacherId, classId];
  const tasks = useQuery({ queryKey: key, queryFn: () => reports.list(classId) });
  const [selectedId, select] = useState('');
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [closing, setClosing] = useState<ReportTask | null>(null);
  const save = useMutation({
    mutationFn: (action: Action) => {
      switch (action.kind) {
        case 'create': return reports.create(classId, action.title);
        case 'preset': return reports.preset(classId);
        case 'publish': return reports.publish(classId, action.ids);
        case 'close': return reports.close(classId, action.id);
      }
    },
    onSuccess: async (_, action) => {
      setCreating(false);
      setClosing(null);
      await cache.invalidateQueries({ queryKey: key });
      toast.show({ create: '草稿已创建', preset: '四项预设已就绪', publish: '已发布', close: '已结束收取' }[action.kind]);
    },
    onError: (error) => toast.show(error.message, 'error'),
  });
  const download = useMutation({
    mutationFn: (taskId?: string) => reports.archive(classId, taskId),
    onSuccess: ({ blob, filename }) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: (error) => toast.show(error.message, 'error'),
  });
  const data = tasks.data;
  const drafts = data?.items.filter(task => task.status === 'DRAFT') ?? [];
  const current = data?.items.find(task => task.id === selectedId) ?? data?.items[0];
  function createTask(event: FormEvent) {
    event.preventDefault();
    if (title.trim()) save.mutate({ kind: 'create', title: title.trim() });
  }
  return <section className="page">
    <Link className="back-link" to="/courses"><ArrowLeft />课程班级</Link>
    <div className="page-header">
      <div><h1>实训报告</h1>{data && <p>{data.course_name} · {data.class_name}</p>}</div>
      {data && <button className="btn btn-secondary" disabled={!data.items.length || download.isPending}
        onClick={() => download.mutate(undefined)}><Download />{download.isPending && !download.variables ? '正在打包…' : '下载全班报告'}</button>}
    </div>
    {tasks.isPending ? <LoadingState /> : tasks.error ? <ErrorState message={tasks.error.message} retry={() => void tasks.refetch()} /> :
      data && <div className="teacher-reports-layout">
        <section className="panel report-tasks"><header><h2>实训任务</h2>{data.writable && <button className="btn btn-primary btn-sm"
          onClick={() => { setCreating(true); setTitle(''); }}><Plus />新建任务</button>}</header>
          {data.writable && <div className="report-preset actions">
            <button className="btn btn-secondary btn-sm" disabled={save.isPending} onClick={() => save.mutate({ kind: 'preset' })}>一键创建四项</button>
            {drafts.length > 0 && <button className="btn btn-secondary btn-sm" disabled={save.isPending}
              onClick={() => save.mutate({ kind: 'publish', ids: drafts.map(task => task.id) })}>发布所有草稿（{drafts.length}）</button>}
          </div>}
          {data.items.map(task => <button className="report-task" key={task.id} aria-pressed={task.id === current?.id}
            onClick={() => select(task.id)}><strong>{task.title}</strong><span className={'status ' + colors[task.status]}>{labels[task.status]}</span></button>)}
          {!data.items.length && <p className="report-note">本班还没有实训任务。</p>}
        </section>
        {current && <section className="panel"><header className="report-detail-header"><div><h2>{current.title}</h2><p>{labels[current.status]}</p></div>
          <div className="actions">
            {data.writable && current.status === 'DRAFT' && <button className="btn btn-primary btn-sm" disabled={save.isPending}
              onClick={() => save.mutate({ kind: 'publish', ids: [current.id] })}>发布本项</button>}
            {data.writable && current.status === 'OPEN' && <button className="btn btn-secondary btn-sm" disabled={save.isPending}
              onClick={() => setClosing(current)}>结束收取</button>}
            {current.status !== 'DRAFT' && <button className="btn btn-primary btn-sm" disabled={download.isPending}
              onClick={() => download.mutate(current.id)}><Download />{download.isPending && download.variables === current.id ? '正在打包…' : '下载本次报告'}</button>}
          </div></header>
          {current.status === 'DRAFT' ? <p className="report-note">发布后，本班学生就可以提交报告。</p> :
            <SubmissionRoster key={current.id} classId={classId} teacherId={teacherId} task={current} />}
        </section>}
      </div>}
    {creating && <Dialog title="新建实训任务" onClose={() => { if (!save.isPending) setCreating(false); }}
      footer={<button form="report-task-form" disabled={!title.trim() || save.isPending} className="btn btn-primary">保存草稿</button>}>
      <form id="report-task-form" onSubmit={createTask}><label className="field">任务名称<input value={title}
        required maxLength={120} onChange={event => setTitle(event.target.value)} /></label></form></Dialog>}
    {closing && <Dialog title="结束收取" onClose={() => { if (!save.isPending) setClosing(null); }}
      footer={<><button className="btn btn-secondary" disabled={save.isPending} onClick={() => setClosing(null)}>取消</button>
        <button className="btn btn-danger" disabled={save.isPending} onClick={() => save.mutate({ kind: 'close', id: closing.id })}>确认结束</button></>}>
      <p>结束「{closing.title}」后，学生将无法再提交或替换照片。已交报告仍可查看和下载。</p></Dialog>}
  </section>;
}
