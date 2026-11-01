// Classic (non-3D) portfolio view. Loads independently of Three.js so the content
// stays reachable when WebGL or the CDN is unavailable.
import { portfolio as P, districts as D } from './data.js';
import { esc, sectionContent, sectionMeta, copyText, statsRow, availabilityBadge } from './content.js';

const root = document.getElementById('classic');
const inner = document.getElementById('classic-inner');
let rendered = false;
let returnFocus = null;

// Fill the static text slots from data.
document.querySelectorAll('[data-world-title]').forEach((el) => (el.textContent = P.worldTitle));
document.querySelectorAll('[data-world-tagline]').forEach((el) => (el.textContent = P.worldTagline));
document.querySelectorAll('[data-name]').forEach((el) => (el.textContent = P.name));
document.querySelectorAll('[data-role]').forEach((el) => (el.textContent = P.role));
document.querySelectorAll('[data-location]').forEach((el) => (el.textContent = P.location));
document.querySelectorAll('img[data-photo]').forEach((el) => (el.src = P.photo));

function render() {
  const order = ['education', 'skills', 'projects', 'certificates', 'experience', 'contact'];
  inner.innerHTML = `
    <div class="classic-bar">
      <span class="hud-world">${esc(P.worldTitle)}</span>
      <button type="button" class="btn btn-ghost" data-action="close-classic" ${window.__pkNo3D ? 'hidden' : ''}>Back to the city</button>
    </div>
    <header class="classic-hero">
      <img src="${esc(P.photo)}" alt="Portrait of ${esc(P.name)}" width="132" height="132">
      <div>
        <h1>${esc(P.name)}</h1>
        <p>${esc(P.role)} · ${esc(P.location)}</p>
        ${availabilityBadge()}
      </div>
    </header>
    <section aria-labelledby="c-about" style="--accent:${D[0].color}">
      <h2 id="c-about">About <span>${esc(D[0].name)}</span></h2>
      <p class="lead">${esc(P.intro)}</p>
      ${P.about.map((t) => `<p class="lead">${esc(t)}</p>`).join('')}
      <dl class="facts">${P.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
      ${statsRow()}
    </section>
    ${order
      .map((id) => {
        const d = D.find((x) => x.id === id);
        return `<section aria-labelledby="c-${id}" style="--accent:${d.color}">
          <h2 id="c-${id}">${esc(sectionMeta[id].title)} <span>${esc(d.name)}</span></h2>
          <div class="${id === 'contact' ? 'classic-stack' : 'classic-grid'}">${sectionContent(id, 'classic')}</div>
        </section>`;
      })
      .join('')}`;
  rendered = true;
}

function open() {
  if (!rendered || window.__pkNo3D) render();
  returnFocus = document.activeElement;
  root.hidden = false;
  document.body.classList.add('classic-open');
  root.scrollTop = 0;
  root.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent('pk:classic', { detail: { open: true } }));
}

function close() {
  if (window.__pkNo3D) return;
  root.hidden = true;
  document.body.classList.remove('classic-open');
  window.dispatchEvent(new CustomEvent('pk:classic', { detail: { open: false } }));
  if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
}

window.PKClassic = { open, close, isOpen: () => !root.hidden };

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const a = btn.dataset.action;
  if (a === 'classic') {
    e.preventDefault();
    open();
  } else if (a === 'close-classic') {
    close();
  } else if (a === 'copy' && root.contains(btn)) {
    copyText(btn);
  }
});
root.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});

// Show the classic view right away when asked for by link, or when the 3D city cannot start.
export function fallback(message) {
  window.__pkNo3D = true;
  const label = document.querySelector('.progress-label');
  if (label) label.textContent = message;
  const actions = document.querySelector('.loader-actions');
  if (actions) {
    actions.hidden = false;
    actions.querySelectorAll('[data-action]:not([data-action="classic"])').forEach((b) => (b.hidden = true));
  }
  open();
}
window.PKFallback = fallback;

if (location.hash === '#classic') open();

// If the 3D module has not reported in after a while (blocked CDN, old browser), offer the classic view.
setTimeout(() => {
  if (!window.__pkReady && !window.__pkNo3D) {
    fallback('The 3D city could not load here, so here is the classic portfolio.');
  }
}, 20000);
