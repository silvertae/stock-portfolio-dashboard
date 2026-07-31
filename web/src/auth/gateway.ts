import {
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";

import { firebaseAuth, isFirebaseConfigured } from "../firebase";

export type AuthUser = {
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
  photoUrl: string | null;
  uid: string;
};

export type AuthGateway = {
  getIdToken(): Promise<string | null>;
  isAvailable: boolean;
  observe(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
};

function toAuthUser(user: User): AuthUser {
  return {
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    photoUrl: user.photoURL,
    uid: user.uid,
  };
}

const unavailableGateway: AuthGateway = {
  async getIdToken() {
    return null;
  },
  isAvailable: false,
  observe(listener) {
    listener(null);
    return () => undefined;
  },
  async signIn() {
    throw new Error("Firebase is not configured.");
  },
  async signOut() {
    return undefined;
  },
};

function createFirebaseAuthGateway(): AuthGateway {
  const auth = firebaseAuth;

  if (!isFirebaseConfigured || auth === undefined) {
    return unavailableGateway;
  }

  return {
    async getIdToken() {
      return auth.currentUser?.getIdToken() ?? null;
    },
    isAvailable: true,
    observe(listener) {
      return onIdTokenChanged(auth, (user) => {
        listener(user === null ? null : toAuthUser(user));
      });
    },
    async signIn() {
      await signInWithPopup(auth, new GoogleAuthProvider());
    },
    async signOut() {
      await signOut(auth);
    },
  };
}

export const authGateway = createFirebaseAuthGateway();
