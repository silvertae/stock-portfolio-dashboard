import {
  applicationDefault,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

export type VerifiedIdToken = {
  emailVerified: boolean;
  uid: string;
};

export interface IdTokenVerifier {
  verifyIdToken(token: string): Promise<VerifiedIdToken>;
}

function getOrInitializeApp(projectId: string | undefined): App {
  const existingApp = getApps()[0];

  if (existingApp !== undefined) {
    return existingApp;
  }

  return initializeApp({
    credential: applicationDefault(),
    ...(projectId === undefined ? {} : { projectId }),
  });
}

export function createFirebaseTokenVerifier(
  projectId?: string,
): IdTokenVerifier {
  const auth = getAuth(getOrInitializeApp(projectId));

  return {
    async verifyIdToken(token) {
      const decodedToken = await auth.verifyIdToken(token);

      return {
        emailVerified: decodedToken.email_verified === true,
        uid: decodedToken.uid,
      };
    },
  };
}
