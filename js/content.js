// Shared HTML renderers for the in-world panels and the classic view.
import { portfolio as P, districts as D, stats } from './data.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ext = (url, label, secondary = false) =>
  `<a class="link-btn${secondary ? ' secondary' : ''}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>`;

const list = (items) => (items?.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '');
const chips = (items) => `<div class="chips">${items.map((i) => `<span class="chip">${esc(i)}</span>`).join('')}</div>`;
const pad2 = (n) => String(n).padStart(2, '0');
const join = (...parts) => parts.filter(Boolean).map(esc).join(' · ');

export const CERT_TYPES = ['Course', 'Job Simulation', 'Hackathon'];
const typeHeading = { Course: 'Courses', 'Job Simulation': 'Job simulations', Hackathon: 'Hackathon certificates' };

export const sectionMeta = {
  start: { eyebrow: 'City Gate · Profile', title: P.name },
  education: { eyebrow: 'Education District', title: 'Education' },
  skills: { eyebrow: 'Technology District', title: 'What I can do' },
  projects: { eyebrow: 'Projects Boulevard', title: 'Selected work' },
  certificates: { eyebrow: 'Certificates Plaza', title: 'Certificates' },
  experience: { eyebrow: 'Experience District', title: 'Hackathons & competitions' },
  contact: { eyebrow: 'Contact Garage', title: P.contact.heading },
};

export function districtById(id) {
  return D.find((d) => d.id === id);
}

export function statsRow() {
  return `<dl class="stats">${stats
    .map((s) => `<div><dt>${esc(s.label)}</dt><dd>${pad2(s.value)}</dd></div>`)
    .join('')}</dl>`;
}

function factsList() {
  return `<dl class="facts">${P.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`;
}

export function availabilityBadge() {
  return P.availability ? `<p class="badge"><span aria-hidden="true"></span>${esc(P.availability)}</p>` : '';
}

const projectImage = (p) =>
  p.image
    ? `<a class="shot" href="${esc(p.image)}" target="_blank" rel="noopener"><img src="${esc(p.image)}" alt="Screenshot of ${esc(p.title)}" loading="lazy" width="1100" height="688"></a>`
    : '';

export function projectContent(p, { withBack = true } = {}) {
  return `
    ${withBack ? '<button type="button" class="back-btn" data-action="back-projects">← All projects</button>' : ''}
    ${projectImage(p)}
    <div class="entry">
      <p class="meta">${join(p.category, p.tagline)}</p>
      <p>${esc(p.description)}</p>
      ${list(p.points)}
    </div>
    ${chips(p.stack)}
    <div class="links">${p.links.map((l, i) => ext(l.url, l.label, i > 0)).join('')}</div>`;
}

export function certificateContent(c, { withBack = true } = {}) {
  return `
    ${withBack ? '<button type="button" class="back-btn" data-action="back-certificates">← All certificates</button>' : ''}
    ${c.image ? `<a class="cert-shot" href="${esc(c.image)}" target="_blank" rel="noopener"><img src="${esc(c.image)}" alt="${esc(c.title)} certificate" loading="lazy" width="1000" height="707"></a>` : ''}
    <div class="entry">
      <p class="meta">${join(c.type, c.date)}</p>
      <p>${esc(c.issuer)}</p>
      ${c.credential ? `<p class="meta">Certificate ID: ${esc(c.credential)}</p>` : ''}
    </div>
    ${c.image ? `<div class="links">${ext(c.image, 'Open full size')}</div>` : ''}`;
}

function copyRow(label, value, extra = '') {
  return `
    <div class="entry">
      <p class="meta">${esc(label)}</p>
      <div class="copy-row">
        <code>${esc(value)}</code>
        <button type="button" class="link-btn" data-action="copy" data-copy="${esc(value)}">Copy</button>
        ${extra}
      </div>
    </div>`;
}

function resumeLink(secondary = false) {
  return `<a class="link-btn${secondary ? ' secondary' : ''}" href="${esc(P.contact.resume)}" target="_blank" rel="noopener">Resume (PDF)</a>`;
}

function socialLinks() {
  const c = P.contact;
  return [c.github && ext(c.github, 'GitHub'), c.linkedin && ext(c.linkedin, 'LinkedIn', true), resumeLink(true)].filter(Boolean).join('');
}

