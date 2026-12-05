import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail } from 'lucide-react'
import { ROUTES } from '../../../config/routes'
import { ROLES } from '../../../constants/roles'
import MotionButton from '../../../components/MotionButton'
import { handleApiError, showSuccessToast } from '../../../utils/toast'
import AuthLayout from '../components/AuthLayout'
import PasswordInput from '../components/PasswordInput'
import { extractAuthErrorMessage, signInWithRole } from '../utils/authActions'

const Login = ({ setIsLoggedIn, theme, toggleTheme }) => {
  const [showAdminLink, setShowAdminLink] = useState(false)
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
        requiredRole: ROLES.user,
        fallbackMessage: 'Invalid email or password'
      })
      showSuccessToast('Login successful')
      setIsLoggedIn(true)
      navigate(ROUTES.dashboard, { replace: true })
    } catch (err) {
      const errorMessage = extractAuthErrorMessage(err, 'Invalid email or password')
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
      title="Sign in with email"
      onTitleDoubleClick={() => setShowAdminLink((prev) => !prev)}
      subtitle="Access your personalized jewelry management assistant."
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
              placeholder="Email"
              aria-label="Email"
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
            placeholder="Password"
            autoComplete="current-password"
          />
        </div>

        <div className="login-extra">
          <Link to={ROUTES.forgotPassword} name="forgot-password" className="forgot-password">
            Forgot password?
          </Link>
        </div>

        <MotionButton type="submit" className="login-submit-btn" disabled={loading}>
          {loading ? 'Signing in...' : 'Get Started'}
        </MotionButton>

        {showAdminLink && (
          <div className="login-footer">
            <span>Are you an admin?</span>
            <Link to={ROUTES.adminLogin} className="signup-link">Admin Login</Link>
          </div>
        )}

        <div className="login-footer">
          <span>Don&apos;t have an account?</span>
          <Link to={ROUTES.signUp} className="signup-link">Sign Up</Link>
        </div>
      </form>
    </AuthLayout>
  )
}

export default Login
