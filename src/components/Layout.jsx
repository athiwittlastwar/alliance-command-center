import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const navItems = [
  { to: '/', label: '🏠 Dashboard', end: true },
  { to: '/members', label: '👥 Members' },
  { to: '/activity-log', label: '📈 Activity Log' },
  { to: '/events', label: '⚔️ Events' },
  { to: '/battlefield', label: '🗺️ Battlefield' },
  { to: '/rankings', label: '🏆 Rankings' },
  { to: '/conductor', label: '🚂 Train Conductor' },
]

const adminNavItems = [
  { to: '/alliance-settings', label: '⚙️ Alliance settings' },
  { to: '/users', label: '🧑‍💼 Users' },
  { to: '/audit-log', label: '🧾 Audit log' },
]

export default function Layout() {
  const { profile, signOut } = useAuth()

  return (
    <div className="min-h-screen bg-bg flex">
      <aside className="w-56 shrink-0 bg-panel border-r border-border p-4 flex flex-col">
        <div className="text-lg font-semibold text-text mb-6 px-2">Alliance HQ</div>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `block rounded-lg px-3 py-2 text-sm font-medium ${
                  isActive
                    ? 'bg-amber text-white'
                    : 'text-text hover:bg-hover'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}

          {profile?.role === 'admin' && (
            <>
              <div className="border-t border-border my-2" />
              {adminNavItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `block rounded-lg px-3 py-2 text-sm font-medium ${
                      isActive
                        ? 'bg-amber text-white'
                        : 'text-text hover:bg-hover'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </>
          )}
        </nav>

        <div className="border-t border-border pt-4 mt-4">
          <p className="text-sm font-medium text-text">{profile?.display_name}</p>
          <p className="text-xs text-muted mb-3">
            {profile?.role === 'admin' ? 'Administrator' : profile?.alliances?.abbreviation}
          </p>
          <button
            onClick={signOut}
            className="text-xs text-muted hover:text-danger"
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}