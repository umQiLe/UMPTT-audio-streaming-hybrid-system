'use strict';
const element = id => document.getElementById(id);
const form = element('setup');
const validators = window.classroomFields;
const sections = ['connect', 'access', 'review'].map(element);
const steps = Array.from(document.querySelectorAll('nav button'));
const webFields = ['apiKey', 'appId', 'projectId', 'authDomain'];
let step = 0;
let busy = false;
let polling = null;
let refreshing = false;
let generation = 0;

function notice(message, success = false) {
  const box = element('notice');
  box.hidden = !message;
  box.textContent = message || '';
  box.classList.toggle('success', success);
  if (message) box.scrollIntoView({ block: 'nearest' });
}

function showStep(index, focus = true) {
  step = index;
  sections.forEach((section, i) => { section.hidden = i !== step; });
  steps.forEach((button, i) => {
    button.disabled = busy || i > step;
    if (step === i) button.parentElement.setAttribute('aria-current', 'step');
    else button.parentElement.removeAttribute('aria-current');
  });
  element('back').hidden = index === 0;
  element('save').hidden = index !== 2;
  element('next').textContent = index === 2 ? 'Save & start' : 'Continue  →';
  if (focus) sections[index].querySelector('h2').focus();
}

function setBusy(value) {
  busy = value;
  for (const name of ['controls', 'stop', 'saved', 'exit']) element(name).disabled = value;
  steps.forEach((button, i) => { button.disabled = busy || i > step; });
  form.setAttribute('aria-busy', String(busy));
}

function confirmAction(title, explanation, action) {
  const dialog = element('confirmation');
  element('confirmTitle').textContent = title;
  element('confirmText').textContent = explanation;
  element('confirm').textContent = action;
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    dialog.showModal();
  });
}

function feedback(error, id = error.field) {
  if (id) {
    const target = element(id) || element('snippet');
    showStep(target.closest('section') === sections[1] ? 1 : 0, false);
    if (target === element('snippet')) element('import').open = true;
    target.setAttribute('aria-invalid', 'true');
    target.setAttribute('aria-describedby', 'notice');
    target.focus();
  }
  notice(error.message);
}

function mask(hidden) {
  element('apiKey').type = hidden ? 'password' : 'text';
  element('reveal').textContent = hidden ? 'Show' : 'Hide';
  element('reveal').setAttribute('aria-pressed', String(!hidden));
}

function reset() {
  form.reset();
  form.querySelectorAll('[aria-invalid]').forEach(clearError);
  mask(true);
  element('import').open = false;
  element('network').hidden = true;
  element('authDomain').placeholder = 'your-project.firebaseapp.com';
  showStep(0, false);
}

function clearError(target) {
  target.removeAttribute('aria-invalid');
  target.removeAttribute('aria-describedby');
}

function webFieldsValue() {
  return validators.webConfig(Object.fromEntries(webFields.map(key => [key, element(key).value])));
}

function settings() {
  return validators.normalize({
    firebase: webFieldsValue(),
    lecturers: element('lecturers').value,
    mode: form.elements.mode.value,
    host: element('host').value,
  });
}

function review(data) {
  const local = data.mode === 'local';
  element('reviewProject').textContent = data.firebase.projectId;
  element('reviewLecturers').textContent = data.lecturers.join(', ');
  element('reviewUrl').textContent = (local ? 'http://' : 'https://') + data.host + ':8081';
  element('reviewDomain').textContent = data.host;
  element('reviewHttps').hidden = local;
}

function render(state) {
  element('build').textContent = state.buildReady ? 'Web app built' : 'Build required';
  element('build').classList.toggle('ready', state.buildReady);
  const enteringLive = element('live').hidden && state.running;
  form.hidden = element('saved').hidden = element('exitBar').hidden = state.running;
  element('live').hidden = element('online').hidden = !state.running;
  element('steps').hidden = element('overview').hidden = state.running;
  if (!state.running) {
    clearInterval(polling);
    polling = null;
    return;
  }
  element('address').textContent = state.url;
  element('audience').textContent = state.url.startsWith('https://')
    ? 'Share the classroom link with students on this network.'
    : 'Local test only. Open the classroom on this computer to check Google sign-in.';
  element('open').href = state.url;
  element('lecturerState').textContent = state.lecturerConnected ? (state.active ? 'Hosting' : 'Paused') : 'Waiting for sign-in';
  element('students').textContent = String(state.studentCount);
  element('connectionHint').textContent = state.lecturerConnected
    ? 'Lecturer access verified. Check the student audio before teaching.'
    : 'Sign in as an approved lecturer. This page will confirm when your account has joined.';
  if (enteringLive) {
    reset();
    element('live').querySelector('h2').focus();
  }
  if (!polling) polling = setInterval(refresh, 4000);
}

