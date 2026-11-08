import http from '@/utils/http'

export type User = {
  id: string
  name: string
  email: string
  email_verified_at: string | null
  created_at: string
  updated_at: string
}

export type AuthResponse = {
  access_token: string
  token_type: 'bearer'
  /** Seconds until the token expires. */
  expires_in: number
  user: User
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const { data } = await http.post<AuthResponse>('/auth/login', { email, password })
  return data
}

/** Creates the account and signs the user in. The API wants a password of at least 8 characters. */
export async function register(name: string, email: string, password: string): Promise<AuthResponse> {
  const { data } = await http.post<AuthResponse>('/auth/register', { name, email, password })
  return data
}

export async function logout(): Promise<void> {
  await http.post('/auth/logout')
}
