import axios from 'axios'
import { API_BASE_URL } from '../../../config/urls'
import { API_ENDPOINTS } from '../../../config/api-endpoints'
import { setAuthSession } from '../../../utils/authStorage'
import { sanitizeClientErrorMessage } from '../../../utils/api'

export const signInWithRole = async ({ email, password, requiredRole, fallbackMessage }) => {
  const response = await axios.post(`${API_BASE_URL}${API_ENDPOINTS.auth.signIn}`, {
    email: String(email || '').trim().toLowerCase(),
    password,
    requiredRole
  })

  setAuthSession({
    token: response.data.token,
    role: response.data?.user?.roll || response.data?.user?.role || requiredRole,
    fullName: response.data?.user?.fullName || '',
    email: response.data?.user?.email || ''
  })

  return response.data
}

export const extractAuthErrorMessage = (err, fallbackMessage) =>
  sanitizeClientErrorMessage(err?.response?.data?.message || fallbackMessage, fallbackMessage)
