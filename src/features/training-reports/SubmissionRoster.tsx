import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../app/auth';
import type { ReportTask, ReportRosterRow } from '../../api/training-report-types';
import { Dialog } from '../../components/Dialog';
import { ErrorState, LoadingState } from '../../components/AsyncState';

type Filter = '全部' | '已交' | '未交';
type Scope = { classId: string; teacherId?: string; task: ReportTask };

export function SubmissionRoster(scope: Scope) {
  const { classId, teacherId, task } = scope;
  const { reports } = useApi();
  const [filter, setFilter] = useState<Filter>('全部');
  const [viewingId, setViewingId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['report-roster', teacherId, classId, task.id],
    queryFn: () => reports.roster(classId, task.id),
    refetchInterval: task.status === 'OPEN' ? 15000 : false,
  });
  if (query.isPending) return <LoadingState label="正在读取上交名单…" />;
  if (query.error) return <ErrorState message={query.error.message} retry={() => void query.refetch()} />;
  const data = query.data;
  const viewing = data.items.find(row => row.enrollment_id === viewingId && row.pages.length);
  const counts = { '全部': data.total, '已交': data.submitted, '未交': data.missing };
  const visible = data.items.filter(row => filter === '全部' || (filter === '已交') === (row.page_count > 0));
  return <>
    <div className="report-filter" aria-label="上交情况" role="group">
      {(['全部', '已交', '未交'] as const).map(value => <button key={value} aria-pressed={value === filter}
        onClick={() => setFilter(value)}>{value === '全部' ? '应交' : value} <strong>{counts[value]}</strong></button>)}
    </div>
    <div className="table-scroll"><table><thead><tr><th>学生</th><th>上交情况</th><th>最后提交时间</th><th>报告</th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.enrollment_id}><td><strong>{row.name}</strong><small>{row.student_number}</small></td>
        <td><span className={'status ' + (row.page_count ? 'present' : 'leave')}>{row.page_count ? '已交' : '未交'}</span></td>
        <td>{row.submitted_at ? new Date(row.submitted_at).toLocaleString('zh-CN', { hour12: false }) : '—'}</td>
        <td>{row.page_count ? <button className="btn btn-secondary btn-sm" onClick={() => setViewingId(row.enrollment_id)}
          aria-label={`查看${row.name}的报告`}>查看 · {row.page_count} 页</button> : '—'}</td></tr>)}</tbody></table></div>
    {!visible.length && <p className="report-note">{filter === '全部' ? '班级名单中暂无学生。' : `暂无${filter}学生。`}</p>}
    {viewing && <ReportPreview key={viewing.submitted_at} {...scope} row={viewing} close={() => setViewingId(null)} />}
  </>;
}

function ReportPreview({ classId, teacherId, task, row, close }: Scope & { row: ReportRosterRow; close(): void }) {
  const { reports } = useApi();
  const [index, setIndex] = useState(0);
  const page = row.pages[index];
  const query = useQuery({
    queryKey: ['report-photo', teacherId, classId, task.id, page.id],
    queryFn: () => reports.page(classId, task.id, page.id),
    gcTime: 0,
  });
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!query.data) return;
    const url = URL.createObjectURL(query.data.blob);
    setPhoto({ blob: query.data.blob, url });
    return () => URL.revokeObjectURL(url);
  }, [query.data]);
  return <Dialog title={row.name + '的报告'} description={row.student_number + ' · ' + task.title} onClose={close}
    footer={<><button className="btn btn-secondary" disabled={!index} onClick={() => setIndex(index - 1)}>上一页</button>
      <span className="report-page-no">{index + 1} / {row.pages.length}</span>
      <button className="btn btn-secondary" disabled={index + 1 >= row.pages.length} onClick={() => setIndex(index + 1)}>下一页</button></>}>
    {query.error ? <ErrorState message={query.error.message} retry={() => void query.refetch()} /> :
      photo && query.data?.blob === photo.blob ? <img className="teacher-report-photo" src={photo.url} alt={`报告第 ${index + 1} 页`} /> : <LoadingState label="正在读取照片…" />}
  </Dialog>;
}
