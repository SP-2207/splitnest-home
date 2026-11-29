import type { FirebaseOptions } from 'firebase/app'

declare global {
  const __SPLITNEST_FIREBASE_CONFIG__: FirebaseOptions | null
}

export {}
