const MESSAGES = {
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/email-already-in-use': 'An account already exists for that email. Sign in instead.',
  'auth/weak-password': 'Use a password of at least 8 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled. Enable it in the Firebase console and try again.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/popup-blocked': 'Your browser blocked the sign-in popup. Allow popups for this site and try again.',
  'auth/unauthorized-domain': 'This domain is not authorized for Google sign-in. Add it in the Firebase console under Authentication -> Settings -> Authorized domains.',
  'auth/invalid-api-key': 'Sign-in is not configured correctly. Check the Firebase API key and try again.',
}

export function authErrorMessage(error, fallback = 'Something went wrong. Try again.') {
  if (error?.response) {
    const status = error.response.status
    if (status === 401) {
      return 'Your session is no longer valid. Please sign in again.'
    }
    if (status === 403) {
      return 'Sign-in is not allowed right now. Please try again.'
    }
    return error.response.data?.message || fallback
  }

  return MESSAGES[error?.code] || fallback
}
