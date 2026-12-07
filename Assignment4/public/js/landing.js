// Public landing page: top bar plus a sign-in aware secondary action.
import { getMe, renderTopbar } from '/js/common.js';

const shot = document.querySelector('.hero-shot');
const img = shot?.querySelector('img');
const hideShot = () => { shot.hidden = true; document.querySelector('.hero')?.classList.add('hero-solo'); };
if (img) {
  img.addEventListener('error', hideShot);
  // The image may have failed before this module ran.
  if (img.complete && img.naturalWidth === 0) hideShot();
}

const user = await getMe();
renderTopbar(user, 'home');
if (user) {
  const cta = document.getElementById('secondary-cta');
  cta.textContent = 'Open my BOMs';
  cta.href = '/app';
}
