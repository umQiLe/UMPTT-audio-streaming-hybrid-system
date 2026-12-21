const createSetupServer = require('./setup/server');
const classroomStore = require('./setup/storage');
const { buildFiles } = require('./src/webBuild');

function launch() {
  const url = 'http://127.0.0.1:4182/';
  const server = createSetupServer({
    store: classroomStore(),
    start: settings => require('./src/index').startLive(settings),
    hasBuild: () => !!buildFiles(),
  });
  server.once('error', error => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Port 4182 is already in use. Check the existing VoxGate launcher before restarting it.'
      : 'Could not open local setup. Check local network permissions.');
    process.exitCode = 1;
  });
  server.listen(4182, '127.0.0.1', () => {
    console.log('VoxGate setup is ready at ' + url);
    console.log('Keep this window open. Press Ctrl+C to stop setup and the classroom.');
    if (process.platform === 'win32' && process.argv.includes('--open')) {
      // The fixed address never includes settings or user-supplied data.
      const child = require('node:child_process').spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' });
      child.once('error', () => console.log('Open the setup address above in your browser.'));
      child.unref();
    }
  });
  const stop = () => {
    server.close();
    server.closeClassroom().catch(() => { process.exitCode = 1; });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (require.main === module) launch();
module.exports = launch;
