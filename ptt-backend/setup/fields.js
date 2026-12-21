// Pure validation, shared by the local form and its server. Never evaluate a pasted SDK snippet.
(function () {
  const messages = {
    firebase: 'Use the Firebase web app configuration. Service accounts and private keys are never needed here.',
    apiKey: 'Enter the web API key from the Firebase web app settings.',
    projectId: 'Use the project ID, such as seminar-room-123, rather than a display name or number.',
    appId: 'Copy the web App ID. It starts with 1, a colon, the project number and :web:.',
    authDomain: 'Enter a hostname without a protocol, path or port, or leave it blank for the Firebase default.',
    lecturers: 'Enter at least one lecturer email ending in @um.edu.my or @gmail.com. Separate addresses with commas or new lines.',
    mode: 'Choose a connection type.',
    host: 'Enter the network hostname or IPv4 address that appears on the HTTPS certificate, without a protocol or port.',
  };
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const hasOnly = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => keys.includes(key));

  function invalid(field) {
    throw Object.assign(new Error(messages[field]), { field, code: 'INVALID_INPUT' });
  }

  function validHost(host) {
    if (host.length > 253 || host === 'localhost' || host.endsWith('.localhost')) return false;
    if (/^[\d.]+$/.test(host)) {
      const parts = host.split('.');
      return parts.length === 4 && !['0', '127'].includes(parts[0]) && Number(parts[0]) < 224
        && parts.every(part => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
    }
    const labels = host.split('.');
    return labels.length >= 2 && /^[a-z][a-z0-9-]*$/i.test(labels.at(-1))
      && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  }

  function webConfig(raw) {
    if (!hasOnly(raw, ['apiKey', 'projectId', 'appId', 'authDomain'])) invalid('firebase');
    const apiKey = clean(raw.apiKey);
    const projectId = clean(raw.projectId);
    const appId = clean(raw.appId);
    const authDomain = clean(raw.authDomain).toLowerCase() || projectId + '.firebaseapp.com';
    if (!/^[A-Za-z0-9_-]{24,128}$/.test(apiKey)) invalid('apiKey');
    if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) invalid('projectId');
    if (!/^1:\d{1,30}:web:[a-z0-9]{6,64}$/i.test(appId)) invalid('appId');
    if (!validHost(authDomain) || /^[\d.]+$/.test(authDomain)) invalid('authDomain');
    return { apiKey, projectId, appId, authDomain };
  }

  function normalize(input) {
    if (!hasOnly(input, ['firebase', 'mode', 'host', 'lecturers'])) invalid('firebase');
    const firebase = webConfig(input.firebase);
    const list = Array.isArray(input.lecturers) ? input.lecturers : clean(input.lecturers).split(/[,;\n]/);
    const lecturers = [...new Set(list.map(item => {
      if (typeof item !== 'string') invalid('lecturers');
      return clean(item).toLowerCase();
    }).filter(Boolean))];
    if (!lecturers.length || lecturers.length > 100 || lecturers.some(email => {
      const match = /^([a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64})@(um\.edu\.my|gmail\.com)$/.exec(email);
      return !match || match[1].startsWith('.') || match[1].endsWith('.') || match[1].includes('..');
    })) invalid('lecturers');
    if (!['local', 'network'].includes(input.mode)) invalid('mode');
    const host = input.mode === 'local' ? 'localhost' : clean(input.host).toLowerCase();
    if (input.mode === 'network' && !validHost(host)) invalid('host');
    return { firebase, lecturers, mode: input.mode, host };
  }

  function importSnippet(text) {
    if (typeof text !== 'string' || text.length > 16000 || /private[_ -]?key|service[_ -]?account|client[_ -]?secret|-----BEGIN/i.test(text)) invalid('firebase');
    const result = {};
    const fields = /(?:^|[{\s,])["']?(apiKey|authDomain|projectId|appId)["']?\s*:\s*(["'])([^"'\r\n]*)\2/g;
    for (const match of text.matchAll(fields)) {
      if (Object.hasOwn(result, match[1])) invalid('firebase');
      result[match[1]] = match[3];
    }
    return webConfig(result);
  }

  const validators = { normalize, webConfig, importSnippet, messages };
  if (typeof module !== 'undefined') module.exports = validators;
  else globalThis.classroomFields = validators;
}());