async function request(path, body) {
  try {
    const response = await fetch('/api/' + path, {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(12000),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok && !data.message) throw new Error();
    return data;
  } catch {
    return { code: 'OFFLINE', message: 'Lost contact with setup. Check the launcher, then refresh this page.' };
  }
}

async function refresh() {
  if (busy || refreshing) return;
  refreshing = true;
  const version = generation;
  const state = await request('state');
  refreshing = false;
  if (version !== generation) return;
  if (state.code) {
    element('build').textContent = 'Setup offline';
    if (!element('live').hidden) {
      element('lecturerState').textContent = 'Unknown';
      element('students').textContent = '—';
      element('connectionHint').textContent = 'Reconnect to setup to see current classroom activity.';
    }
    element('build').classList.remove('ready');
    notice(state.message);
  } else {
    if (element('build').textContent === 'Setup offline') notice('');
    render(state);
  }
}

async function submit(action, data = {}) {
  if (busy) return;
  generation++;
  setBusy(true);
  notice('');
  let result;
  try {
    result = await request(action, data);
    if (result.code === 'EEXIST') {
      const replace = await confirmAction('Replace saved settings?',
        'This will replace the Firebase web settings and lecturer list on this computer.', 'Replace settings');
      if (!replace) return;
      result = await request(action, { ...data, replace: true });
    }
  } finally {
    setBusy(false);
  }
  if (result.saved) reset();
  if (result.code) {
    if (result.saved) result.message = 'Settings saved. ' + result.message + ' Use “Start saved classroom” to retry.';
    feedback(result);
    if (['RUNNING', 'CLOSED'].includes(result.code)) refresh();
    return;
  }
  if (result.closed) {
    reset();
    for (const id of ['setup', 'saved', 'build', 'steps', 'exitBar']) element(id).hidden = true;
    element('closed').hidden = false;
    element('closed').querySelector('h2').focus();
    return;
  }
  render(result);
  if (action === 'save') notice('Settings saved on this computer. Choose “Start saved classroom” when you’re ready.', true);
  if (action === 'stop') notice('Classroom stopped. Your saved settings are ready for next time.', true);
}

element('cancel').onclick = () => element('confirmation').close();
element('confirm').onclick = () => element('confirmation').close('confirm');
element('reveal').onclick = () => mask(element('apiKey').type === 'text');
element('saved').onclick = () => submit('start');
element('exit').onclick = async () => {
  if (await confirmAction('Close the launcher?', 'Unsaved form entries will be cleared. Your saved settings will stay on this computer.', 'Close launcher')) {
    submit('exit', { confirm: true });
  }
};
element('stop').onclick = async () => {
  if (await confirmAction('Stop the classroom?', 'This disconnects the lecturer and all students.', 'Stop classroom')) {
    submit('stop', { confirm: true });
  }
};
element('fill').onclick = () => {
  const box = element('snippet');
  try {
    const fields = validators.importSnippet(box.value);
    for (const key of webFields) {
      element(key).value = fields[key];
      clearError(element(key));
    }
    mask(true);
    clearError(box);
    element('import').open = false;
    notice('Web fields filled. Review them and continue.', true);
  } catch (error) {
    feedback(error, 'snippet');
  } finally {
    box.value = '';
  }
};
form.addEventListener('input', event => {
  clearError(event.target);
  notice('');
  if (event.target.id === 'projectId') {
    const projectId = event.target.value.trim();
    element('authDomain').placeholder = (projectId || 'your-project') + '.firebaseapp.com';
  }
  if (event.target.name === 'mode') element('network').hidden = event.target.value === 'local';
});
steps.forEach((button, index) => {
  button.onclick = () => { notice(''); showStep(index); };
});
element('back').onclick = () => { notice(''); showStep(step - 1); };
element('save').onclick = () => {
  try { submit('save', { settings: settings() }); } catch (error) { feedback(error); }
};
form.onsubmit = event => {
  event.preventDefault();
  if (busy) return;
  notice('');
  try {
    if (step === 0) {
      webFieldsValue();
      mask(true);
      element('snippet').value = '';
      showStep(1);
    } else if (step === 1) {
      review(settings());
      showStep(2);
    } else {
      submit('launch', { settings: settings() });
    }
  } catch (error) {
    feedback(error);
  }
};
showStep(0, false);
element('next').disabled = false;
refresh();
