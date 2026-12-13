from gevent import monkey
monkey.patch_all()  # Must be at the very top, before other imports

import os, uuid, time, logging, threading
from datetime import datetime, timezone
from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit, join_room, leave_room
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__, template_folder=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'templates'))
app.config.update(
    SECRET_KEY=os.environ.get('SECRET_KEY', os.urandom(24).hex()),
    HOST=os.environ.get('VIDEO_HOST') or os.environ.get('HOST', '0.0.0.0'),
    PORT=int(os.environ.get('VIDEO_PORT') or os.environ.get('PORT', '5001')),
    EXTERNAL_URL=os.environ.get('VIDEO_EXTERNAL_URL', ''),
    MAX_ROOM_AGE=7200, TRUSTED_PROXIES=int(os.environ.get('TRUSTED_PROXIES', '1')),
    PRODUCTION=os.environ.get('VIDEO_PRODUCTION', '').lower() in ('1', 'true', 'yes'),
)

# ---- CORS / Socket.IO origins ----
ALLOWED_ORIGINS = [
    'https://kiselgram.ru',
    'https://web.kiselgram.ru',
    'https://status.kiselgram.ru',
]

if not app.config['PRODUCTION']:
    ALLOWED_ORIGINS += [
        'http://localhost:5001',
        'http://127.0.0.1:5001',
        f"http://localhost:{app.config['PORT']}",
        f"http://127.0.0.1:{app.config['PORT']}",
        'http://localhost:5500',
        'http://127.0.0.1:5500',
    ]

CORS(app, origins=ALLOWED_ORIGINS)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=app.config['TRUSTED_PROXIES'], x_proto=1, x_host=1)

# Changed to gevent
socketio = SocketIO(
    app,
    cors_allowed_origins=ALLOWED_ORIGINS,
    async_mode='gevent',
    ping_timeout=60,
    ping_interval=25,
)

rooms, participants, calls, user_socks = {}, {}, {}, {}
MAX_ROOM_AGE_EMPTY = 300

# Screen annotations: room_id -> list of {sid, color, points}
annotations = {}

# Whiteboard state: room_id -> list of {sid, color, points}
whiteboards = {}  # room_id -> list

_main_app = None
def _ensure_db():
    global _main_app
    if not app.config['PRODUCTION'] or _main_app: return
    import sys
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if root not in sys.path: sys.path.insert(0, root)
    from app import create_app
    _main_app = create_app()
    logger.info("Production DB connected")

def _resolve_user(user_id):
    if not app.config['PRODUCTION']: return None
    _ensure_db()
    from app.models import User
    try:
        with _main_app.app_context():
            u = User.query.get(int(user_id))
            return (u.id, u.username) if u else None
    except: return None

def _cleanup():
    while True:
        time.sleep(300); now = time.time()
        for rid in list(rooms.keys()):
            age = now - rooms[rid].get('_ts', 0)
            max_age = MAX_ROOM_AGE_EMPTY if not participants.get(rid) else app.config['MAX_ROOM_AGE']
            if age > max_age:
                rooms.pop(rid, None); participants.pop(rid, None)
        for cid in list(calls.keys()):
            if now - calls[cid].get('_ts', 0) > 300: calls.pop(cid, None)
threading.Thread(target=_cleanup, daemon=True).start()

def _url():
    return app.config['EXTERNAL_URL'] or f"http://localhost:{app.config['PORT']}"

# ---- Health/Index ----
@app.route('/')
def index():
    return jsonify({'status':'ok','rooms':len(rooms),'calls':len(calls),
                    'participants':sum(len(p)for p in participants.values())})

@app.route('/health')
def health():
    return jsonify({'status':'ok','rooms':len(rooms),'calls':len(calls)})

# ---- Room API ----
@app.route('/api/rooms')
def list_rooms():
    return jsonify({'success':True,'rooms':[
        {'id':rid,'name':r.get('name'),'created_by':r.get('created_by'),
         'created_at':r.get('created_at'),
         'participants':len(participants.get(rid,{})),'max_participants':r.get('max_participants',10)}
        for rid,r in rooms.items() if r.get('active')]})

@app.route('/api/rooms',methods=['POST'])
def create_room():
    b = request.get_json(silent=True) or {}
    rid = uuid.uuid4().hex[:8]
    try:
        max_ppl = int(b.get('max_participants', 10))
    except (ValueError, TypeError):
        max_ppl = 10
    rooms[rid] = {'name':b.get('name',f"{b.get('username','A')}'s Room"),
                  'created_by':b.get('username','A'),'created_by_id':b.get('user_id',''),
                  'created_at':datetime.now(timezone.utc).isoformat(),
                  'max_participants':min(max_ppl, 50),
                  'active':True,'_ts':time.time()}
    logger.info(f"Room {rid} by {b.get('username')}")
    return jsonify({'success':True,'room_id':rid,'join_url':f"{_url()}/room/{rid}"})

