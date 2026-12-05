import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { apiFetch as fetch, getAuthToken, setAuthValue } from '../utils/authStorage'
import { API_BASE_URL } from '../config/urls'
import { API_ENDPOINTS } from '../config/api-endpoints'
import { VALIDATION_MESSAGES } from '../config/validation-messages'
import { modalMotionProps, overlayMotionProps } from './motionProps'
import { handleApiError, showErrorToast, showSuccessToast } from '../utils/toast'
import MotionButton from './MotionButton'
import { LoadingSkeleton, SkeletonFormGrid } from './SkeletonUI'

const MAX_COMPANY_LOGO_SIZE = 5 * 1024 * 1024

const EMPTY_COMPANY_FORM = {
  companyName: '',
  companyAddress: '',
  companyEmail: '',
  companyContactNumber: '',
  companyLogo: '',
  bankDetails: {
    bankName: '',
    bankAddress: '',
    accountNumber: '',
    ifscCode: ''
  }
}

const mapCompanySettingsToForm = (settings) => ({
  companyName: settings?.companyName || '',
  companyAddress: settings?.companyAddress || '',
  companyEmail: settings?.companyEmail || '',
  companyContactNumber: settings?.companyContactNumber || '',
  companyLogo: settings?.companyLogo || '',
  bankDetails: {
    bankName: settings?.bankDetails?.bankName || '',
    bankAddress: settings?.bankDetails?.bankAddress || '',
    accountNumber: settings?.bankDetails?.accountNumber || '',
    ifscCode: settings?.bankDetails?.ifscCode || ''
  }
})

