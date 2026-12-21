const { createProjectVerifier } = require('../config/firebase');

function createIdentityVerifier(settings, verify = createProjectVerifier(settings.firebase.projectId)) {
  const lecturers = new Set(settings.lecturers);
  return async function verifyClientToken(proof) {
    if (typeof proof !== 'string' || !proof) throw new Error('Sign in required');
    const account = await verify(proof);
    const email = typeof account?.email === 'string' ? account.email.trim().toLowerCase() : '';
    const student = /^[^@\s]+@siswa(?:-old)?\.um\.edu\.my$/.test(email);
    const lecturer = /^[^@\s]+@(?:um\.edu\.my|gmail\.com)$/.test(email) && lecturers.has(email);
    if (!account?.uid || account.email_verified !== true
      || account.firebase?.sign_in_provider !== 'google.com' || (!student && !lecturer)) {
      const error = new Error('This account is not allowed in the classroom.');
      error.code = 'ACCOUNT_NOT_ALLOWED';
      throw error;
    }
    return {
      uid: account.uid, email, emailVerified: true,
      name: typeof account.name === 'string' && account.name.trim() ? account.name.trim() : email.split('@')[0],
      picture: typeof account.picture === 'string' && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(account.picture)
        ? account.picture : null,
    };
  };
}

module.exports = { createIdentityVerifier };
