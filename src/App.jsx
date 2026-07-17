import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Members from './pages/Members'
import ActivityLog from './pages/ActivityLog'
import Events from './pages/Events'
import Battlefield from './pages/Battlefield'
import Rankings from './pages/Rankings'
import Conductor from './pages/Conductor'
import AllianceSettings from './pages/AllianceSettings'
import Users from './pages/Users'
import AuditLog from './pages/AuditLog'

function RequireAuth({ children }) {
  const { session, loading } = useAuth()
  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted">Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  return children
}

function AppRoutes() {
  const { session } = useAuth()

  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to="/" replace /> : <Login />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="members" element={<Members />} />
        <Route path="activity-log" element={<ActivityLog />} />
        <Route path="events" element={<Events />} />
        <Route path="battlefield" element={<Battlefield />} />
        <Route path="rankings" element={<Rankings />} />
        <Route path="conductor" element={<Conductor />} />
        <Route path="alliance-settings" element={<AllianceSettings />} />
        <Route path="users" element={<Users />} />
        <Route path="audit-log" element={<AuditLog />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}