export function sectionContent(id, ctx = 'panel') {
  const panel = ctx === 'panel';
  switch (id) {
    case 'start':
      return `
        <div class="profile">
          <img src="${esc(P.photo)}" alt="Portrait of ${esc(P.name)}" width="84" height="84">
          <div><p>${esc(P.role)}</p><p class="meta">${esc(P.location)}</p></div>
        </div>
        ${availabilityBadge()}
        ${P.about.map((t) => `<p>${esc(t)}</p>`).join('')}
        ${factsList()}
        ${statsRow()}
        <div class="links">${socialLinks()}</div>
        ${panel ? `<p class="meta">Next stop: ${esc(D[1].name)}</p>` : ''}`;

    case 'education':
      return P.education
        .map(
          (e) => `
        <div class="entry">
          <h3>${esc(e.school)}</h3>
          <p>${esc(e.credential)}</p>
          <p class="meta">${join(e.place, e.status)}</p>
        </div>`,
        )
        .join('');

    case 'skills':
      return P.skills
        .map(
          (g, i) => `
        <div class="entry">
          <h3><span class="num">${pad2(i + 1)}</span> ${esc(g.group)}</h3>
          ${g.blurb ? `<p>${esc(g.blurb)}</p>` : ''}
          ${chips(g.items)}
        </div>`,
        )
        .join('');

    case 'projects':
      if (panel) {
        return `
          <p class="meta">Each landmark on the boulevard is one project. Pick one for details and links.</p>
          ${P.projects
            .map(
              (p) => `
            <button type="button" class="entry-btn" data-action="project" data-id="${esc(p.id)}">
              <strong>${esc(p.title)}</strong>
              <span class="meta">${join(p.category, p.tagline)}</span>
            </button>`,
            )
            .join('')}`;
      }
      return P.projects
        .map(
          (p) => `
        <div class="entry">
          <h3>${esc(p.title)}</h3>
          ${projectContent(p, { withBack: false })}
        </div>`,
        )
        .join('');

    case 'certificates':
      return CERT_TYPES.map((type) => {
        const items = P.certificates.map((c, i) => ({ c, i })).filter(({ c }) => c.type === type);
        if (!items.length) return '';
        const body = items
          .map(({ c, i }) =>
            panel
              ? `<button type="button" class="entry-btn" data-action="certificate" data-id="${i}">
                  <strong>${esc(c.title)}</strong>
                  <span class="meta">${join(c.issuer, c.date)}</span>
                </button>`
              : `<div class="entry cert-card">
                  ${c.image ? `<a class="cert-shot" href="${esc(c.image)}" target="_blank" rel="noopener"><img src="${esc(c.image)}" alt="${esc(c.title)} certificate" loading="lazy" width="1000" height="707"></a>` : ''}
                  <h3>${esc(c.title)}</h3>
                  <p class="meta">${join(c.issuer, c.date)}</p>
                </div>`,
          )
          .join('');
        return panel
          ? `<div class="group"><p class="group-title">${esc(typeHeading[type])} · ${items.length}</p>${body}</div>`
          : `<h3 class="group-title span-all">${esc(typeHeading[type])}</h3>${body}`;
      }).join('');

    case 'experience':
      return P.experience
        .map(
          (x) => `
        <div class="entry">
          <h3>${esc(x.event)}</h3>
          <p class="meta">${join(x.period, x.host)}</p>
          <p>${esc(x.role)}${x.team ? ` · Team ${esc(x.team)}` : ''}</p>
          ${list(x.points)}
        </div>`,
        )
        .join('');

    case 'contact': {
      const c = P.contact;
      return `
        ${availabilityBadge()}
        <p>${esc(c.blurb)}</p>
        ${copyRow('Email', c.email, `<a class="link-btn secondary" href="mailto:${esc(c.email)}">Write an email</a>`)}
        ${c.phone ? copyRow('Phone', c.phone, `<a class="link-btn secondary" href="tel:${esc(c.phone.replace(/\s/g, ''))}">Call</a>`) : ''}
        <div class="links">
          ${socialLinks()}
          ${c.portfolio ? ext(c.portfolio, 'Previous portfolio', true) : ''}
        </div>`;
    }
    default:
      return '';
  }
}

export function copyText(btn) {
  const text = btn.dataset.copy || '';
  const done = (label) => {
    btn.textContent = label;
    setTimeout(() => (btn.textContent = 'Copy'), 1800);
  };
  const selectFallback = () => {
    const code = btn.parentElement?.querySelector('code');
    if (code) {
      const r = document.createRange();
      r.selectNodeContents(code);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }
    done('Selected');
  };
  try {
    const p = navigator.clipboard?.writeText(text);
    if (p) p.then(() => done('Copied'), selectFallback);
    else selectFallback();
  } catch {
    selectFallback();
  }
}
