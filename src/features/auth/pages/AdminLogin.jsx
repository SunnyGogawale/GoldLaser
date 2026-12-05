import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail, ShieldCheck } from 'lucide-react'
import { ROUTES } from '../../../config/routes'
import { ROLES } from '../../../constants/roles'
import MotionButton from '../../../components/MotionButton'
import { handleApiError, showSuccessToast } from '../../../utils/toast'
import AuthLayout from '../components/AuthLayout'
import PasswordInput from '../components/PasswordInput'
import { extractAuthErrorMessage, signInWithRole } from '../utils/authActions'

const AdminLogin = ({ setIsLoggedIn, theme, toggleTheme }) => {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      await signInWithRole({
        email,
        password,
        requiredRole: ROLES.admin,
        fallbackMessage: 'Invalid admin credentials'
      })
      showSuccessToast('Admin login successful')
      setIsLoggedIn(true)
      navigate(ROUTES.dashboard, { replace: true })
    } catch (err) {
      const errorMessage = extractAuthErrorMessage(err, 'Invalid admin credentials')
      handleApiError(err, errorMessage)
      setError(errorMessage)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      theme={theme}
      toggleTheme={toggleTheme}
      isAdmin
      closeTo={ROUTES.login}
      logoIcon={<ShieldCheck size={28} color="var(--danger)" />}
      logoText="Admin Panel"
      logoTextStyle={{ color: 'var(--danger)' }}
      title="Admin Login"
      subtitle="Enter your credentials to access the administrative dashboard."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="login-input-group">
          <div className="login-input-wrapper">
            <Mail size={18} className="input-icon" />
            <input
              type="email"
              placeholder="Admin Email"
              aria-label="Admin Email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="login-input-group">
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin Password"
            autoComplete="current-password"
          />
        </div>

        <MotionButton type="submit" className="login-submit-btn admin-btn" disabled={loading}>
          {loading ? 'Authenticating...' : 'Access Admin Dashboard'}
        </MotionButton>

        <div className="login-footer">
          <span>Not an admin?</span>
          <Link to={ROUTES.login} className="signup-link">User Login</Link>
        </div>
      </form>
    </AuthLayout>
  )
}

export default AdminLogin
