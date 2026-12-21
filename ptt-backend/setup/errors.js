const messages = {
  EEXIST: 'Saved settings already exist. Confirm replacement or start the saved classroom.',
  EADDRINUSE: 'Port 8081 is busy. Close the other classroom server and try again.',
  NO_SETTINGS: 'No saved classroom yet. Fill in the form to set it up.',
  INVALID_SETTINGS: 'The saved settings could not be loaded. Enter them again and confirm replacement.',
  NO_BUILD: 'Build the web app with npm.cmd --prefix ptt-frontend run build, then try again.',
  TLS_MISSING: 'HTTPS needs cert.pem and key.pem in ptt-backend. See the network instructions in SETUP.md.',
  TLS_INVALID: 'Check the certificate dates, matching hostname and private key. Use a certificate trusted by every device.',
  BUSY: 'Another action is in progress. Please try again.',
  RUNNING: 'Stop the running classroom before changing settings.',
  CLOSED: 'There is no running classroom to stop.',
  CONFIRM_STOP: 'Confirm that you want to disconnect all participants.',
  WRITE_FAILED: 'Unable to save. Check write access to the ptt-backend data folder.',
  MODULE_NOT_FOUND: 'A backend dependency is missing. Run npm.cmd --prefix ptt-backend ci and retry.',
  FAILED: 'Could not start the classroom. Check the setup guide and try again.',
};

function setupError(code) {
  return Object.assign(new Error(messages[code]), { code });
}

function describe(error) {
  const code = Object.hasOwn(messages, error?.code) ? error.code : 'FAILED';
  return { code, message: messages[code] };
}

module.exports = { setupError, describe };
