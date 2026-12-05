import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import axios from 'axios'
import { Mail, User } from 'lucide-react'
import MotionButton from '../../../components/MotionButton'
import { handleApiError, showSuccessToast } from '../../../utils/toast'
import { API_BASE_URL } from '../../../config/urls'
import { API_ENDPOINTS } from '../../../config/api-endpoints'
import { ROUTES } from '../../../config/routes'
import { ROLES } from '../../../constants/roles'
import { VALIDATION_MESSAGES } from '../../../config/validation-messages'
import AuthLayout from '../components/AuthLayout'
import PasswordInput from '../components/PasswordInput'
import { extractAuthErrorMessage } from '../utils/authActions'

const SignUp = ({ theme, toggleTheme }) => {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    const trimmedName = fullName.trim()
    const normalizedEmail = email.trim().toLowerCase()

    if (!trimmedName) {
      setError(VALIDATION_MESSAGES.fullNameRequired)
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }
    if (password !== confirmPassword) {
      setError(VALIDATION_MESSAGES.passwordsDoNotMatch)
      return
    }

    setLoading(true)
    try {
      await axios.post(`${API_BASE_URL}${API_ENDPOINTS.auth.signUp}`, {
        fullName: trimmedName,
        email: normalizedEmail,
        password,
        roll: ROLES.user
      })

      showSuccessToast('Account created successfully')
      navigate(ROUTES.login)
    } catch (err) {
      const errorMessage = extractAuthErrorMessage(err, 'Something went wrong. Please try again.')
      handleApiError(err, errorMessage)
      setError(errorMessage)
    } finally {
      setLoading(false)
    }
  }

  const isFormValid = fullName.trim().length > 0 && password.length >= 6 && password === confirmPassword

  return (
    <AuthLayout
      theme={theme}
      toggleTheme={toggleTheme}
      closeTo={ROUTES.login}
      title="Create Account"
      subtitle="Join GoldFlow to manage your jewelry business effectively."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="login-input-group">
          <div className="login-input-wrapper">
            <User size={18} className="input-icon" />
            <input
              type="text"
              placeholder="Full Name"
              aria-label="Full Name"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
        </div>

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

        <div className="login-input-group">
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min. 6 characters)"
            minLength={6}
            autoComplete="new-password"
          />
        </div>

        <div className="login-input-group">
          <PasswordInput
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm Password"
            minLength={6}
            autoComplete="new-password"
          />
          {confirmPassword && password !== confirmPassword && (
            <span className="error-message">{VALIDATION_MESSAGES.passwordsDoNotMatch}</span>
          )}
        </div>

        <MotionButton
          type="submit"
          className="login-submit-btn"
          disabled={!isFormValid || loading}
        >
          {loading ? 'Creating Account...' : 'Create Account'}
        </MotionButton>

        <div className="login-footer">
          <span>Already have an account?</span>
          <Link to={ROUTES.login} className="signup-link">Sign In</Link>
        </div>
      </form>
    </AuthLayout>
  )
}

export default SignUp
