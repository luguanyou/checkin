import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ToastProvider';
import { TeacherReportsPage } from './TeacherReportsPage';

const reports = vi.hoisted(() => ({
  list: vi.fn(), preset: vi.fn(), publish: vi.fn(), roster: vi.fn(), archive: vi.fn(), page: vi.fn(),
}));
vi.mock('../../app/auth', () => ({
  useApi: () => ({ reports }),
  useAuth: () => ({ user: { id: 'teacher' } }),
}));

it('publishes a preset, filters the roster and downloads both archive scopes', async () => {
  const tasks = [
    { id: 'p1', title: '实训一', status: 'DRAFT' },
    { id: 'p2', title: '实训二', status: 'DRAFT' },
  ];
  const info = { course_name: '网络服务器配置与管理', class_name: '网络一班', writable: true };
  reports.list.mockResolvedValueOnce({ ...info, items: [] });
  reports.preset.mockImplementation(async () => {
    reports.list.mockResolvedValue({ ...info, items: tasks });
  });
  reports.publish.mockImplementation(async () => {
    reports.list.mockResolvedValue({ ...info, items: [{ ...tasks[0], status: 'OPEN' }, tasks[1]] });
  });
  reports.roster.mockResolvedValue({
    total: 2, submitted: 1, missing: 1,
    items: [
      { enrollment_id: 'e1', student_number: '001', name: '学生甲', submitted_at: '2026-12-10T06:00:00Z',
        page_count: 1, pages: [{ id: 'page-1', position: 1 }] },
      { enrollment_id: 'e2', student_number: '002', name: '学生乙', page_count: 0, pages: [] },
    ],
  });
  reports.page.mockResolvedValue({ blob: new Blob(['jpg'], { type: 'image/jpeg' }) });
  reports.archive.mockResolvedValue({ blob: new Blob(['zip']), filename: '报告.zip' });
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report');
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}>
    <ToastProvider><MemoryRouter initialEntries={['/classes/c1/reports']}>
      <Routes><Route path="/classes/:classId/reports" element={<TeacherReportsPage />} /></Routes>
    </MemoryRouter></ToastProvider>
  </QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: '一键创建四项' }));
  expect(reports.preset).toHaveBeenCalledWith('c1');
  await user.click(await screen.findByRole('button', { name: '发布本项' }));
  expect(reports.publish).toHaveBeenCalledWith('c1', ['p1']);
  await user.click(await screen.findByRole('button', { name: '未交 1' }));
  expect(screen.getByText('学生乙')).toBeInTheDocument();
  expect(screen.queryByText('学生甲')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '已交 1' }));
  await user.click(screen.getByRole('button', { name: '查看学生甲的报告' }));
  expect(await screen.findByRole('img', { name: '报告第 1 页' })).toBeInTheDocument();
  expect(reports.page).toHaveBeenCalledWith('c1', 'p1', 'page-1');
  await user.keyboard('{Escape}');

  await user.click(screen.getByRole('button', { name: '下载本次报告' }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(reports.archive).toHaveBeenLastCalledWith('c1', 'p1');
  await user.click(await screen.findByRole('button', { name: '下载全班报告' }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  expect(reports.archive).toHaveBeenLastCalledWith('c1', undefined);

  click.mockRestore();
  createObjectURL.mockRestore();
  revokeObjectURL.mockRestore();
});
