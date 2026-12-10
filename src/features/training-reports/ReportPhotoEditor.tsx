import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Camera, ImagePlus } from 'lucide-react';
import { useApi, useAuth } from '../../app/auth';
import { ApiError } from '../../api/client';
import type { DraftPage, ReportSubmission } from '../../api/training-report-types';

const accepted = 'image/jpeg,image/png,image/webp';
type PhotoScope = { classId: string; taskId: string };

function Photo({ classId, taskId, page, position }: PhotoScope & { page: DraftPage; position: number }) {
  const api = useApi();
  const { user } = useAuth();
  const remote = useQuery({
    queryKey: ['report-photo', user?.id, classId, taskId, page.id],
    queryFn: () => api.reports.page(classId, taskId, page.id, true),
    enabled: !page.file, staleTime: Infinity, gcTime: 0,
  });
  const blob = page.file ?? remote.data?.blob;
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) return;
    const source = URL.createObjectURL(blob);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [blob]);
  if (remote.error && !page.file) return <button className="btn" onClick={() => void remote.refetch()}>重新加载第 {position} 页</button>;
  return url ? <a href={url} target="_blank" rel="noreferrer" aria-label={`放大第 ${position} 页`}>
    <img src={url} alt={`报告第 ${position} 页`} />
  </a> : <span>读取照片中…</span>;
}

export function ReportPhotoEditor({ classId, taskId, writable, submission, onSaved, onReload, setBusy }: PhotoScope & {
  writable: boolean; submission: ReportSubmission; onSaved: (result: ReportSubmission) => void;
  onReload: () => void; setBusy: (value: boolean) => void;
}) {
  const api = useApi();
  const sequence = useRef(0);
  const [pages, setPages] = useState<DraftPage[]>(() => submission.pages.map(p => ({ id: p.id })));
  const [dirty, setDirty] = useState(false);
  const save = useMutation({
    mutationFn: () => api.reports.submit(classId, taskId, submission.version, pages),
    onMutate: () => setBusy(true),
    onSuccess: onSaved,
    onSettled: () => setBusy(false),
  });
  function edit(next: DraftPage[]) {
    setPages(next);
    setDirty(true);
    save.reset();
  }
  function pick(input: HTMLInputElement, index?: number) {
    const added = Array.from(input.files ?? [], file => ({ id: `new-${++sequence.current}`, file }));
    input.value = '';
    if (!added.length) return;
    if (index === undefined) edit([...pages, ...added]);
    else edit(pages.map((page, i) => i === index ? added[0] : page));
  }
  function move(from: number, to: number) {
    const next = [...pages];
    next.splice(to, 0, ...next.splice(from, 1));
    edit(next);
  }
  return <div>
    <p role="status">{submission.submitted_at ? `已提交 · 共 ${submission.pages.length} 页 · ${new Date(submission.submitted_at).toLocaleString('zh-CN')}` : '尚未提交报告'}
      {!writable && ' · 已结束收取'}</p>
    <fieldset disabled={save.isPending} className="report-editor">
      <legend className="sr-only">报告照片</legend>
      {writable && <div className="actions">
        <label className="btn btn-secondary"><ImagePlus size={18} />选择照片<input type="file" className="sr-only" accept={accepted} multiple onChange={e => pick(e.currentTarget)} /></label>
        <label className="btn btn-secondary"><Camera size={18} />拍照<input type="file" className="sr-only" accept={accepted} capture="environment" onChange={e => pick(e.currentTarget)} /></label>
      </div>}
      {pages.length > 0 && <ol className="report-photo-grid">{pages.map((page, i) => <li key={page.id}>
        <div className="report-photo-preview"><Photo classId={classId} taskId={taskId} page={page} position={i + 1} /></div>
        <strong>第 {i + 1} 页</strong>
        {writable && <div className="report-photo-actions">
          <button className="btn btn-ghost btn-sm" disabled={!i} aria-label={`前移第 ${i + 1} 页`} onClick={() => move(i, i - 1)}>前移</button>
          <button className="btn btn-ghost btn-sm" disabled={i === pages.length - 1} aria-label={`后移第 ${i + 1} 页`} onClick={() => move(i, i + 1)}>后移</button>
          <label className="btn btn-ghost btn-sm">换图<input aria-label={`替换第 ${i + 1} 页`} className="sr-only" type="file" accept={accepted} onChange={e => pick(e.currentTarget, i)} /></label>
          <button className="btn btn-ghost btn-sm" aria-label={`删除第 ${i + 1} 页`} onClick={() => edit(pages.filter(p => p.id !== page.id))}>删除</button>
        </div>}
      </li>)}</ol>}
      {writable && <>
        <p className="form-note">支持 JPG、PNG、WebP，可多选。提交前请按报告页码排列照片。</p>
        <button className="btn btn-primary" disabled={!dirty || !pages.length || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? '正在提交…' : submission.version ? '更新报告' : '提交报告'}
        </button>
      </>}
      {save.error && <p className="form-alert" role="alert">{save.error.message}
        {save.error instanceof ApiError && save.error.status === 409 &&
          <button className="btn btn-secondary" onClick={onReload}>读取最新报告</button>}
      </p>}
    </fieldset>
  </div>;
}