@app.route('/api/rooms/<rid>')
def get_room(rid):
    r = rooms.get(rid)
    if not r: return jsonify({'error':'Not found'}),404
    pl = [{'username':u.get('username'),'user_id':u.get('user_id'),
           'audio':u.get('audio',True),'video':u.get('video',True)}
          for u in participants.get(rid,{}).values()]
    return jsonify({'success':True,'room':{**r,'participants':pl,'participant_count':len(pl)}})

@app.route('/api/rooms/<rid>',methods=['DELETE'])
def delete_room(rid):
    r = rooms.get(rid)
    if not r: return jsonify({'error':'Not found'}),404
    b = request.get_json(silent=True) or {}
    if b.get('user_id') != r.get('created_by_id'): return jsonify({'error':'Forbidden'}),403
    socketio.emit('room-closed',{'room_id':rid},room=f'room-{rid}')
    rooms.pop(rid,None); participants.pop(rid,None)
    return jsonify({'success':True})

# ---- Call API ----
@app.route('/api/calls',methods=['POST'])
def create_call():
    """Initiate a call. Creates room + call in 'ringing' state.
    Body: {caller_id, caller_username, callee_id, callee_username}"""
    b = request.get_json(silent=True) or {}
    cid, caller_id, callee_id = uuid.uuid4().hex[:8], str(b.get('caller_id','')), str(b.get('callee_id',''))
    caller_un, callee_un = b.get('caller_username',''), b.get('callee_username','')
    if not caller_id or not callee_id: return jsonify({'error':'caller_id and callee_id required'}),400

    rid = uuid.uuid4().hex[:8]
    rooms[rid] = {'name':f"{caller_un} & {callee_un}",'created_by':caller_un,'created_by_id':caller_id,
                  'created_at':datetime.now(timezone.utc).isoformat(),'max_participants':2,
                  'active':True,'_ts':time.time(),'call_id':cid}
    calls[cid] = {'caller_id':caller_id,'caller_username':caller_un,'callee_id':callee_id,
                  'callee_username':callee_un,'room_id':rid,'state':'ringing',
                  'created_at':datetime.now(timezone.utc).isoformat(),'_ts':time.time()}
    logger.info(f"Call {cid} {caller_un}->{callee_un} room={rid}")

    # Notify callee via SocketIO if connected
    for sid in user_socks.get(callee_id, set()):
        socketio.emit('incoming-call',{'call_id':cid,'from':caller_un,'from_id':caller_id,
                     'room_id':rid,'join_url':f"{_url()}/room/{rid}"},room=sid)

    return jsonify({'success':True,'call_id':cid,'room_id':rid,
                    'join_url':f"{_url()}/room/{rid}"})

@app.route('/api/calls')
def list_calls():
    """Query: ?user_id=X&state=ringing"""
    uid = request.args.get('user_id')
    state = request.args.get('state','')
    result = []
    for c in calls.values():
        if uid and uid not in (c['caller_id'],c['callee_id']): continue
        if state and c.get('state') != state: continue
        result.append(c)
    return jsonify({'success':True,'calls':result})

@app.route('/api/calls/incoming')
def incoming_calls():
    """Query: ?user_id=X — returns ringing calls for user X"""
    uid = request.args.get('user_id')
    if not uid: return jsonify({'success':True,'calls':[]})
    result = [c for c in calls.values() if c['callee_id'] == uid and c['state'] == 'ringing']
    return jsonify({'success':True,'calls':result})

@app.route('/api/calls/<cid>/accept',methods=['POST'])
def accept_call(cid):
    c = calls.get(cid)
    if not c: return jsonify({'error':'Call not found'}),404
    c['state']='connected'
    if c['room_id'] in rooms: rooms[c['room_id']]['_ts']=time.time()
    # Notify caller
    for sid in user_socks.get(c['caller_id'],set()):
        socketio.emit('call-accepted',{'call_id':cid,'room_id':c['room_id'],
                     'join_url':f"{_url()}/room/{c['room_id']}"},room=sid)
    logger.info(f"Call {cid} accepted")
    return jsonify({'success':True,'room_id':c['room_id'],
                    'join_url':f"{_url()}/room/{c['room_id']}"})

