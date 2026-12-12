const SECOND_MS = 1000;

K.calls = {
  _timer: null, _started: null,
  _activeCallId: null,   // the call_id we're in or ringing
  _activeRoomId: null,
  _pendingCall: null,     // incoming call data awaiting accept/reject
  _notifyWs: null,        // notification WebSocket
  _ringingTimeout: null,  // auto-cancel outgoing after 60s
  _localStream: null,     // local media stream
  _isScreenSharing: false, // whether screen is being shared
  _whiteboardColor: '#ff0000',

  // ── Notification WebSocket (SPA → server, per-user via SocketIO) ──
  connectNotify() {
    const u = K.state.user;
    if (!u) return;
    const token = u.token || u.session_token;
    if (!token) return;

    try {
      const socket = io('/notify', { transports: ['websocket', 'polling'] });
      socket.on('connect', () => {
        console.log('[notify] connected');
        socket.emit('identify', { user_id: u.user_id || u.userId });
      });
      socket.on('disconnect', () => {
        console.log('[notify] disconnected');
      });
      socket.on('message', (d) => {
        // 'new-message' and other notification types are handled by K.notify
        if (K.notify && K.notify.handleNotify && K.notify.handleNotify(d)) return;
        K.calls._handleNotify(d);
      });
      this._notifyWs = socket;
    } catch (e) {
      console.warn('[notify] connect failed:', e);
    }
  },

  _handleNotify(d) {
    const t = d.type;
    if (t === 'call-invite') {
      // Someone is calling us — show incoming call overlay
      K.calls._pendingCall = d;
      K.calls._showIncoming(d);
    } else if (t === 'call-accepted') {
      // Callee accepted — redirect to room
      clearTimeout(K.calls._ringingTimeout);
      K.calls._ringingTimeout = null;
      const roomUrl = '/api/video/room/' + d.room_id;
      K.calls.start(roomUrl, d.call_id);
    } else if (t === 'call-rejected') {
      // Callee rejected — hide outgoing overlay
      clearTimeout(K.calls._ringingTimeout);
      K.calls._ringingTimeout = null;
      K.calls._hideOutgoing();
      K.ui.toast('Call declined', 'error');
    }
  },

  // ── Incoming call overlay ──
  _showIncoming(d) {
    const overlay = $('incomingCallOverlay');
    const nameEl = $('incomingCallerName');
    const typeEl = $('incomingCallType');
    if (nameEl) nameEl.textContent = d.caller_name || 'Incoming call';
    if (typeEl) typeEl.textContent = (d.call_type || 'audio') + ' call';
    if (overlay) overlay.style.display = 'flex';

    // Play ringtone (if supported)
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 440;
      gain.gain.value = 0.3;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      this._ringtone = { osc, ctx };
      setTimeout(() => { try { osc.stop(); ctx.close(); } catch {} }, 30000);
    } catch {}

    // Auto-dismiss after 30 seconds
    this._incomingTimeout = setTimeout(() => K.calls.reject(), 30000);
  },

  async accept() {
    const d = this._pendingCall;
    if (!d) return;
    clearTimeout(this._incomingTimeout);
    const overlay = $('incomingCallOverlay');
    if (overlay) overlay.style.display = 'none';
    try { this._ringtone?.osc?.stop(); this._ringtone?.ctx?.close(); } catch {}
    this._pendingCall = null;

    try {
      const resp = await K.api.post(V2 + '/calls/' + d.call_id + '/accept');
      if (resp.success && resp.data?.room_id) {
        const roomUrl = '/api/video/room/' + resp.data.room_id;
        K.calls.start(roomUrl, d.call_id);
      } else {
        K.ui.toast('Failed to accept call', 'error');
      }
    } catch (e) {
      K.ui.toast('Failed to accept call', 'error');
    }
  },

  async reject() {
    const d = this._pendingCall;
    clearTimeout(this._incomingTimeout);
    const overlay = $('incomingCallOverlay');
    if (overlay) overlay.style.display = 'none';
    try { this._ringtone?.osc?.stop(); this._ringtone?.ctx?.close(); } catch {}
    if (!d) return;
    this._pendingCall = null;

    try {
      await K.api.post(V2 + '/calls/' + d.call_id + '/reject');
    } catch (e) {}
  },

  // ── Outgoing call overlay ──
  _showOutgoing(peerName, callType) {
    const overlay = $('outgoingCallOverlay');
    const nameEl = $('outgoingCallerName');
    const typeEl = $('outgoingCallType');
    if (nameEl) nameEl.textContent = 'Calling ' + (peerName || '') + '...';
    if (typeEl) typeEl.textContent = (callType || 'audio') + ' call';
    if (overlay) overlay.style.display = 'flex';

    // Auto-cancel after 60 seconds
    this._ringingTimeout = setTimeout(() => K.calls.cancel(), 60000);
  },

  _hideOutgoing() {
    const overlay = $('outgoingCallOverlay');
    if (overlay) overlay.style.display = 'none';
  },

  async cancel() {
    clearTimeout(this._ringingTimeout);
    this._ringingTimeout = null;
    this._hideOutgoing();
    if (this._activeCallId) {
      try { await K.api.post(V2 + '/calls/' + this._activeCallId + '/end'); } catch {}
      this._activeCallId = null;
    }
  },

  // ── Screen sharing ──────────────────────────────────────────────
  async startScreenShare() {
    if (this._isScreenSharing) return;
    try {
      // Stop existing screen track if any
      if (this._localStream) {
        this._localStream.getTracks().forEach(t => t.stop());
      }
      // Get screen stream - prefer window screen capture
      this._localStream = await navigator.mediaDevices.getUserMedia({
        video: { cursor: 'always', displayMediaStream: null },
        audio: false
      });
      this._isScreenSharing = true;
      K.ui.toast('Screen sharing started', 'success');
    } catch (e) {
      console.error('Screen share failed:', e);
      K.ui.toast('Screen sharing failed: ' + (e.name || e.message), 'error');
      this._isScreenSharing = false;
    }
  },

  stopScreenShare() {
    if (!this._localStream) return;
    this._localStream.getTracks().forEach(t => t.stop());
    this._localStream = null;
    this._isScreenSharing = false;
    K.ui.toast('Screen sharing stopped', 'success');
  },

  // ── Whiteboard ──────────────────────────────────────────────────
  async toggleWhiteboard() {
    const wb = $('wb');
    if (!wb) return;
    if (wb.style.display === 'none' || wb.style.display === '') {
      wb.style.display = 'block';
      K.ui.toast('Whiteboard opened', 'success');
      // Initialize canvas drawing locally
      let drawing = false;
      let lastX = 0, lastY = 0;
      const wc = $('wc');
      if (wc) {
        wc.width = wb.clientWidth;
        wc.height = wb.clientHeight;
        wc.style.cursor = 'crosshair';
        wc.addEventListener('mousedown', (e) => {
          drawing = true;
          lastX = e.offsetX;
          lastY = e.offsetY;
        });
        wc.addEventListener('mousemove', (e) => {
          if (!drawing) return;
          const ctx = wc.getContext('2d');
          ctx.strokeStyle = '#ff0000';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
          ctx.lineTo(e.offsetX, e.offsetY);
          ctx.stroke();
          lastX = e.offsetX;
          lastY = e.offsetY;
          // Send to other participants
          io2.emit('whiteboard-draw', {
            room: K.calls._activeRoomId,
            points: [{from: {x: lastX, y: lastY}, to: {x: e.offsetX, y: e.offsetY}}],
            color: '#ff0000'
          });
        });
        wc.addEventListener('mouseup', () => {
          drawing = false;
        });
        wc.addEventListener('mouseleave', () => {
          drawing = false;
        });
      }
    } else {
      wb.style.display = 'none';
      K.ui.toast('Whiteboard closed', 'success');
    }
  },

  // ── Toggle audio/video/screen ───────────────────────────────────
  async toggleAudio() {
    if (!this._localStream) return;
    this._localStream.getAudioTracks().forEach(t => t.enabled = !t.enabled);
    const btn = $('mb');
    if (btn) {
      btn.classList.toggle('off', !this._localStream.getAudioTracks()[0].enabled);
      btn.querySelector('i').className = this._localStream.getAudioTracks()[0].enabled
        ? 'fas fa-microphone' : 'fas fa-microphone-slash';
      btn.querySelector('span').textContent = this._localStream.getAudioTracks()[0].enabled ? 'Mute' : 'Unmute';
    }
    io2.emit('toggle-audio', {room: K.calls._activeRoomId, muted: !this._localStream.getAudioTracks()[0].enabled});
  },

  async toggleVideo() {
    if (!this._localStream) return;
    this._localStream.getVideoTracks().forEach(t => t.enabled = !t.enabled);
    const btn = $('cb');
    if (btn) {
      btn.classList.toggle('off', !this._localStream.getVideoTracks()[0].enabled);
      btn.querySelector('i').className = this._localStream.getVideoTracks()[0].enabled
        ? 'fas fa-video' : 'fas fa-video-slash';
      btn.querySelector('span').textContent = this._localStream.getVideoTracks()[0].enabled ? 'Camera' : 'Camera Off';
    }
    io2.emit('toggle-video', {room: K.calls._activeRoomId, enabled: this._localStream.getVideoTracks()[0].enabled});
  },

  async toggleScreen() {
    await K.calls.startScreenShare();
    if (K.calls._localStream) {
      // Replace video track with screen share track
      const screenTrack = K.calls._localStream.getVideoTracks()[0];
      // Update the video element source
      const videoEl = $('sv');
      if (videoEl) videoEl.srcObject = K.calls._localStream;
    }
    io2.emit('toggle-screen', {room: K.calls._activeRoomId, enabled: K.calls._isScreenSharing});
  },

  // ── Handle whiteboard events from server ──────────────────────────
  _wbHistory: [],
  _wbIndex: 0,

  handleWhiteboardHistory(pointsList) {
    // Replay drawing history on canvas
    const wb = $('wb');
    const wc = $('wc');
    if (!wb || !wc) return;
    const ctx = wc.getContext('2d');
    ctx.clearRect(0, 0, wc.width, wc.height);
    K.calls._wbHistory = pointsList || [];
    K.calls._wbIndex = 0;
    this._drawNextWhiteboard();
  },

  _drawNextWhiteboard() {
    if (K.calls._wbIndex >= K.calls._wbHistory.length) return;
    const step = K.calls._wbHistory[K.calls._wbIndex];
    if (step && step.from && step.to) {
      const ctx = $('wc').getContext('2d');
      ctx.strokeStyle = step.color || '#ff0000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(step.from.x, step.from.y);
      ctx.lineTo(step.to.x, step.to.y);
      ctx.stroke();
    }
    K.calls._wbIndex++;
    setTimeout(() => K.calls._drawNextWhiteboard(), 50);
  },

  // ── Handle whiteboard draw from other participants ────────────────
  _wbDrawing: false,
  _wbLastPoint: {x: 0, y: 0},

  handleWhiteboardDraw(from, to, color) {
    const wc = $('wc');
    if (!wc) return;
    const ctx = wc.getContext('2d');
    ctx.strokeStyle = color || this._whiteboardColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  },

  // ── Handle whiteboard events from server ────────────────────────
  io2.on('whiteboard-history', d => {
    K.calls.handleWhiteboardHistory(d.points || []);
  });

  io2.on('whiteboard-draw', d => {
    const {from, to, color} = d;
    if (from && to) {
      K.calls.handleWhiteboardDraw(from, to, color);
    }
  });

  // ── Start / join a video room (iframe mode) ──
  start(url, callId) {
    this._hideOutgoing();
    const overlay = $('videoOverlay');
    const frame = $('videoFrame');
    if (overlay) overlay.style.display = 'flex';
    if (frame) {
      frame.innerHTML = `<iframe src="${esc(url)}" allow="camera;microphone;display-capture" style="width:100%;height:100%;border:none"></iframe>`;
    }
    const vcp = $('videoCallPeer'); if (vcp) vcp.textContent = 'In call';
    this._started = Date.now();
    this._updateTimer();
    this._timer = setInterval(this._updateTimer, SECOND_MS);
  },
