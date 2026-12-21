const { normalize } = require('../setup/fields');
const { setupError, describe } = require('../setup/errors');
const { buildFiles } = require('./webBuild');

function classroomHttps(host) {
  const fs = require('node:fs');
  const path = require('node:path');
  const { X509Certificate } = require('node:crypto');
  const { isIP } = require('node:net');
  const { createSecureContext } = require('node:tls');
  try {
    const cert = fs.readFileSync(path.join(__dirname, '..', 'cert.pem'));
    const key = fs.readFileSync(path.join(__dirname, '..', 'key.pem'));
    const leaf = new X509Certificate(cert);
    const matches = isIP(host) ? leaf.checkIP(host) : leaf.checkHost(host, { subject: 'never' });
    const now = Date.now();
    if (!matches || now < Date.parse(leaf.validFrom) || now >= Date.parse(leaf.validTo)) throw new Error();
    const tls = { cert, key, minVersion: 'TLSv1.2' };
    createSecureContext(tls);
    return tls;
  } catch (error) {
    throw setupError(error?.code === 'ENOENT' ? 'TLS_MISSING' : 'TLS_INVALID');
  }
}

async function startLive(input, { dev = false } = {}) {
  const settings = normalize(input);
  if (!buildFiles()) throw setupError('NO_BUILD');
  const tls = settings.mode === 'network' ? classroomHttps(settings.host) : undefined;
  const startClassroom = require('./liveServer');
  const { createIdentityVerifier } = require('./middleware/authentication');
  const verifyUser = createIdentityVerifier(settings);
  return startClassroom({ settings, verifyUser, tls, dev });
}

async function main() {
  try {
    const store = require('../setup/storage')();
    const live = await startLive(store.read(), { dev: process.argv.includes('--dev') });
    console.log('VoxGate is listening at ' + live.url + '. Press Ctrl+C to stop.');
    const stop = () => live.close().catch(() => { process.exitCode = 1; });
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    console.error(describe(error).message);
    console.error('Use LAUNCH_PTT.bat or npm.cmd --prefix ptt-backend run setup to configure VoxGate.');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { startLive, main };
