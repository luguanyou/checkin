import { Save } from 'lucide-react';
import type { ScoreBook, ScoreStudent } from '../../api/scores-types';
import { categories, displayPoints, displayScore } from './score-utils';

type Draft = { points: string; note: string };

export function StudentScoreView({ book, students, student, onSelect, onHistory, drafts, update,
  pending, conflict, reloaded, discard, save }: {
  book: ScoreBook;
  students: ScoreStudent[];
  student?: ScoreStudent;
  onSelect: (student: ScoreStudent) => void;
  onHistory: (student: ScoreStudent) => void;
  drafts: Record<string, Draft>;
  update: (itemId: string, change: Partial<Draft>, source: Draft) => void;
  pending: boolean;
  conflict: boolean;
  reloaded: boolean;
  discard: () => void;
  save: () => void;
}) {
  const disabled = pending || book.readonly || student?.enrollment_status !== 'ACTIVE';
  const count = Object.keys(drafts).length;
  const records = new Map(book.records.filter(row => row.enrollment_id === student?.enrollment_id)
    .map(row => [row.item_id, row]));
  const summary = book.summaries.find(row => row.enrollment_id === student?.enrollment_id);
  const items = book.items.filter(item => student?.enrollment_status === 'ACTIVE' || records.has(item.id))
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  return <div className="by-student">
    <div className="panel score-picker" aria-label="学生列表">
      {!students.length && <p>没有匹配的学生</p>}
      {students.map(row => <button key={row.enrollment_id} disabled={pending}
        aria-pressed={row.enrollment_id === student?.enrollment_id}
        onClick={() => { if (row !== student) onSelect(row); }}>
        <strong>{row.student_name}</strong><small>{row.student_number}{row.enrollment_status === 'REMOVED' && ' · 已移除'}</small>
      </button>)}
    </div>
    {!student ? <p>请从列表选择学生，查看各次积分。</p> : <form onSubmit={e => { e.preventDefault(); save(); }}>
      <div className="actions">
        <h2>{student.student_name} · {student.student_number}</h2>
        <span>当前总分 {displayScore(summary?.final_score)}</span>
        <button type="button" className="btn btn-secondary" onClick={() => onHistory(student)}>变更历史</button>
      </div>
      <p className="form-note">{student.enrollment_status === 'REMOVED' ? '已移除学生的历史成绩只读。' :
        '按日期从新到旧排列。留空表示待评价，输入 0 表示已评零分。'}</p>
      {!items.length ? <p>{student.enrollment_status === 'REMOVED' ? '暂无历史记录。' : '暂无评分项目，请先在项目积分录入中新建项目。'}</p> :
        <div className="panel">{items.map(item => {
          const record = records.get(item.id);
          const points = record ? record.points : item.default_points;
          const source = { points: points ?? '', note: record?.note ?? '' };
          const row = drafts[item.id] ?? source;
          return <div key={item.id} className="student-score-row">
            <div>
              <small>{item.occurred_on} · {categories.find(c => c.key === item.category)?.label}</small>
              <strong>{item.name}</strong>
              {item.description && <small>{item.description}</small>}
              {reloaded && drafts[item.id] && <small>最新积分 {points ?? '待评价'} · {source.note || '无备注'}</small>}
            </div>
            <input type="number" step="0.0001" className="scores-point" aria-label={item.name + '积分'}
              value={row.points} placeholder="待评价" disabled={disabled}
              onChange={e => update(item.id, { points: e.target.value }, source)} />
            <input className="scores-note" aria-label={item.name + '备注'} maxLength={500}
              value={row.note} placeholder="备注（选填）" disabled={disabled}
              onChange={e => update(item.id, { note: e.target.value }, source)} />
            <small>{drafts[item.id] ? '未保存' : points == null ? '待评价' : displayPoints(points) + ' 积分'}</small>
          </div>;
        })}</div>}
      {count > 0 && <div className="student-score-save actions">
        <button type="button" className="btn btn-secondary" disabled={pending} onClick={discard}>放弃修改</button>
        <button className="btn btn-primary" disabled={disabled || conflict}>
          <Save />{pending ? '正在保存…' : `保存 ${count} 项修改`}
        </button>
      </div>}
    </form>}
  </div>;
}
