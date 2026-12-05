import { useState } from 'react'
import { Eye, EyeOff, Lock } from 'lucide-react'
import MotionButton from '../../../components/MotionButton'

function PasswordInput({
  value,
  onChange,
  placeholder = 'Password',
  required = true,
  minLength,
  autoComplete = 'current-password',
  ariaLabel
}) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="login-input-wrapper">
      <Lock size={18} className="input-icon" />
      <input
        type={visible ? 'text' : 'password'}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        value={value || ''}
        onChange={onChange}
        required={required}
        minLength={minLength}
        autoComplete={autoComplete}
      />
      <MotionButton
        type="button"
        className="password-toggle"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </MotionButton>
    </div>
  )
}

export default PasswordInput
