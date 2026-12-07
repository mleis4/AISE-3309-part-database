// Sign-in page: Better Auth email/password with a safe same-origin return path.
import { api, getMe, renderTopbar, showFieldErrors, formError } from '/js/common.js?v=20261207e';

/** Only allow same-origin relative paths ("/x"), never "//host" or "/\host". */
function safeNext(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/app';
  if (/[\u0000-\u001f\\]/.test(raw)) return '/app';
  try {
    const url = new URL(raw, location.origin);
    if (url.origin !== location.origin) return '/app';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/app';
  }
}

const next = safeNext(new URLSearchParams(location.search).get('next'));
const form = document.getElementById('sign-in-form');
const submit = document.getElementById('sign-in-submit');

const user = await getMe();
if (user) {
  location.replace(next);
} else {
  renderTopbar(null, 'signin');
  // Already on the sign-in page: the top bar's own Sign in button would only link back here.
  document.querySelector('#topbar .nav-right a.btn')?.remove();
  if (next.startsWith('/p/')) {
    document.getElementById('sign-in-context').textContent = 'Sign in to make a private copy of this project. You will come back to it afterwards.';
  }
  document.getElementById('email').focus();
  form.addEventListener('submit', onSubmit);
}

function validate(email, password) {
  const fields = {};
  if (!email) fields.email = 'Enter your email.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = 'Enter a valid email address.';
  if (!password) fields.password = 'Enter your password.';
  return fields;
}

async function onSubmit(event) {
  event.preventDefault();
  formError(form, null);
  const email = form.email.value.trim();
  const password = form.password.value;
  const fields = validate(email, password);
  showFieldErrors(form, { fields });
  if (Object.keys(fields).length) {
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  submit.disabled = true;
  submit.textContent = 'Signing in…';
  try {
    await api('POST', '/api/auth/sign-in/email', { email, password });
    location.assign(next);
  } catch (err) {
    submit.disabled = false;
    submit.textContent = 'Sign in';
    if (err.status === 401 || err.status === 403) {
      formError(form, 'Email or password is incorrect.');
      form.password.value = '';
      form.password.focus();
    } else if (err.status === 429) {
      formError(form, 'Too many sign-in attempts. Wait a minute, then try again.');
    } else if (err.status === 0) {
      formError(form, err.message);
    } else {
      formError(form, 'Sign-in failed because of a server problem. Try again in a moment.');
    }
  }
}
