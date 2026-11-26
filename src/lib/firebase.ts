import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  updateProfile,
  signOut, 
  onAuthStateChanged, 
  User 
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const resolvedConfig = {
  apiKey: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_API_KEY) || firebaseConfig.apiKey,
  authDomain: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN) || firebaseConfig.authDomain,
  projectId: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_PROJECT_ID) || firebaseConfig.projectId,
  storageBucket: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_STORAGE_BUCKET) || firebaseConfig.storageBucket,
  messagingSenderId: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_MESSAGING_SENDER_ID) || firebaseConfig.messagingSenderId,
  appId: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_APP_ID) || firebaseConfig.appId,
  firestoreDatabaseId: (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_DATABASE_ID) || (firebaseConfig as any).firestoreDatabaseId || '(default)'
};

const app = initializeApp(resolvedConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, resolvedConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

export const GMAIL_SCOPES = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
];

GMAIL_SCOPES.forEach((scope) => {
  googleProvider.addScope(scope);
});

// In-memory token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const getGmailAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const setGmailAccessToken = (token: string | null) => {
  cachedAccessToken = token;
};

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedAccessToken = null;
  }
});

export const formatAuthError = (error: any): string => {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please provide a valid email address.';
    case 'auth/user-not-found':
      return 'No account was found with this email. Switch to "Create Account" tab to register, or use Quick Email Sign-In.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect credentials or account does not exist yet. If you are a new user, switch to "Create Account" tab to register.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Please switch to "Sign In" tab.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters in length.';
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked by your browser. Please allow popups or use Email / Quick sign-in.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completion. Please try again.';
    case 'auth/unauthorized-domain':
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `Domain (${currentHost}) is not in Firebase's Authorized Domains list. Add it in Firebase Console (Authentication -> Settings -> Authorized Domains) or use Quick Email / Guest sign-in below.`;
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console for this project. Please continue with Google Sign-In or use Quick Email Sign-In below.';
    case 'auth/too-many-requests':
      return 'Access temporarily blocked due to multiple failed attempts. Please try again shortly.';
    case 'auth/network-request-failed':
      return 'Network connection error. Please verify your internet connection.';
    default:
      return error?.message || 'Authentication sequence failed. Please try again.';
  }
};

export const signInWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    return result.user;
  } catch (error: any) {
    console.error("Error signing in with Google", error);
    throw new Error(formatAuthError(error));
  }
};

export const signInWithEmail = async (email: string, pass: string) => {
  try {
    const result = await signInWithEmailAndPassword(auth, email.trim(), pass);
    return result.user;
  } catch (error: any) {
    console.error("Error signing in with Email", error);
    const formatted = formatAuthError(error);
    const err = new Error(formatted);
    (err as any).code = error?.code;
    throw err;
  }
};

export const registerWithEmail = async (email: string, pass: string, displayName?: string) => {
  try {
    const result = await createUserWithEmailAndPassword(auth, email.trim(), pass);
    if (displayName && displayName.trim()) {
      await updateProfile(result.user, { displayName: displayName.trim() });
    }
    return result.user;
  } catch (error: any) {
    console.error("Error registering with Email", error);
    const formatted = formatAuthError(error);
    const err = new Error(formatted);
    (err as any).code = error?.code;
    throw err;
  }
};

export const resetPassword = async (email: string) => {
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (error: any) {
    console.error("Error sending password reset email", error);
    throw new Error(formatAuthError(error));
  }
};

export const signInAsGuest = async () => {
  try {
    const result = await signInAnonymously(auth);
    return result.user;
  } catch (error: any) {
    console.error("Error signing in as guest", error);
    throw new Error(formatAuthError(error));
  }
};

export const signInWithQuickEmail = async (email: string, displayName?: string) => {
  const cleanEmail = email.trim();
  const name = displayName?.trim() || cleanEmail.split('@')[0];
  try {
    const result = await signInAnonymously(auth);
    await syncUserProfile(result.user, name, cleanEmail);
    return result.user;
  } catch (error: any) {
    console.warn("Firebase anonymous auth unavailable, using local simulated session:", error);
    // Create simulated session in localStorage
    const simulatedProfile: UserProfile = {
      uid: 'sim_' + Date.now().toString(36),
      email: cleanEmail,
      displayName: name,
      theme: 'warp-dark',
      accentColor: '59 130 246',
      isAnonymous: false
    };
    localStorage.setItem('warpmind_simulated_user', JSON.stringify(simulatedProfile));
    // Trigger storage event so ThemeContext detects it
    window.dispatchEvent(new Event('storage'));
    return {
      uid: simulatedProfile.uid,
      email: cleanEmail,
      displayName: name,
      photoURL: null,
      isAnonymous: false
    } as any;
  }
};

export const logout = async () => {
  cachedAccessToken = null;
  localStorage.removeItem('warpmind_simulated_user');
  window.dispatchEvent(new Event('storage'));
  return signOut(auth);
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  theme?: string;
  accentColor?: string;
  isAnonymous?: boolean;
}

export const syncUserProfile = async (user: User, customName?: string, customEmail?: string): Promise<UserProfile> => {
  const fallbackEmail = customEmail || user.email || '';
  const nameFromEmail = fallbackEmail ? fallbackEmail.split('@')[0] : (user.isAnonymous ? 'Guest Operative' : 'User');
  const finalName = customName || user.displayName || nameFromEmail;

  const defaultProfile: UserProfile = {
    uid: user.uid,
    email: fallbackEmail,
    displayName: finalName,
    theme: 'warp-dark',
    accentColor: '59 130 246',
    isAnonymous: user.isAnonymous || false
  };

  try {
    const userRef = doc(db, 'users', user.uid);
    const userDoc = await getDoc(userRef);

    if (!userDoc.exists()) {
      await setDoc(userRef, {
        ...defaultProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return defaultProfile;
    } else {
      const data = userDoc.data() as UserProfile;
      if (fallbackEmail && !data.email) {
        await updateDoc(userRef, { email: fallbackEmail });
        data.email = fallbackEmail;
      }
      return data;
    }
  } catch (err) {
    console.warn("Could not sync profile to Firestore, using local profile:", err);
    return defaultProfile;
  }
};
