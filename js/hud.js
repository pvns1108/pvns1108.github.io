// Racing HUD: speedometer/tachometer gauge, route minimap and district banner.

const TAU = Math.PI * 2;

function hiDPI(canvas, w, h) {
  const r = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * r);
  canvas.height = Math.round(h * r);
  const g = canvas.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  return g;
}

export function createSpeedo(canvas, size = 220) {
  let g = hiDPI(canvas, size, size);
  let S = size;
  const start = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  let last = '';
  return {
    resize(n) {
      S = n;
      g = hiDPI(canvas, n, n);
      last = '';
    },
    draw({ kmh, rpm, gear, boost, accent = '#ffb347', boosting = false }) {
      const key = `${Math.round(kmh)}|${rpm.toFixed(2)}|${gear}|${boost.toFixed(2)}|${accent}|${boosting}`;
      if (key === last) return;
      last = key;
      const c = S / 2;
      const R = S * 0.44;
      g.clearRect(0, 0, S, S);
      // backdrop
      const bg = g.createRadialGradient(c, c, R * 0.2, c, c, R * 1.12);
      bg.addColorStop(0, 'rgba(6,9,16,0.82)');
      bg.addColorStop(1, 'rgba(6,9,16,0.25)');
      g.fillStyle = bg;
      g.beginPath();
      g.arc(c, c, R * 1.08, 0, TAU);
      g.fill();
      // ticks
      for (let i = 0; i <= 40; i++) {
        const a = start + (sweep * i) / 40;
        const major = i % 5 === 0;
        const red = i >= 34;
        g.strokeStyle = red ? 'rgba(255,60,70,0.9)' : major ? 'rgba(235,242,255,0.85)' : 'rgba(235,242,255,0.3)';
        g.lineWidth = major ? 2.2 : 1.2;
        const r1 = R * (major ? 0.8 : 0.86);
        g.beginPath();
        g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
        g.lineTo(c + Math.cos(a) * R * 0.93, c + Math.sin(a) * R * 0.93);
        g.stroke();
        if (major) {
          g.fillStyle = red ? 'rgba(255,90,100,0.9)' : 'rgba(235,242,255,0.6)';
          g.font = `600 ${S * 0.055}px "Saira Condensed", "Arial Narrow", sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(i / 5), c + Math.cos(a) * R * 0.68, c + Math.sin(a) * R * 0.68);
        }
      }
      // rpm arc
      const end = start + sweep * Math.min(Math.max(rpm, 0), 1);
      g.lineCap = 'round';
      g.lineWidth = S * 0.035;
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.beginPath();
      g.arc(c, c, R, start, start + sweep);
      g.stroke();
      const grad = g.createLinearGradient(0, S, S, 0);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.8, rpm > 0.85 ? '#ff3b4a' : accent);
      g.strokeStyle = grad;
      g.shadowColor = accent;
      g.shadowBlur = 14;
      g.beginPath();
      g.arc(c, c, R, start, end);
      g.stroke();
      g.shadowBlur = 0;
      // boost meter (inner arc, bottom)
      g.lineWidth = S * 0.018;
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.beginPath();
      g.arc(c, c, R * 0.52, Math.PI * 0.2, Math.PI * 0.8);
      g.stroke();
      g.strokeStyle = boosting ? '#7cc4ff' : 'rgba(124,196,255,0.75)';
      g.beginPath();
      g.arc(c, c, R * 0.52, Math.PI * 0.8 - Math.PI * 0.6 * boost, Math.PI * 0.8);
      g.stroke();
      // speed digits
      g.fillStyle = '#f4f7ff';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = `italic 800 ${S * 0.25}px "Saira", "Arial Narrow", sans-serif`;
      g.fillText(String(Math.round(kmh)).padStart(3, '0'), c, c + S * 0.07);
      g.font = `600 ${S * 0.06}px "Saira Condensed", "Arial Narrow", sans-serif`;
      g.fillStyle = 'rgba(235,242,255,0.6)';
      g.fillText('KM/H', c, c + S * 0.15);
      // gear
      g.font = `italic 800 ${S * 0.1}px "Saira", "Arial Narrow", sans-serif`;
      g.fillStyle = accent;
      g.fillText(gear, c, c + S * 0.33);
    },
  };
}

export function createMinimap(canvas, { districts, crossStreets, roadZ0, roadZ1 }, size = 180) {
  const g = hiDPI(canvas, size, size);
  const S = size;
  const scale = S / 240; // world units visible across the map
  return {
    draw({ x, z, yaw, current = -1, accent = '#ffb347' }) {
      const c = S / 2;
      g.clearRect(0, 0, S, S);
      g.save();
      g.beginPath();
      g.arc(c, c, c - 2, 0, TAU);
      g.clip();
      g.fillStyle = 'rgba(6,9,16,0.78)';
      g.fillRect(0, 0, S, S);
      // grid
      g.strokeStyle = 'rgba(120,150,200,0.08)';
      g.lineWidth = 1;
      for (let i = -6; i <= 6; i++) {
        g.beginPath();
        g.moveTo(c + i * 20, 0);
        g.lineTo(c + i * 20, S);
        g.moveTo(0, c + i * 20);
        g.lineTo(S, c + i * 20);
        g.stroke();
      }
      // map is drawn in "heading up" orientation
      g.translate(c, c);
      g.rotate(yaw);
      const wx = (X) => (X - x) * scale;
      const wz = (Z) => (Z - z) * scale;
      g.strokeStyle = 'rgba(190,205,235,0.35)';
      g.lineWidth = 12 * scale;
      g.lineCap = 'butt';
      for (const cz of crossStreets) {
        g.beginPath();
        g.moveTo(wx(-300), wz(cz));
        g.lineTo(wx(300), wz(cz));
        g.stroke();
      }
      g.strokeStyle = 'rgba(235,242,255,0.85)';
      g.lineWidth = 14 * scale;
      g.beginPath();
      g.moveTo(wx(0), wz(roadZ0));
      g.lineTo(wx(0), wz(roadZ1));
      g.stroke();
      districts.forEach((d, i) => {
        const px = wx(i % 2 ? 14 : -14);
        const pz = wz(d.z);
        g.fillStyle = d.color;
        g.shadowColor = d.color;
        g.shadowBlur = i === current ? 12 : 0;
        g.beginPath();
        g.arc(px, pz, i === current ? 7 : 5, 0, TAU);
        g.fill();
        g.shadowBlur = 0;
        g.save();
        g.translate(px, pz);
        g.rotate(-yaw);
        g.fillStyle = '#05070d';
        g.font = '800 8px "Saira Condensed", "Arial Narrow", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(i + 1), 0, 0.5);
        g.restore();
      });
      g.restore();
      // player arrow (always up)
      g.save();
      g.translate(c, c);
      g.fillStyle = accent;
      g.shadowColor = accent;
      g.shadowBlur = 10;
      g.beginPath();
      g.moveTo(0, -9);
      g.lineTo(6.5, 7);
      g.lineTo(0, 3.5);
      g.lineTo(-6.5, 7);
      g.closePath();
      g.fill();
      g.restore();
      // ring + north-ish marker
      g.strokeStyle = 'rgba(235,242,255,0.25)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(c, c, c - 2, 0, TAU);
      g.stroke();
    },
  };
}

// "Entering district" banner, like an open-world area discovery card.
export function createBanner(el) {
  let t = 0;
  return {
    show({ name, sub, color, index, total }) {
      el.style.setProperty('--banner-color', color);
      el.querySelector('[data-banner-step]').textContent = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
      el.querySelector('[data-banner-name]').textContent = name;
      el.querySelector('[data-banner-sub]').textContent = sub;
      el.hidden = false;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      clearTimeout(t);
      t = setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => (el.hidden = true), 600);
      }, 2600);
    },
  };
}