@app.route('/api/calls/<cid>/decline',methods=['POST'])
def decline_call(cid):
    c = calls.get(cid)
    if not c: return jsonify({'error':'Call not found'}),404
    c['state']='declined'
    for sid in user_socks.get(c['caller_id'],set()):
        socketio.emit('call-declined',{'call_id':cid, 'reason':'declined'},room=sid)
    for sid in user_socks.get(c['callee_id'],set()):
        socketio.emit('call-ended',{'call_id':cid,'reason':'declined'},room=sid)
    # Cleanup room
    if c['room_id'] in rooms: rooms.pop(c['room_id'],None)
    logger.info(f"Call {cid} declined")
    return jsonify({'success':True})

@app.route('/api/calls/<cid>/end',methods=['POST'])
def end_call(cid):
    c = calls.get(cid)
    if not c: return jsonify({'error':'Call not found'}),404
    c['state']='ended'
    for uid in (c['caller_id'],c['callee_id']):
        for sid in user_socks.get(uid,set()):
            socketio.emit('call-ended',{'call_id':cid,'room_id':c['room_id']},room=sid)
    if c['room_id'] in rooms:
        socketio.emit('room-closed',{'room_id':c['room_id']},room=f'room-{c["room_id"]}')
        rooms.pop(c['room_id'],None); participants.pop(c['room_id'],None)
    logger.info(f"Call {cid} ended")
    return jsonify({'success':True})

# ---- Pages ----
@app.route('/favicon.ico')
def favicon(): return '', 204

@app.route('/join')
def join_page():
    return render_template('join.html')

@app.route('/room/<rid>')
def room_page(rid):
    r = rooms.get(rid)
    if not r: return render_template('room.html',error='not_found',room_id=rid,room_name='',username='')
    if len(participants.get(rid,{})) >= r.get('max_participants',10):
        return render_template('room.html',error='room_full',room_id=rid,room_name=r['name'],username='')
    username = request.args.get('username','Anonymous')
    is_callee = False
    if app.config['PRODUCTION']:
        resolved = _resolve_user(request.args.get('user_id','0'))
        if not resolved: return render_template('room.html',error='unauthorised',username=''),403
        _, username = resolved
    # Check if this user is the callee in a ringing call
    uid = request.args.get('user_id','')
    for c in calls.values():
        if c['room_id']==rid and c['state']=='ringing' and str(c['callee_id'])==str(uid):
            is_callee = True; break
    return render_template('room.html',error='',room_id=rid,room_name=r.get('name','Room'),
                          username=username,is_callee=is_callee)

# ---- SocketIO ----
@socketio.on('identify')
def h_identify(data):
    """Call this right after connect so the server knows which user this socket belongs to."""
    uid = str(data.get('user_id',''))
    if uid:
        user_socks.setdefault(uid, set()).clear()
        user_socks[uid].add(request.sid)

@socketio.on('join-room')
def handle_join(data):
    rid = data.get('room') or ''
    if not rid:
        emit('error', {'message': 'Room ID required'})
        return
    username = data.get('username', 'Anonymous')
    uid = data.get('user_id', '0')
    if app.config['PRODUCTION']:
        resolved = _resolve_user(uid)
        if not resolved: emit('error',{'message':'Auth failed'}); return
        uid, username = resolved
    if rid not in rooms: emit('error',{'message':'Room not found'}); return
    # If call exists for this room, mark connected
    for c in calls.values():
        if c['room_id']==rid and c['state']=='ringing': c['state']='connected'
    participants.setdefault(rid,{})
    sid = request.sid
    participants[rid][sid] = {'username':username,'user_id':str(uid),'audio':True,'video':True,
                              'screen':False,'joined_at':datetime.now(timezone.utc).isoformat()}
    join_room(f'room-{rid}')
    emit('user-joined',{'sid':sid,'username':username,'user_id':str(uid),'count':len(participants[rid])},
         room=f'room-{rid}',include_self=False)
    # Send annotation history to the new user
    ab = annotations.get(rid, [])
    emit('annotation-history',{'points': [p['points'] for p in ab], 'color': [p['color'] for p in ab]},
         room=sid)
    emit('room-info',{'room_id':rid,'room_name':rooms[rid].get('name'),'participants':[
        {'sid':s,'username':u['username'],'user_id':u['user_id'],
         'audio':u.get('audio',True),'video':u.get('video',True),'screen':u.get('screen',False)}
        for s,u in participants[rid].items() if s != sid]},room=sid)

