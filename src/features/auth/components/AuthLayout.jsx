import { Link } from 'react-router-dom'
import { Moon, Sun, TrendingUp, X } from 'lucide-react'
import MotionButton from '../../../components/MotionButton'

function AuthLayout({
  theme,
  toggleTheme,
  isAdmin = false,
  closeTo,
  logoIcon,
  logoText = 'GoldFlow',
  logoTextStyle,
  title,
  onTitleDoubleClick,
  subtitle,
  children
}) {
  return (
    <div className={`login-page-container ${isAdmin ? 'admin-theme' : ''}`}>
      <MotionButton
        type="button"
        className="theme-toggle-btn"
        onClick={toggleTheme}
        aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      >
        {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
      </MotionButton>

      <div className="login-bg-blur" aria-hidden="true">
        <div className={`blur-circle ${isAdmin ? 'admin-primary' : 'primary'}`} />
        <div className={`blur-circle ${isAdmin ? 'admin-accent' : 'accent'}`} />
      </div>

      <div className="login-card-wrapper">
        <div className="login-card">
          {closeTo && (
            <Link to={closeTo} className="login-close-btn" aria-label="Close">
              <X size={18} />
            </Link>
          )}

          <div className="login-header">
            <div className="login-logo">
              {logoIcon || <TrendingUp size={28} color="var(--primary)" />}
              <span style={logoTextStyle}>{logoText}</span>
            </div>
            <h1
              onDoubleClick={onTitleDoubleClick}
              style={onTitleDoubleClick ? { cursor: 'pointer', userSelect: 'none' } : undefined}
            >
              {title}
            </h1>
            <p>{subtitle}</p>
          </div>

          {children}
        </div>
      </div>
    </div>
  )
}

export default AuthLayout
