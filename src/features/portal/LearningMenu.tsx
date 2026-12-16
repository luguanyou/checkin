import { ClipboardList, Files, NotebookPen, ChartNoAxesColumn } from 'lucide-react';

const modules = [
  { id: 'assignments', label: '作业', Icon: ClipboardList },
  { id: 'materials', label: '课程资料', Icon: Files },
  { id: 'reports', label: '实训报告', Icon: NotebookPen },
  { id: 'records', label: '考勤成绩', Icon: ChartNoAxesColumn },
] as const;

export function LearningMenu({ active, onSelect, guest = false, quick = false }: {
  active: string; onSelect: (id: string) => void; guest?: boolean; quick?: boolean;
}) {
  return <nav className="learning-menu" aria-label="课程菜单">
    {(guest ? modules.slice(0, 2) : modules).map(({ id, label, Icon }) =>
      <button key={id} aria-pressed={active === id} onClick={() => onSelect(id)}>
        <Icon aria-hidden="true" size={21} />{quick && id === 'records' ? '我的考勤' : label}
      </button>)}
  </nav>;
}

export function showMaterial(id: string, select: (id: string) => void) {
  select('materials');
  requestAnimationFrame(() => {
    const target = document.getElementById('teaching-' + id);
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  });
}
