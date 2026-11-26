'use strict';

(function () {
  if (window._adminNew2Loaded) return;
  window._adminNew2Loaded = true;

  const extras = () => window.K?.adminExtras || {};
  const snd = () => extras().Snd || { tick() {}, ok() {}, err() {}, toggle() {} };

  function esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }

  // ── 1. Real Linux Telemetry (/api/admin/telemetry) ───────────────
  async function syncTelemetry() {
    try {
      const d = await K.api.get('/api/admin/telemetry');
      if (!d.success || !d.data) return;
      const up = document.getElementById('loadUptime');
      const cpu = document.getElementById('loadCpu');
      const mem = document.getElementById('loadMem');
      if (up && d.data.uptime) up.textContent = 'UP ' + d.data.uptime;
      if (cpu && d.data.cpu) cpu.textContent = 'CPU ' + d.data.cpu;
      if (mem && d.data.mem) mem.textContent = 'MEM ' + d.data.mem;
    } catch (_) {}
  }

  // ── 2. Live CHANGELOG.txt Viewer (3 Tabs + Filter) ───────────────
  async function showChangelog() {
    let data = { version: 'v4.9.9.9', entries: [], problems: [], next: [] };
    try {
      const d = await K.api.get('/api/admin/changelog');
      if (d.success && d.data) data = d.data;
    } catch (_) {}

    const ov = document.createElement('div');
    ov.className = 'k-shortcuts-overlay';
    ov.innerHTML = `
      <div class="k-shortcuts" style="max-width:720px;width:94vw">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0"><i class="fas fa-code-branch"></i> Kiselgram Changelog <span class="badge badge-active" style="margin-left:8px">${esc(data.version)}</span></h3>
          <input id="k-cl-search" class="form-control" placeholder="Filter entries..." style="width:210px;padding:5px 10px;font-size:12px">
          <button class="k-up-close" onclick="this.closest('.k-shortcuts-overlay').remove()">✕</button>
        </div>

        <div class="k-up-tabs" style="margin-bottom:14px;padding:0">
          <button class="k-up-tab active" data-cl-tab="recent">Recent Changes (${data.entries.length})</button>
          <button class="k-up-tab" data-cl-tab="problems">Known Issues (${data.problems.length})</button>
          <button class="k-up-tab" data-cl-tab="next">Next Up (${data.next.length})</button>
        </div>

        <div data-cl-pane="recent" style="display:flex;flex-direction:column;gap:10px;max-height:56vh;overflow-y:auto;padding-right:4px">
          ${data.entries.map(e => `
            <div class="k-cl-item" style="padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--stroke)">
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px">
                <strong style="color:var(--accent);font-size:12.5px">${esc(e.title)}</strong>
                <span style="font-family:var(--font-m);font-size:10px;color:var(--muted);white-space:nowrap">${esc(e.date)}</span>
              </div>
              <div style="font-size:11.5px;color:var(--muted);line-height:1.45">${esc((e.body || []).join(' '))}</div>
            </div>
          `).join('') || '<div class="text-muted">No entries found in CHANGELOG.txt</div>'}
        </div>

        <div data-cl-pane="problems" style="display:none;flex-direction:column;gap:8px;max-height:56vh;overflow-y:auto">
          ${data.problems.map(p => `
            <div class="k-cl-item" style="padding:10px 12px;border-radius:10px;background:rgba(255,77,109,.07);border:1px solid rgba(255,77,109,.25);font-size:12px;color:var(--text);line-height:1.45">
              ${esc(p)}
            </div>
          `).join('') || '<div class="text-muted">No known issues</div>'}
        </div>

        <div data-cl-pane="next" style="display:none;flex-direction:column;gap:8px;max-height:56vh;overflow-y:auto">
          ${data.next.map(n => `
            <div class="k-cl-item" style="padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--stroke);font-size:12px;color:var(--text)">
              <i class="fas fa-arrow-right" style="color:var(--accent);margin-right:8px"></i>${esc(n)}
            </div>
          `).join('') || '<div class="text-muted">Nothing queued</div>'}
        </div>
      </div>`;

    ov.querySelectorAll('[data-cl-tab]').forEach(btn => {
      btn.onclick = () => {
        ov.querySelectorAll('[data-cl-tab]').forEach(b => b.classList.toggle('active', b === btn));
        ov.querySelectorAll('[data-cl-pane]').forEach(p => {
          p.style.display = p.dataset.clPane === btn.dataset.clTab ? 'flex' : 'none';
        });
      };
    });

    const searchInput = ov.querySelector('#k-cl-search');
    searchInput.oninput = () => {
      const q = searchInput.value.toLowerCase().trim();
      ov.querySelectorAll('.k-cl-item').forEach(el => {
        el.style.display = !q || el.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    };

    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    document.body.appendChild(ov);
    searchInput.focus();
  }

  // ── 3. 360° Barrel Roll ──────────────────────────────────────────
  function barrelRoll() {
    snd().ok();
    document.body.style.transition = 'transform 1.1s cubic-bezier(.4, 0, .2, 1)';
    document.body.style.transform = 'rotate(360deg)';
    setTimeout(() => {
      document.body.style.transition = 'none';
      document.body.style.transform = '';
    }, 1150);
  }

  // ── 4. Cyber Gravity Mode ────────────────────────────────────────
  function triggerGravity() {
    if (window._gravityActive) return;
    window._gravityActive = true;
    snd().err();
    K.ui?.toast?.('⚠️ GRAVITY FAILURE — Refresh page to restore', 'error');

    const targets = [...document.querySelectorAll('.stat, .tab, .load-wrap, table, .top-bar > *')]
      .filter(el => el.offsetParent !== null);

    const items = targets.map(el => {
      const r = el.getBoundingClientRect();
      return {
        el,
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
        vx: (Math.random() - 0.5) * 6,
        vy: Math.random() * 2,
        rot: 0,
        vr: (Math.random() - 0.5) * 0.08,
      };
    });

    items.forEach(it => {
      it.el.style.position = 'fixed';
      it.el.style.left = '0px';
      it.el.style.top = '0px';
      it.el.style.width = it.w + 'px';
      it.el.style.margin = '0';
      it.el.style.zIndex = '99990';
    });

    const H = window.innerHeight;
    function step() {
      for (const it of items) {
        it.vy += 0.55;
        it.x += it.vx;
        it.y += it.vy;
        it.rot += it.vr;

        if (it.y + it.h > H) {
          it.y = H - it.h;
          it.vy *= -0.52;
          it.vx *= 0.85;
          it.vr *= 0.8;
        }
        if (it.x < 0) { it.x = 0; it.vx *= -0.7; }
        if (it.x + it.w > window.innerWidth) { it.x = window.innerWidth - it.w; it.vx *= -0.7; }

        it.el.style.transform = `translate(${it.x}px, ${it.y}px) rotate(${it.rot}rad)`;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ── 5. Top Cyber Alert Banner ────────────────────────────────────
  function showAlertBanner(text, level = 'warn') {
    let banner = document.getElementById('k-cyber-banner');
    if (banner) banner.remove();

    const color = level === 'danger' ? '#ff4d6d' : level === 'ok' ? '#22e6a0' : '#ffb020';
    banner = document.createElement('div');
    banner.id = 'k-cyber-banner';
    banner.style.cssText = `
      position:fixed;top:0;left:0;right:0;z-index:100005;
      background:rgba(6,10,20,.96);border-bottom:2px solid ${color};
      color:${color};font-family:var(--font-m,monospace);font-size:12px;
      padding:8px 18px;display:flex;align-items:center;justify-content:space-between;
      box-shadow:0 8px 30px -10px ${color};letter-spacing:.08em;
    `;
    banner.innerHTML = `
      <span><i class="fas fa-broadcast-tower" style="margin-right:8px"></i>SYSTEM BROADCAST: ${esc(text)}</span>
      <button onclick="this.parentElement.remove()" style="background:none;border:none;color:${color};cursor:pointer;font-size:16px">✕</button>
    `;
    document.body.prepend(banner);
    snd().ok();
  }

  // ── 6. Top-Bar Version Pill, Live Clock & Barrel Roll Button ─────
  function installDockExtras() {
    const dock = document.getElementById('k-ctrl-dock');
    const userInfo = document.querySelector('.top-bar .user-info');
    const host = dock || userInfo;
    if (!host || document.getElementById('k-live-clock')) return;

    const clock = document.createElement('span');
    clock.id = 'k-live-clock';
    clock.style.cssText = 'font-family:var(--font-m,monospace);font-size:11px;color:var(--accent);padding:3px 8px;border:1px solid var(--stroke);border-radius:7px;background:rgba(255,255,255,.02)';
    const updateClock = () => {
      clock.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
    };
    updateClock();
    setInterval(updateClock, 1000);

    let verBtn = document.getElementById('k-ver-btn');
    if (!verBtn) {
      verBtn = document.createElement('button');
      verBtn.id = 'k-ver-btn';
      verBtn.className = 'btn btn-sm btn-outline';
      verBtn.textContent = 'v4.9.9.9';
      verBtn.title = 'Open Live CHANGELOG.txt';
      host.prepend(verBtn);
    }
    verBtn.onclick = showChangelog;

    K.api.get('/api/admin/changelog').then(d => {
      if (d.success && d.data?.version) verBtn.textContent = d.data.version;
    }).catch(() => {});

    const rollBtn = document.createElement('button');
    rollBtn.className = 'btn btn-sm btn-outline';
    rollBtn.title = 'Do a Barrel Roll';
    rollBtn.innerHTML = '<i class="fas fa-redo"></i>';
    rollBtn.onclick = barrelRoll;

    if (dock) {
      dock.prepend(clock);
dock.appendChild(rollBtn);
} else {
userInfo.insertAdjacentHTML('afterbegin', '');
userInfo.prepend(rollBtn);
userInfo.prepend(clock);
}
}
  // ── 7. Terminal Commands ─────────────────────────────────────────
  function installMoreTerminalEggs() {
    const input = document.getElementById('terminal-input');
    const output = document.getElementById('terminal-output');
    if (!input || !output) return;

    const QUOTES = [
      '"There are only 10 types of people: those who understand binary and those who do not."',
      '"It works on my machine." — Every developer before deploying to prod',
      '"A SQL query walks into a bar, walks up to two tables and asks: Can I join you?"',
      '"To err is human; to really foul things up requires root access."'
    ];
    const CMDS = ['changelog', 'telemetry', 'stats', 'roll', 'gravity', 'quote', 'alert', 'eggs2'];

    input.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      const raw = input.value.trim();
      const parts = raw.split(/\s+/);
      const cmd = (parts[0] || '').toLowerCase();
      if (!CMDS.includes(cmd)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      input.value = '';

      const append = (html) => {
        output.insertAdjacentHTML('beforeend', html);
        output.scrollTop = output.scrollHeight;
      };

      append(`<div><span class="t-prompt">$</span> ${esc(raw)}</div>`);

      if (cmd === 'eggs2') {
        append(`<div>Pack 2 commands: changelog, telemetry, stats, roll, gravity, quote, alert &lt;message&gt;</div>`);
      } else if (cmd === 'changelog') {
        showChangelog();
        append('<div>Opened live CHANGELOG.txt viewer.</div>');
      } else if (cmd === 'telemetry') {
        try {
          const d = await K.api.get('/api/admin/telemetry');
          if (d.success && d.data) {
            append(`<div class="t-success">UP: ${esc(d.data.uptime)} | CPU: ${esc(d.data.cpu)} | MEM: ${esc(d.data.mem)}</div>`);
          }
        } catch (_) {
          append('<div class="t-error">Failed to fetch telemetry.</div>');
        }
      } else if (cmd === 'stats') {
        const cards = [...document.querySelectorAll('#stats .stat')].map(c => {
          const k = c.querySelector('.stat-label')?.textContent.trim() || '?';
          const v = c.querySelector('.stat-value')?.textContent.trim() || '0';
          return `  ${k.padEnd(18)} : ${v}`;
        });
        append(`<pre class="t-success" style="font-size:11px;line-height:1.35">${esc(cards.join('\n') || 'No stats found')}</pre>`);
        snd().tick();
      } else if (cmd === 'roll') {
        append('<div>Executing barrel roll...</div>');
        barrelRoll();
      } else if (cmd === 'gravity') {
        append('<div>Disabling artificial gravity...</div>');
        setTimeout(triggerGravity, 400);
      } else if (cmd === 'quote') {
        append(`<div class="t-info">${esc(QUOTES[Math.floor(Math.random() * QUOTES.length)])}</div>`);
        snd().tick();
      } else if (cmd === 'alert') {
        const msg = parts.slice(1).join(' ') || 'All systems nominal.';
        showAlertBanner(msg, 'warn');
        append(`<div class="t-success">Broadcast banner displayed: "${esc(msg)}"</div>`);
      }
    }, true);
  }

window.K = window.K || {};
K.adminNew2 = { showChangelog, syncTelemetry, barrelRoll, triggerGravity, showAlertBanner };
document.addEventListener('DOMContentLoaded', () => {
setTimeout(installDockExtras, 80);
installMoreTerminalEggs();
syncTelemetry();
setInterval(syncTelemetry, 3000);
});
})();