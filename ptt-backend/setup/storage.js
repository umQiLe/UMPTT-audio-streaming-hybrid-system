const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalize } = require('./fields');

function classroomStore(directory = path.join(__dirname, '..', 'data'), io = fs) {
  const file = path.join(directory, 'classroom.json');
  return {
    read() {
      try {
        return normalize(JSON.parse(io.readFileSync(file, 'utf8')));
      } catch (error) {
        throw Object.assign(new Error('Classroom settings unavailable'), {
          code: error.code === 'ENOENT' ? 'NO_SETTINGS' : 'INVALID_SETTINGS',
        });
      }
    },
    save(input, replace = false) {
      const data = JSON.stringify(normalize(input), null, 2) + '\n';
      io.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const temporary = path.join(directory, 'classroom-' + randomUUID() + '.tmp');
      const descriptor = io.openSync(temporary, 'wx', 0o600);
      try {
        try {
          io.writeFileSync(descriptor, data);
          io.fsyncSync(descriptor);
        } finally {
          io.closeSync(descriptor);
        }
        // A first save must not clobber another window's configuration.
        if (replace) io.renameSync(temporary, file);
        else io.linkSync(temporary, file);
      } finally {
        io.rmSync(temporary, { force: true });
      }
    },
  };
}

module.exports = classroomStore;
