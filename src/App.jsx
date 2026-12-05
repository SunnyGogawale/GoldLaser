import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom'
const Login = lazy(() => import('./features/auth/pages/Login'))
const AdminLogin = lazy(() => import('./features/auth/pages/AdminLogin'))
const SignUp = lazy(() => import('./features/auth/pages/SignUp'))
const ForgotPassword = lazy(() => import('./features/auth/pages/ForgotPassword'))
import Layout from './components/Layout'
import ErrorBoundary from './components/ErrorBoundary'
const Dashboard = lazy(() => import('./features/dashboard/pages/Dashboard'))
const Customer = lazy(() => import('./features/customers/pages/Customer'))
const Invoice = lazy(() => import('./features/sales/pages/Invoice'))
const Payment = lazy(() => import('./features/sales/pages/Payment'))
const Reports = lazy(() => import('./features/reports/pages/Reports'))
const User = lazy(() => import('./features/admin/pages/User'))
const Backup = lazy(() => import('./features/admin/pages/Backup'))
const Product = lazy(() => import('./features/admin/pages/Product'))
const LoadBalancing = lazy(() => import('./features/admin/pages/LoadBalancing'))
const RateLimitActivities = lazy(() => import('./features/admin/pages/RateLimitActivities'))
const Vendor = lazy(() => import('./features/vendors/pages/Vendor'))
const PurchaseInvoice = lazy(() => import('./features/purchases/pages/PurchaseInvoice'))
const PurchasePayment = lazy(() => import('./features/purchases/pages/PurchasePayment'))
import { clearAuthSession, getAuthToken, getAuthValue, getLastActivityAt, markSessionActivity, recordLogout } from './utils/authStorage'
const PageTransition = lazy(() => import('./components/PageTransition'))
import ToastProvider from './components/ToastProvider'
import { ROUTES } from './config/routes'
import { APP_CONFIG } from './config/app-config'
import { ROLES } from './constants/roles'
import './App.css'

function IdleSessionManager({ isLoggedIn, onLogout, timeoutMs = APP_CONFIG.idleSessionTimeoutMs }) {
  const navigate = useNavigate()

  useEffect(() => {
    if (!isLoggedIn) return

    let lastMarkedAt = 0
    const markActivity = (force = false) => {
      const now = Date.now()
      if (!force && now - lastMarkedAt < 5000) return
      lastMarkedAt = now
      markSessionActivity()
    }

    markActivity(true)

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']
    const onUserActivity = () => markActivity(false)
    for (const eventName of events) {
      window.addEventListener(eventName, onUserActivity, { passive: true })
    }

    const onVisibilityChange = () => {
      if (!document.hidden) markActivity(true)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const intervalId = window.setInterval(() => {
      const token = getAuthToken()
      if (!token) {
        onLogout()
        navigate(ROUTES.login, { replace: true })
        return
      }

      const lastActivityAt = getLastActivityAt()
      if (lastActivityAt && Date.now() - lastActivityAt >= timeoutMs) {
        onLogout()
        navigate(ROUTES.login, { replace: true })
      }
    }, 1000)

    return () => {
      window.clearInterval(intervalId)
      for (const eventName of events) {
        window.removeEventListener(eventName, onUserActivity)
      }
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [isLoggedIn, navigate, onLogout, timeoutMs])

  return null
}

function UnauthorizedSessionHandler({ onUnauthorized }) {
  const navigate = useNavigate()

  useEffect(() => {
    const handleUnauthorized = () => {
      onUnauthorized()
      navigate(ROUTES.login, { replace: true })
    }

    window.addEventListener('auth:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [navigate, onUnauthorized])

  return null
}

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem('theme')
    return savedTheme === 'dark' ? 'dark' : 'light'
  })

  useEffect(() => {
    const token = getAuthToken()
    setIsLoggedIn(Boolean(token))
  }, [])

  // Apply theme to document
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark')
    } else {
      document.documentElement.removeAttribute('data-theme')
    }
    localStorage.setItem('theme', theme)
  }, [theme])

  const toggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light')
  }

  const logout = useCallback(() => {
    recordLogout()
    clearAuthSession()
    setIsLoggedIn(false)
  }, [])
  const handleUnauthorized = useCallback(() => {
    clearAuthSession()
    setIsLoggedIn(false)
  }, [])

  const withPageTransition = (element) => <PageTransition>{element}</PageTransition>
  const isAdmin = getAuthValue('userRole').toLowerCase() === ROLES.admin
  const requireAuth = (element) => (isLoggedIn ? element : <Navigate to={ROUTES.login} replace />)
  const requireAdmin = (element) => (!isLoggedIn ? <Navigate to={ROUTES.login} replace /> : isAdmin ? element : <Navigate to={ROUTES.dashboard} replace />)
  const guestOnly = (element) => (isLoggedIn ? <Navigate to={ROUTES.dashboard} replace /> : withPageTransition(element))

  return (
    <ErrorBoundary>
      <ToastProvider theme={theme}>
        <BrowserRouter>
          <IdleSessionManager isLoggedIn={isLoggedIn} onLogout={logout} />
          <UnauthorizedSessionHandler onUnauthorized={handleUnauthorized} />
          <Suspense
            fallback={
              <div className="suspense-fallback" role="status" aria-live="polite">
                <div className="suspense-spinner" />
                <span>Loading GoldFlow...</span>
              </div>
            }
          >
          <Routes>
          {/* Auth Routes */}
          <Route
            path={ROUTES.login}
            element={guestOnly(<Login setIsLoggedIn={setIsLoggedIn} theme={theme} toggleTheme={toggleTheme} />)}
          />
          <Route
            path={ROUTES.adminLogin}
            element={guestOnly(<AdminLogin setIsLoggedIn={setIsLoggedIn} theme={theme} toggleTheme={toggleTheme} />)}
          />
          <Route path={ROUTES.signUp} element={guestOnly(<SignUp theme={theme} toggleTheme={toggleTheme} />)} />
          <Route path={ROUTES.forgotPassword} element={guestOnly(<ForgotPassword theme={theme} toggleTheme={toggleTheme} />)} />
          
          {/* Protected Routes with Layout */}
          <Route element={<Layout setIsLoggedIn={setIsLoggedIn} theme={theme} toggleTheme={toggleTheme} />}>
            <Route index element={<Navigate to={isLoggedIn ? ROUTES.dashboard : ROUTES.login} replace />} />
            <Route path={ROUTES.dashboard} element={requireAuth(<Dashboard />)} />
            <Route path={ROUTES.customers} element={requireAuth(<Customer />)} />
            <Route path={ROUTES.vendors} element={requireAuth(<Vendor />)} />
            <Route path={ROUTES.invoices} element={requireAuth(<Invoice />)} />
            <Route path={ROUTES.payments} element={requireAuth(<Payment />)} />
            <Route path={ROUTES.purchaseInvoices} element={requireAuth(<PurchaseInvoice />)} />
            <Route path={ROUTES.purchasePayments} element={requireAuth(<PurchasePayment />)} />
            <Route path={ROUTES.reports} element={requireAuth(<Reports />)} />
            <Route path={ROUTES.users} element={requireAuth(<User />)} />
            <Route path={ROUTES.backups} element={requireAuth(<Backup />)} />
            <Route path={ROUTES.products} element={requireAuth(<Product />)} />
            <Route path={ROUTES.loadBalancing} element={requireAdmin(<LoadBalancing />)} />
            <Route path={ROUTES.rateLimitActivities} element={requireAdmin(<RateLimitActivities />)} />
            <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
          </Route>
        </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  )
}

export default App
