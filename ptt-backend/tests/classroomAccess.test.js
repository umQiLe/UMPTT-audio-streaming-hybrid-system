// The Firebase verifier is entirely in memory. These tests use no saved
// project, browser, private signing material, external service or live roster.
const mockApps = [];
const mockVerify = jest.fn();
jest.mock('firebase-admin/app', () => ({
  getApps: () => mockApps,
  initializeApp: (options, name) => {
    const app = { name, options };
    mockApps.push(app);
    return app;
  },
}));
jest.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: mockVerify }),
}));

const { createIdentityVerifier } = require('../src/middleware/authentication');
const { createProjectVerifier } = require('../src/config/firebase');
const { normalize } = require('../setup/fields');
const settings = normalize({
  firebase: { apiKey: 'fictional-class-browser-id', projectId: 'demo-seminar', appId: '1:55555:web:abcde123456' },
  mode: 'local',
  lecturers: ['lee@um.edu.my', 'guest@gmail.com'],
});
const student = {
  uid: 'aya', email: 'aya@siswa.um.edu.my', email_verified: true,
  name: 'Aya', firebase: { sign_in_provider: 'google.com' },
};
const people = {
  student,
  alumni: { ...student, uid: 'ben', email: 'ben@siswa-old.um.edu.my' },
  lecturer: { ...student, uid: 'lee', email: 'Lee@UM.EDU.MY' },
  guest: { ...student, uid: 'guest', email: 'guest@gmail.com' },
  stranger: { ...student, uid: 'no', email: 'stranger@gmail.com' },
  unlisted: { ...student, uid: 'staff', email: 'other@um.edu.my' },
  wrongDomain: { ...student, email: 'aya@siswa.um.edu.my.example' },
  unverified: { ...student, email_verified: false },
  unknownVerification: { ...student, email_verified: undefined },
  wrongProvider: { ...student, firebase: { sign_in_provider: 'other' } },
};
const verify = async label => {
  if (!Object.hasOwn(people, label)) throw new Error('Unknown fictional account');
  return people[label];
};

describe('Firebase project and account policy using simulated claims', () => {
  test('uses the explicit project and reuses a named verifier without private credentials', async () => {
    mockVerify.mockImplementation(verify);
    const check = createIdentityVerifier(settings);
    expect(await check('lecturer')).toMatchObject({ uid: 'lee', email: 'lee@um.edu.my', emailVerified: true });
    expect(mockVerify).toHaveBeenCalledWith('lecturer');
    createProjectVerifier(settings.firebase.projectId);
    expect(mockApps).toHaveLength(1);
    expect(mockApps[0].options).toEqual({ projectId: 'demo-seminar' });
  });
  test.each(['student', 'alumni', 'lecturer', 'guest'])('admits %s after verification', async label => {
    const check = createIdentityVerifier(settings, verify);
    expect(await check(label)).toMatchObject({ uid: people[label].uid, emailVerified: true });
  });
  test.each(['stranger', 'unlisted', 'wrongDomain', 'unverified', 'unknownVerification', 'wrongProvider'])(
    'denies %s', async label => {
      const check = createIdentityVerifier(settings, verify);
      await expect(check(label)).rejects.toMatchObject({ code: 'ACCOUNT_NOT_ALLOWED' });
    },
  );
  test('requires proof and propagates a failed verification', async () => {
    const check = createIdentityVerifier(settings, verify);
    await expect(check('')).rejects.toThrow();
    await expect(check('no-such-account')).rejects.toThrow();
  });
});
