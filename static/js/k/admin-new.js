'use strict';

(function () {
  if (window._adminNewLoaded) return;
  window._adminNewLoaded = true;

  const extras = () => window.K?.adminExtras || {};
  const snd = () => extras().Snd || { tick() {}, ok() {}, err() {}, toggle() {} };
  const boom = (n) => extras().confetti && extras().confetti(n);

  function esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }

  function cycleAccent() {
    const btns = [...document.querySelectorAll('#accentPicker button')];
    if (!btns.length) return;
    const cur = btns.findIndex(b => b.classList.contains('on'));
    btns[(cur + 1) % btns.length].click();
  }

  // ── 1. Boss Key (Shift + B) ──────────────────────────────────────
  function toggleBossKey() {
    let cover = document.getElementById('k-boss-screen');
    if (cover) { cover.remove(); return; }
    cover = document.createElement('div');
    cover.id = 'k-boss-screen';
    cover.style.cssText = 'position:fixed;inset:0;z-index:999999;background:#fff;color:#222;font-family:Arial,sans-serif;padding:24px;overflow:auto';
    cover.innerHTML = `
      <div style="background:#107c41;color:#fff;padding:10px 16px;font-weight:bold;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center">
        <span>Q3_Regional_Logistics_Forecast_FINAL_v2.xlsx — Saved</span>
        <span style="font-size:11px;opacity:0.85">Press Shift+B to return</span>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;background:#fff;color:#222">
        <tr style="background:#f3f3f3">
          <th style="border:1px solid #ccc;padding:8px">Region</th>
          <th style="border:1px solid #ccc;padding:8px">Q1 Actual</th>
          <th style="border:1px solid #ccc;padding:8px">Q2 Actual</th>
          <th style="border:1px solid #ccc;padding:8px">Q3 Projected</th>
          <th style="border:1px solid #ccc;padding:8px">Variance</th>
        </tr>
        <tr><td style="border:1px solid #ccc;padding:8px">EMEA North</td><td style="border:1px solid #ccc;padding:8px">$142,800</td><td style="border:1px solid #ccc;padding:8px">$148,210</td><td style="border:1px solid #ccc;padding:8px">$151,000</td><td style="border:1px solid #ccc;padding:8px">+1.88%</td></tr>
        <tr><td style="border:1px solid #ccc;padding:8px">APAC Central</td><td style="border:1px solid #ccc;padding:8px">$98,450</td><td style="border:1px solid #ccc;padding:8px">$101,120</td><td style="border:1px solid #ccc;padding:8px">$104,500</td><td style="border:1px solid #ccc;padding:8px">+3.34%</td></tr>
        <tr><td style="border:1px solid #ccc;padding:8px">AMER West</td><td style="border:1px solid #ccc;padding:8px">$211,300</td><td style="border:1px solid #ccc;padding:8px">$219,040</td><td style="border:1px solid #ccc;padding:8px">$224,800</td><td style="border:1px solid #ccc;padding:8px">+2.63%</td></tr>
      </table>`;
    document.body.appendChild(cover);
  }

  // ── 2. Changelog Modal ───────────────────────────────────────────
  async function showChangelog() {
    let entries = [];
    try {
      const d = await K.api.get('/api/admin/changelog');
      entries = d.data?.entries || [];
    } catch (_) {}

    const ov = document.createElement('div');
    ov.className = 'k-shortcuts-overlay';
    ov.innerHTML = `
      <div class="k-shortcuts">
        <h3><i class="fas fa-code-branch"></i> System Changelog</h3>
        <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:18px;max-height:50vh;overflow-y:auto">
          ${entries.map(e => `
            <div style="padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--stroke)">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px">
                <strong style="color:var(--accent)">v${esc(e.version)}</strong>
                <span style="font-size:11px;color:var(--muted)">${esc(e.date)}</span>
              </div>
              <ul style="padding-left:18px;font-size:12px;color:var(--text);line-height:1.5">
                ${(e.items || []).map(i => `<li>${esc(i)}</li>`).join('')}
              </ul>
            </div>
          `).join('') || '<div class="text-muted">No changelog entries</div>'}
        </div>
        <button class="btn" onclick="this.closest('.k-shortcuts-overlay').remove()">Close</button>
      </div>`;
    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    document.body.appendChild(ov);
  }

  // ── 3. Top-Bar Control Dock & Auto-DEFCON Monitor ────────────────
  function installControlDock() {
    const userInfo = document.querySelector('.top-bar .user-info');
    if (!userInfo || document.getElementById('k-ctrl-dock')) return;

    const dock = document.createElement('div');
    dock.id = 'k-ctrl-dock';
    dock.innerHTML = `
      <span id="k-defcon" class="badge badge-active" title="Moderation Threat Level">DEFCON 5</span>
      <button class="btn btn-sm btn-outline" onclick="K.adminExtras?.Palette?.open()" title="Command Palette (Ctrl+K)"><i class="fas fa-search"></i></button>
      <button class="btn btn-sm btn-outline" onclick="K.adminExtras?.Snd?.toggle()" title="Toggle Sound FX"><i class="fas fa-volume-up"></i></button>
      <button class="btn btn-sm btn-outline" onclick="K.adminExtras?.Debug?.toggle()" title="API Debug Log (\`)"><i class="fas fa-bug"></i></button>
      <button class="btn btn-sm btn-outline" onclick="document.body.classList.toggle('k-crt')" title="CRT Scanlines"><i class="fas fa-tv"></i></button>
      <button class="btn btn-sm btn-outline" onclick="K.adminNew.toggleBossKey()" title="Boss Key (Shift+B)"><i class="fas fa-file-excel"></i></button>
      <button class="btn btn-sm btn-outline" onclick="K.adminNew.showChangelog()" title="Changelog">v3.3</button>
      <button class="btn btn-sm btn-outline" onclick="K.adminExtras?.showShortcuts?.()" title="Keyboard Shortcuts (?)">?</button>
    `;
    userInfo.prepend(dock);
  }

  function watchDefcon() {
    const statsEl = document.getElementById('stats');
    if (!statsEl) return;

    const update = () => {
      const defconEl = document.getElementById('k-defcon');
      if (!defconEl) return;
      const pendingCard = [...statsEl.querySelectorAll('.stat')]
        .find(c => c.querySelector('.stat-label')?.textContent.includes('Pending Reports'));
      if (!pendingCard) return;

      const count = parseInt(pendingCard.querySelector('.stat-value')?.textContent || '0', 10) || 0;
      const [txt, cls] = count >= 10
        ? ['DEFCON 1', 'badge-pending']
        : count >= 3
          ? ['DEFCON 3', 'badge-expired']
          : ['DEFCON 5', 'badge-active'];
      defconEl.textContent = txt;
      defconEl.className = 'badge ' + cls;
    };

    new MutationObserver(update).observe(statsEl, { childList: true, subtree: true });
    update();
  }

  // ── 4. Extra Terminal Easter Eggs ────────────────────────────────
  function installExtraTerminalCommands() {
    const input = document.getElementById('terminal-input');
    const output = document.getElementById('terminal-output');
    if (!input || !output) return;

    const NEW_CMDS = ['neofetch', 'hack', 'party', 'nuke', 'eggs'];

    input.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      const cmd = input.value.trim().toLowerCase();
      if (!NEW_CMDS.includes(cmd)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      input.value = '';
      const append = (html) => {
        output.insertAdjacentHTML('beforeend', html);
        output.scrollTop = output.scrollHeight;
      };

      append(`<div><span class="t-prompt">$</span> ${esc(cmd)}</div>`);

      if (cmd === 'eggs') {
        append('<div class="t-info">Hidden commands: sudo, coffee, hire-me, matrix, neofetch, hack, party, nuke</div>');
      } else if (cmd === 'neofetch') {
        append(`<pre class="t-info" style="font-size:11px;line-height:1.25">
   ▄█   ▄█▄    <span class="t-prompt">admin@kiselgram-core</span>
   ███ ▄███▀   ----------------------
   ███▐██▀     <b>OS:</b> Kiselgram CyberOS v3.3
  ▄█████▀      <b>Kernel:</b> Flask / SQLAlchemy 2.1
 ▀▀█████▄      <b>Resolution:</b> ${window.innerWidth}x${window.innerHeight}
   ███▐██▄     <b>Theme:</b> Neon Cyberpunk
   ███ ▀███▄   <b>Root Status:</b> UNLIMITED POWER</pre>`);
      } else if (cmd === 'hack') {
        append('<div class="t-info">Bypassing ICE firewall...</div>');
        const steps = [
          '[██░░░░░░░░] 20% — Injecting payload...',
          '[█████░░░░░] 50% — Dumping hashes...',
          '[████████░░] 80% — Escalating privileges...',
          '[██████████] 100% — ACCESS GRANTED'
        ];
        for (const pct of steps) {
          await new Promise(r => setTimeout(r, 420));
          snd().tick();
          append(`<div class="t-muted">${pct}</div>`);
        }
        snd().ok();
        boom(45);
      } else if (cmd === 'party') {
        append('<div class="t-success">🎉 PARTY MODE ACTIVATED (5s)</div>');
        boom(90);
        const timer = setInterval(cycleAccent, 250);
        setTimeout(() => clearInterval(timer), 5000);
      } else if (cmd === 'nuke') {
        for (let i = 5; i >= 1; i--) {
          append(`<div class="t-error">⚠️ SELF-DESTRUCT IN ${i}...</div>`);
          snd().err();
          await new Promise(r => setTimeout(r, 650));
        }
        append('<div class="t-success">Just kidding. Instance database is safe.</div>');
        snd().ok();
      }
    }, true);
  }

  // ── 5. Global Hotkeys (Shift+B Boss Key) ─────────────────────────
  document.addEventListener('keydown', (e) => {
    const inInput = ['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable;
    if (e.shiftKey && e.key.toLowerCase() === 'b' && !inInput) {
      e.preventDefault();
      toggleBossKey();
    }
  });

  window.K = window.K || {};
    K.adminNew = { toggleBossKey, showChangelog };
    document.addEventListener('DOMContentLoaded', () => {
    installControlDock();
    watchDefcon();
    installExtraTerminalCommands();
    });
})();