@socketio.on('offer')
def h_offer(d): emit('offer',{'offer':d.get('offer'),'from':request.sid},room=d.get('to'))
@socketio.on('answer')
def h_answer(d): emit('answer',{'answer':d.get('answer'),'from':request.sid},room=d.get('to'))
@socketio.on('ice-candidate')
def h_ice(d): emit('ice-candidate',{'candidate':d.get('candidate'),'from':request.sid},room=d.get('to'))

@socketio.on('toggle-audio')
def h_audio(d):
    if d.get('room') in participants and request.sid in participants[d['room']]:
        participants[d['room']][request.sid]['audio'] = not d.get('muted',False)
        emit('user-audio-changed',{'sid':request.sid,'muted':d.get('muted',False)},
             room=f'room-{d["room"]}',include_self=False)

@socketio.on('toggle-video')
def h_video(d):
    if d.get('room') in participants and request.sid in participants[d['room']]:
        participants[d['room']][request.sid]['video'] = d.get('enabled',True)
        emit('user-video-changed',{'sid':request.sid,'enabled':d.get('enabled',True)},
             room=f'room-{d["room"]}',include_self=False)

@socketio.on('toggle-screen')
def h_screen(d):
    if d.get('room') in participants and request.sid in participants[d['room']]:
        participants[d['room']][request.sid]['screen'] = d.get('enabled',True)
        emit('user-screen-changed',{'sid':request.sid,'enabled':d.get('enabled',True)},
             room=f'room-{d["room"]}',include_self=False)

# Screen annotations
@socketio.on('annotation-draw')
def h_annotation_draw(d):
    rid = d.get('room')
    if rid not in participants or request.sid not in participants[rid]: return
    # Store the annotation for broadcast
    points = d.get('points', [])
    color = d.get('color', '#ff0000')
    if rid not in annotations:
        annotations[rid] = []
    annotations[rid].append({'sid': request.sid, 'color': color, 'points': points})
    # Broadcast to all other participants in the room
    emit('annotation-draw',{'points': points, 'color': color, 'from': request.sid},
         room=f'room-{rid}', include_self=False)

@socketio.on('annotation-clear')
def h_annotation_clear(d):
    rid = d.get('room')
    if rid not in participants or request.sid not in participants[rid]: return
    if rid in annotations:
        annotations[rid] = []
    emit('annotation-clear', room=f'room-{rid}')

# Whiteboard drawing
@socketio.on('whiteboard-draw')
def h_whiteboard_draw(d):
    rid = d.get('room')
    if rid not in participants or request.sid not in participants[rid]: return
    # Store the draw event for broadcast
    points = d.get('points', [])
    color = d.get('color', '#ff0000')
    if rid not in whiteboards:
        whiteboards[rid] = []
    whiteboards[rid].append({'sid': request.sid, 'color': color, 'points': points})
    # Broadcast to all other participants in the room
    emit('whiteboard-draw',{'points': points, 'color': color, 'from': request.sid},
         room=f'room-{rid}', include_self=False)

@socketio.on('whiteboard-clear')
def h_whiteboard_clear(d):
    rid = d.get('room')
    if rid not in participants or request.sid not in participants[rid]: return
    if rid in whiteboards:
        whiteboards[rid] = []
    emit('whiteboard-clear', room=f'room-{rid}')

@socketio.on('chat-message')
def h_chat(d):
    if d.get('room') in rooms:
        emit('chat-message',{'username':d.get('username','A'),'message':d.get('message'),'from':request.sid},
             room=f'room-{d["room"]}',include_self=False)

@socketio.on('leave-room')
def h_leave(d): _remove_user(d.get('room'))

@socketio.on('disconnect')
def h_disconnect():
    # Remove from user_socks
    for uid, sids in list(user_socks.items()):
        sids.discard(request.sid)
    for rid in list(participants):
        if request.sid in participants.get(rid,{}): _remove_user(rid); break

def _remove_user(rid):
    if rid not in participants or request.sid not in participants[rid]: return
    user = participants[rid].pop(request.sid)
    leave_room(f'room-{rid}')
    emit('user-left',{'sid':request.sid,'username':user.get('username')},room=f'room-{rid}')
    if not participants[rid]:
        for c in list(calls.values()):
            if c['room_id'] == rid:
                c['state'] = 'ended'
                break
        logger.info(f"Room {rid} empty")

@app.errorhandler(404)
def nf(e): return jsonify({'error':'Not found'}),404

def run():
    print(f"Video server on {app.config['HOST']}:{app.config['PORT']}")
    socketio.run(app, host=app.config['HOST'], port=app.config['PORT'], debug=False, allow_unsafe_werkzeug=False)

if __name__ == '__main__':
    run()