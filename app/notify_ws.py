"""
Per-user notification WebSocket endpoint.
Maps user_id → set of connected SocketIO sid(s).
Expose `notify_users(user_id, data)` for the backend to push events.
"""
import json
import threading
from flask import request
from app.utils.helpers import get_current_user_id

# Global state
_user_connections = {}  # user_id → set of sids
_lock = threading.Lock()
_socketio = None


def init_notify_ws(app, socketio_instance):
    """Register SocketIO event handlers for /ws/user/<id> namespace."""
    global _socketio
    _socketio = socketio_instance

    @socketio_instance.on('identify', namespace='/notify')
    def on_identify(data):
        user_id = data.get('user_id') if isinstance(data, dict) else None
        if not user_id:
            return
        user_id = int(user_id)
        from flask_socketio import join_room
        join_room(f'user_{user_id}')
        with _lock:
            _user_connections.setdefault(user_id, set()).add(request.sid)
        print(f'[notify] user {user_id} identified, sid={request.sid}')

    @socketio_instance.on('disconnect', namespace='/notify')
    def on_disconnect():
        with _lock:
            for uid, sids in list(_user_connections.items()):
                if request.sid in sids:
                    sids.discard(request.sid)
                    if not sids:
                        _user_connections.pop(uid, None)
                    print(f'[notify] user {uid} disconnected, sid={request.sid}')
                    break


def notify_users(user_id, data):
    """Send a JSON message to all connected sockets of a user."""
    if _socketio is None:
        return
    from flask_socketio import emit
    emit('message', data, room=f'user_{user_id}', namespace='/notify')


def notify_message(message, chat_type, chat_id, user_ids):
    """Push a realtime 'new-message' event to every recipient's socket.

    Called by the V2 send endpoints after a successful commit. Never raises —
    notification failures must not fail message delivery.
    """
    try:
        if _socketio is None or not user_ids:
            return
        sender = getattr(message, 'sender', None)
        preview = str(message.content or (getattr(message, 'emoji', None) or ''))
        if not preview and getattr(message, 'file_name', None):
            preview = f'📎 {message.file_name}'
        is_location = bool(
            getattr(message, 'file_type', None) == 'geo'
            and getattr(message, 'lat', None) is not None
            and getattr(message, 'lon', None) is not None
        )
        if is_location:
            preview = '📍 Shared a location'
        payload = {
            'type': 'new-message',
            'from_id': message.sender_id,
            'from_username': sender.username if sender else None,
            'chat_type': chat_type,
            'chat_id': chat_id,
            'message_id': message.id,
            'content_preview': preview[:200],
            'is_location': is_location,
        }
        for uid in set(user_ids):
            if not uid or uid == message.sender_id:
                continue
            notify_users(uid, payload)
    except Exception as e:
        print(f'[notify] notify_message error: {e}')
