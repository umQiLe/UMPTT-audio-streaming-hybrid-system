const { getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

// This server only verifies Google-signed Firebase ID tokens. Admin database
// access and service-account credentials are outside the classroom's needs.
function createProjectVerifier(projectId) {
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Live classrooms need a Firebase project with the auth emulator disabled.');
  }
  const name = 'classroom-' + projectId;
  const app = getApps().find(candidate => candidate.name === name)
    || initializeApp({ projectId }, name);
  const auth = getAuth(app);
  return proof => auth.verifyIdToken(proof);
}

module.exports = { createProjectVerifier };
