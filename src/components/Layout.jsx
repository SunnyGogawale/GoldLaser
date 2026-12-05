import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Outlet, useNavigate, useLocation, useOutlet } from 'react-router-dom'
import {
  LayoutDashboard,
  FileText,
  Users,
  User,
  LogOut,
  Moon,
  Sun,
  Menu,
  Settings,
  Truck,
  CreditCard,
  ClipboardCheck,
  Archive,
  Package,
  Activity
} from 'lucide-react'
import { clearAuthSession, getAuthValue, recordLogout } from '../utils/authStorage'
import { ROUTES } from '../config/routes'
import { NAVIGATION_LABELS } from '../config/text'
import { ROLES } from '../constants/roles'
import { overlayMotionProps } from './motionProps'
import MotionButton from './MotionButton'
import SettingsModal from './SettingsModal'

function Layout({ setIsLoggedIn, theme, toggleTheme }) {
  const navigate = useNavigate()
  const location = useLocation()
  const outlet = useOutlet()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [, setProfileVersion] = useState(0)

  const isAdmin = (getAuthValue('userRole') || '').toLowerCase() === ROLES.admin
  const userFullName = (getAuthValue('userFullName') || '').trim()
  const userEmail = (getAuthValue('userEmail') || '').trim()
  const userRoleLabel = isAdmin ? 'Admin' : 'User'
  const userAvatarLetter = (userFullName || userEmail || userRoleLabel).trim().charAt(0).toUpperCase() || 'U'

  const navSections = [
    {
      label: null,
      items: [
        { id: ROUTES.dashboard, icon: <LayoutDashboard size={20} />, label: NAVIGATION_LABELS.dashboard }
      ]
    },
    {
      label: 'Masters',
      items: [
        { id: ROUTES.customers, icon: <Users size={20} />, label: NAVIGATION_LABELS.customers },
        { id: ROUTES.vendors, icon: <Truck size={20} />, label: NAVIGATION_LABELS.vendors }
      ]
    },
    {
      label: 'Transactions',
      items: [
        { id: ROUTES.invoices, icon: <FileText size={20} />, label: NAVIGATION_LABELS.invoices },
        { id: ROUTES.payments, icon: <CreditCard size={20} />, label: NAVIGATION_LABELS.payments },
        { id: ROUTES.purchaseInvoices, icon: <FileText size={20} />, label: NAVIGATION_LABELS.purchaseInvoices },
        { id: ROUTES.purchasePayments, icon: <CreditCard size={20} />, label: NAVIGATION_LABELS.purchasePayments }
      ]
    },
    {
      label: 'Reports',
      items: [
        { id: ROUTES.reports, icon: <ClipboardCheck size={20} />, label: NAVIGATION_LABELS.reports }
      ]
    },
    ...(isAdmin
      ? [{
          label: 'Admin',
          items: [
            { id: ROUTES.users, icon: <User size={20} />, label: NAVIGATION_LABELS.users },
            { id: ROUTES.products, icon: <Package size={20} />, label: NAVIGATION_LABELS.products },
            { id: ROUTES.backups, icon: <Archive size={20} />, label: NAVIGATION_LABELS.backups },
            { id: ROUTES.loadBalancing, icon: <Activity size={20} />, label: NAVIGATION_LABELS.loadBalancing },
            { id: ROUTES.rateLimitActivities, icon: <Activity size={20} />, label: NAVIGATION_LABELS.rateLimitActivities }
          ]
        }]
      : [])
  ]
  const navItems = navSections.flatMap((section) => section.items)
  const activeItem = navItems.find((item) => item.id === location.pathname)
  const pageTitle = activeItem ? activeItem.label : 'Dashboard'

  const handleLogout = useCallback(() => {
    recordLogout()
    clearAuthSession()
    setIsLoggedIn(false)
    setIsProfileMenuOpen(false)
    setIsSettingsOpen(false)
    navigate(ROUTES.login, { replace: true })
  }, [navigate, setIsLoggedIn])

  const handleSessionExpired = useCallback(() => {
    clearAuthSession()
    setIsLoggedIn(false)
    setIsSettingsOpen(false)
    navigate(ROUTES.login, { replace: true })
  }, [navigate, setIsLoggedIn])

  useEffect(() => {
    setIsMobileMenuOpen(false)
    setIsProfileMenuOpen(false)
    setIsSettingsOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!isMobileMenuOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsMobileMenuOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isMobileMenuOpen])

  useEffect(() => {
    if (!isProfileMenuOpen) return
    const onDocClick = (e) => {
      const btn = e.target?.closest?.('.user-avatar-btn')
      const menu = e.target?.closest?.('.user-avatar-menu')
      if (btn || menu) return
      setIsProfileMenuOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsProfileMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('touchstart', onDocClick, { passive: true })
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('touchstart', onDocClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isProfileMenuOpen])

  const openSettings = () => {
    setIsProfileMenuOpen(false)
    setIsSettingsOpen(true)
  }

  return (
    <div className="app-container">
      <aside className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''} ${isMobileMenuOpen ? 'mobile-show' : ''}`} aria-label="Sidebar Navigation">
        <div className="sidebar-header">
          <MotionButton
            type="button"
            className={`nav-item sidebar-toggle-btn sidebar-brand ${isSidebarCollapsed ? 'is-collapsed' : ''}`}
            onClick={() => {
              const isMobile = window.matchMedia && window.matchMedia('(max-width: 1024px)').matches
              if (isMobile) {
                setIsMobileMenuOpen((v) => !v)
                return
              }
              setIsSidebarCollapsed((v) => !v)
            }}
            aria-label="Toggle sidebar"
          >
            <div className="logo-icon">G</div>
            {!isSidebarCollapsed && <span className="sidebar-brand-text">GoldFlow</span>}
          </MotionButton>
        </div>

        <nav className="sidebar-nav" aria-label="Primary">
          {navSections.map((section, sectionIndex) => (
            <div className="nav-section" key={section.label || `nav-section-${sectionIndex}`}>
              {section.label && !isSidebarCollapsed && (
                <div className="nav-section-label">{section.label}</div>
              )}
              {section.items.map((item) => {
                const isActive = location.pathname === item.id
                return (
                  <MotionButton
                    key={item.id}
                    type="button"
                    className={`nav-item ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      navigate(item.id)
                      setIsMobileMenuOpen(false)
                    }}
                    title={item.label}
                  >
                    {item.icon}
                    {!isSidebarCollapsed && <span>{item.label}</span>}
                  </MotionButton>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <MotionButton
            type="button"
            className="nav-item logout-btn"
            onClick={handleLogout}
            title="Logout"
          >
            <LogOut size={20} />
            {!isSidebarCollapsed && <span>Logout</span>}
          </MotionButton>
        </div>
      </aside>

      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            className="mobile-overlay"
            onClick={() => setIsMobileMenuOpen(false)}
            {...overlayMotionProps}
          />
        )}
      </AnimatePresence>

      <div className="main-content">
        <header className="header">
          <div className="header-title">
            <MotionButton
              type="button"
              className="menu-toggle mobile-only"
              onClick={() => {
                setIsMobileMenuOpen((v) => {
                  const next = !v
                  if (next) setIsSidebarCollapsed(false)
                  return next
                })
              }}
              style={{ marginRight: '1rem' }}
              aria-label="Toggle menu"
            >
              <Menu size={24} />
            </MotionButton>
            <h2 style={{ color: 'var(--text-header)', margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
              {pageTitle}
            </h2>
          </div>

          <div className="header-actions">
            <MotionButton
              type="button"
              onClick={toggleTheme}
              className="icon-btn"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </MotionButton>

            <div style={{ position: 'relative' }}>
              <MotionButton
                type="button"
                className="user-avatar-btn"
                title="Account"
                aria-label="Account"
                aria-haspopup="menu"
                aria-expanded={isProfileMenuOpen}
                onClick={() => setIsProfileMenuOpen((v) => !v)}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: 'var(--primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontWeight: 700,
                  fontSize: '0.875rem',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                {userAvatarLetter}
              </MotionButton>

              <AnimatePresence>
                {isProfileMenuOpen && (
                  <motion.div
                    className="user-avatar-menu dropdown-menu"
                    role="menu"
                    initial={{ opacity: 0, y: -8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                  >
                    <div className="dropdown-header">
                      <div className="dropdown-header-name">{userFullName || userRoleLabel}</div>
                      <div className="dropdown-header-meta">{userEmail || userRoleLabel}</div>
                    </div>
                    <MotionButton
                      type="button"
                      role="menuitem"
                      onClick={openSettings}
                      className="dropdown-item"
                    >
                      <Settings size={16} />
                      Settings
                    </MotionButton>
                    <MotionButton
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="dropdown-item dropdown-item-danger"
                    >
                      <LogOut size={16} />
                      Logout
                    </MotionButton>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onSessionExpired={handleSessionExpired}
          onProfileUpdated={() => setProfileVersion((v) => v + 1)}
          isAdmin={isAdmin}
          userFullName={userFullName}
          userEmail={userEmail}
          userRoleLabel={userRoleLabel}
        />

        <div className="page-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              style={{ minHeight: '100%' }}
            >
              {outlet || <Outlet />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

export default Layout
