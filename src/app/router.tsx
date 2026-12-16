import { StudentRegistrationPage } from '../features/registrations/StudentRegistrationPage';
import { RegistrationReviewPage } from '../features/registrations/RegistrationReviewPage';
import { MonitorPage } from '../features/monitors/MonitorPage';
import { SharedLearningPage } from '../features/portal/SharedLearningPage';
import { StudentPortalPage } from '../features/portal/StudentPortalPage';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { LoginPage } from '../features/auth/LoginPage';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { CoursesPage } from '../features/courses/CoursesPage';
import { RosterPage } from '../features/roster/RosterPage';
import { AttendancePage } from '../features/attendance/AttendancePage';
import { RecordsPage } from '../features/records/RecordsPage';
import { RecordDetailPage } from '../features/records/RecordDetailPage';
import { AdminPage } from '../features/admin/AdminPage';
import { ScoresPage } from '../features/scores/ScoresPage';
import { TeachingContentPage } from '../features/teaching-content/TeachingContentPage';
import { TeacherReportsPage } from '../features/training-reports/TeacherReportsPage';
import type { UserRole } from '../api/types';
import { useAuth } from './auth';

function Boot() { return <div className="boot-state" role="status">正在恢复登录状态...</div>; }
function homeFor(role: UserRole | undefined) { return role === 'ADMIN' ? '/admin' : role === 'STUDENT' ? '/student' : '/'; }
function ProtectedRoute() {
  const { status, user } = useAuth(); const location = useLocation();
  if (status === 'restoring') return <Boot />;
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location }} />;
  if (user?.must_change_password) return <Navigate to="/change-password" replace />;
  return <Outlet />;
}
function PublicOnly({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuth();
  if (status === 'restoring') return <Boot />;
  if (status === 'authenticated') return <Navigate to={user?.must_change_password ? '/change-password' : homeFor(user?.role)} replace />;
  return children;
}
function PasswordRoute() {
  const { status, user } = useAuth();
  if (status === 'restoring') return <Boot />;
  if (status === 'anonymous') return <Navigate to="/login" replace />;
  if (!user?.must_change_password) return <Navigate to={homeFor(user?.role)} replace />;
  return <ChangePasswordPage />;
}
function RoleRoute({ role }: { role: UserRole }) {
  const { user } = useAuth();
  if (user?.role !== role) return <Navigate to={homeFor(user?.role)} replace />;
  return <Outlet />;
}
export function AppRoutes() {
  return <Routes>
    <Route path="/learn" element={<SharedLearningPage />} />
    <Route path="/register" element={<PublicOnly><StudentRegistrationPage /></PublicOnly>} />
    <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
    <Route path="/change-password" element={<PasswordRoute />} />
    <Route element={<ProtectedRoute />}>
      <Route element={<RoleRoute role="STUDENT" />}><Route path="student" element={<StudentPortalPage />} /><Route path="student/registrations/:classId" element={<RegistrationReviewPage />} /><Route path="student/monitor/:classId" element={<MonitorPage />} /></Route>
      <Route element={<RoleRoute role="ADMIN" />}>
        <Route path="admin" element={<AdminPage />} />
      </Route>
      <Route element={<RoleRoute role="TEACHER" />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="courses" element={<CoursesPage />} />
          <Route path="classes/:classId/registrations" element={<RegistrationReviewPage />} />
          <Route path="classes/:classId/roster" element={<RosterPage />} />
          <Route path="classes/:classId/teaching-content" element={<TeachingContentPage />} />
          <Route path="classes/:classId/reports" element={<TeacherReportsPage />} />
          <Route path="records" element={<RecordsPage />} />
          <Route path="scores" element={<ScoresPage />} />
          <Route path="records/:sessionId" element={<RecordDetailPage />} />
        </Route>
        <Route path="attendance/:sessionId" element={<AttendancePage />} />
      </Route>
    </Route>
    <Route path="*" element={<main className="not-found"><h1>页面不存在</h1><a href={import.meta.env.BASE_URL}>返回工作台</a></main>} />
  </Routes>;
}
