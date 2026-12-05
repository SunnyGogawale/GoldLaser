import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { ChevronLeft, Mail } from 'lucide-react'
import MotionButton from '../../../components/MotionButton'
import { showInfoToast } from '../../../utils/toast'
import { ROUTES } from '../../../config/routes'
import AuthLayout from '../components/AuthLayout'

const ForgotPassword = ({ theme, toggleTheme }) => {
  const [email, setEmail] = useState('')
  const navigate = useNavigate()

  const handleSubmit = (e) => {
    e.preventDefault()
    showInfoToast('Please contact your administrator to reset your password.')
    navigate(ROUTES.login)
  }

  return (
    <AuthLayout
      theme={theme}
      toggleTheme={toggleTheme}
      closeTo={ROUTES.login}
      title="Reset Password"
      subtitle="Enter your email to request a password reset from your administrator."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        <div className="login-input-group">
          <div className="login-input-wrapper">
            <Mail size={18} className="input-icon" />
            <input
              type="email"
              placeholder="Email Address"
              aria-label="Email Address"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
        </div>

        <MotionButton type="submit" className="login-submit-btn">
          Request Password Reset
        </MotionButton>

        <div className="login-footer">
          <Link
            to={ROUTES.login}
            className="signup-link"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
          >
            <ChevronLeft size={16} />
            Back to Sign In
          </Link>
        </div>
      </form>
    </AuthLayout>
  )
}

export default ForgotPassword
