import http from '@/utils/http'

export type User = {
  id: string
  first_name: string
  last_name: string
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

/**
 * Signs in with the ID token Google Identity Services returned, creating the account on first use
 * (answers 201 then, 200 otherwise). Google has already verified the email, so a token is issued right away.
 * Errors: 401 invalid token, 403 `google_email_not_verified`, 409 `google_account_mismatch`.
 */
export async function loginWithGoogle(idToken: string): Promise<AuthResponse> {
  const { data } = await http.post<AuthResponse>('/auth/google', { id_token: idToken })
  return data
}

export type RegisterResponse = {
  message: string
  user: User
}

export type NewAccount = {
  firstName: string
  lastName: string
  email: string
  /** The API wants at least 8 characters. */
  password: string
}

/**
 * Creates the account and emails a verification link. No token is issued: the user can sign in
 * once the link has been opened (sign-in answers 403 `email_not_verified` until then).
 */
export async function register({
  firstName,
  lastName,
  email,
  password,
}: NewAccount): Promise<RegisterResponse> {
  const { data } = await http.post<RegisterResponse>('/auth/register', {
    first_name: firstName,
    last_name: lastName,
    email,
    password,
  })
  return data
}

/** Emails a new verification link. The API answers the same whether or not the address has an unverified account. */
export async function resendVerificationEmail(email: string): Promise<void> {
  await http.post('/auth/email/resend', { email })
}

export async function logout(): Promise<void> {
  await http.post('/auth/logout')
}