function SettingsModal({
  isOpen,
  onClose,
  onSessionExpired,
  onProfileUpdated,
  isAdmin,
  userFullName,
  userEmail,
  userRoleLabel
}) {
  const [settingsLoading, setSettingsLoading] = useState(false)
  const [settingsUser, setSettingsUser] = useState(null)
  const [profileForm, setProfileForm] = useState({ fullName: '', email: '' })
  const [profileSaving, setProfileSaving] = useState(false)
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [companyForm, setCompanyForm] = useState(EMPTY_COMPANY_FORM)
  const [companySaving, setCompanySaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  useEffect(() => {
    if (!isOpen) return

    let active = true
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setProfileForm({ fullName: userFullName || '', email: userEmail || '' })

    const loadSettings = async () => {
      const token = getAuthToken()
      setSettingsLoading(true)
      try {
        if (token) {
          let response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.auth.me}`, {
            headers: { Authorization: `Bearer ${token}` }
          })
          if (response.status === 404) {
            response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.users}/me`, {
              headers: { Authorization: `Bearer ${token}` }
            })
          }
          if (!response.ok) {
            if (response.status === 401) {
              onSessionExpired()
              return
            }
            const data = await response.json().catch(() => null)
            throw new Error(data?.message || `Request failed (${response.status})`)
          }
          const data = await response.json()
          if (!active) return
          const user = data?.user || null
          setSettingsUser(user)
          setProfileForm({
            fullName: String(user?.fullName || userFullName || '').trim(),
            email: String(user?.email || userEmail || '').trim()
          })
        }

        const settingsRes = await fetch(`${API_BASE_URL}${API_ENDPOINTS.companySettings}`)
        if (settingsRes.ok && active) {
          const settingsData = await settingsRes.json()
          setCompanyForm(mapCompanySettingsToForm(settingsData.settings))
        }
      } catch (err) {
        if (active) {
          handleApiError(err, 'Error fetching settings')
          setSettingsUser(null)
        }
      } finally {
        if (active) setSettingsLoading(false)
      }
    }

    loadSettings()
    return () => {
      active = false
    }
  }, [isOpen, onSessionExpired, userEmail, userFullName])

  const requireValidToken = () => {
    const token = getAuthToken()
    if (!token) {
      showErrorToast('Please login again.')
      onSessionExpired()
      return null
    }
    return token
  }

  const handleCompanyLogoUpload = (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.type.startsWith('image/')) {
      showErrorToast('Please select an image file for the company logo.')
      event.target.value = ''
      return
    }
    if (file.size > MAX_COMPANY_LOGO_SIZE) {
      showErrorToast('Company logo must be 5 MB or smaller.')
      event.target.value = ''
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      setCompanyForm((previous) => ({ ...previous, companyLogo: String(reader.result || '') }))
    }
    reader.onerror = () => showErrorToast('Unable to read the company logo.')
    reader.readAsDataURL(file)
  }

  const saveCompanySettings = async () => {
    if (companySaving) return
    const token = requireValidToken()
    if (!token) return

    setCompanySaving(true)
    try {
      const response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.companySettings}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(companyForm)
      })

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired()
          return
        }
        const data = await response.json().catch(() => null)
        throw new Error(data?.message || 'Failed to update company settings')
      }

      const data = await response.json()
      setCompanyForm(mapCompanySettingsToForm(data.settings))
      showSuccessToast('Company settings updated successfully!')
    } catch (err) {
      showErrorToast(err?.message || 'Failed to update company settings')
    } finally {
      setCompanySaving(false)
    }
  }

  const parseTextOrJson = async (response, fallbackMessage) => {
    const raw = await response.text()
    let data = null
    if (raw) {
      try {
        data = JSON.parse(raw)
      } catch {
        data = null
      }
    }
    if (!response.ok) {
      throw new Error(data?.message || raw || fallbackMessage)
    }
    return data
  }

  const saveProfile = async () => {
    if (profileSaving) return

    const fullName = String(profileForm.fullName || '').trim()
    const email = String(profileForm.email || '').trim().toLowerCase()

    if (!fullName) return showErrorToast(VALIDATION_MESSAGES.fullNameRequired)
    if (!email || !email.includes('@')) return showErrorToast(VALIDATION_MESSAGES.validEmailRequired)

    const token = requireValidToken()
    if (!token) return

    setProfileSaving(true)
    try {
      let response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.auth.me}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ fullName, email })
      })
      if (response.status === 404) {
        response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.users}/me`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ fullName, email })
        })
      }
      if (response.status === 401) {
        onSessionExpired()
        return
      }

      const data = await parseTextOrJson(response, 'Failed to update profile')
      const user = data?.user || null
      setSettingsUser(user)
      setAuthValue('userFullName', String(user?.fullName || fullName))
      setAuthValue('userEmail', String(user?.email || email))
      setProfileForm({
        fullName: String(user?.fullName || fullName).trim(),
        email: String(user?.email || email).trim()
      })
      onProfileUpdated?.()
      showSuccessToast('Profile updated')
    } catch (err) {
      showErrorToast(err?.message || 'Failed to update profile')
    } finally {
      setProfileSaving(false)
    }
  }

  const changePassword = async () => {
    if (passwordSaving) return

    const currentPassword = passwordForm.currentPassword || ''
    const newPassword = passwordForm.newPassword || ''
    const confirmPassword = passwordForm.confirmPassword || ''

    if (!currentPassword) return showErrorToast(VALIDATION_MESSAGES.currentPasswordRequired)
    if (newPassword.length < 6) return showErrorToast('New password must be at least 6 characters')
    if (newPassword !== confirmPassword) return showErrorToast('New password and confirm password must match')

    const token = requireValidToken()
    if (!token) return

    setPasswordSaving(true)
    try {
      let response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.auth.password}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ currentPassword, newPassword })
      })
      if (response.status === 404) {
        response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.users}/me/password`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ currentPassword, newPassword })
        })
      }
      if (response.status === 401) {
        onSessionExpired()
        return
      }

      const data = await parseTextOrJson(response, 'Failed to update password')
      showSuccessToast(data?.message || 'Password updated')
      onClose()
    } catch (err) {
      showErrorToast(err?.message || 'Failed to update password')
    } finally {
      setPasswordSaving(false)
    }
  }

  const updateBankField = (field, value) => {
    setCompanyForm((prev) => ({
      ...prev,
      bankDetails: { ...prev.bankDetails, [field]: value }
    }))
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="modal-backdrop"
          {...overlayMotionProps}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose()
          }}
        >
          <motion.div
            className="card modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
            {...modalMotionProps}
          >
            <div className="modal-header">
              <div id="settings-modal-title" className="modal-title">Settings</div>
              <MotionButton
                type="button"
                onClick={onClose}
                className="icon-btn icon-btn-bordered"
                title="Close"
                aria-label="Close settings"
              >
                <X size={18} />
              </MotionButton>
            </div>

            <div style={{ marginTop: '1rem' }}>
              <div className="modal-section-title">Account Profile</div>
              <LoadingSkeleton loading={settingsLoading} name="profile-settings" fallback={<SkeletonFormGrid fields={3} />}>
                <div className="form-grid">
                  <div>
                    <label className="form-label" htmlFor="settings-full-name">Name</label>
                    <input
                      id="settings-full-name"
                      className="form-input"
                      value={profileForm.fullName}
                      onChange={(e) => setProfileForm((p) => ({ ...p, fullName: e.target.value }))}
                      disabled={settingsLoading || profileSaving}
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="settings-email">Email</label>
                    <input
                      id="settings-email"
                      type="email"
                      className="form-input"
                      value={profileForm.email}
                      onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                      disabled={settingsLoading || profileSaving}
                    />
                  </div>
                  <div>
                    <div className="form-label">Role</div>
                    <div style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: 'var(--text-header)' }}>
                      {String(settingsUser?.roll || settingsUser?.role || userRoleLabel || 'User')}
                    </div>
                  </div>
                </div>
              </LoadingSkeleton>

              <div className="form-actions">
                <MotionButton
                  type="button"
                  onClick={saveProfile}
                  disabled={settingsLoading || profileSaving}
                  className="btn btn-primary"
                >
                  {profileSaving ? 'Saving...' : 'Save Profile'}
                </MotionButton>
              </div>
            </div>

            {isAdmin && (
              <div className="modal-section">
                <div className="modal-section-title">Company Settings</div>
                <LoadingSkeleton loading={settingsLoading} name="company-settings" fallback={<SkeletonFormGrid fields={9} />}>
                  <div className="form-grid">
                    <div>
                      <label className="form-label" htmlFor="company-name">Company Name</label>
                      <input
                        id="company-name"
                        className="form-input"
                        value={companyForm.companyName}
                        onChange={(e) => setCompanyForm((p) => ({ ...p, companyName: e.target.value }))}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="company-address">Company Address</label>
                      <input
                        id="company-address"
                        className="form-input"
                        value={companyForm.companyAddress}
                        onChange={(e) => setCompanyForm((p) => ({ ...p, companyAddress: e.target.value }))}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="company-email">Company Email</label>
                      <input
                        id="company-email"
                        type="email"
                        className="form-input"
                        value={companyForm.companyEmail}
                        onChange={(e) => setCompanyForm((p) => ({ ...p, companyEmail: e.target.value }))}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="company-contact">Company Contact</label>
                      <input
                        id="company-contact"
                        className="form-input"
                        value={companyForm.companyContactNumber}
                        onChange={(e) => setCompanyForm((p) => ({ ...p, companyContactNumber: e.target.value }))}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="company-logo">Company Logo</label>
                      <input
                        id="company-logo"
                        type="file"
                        accept="image/*"
                        className="form-input"
                        onChange={handleCompanyLogoUpload}
                        disabled={settingsLoading || companySaving}
                        style={{ padding: '0.4rem' }}
                      />
                      {companyForm.companyLogo && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.5rem' }}>
                          <img
                            src={companyForm.companyLogo}
                            alt="Company logo preview"
                            style={{ display: 'block', maxWidth: 140, maxHeight: 64, objectFit: 'contain' }}
                          />
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                            onClick={() => setCompanyForm((p) => ({ ...p, companyLogo: '' }))}
                            disabled={settingsLoading || companySaving}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="form-label" htmlFor="bank-name">Bank Name</label>
                      <input
                        id="bank-name"
                        className="form-input"
                        value={companyForm.bankDetails.bankName}
                        onChange={(e) => updateBankField('bankName', e.target.value)}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="bank-address">Bank Address</label>
                      <input
                        id="bank-address"
                        className="form-input"
                        value={companyForm.bankDetails.bankAddress}
                        onChange={(e) => updateBankField('bankAddress', e.target.value)}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="bank-account">Account Number</label>
                      <input
                        id="bank-account"
                        className="form-input"
                        value={companyForm.bankDetails.accountNumber}
                        onChange={(e) => updateBankField('accountNumber', e.target.value)}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="bank-ifsc">IFSC Code</label>
                      <input
                        id="bank-ifsc"
                        className="form-input"
                        value={companyForm.bankDetails.ifscCode}
                        onChange={(e) => updateBankField('ifscCode', e.target.value)}
                        disabled={settingsLoading || companySaving}
                      />
                    </div>
                  </div>
                </LoadingSkeleton>

                <div className="form-actions">
                  <MotionButton
                    type="button"
                    onClick={saveCompanySettings}
                    disabled={settingsLoading || companySaving}
                    className="btn btn-primary"
                  >
                    {companySaving ? 'Saving...' : 'Save Company Settings'}
                  </MotionButton>
                </div>
              </div>
            )}

            <div className="modal-section">
              <div className="modal-section-title">Change Password</div>
              <div style={{ display: 'grid', gap: '0.75rem' }}>
                <div>
                  <label className="form-label" htmlFor="current-password">Current Password</label>
                  <input
                    id="current-password"
                    type="password"
                    className="form-input"
                    autoComplete="current-password"
                    value={passwordForm.currentPassword}
                    onChange={(e) => setPasswordForm((p) => ({ ...p, currentPassword: e.target.value }))}
                    disabled={passwordSaving}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="new-password">New Password</label>
                  <input
                    id="new-password"
                    type="password"
                    className="form-input"
                    autoComplete="new-password"
                    value={passwordForm.newPassword}
                    onChange={(e) => setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))}
                    disabled={passwordSaving}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="confirm-password">Confirm Password</label>
                  <input
                    id="confirm-password"
                    type="password"
                    className="form-input"
                    autoComplete="new-password"
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                    disabled={passwordSaving}
                  />
                </div>
              </div>

              <div className="form-actions">
                <MotionButton
                  type="button"
                  onClick={onClose}
                  disabled={passwordSaving}
                  className="btn btn-secondary"
                >
                  Cancel
                </MotionButton>
                <MotionButton
                  type="button"
                  onClick={changePassword}
                  disabled={passwordSaving}
                  className="btn btn-primary"
                >
                  {passwordSaving ? 'Saving...' : 'Update Password'}
                </MotionButton>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default SettingsModal
