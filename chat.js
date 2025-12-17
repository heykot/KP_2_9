// chat.js

// створення кімнати
async function createRoom() {
  if (!this.accessToken || !this.newRoomName.trim()) return;
  try {
    const res = await fetch('https://matrix.org/_matrix/client/r0/createRoom', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.accessToken}`,
      },
      body: JSON.stringify({
        name: this.newRoomName.trim(),
        preset: 'private_chat'
      }),
    });

    const data = await res.json();

    if (res.ok) {
      this.newRoomId = data.room_id;
      this.newRoomName = '';
      await this.fetchRoomsWithNames();
      this.showNotification('Кімнату створено!', 'success');
    } else {
      this.showNotification('Помилка створення кімнати: ' + (data.error || 'невідома'), 'error');
    }
  } catch (e) {
    console.error('Create room error:', e);
    this.showNotification('Помилка: ' + e.message, 'error');
  }
}

// завантаження списку кімнат з назвами
async function fetchRoomsWithNames() {
  if (!this.accessToken) return;
  try {
    const res = await fetch('https://matrix.org/_matrix/client/r0/joined_rooms', {
      headers: { 'Authorization': `Bearer ${this.accessToken}` }
    });
    const data = await res.json();
    if (data.joined_rooms) {
      const roomPromises = data.joined_rooms.map(async (roomId) => {
        const nameRes = await fetch(
          `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(roomId)}/state/m.room.name`,
          { headers: { 'Authorization': `Bearer ${this.accessToken}` } }
        );
        const nameData = await nameRes.json();
        return {
          roomId,
          name: nameData?.name || roomId
        };
      });
      this.rooms = (await Promise.all(roomPromises))
        .sort((a, b) => a.roomId.localeCompare(b.roomId));

      // якщо кімнат немає активної — вибрати першу
      if (this.rooms.length > 0 && !this.roomId) {
        this.roomId = this.rooms[0].roomId;
        this.fetchMessages();
        this.fetchRoomMembers();
      }
    }
  } catch (e) {
    console.error('Fetch rooms error:', e);
  }
}

// переключення кімнати
function switchRoom(roomId) {
  if (roomId) this.roomId = roomId;
  this.messages = [];
  this.lastSyncToken = '';
  this.fetchMessages();
  this.fetchRoomMembers(); // ← важливо для right-panel
}

// інвайт користувача
async function inviteUserToRoom() {
  if (!this.inviteUser.trim() || !this.roomId) {
    console.warn('No inviteUser or roomId');
    return;
  }
  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${this.roomId}/invite`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify({ user_id: this.inviteUser.trim() })
      }
    );
    const data = await res.json();
    if (data.errcode) {
      console.error('Invite failed:', data);
      this.showNotification('Invite failed: ' + (data.error || 'Unknown error'), 'error');
    } else {
      this.showNotification('User invited', 'success');
      this.inviteUser = '';
      await this.fetchRoomMembers();
    }
  } catch (e) {
    console.error('Invite error:', e);
    this.showNotification('Invite error: ' + e.message, 'error');
  }
}

// приєднання до кімнати
async function joinRoom() {
  if (!this.joinRoomId.trim()) return;
  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/join/${encodeURIComponent(this.joinRoomId.trim())}`,
      {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${this.accessToken}` }
      }
    );
    const data = await res.json();
    if (data.room_id) {
      this.roomId = data.room_id;
      this.joinRoomId = '';
      this.messages = [];
      this.lastSyncToken = '';
      await this.fetchRoomsWithNames();
      this.fetchMessages();
      this.fetchRoomMembers();
    } else {
      this.showNotification('Join failed: ' + (data.error || 'Unknown error'), 'error');
    }
  } catch (e) {
    console.error('Join room error:', e);
    this.showNotification('Join room error: ' + e.message, 'error');
  }
}

// відправка повідомлення
async function sendMessage() {
  if (!this.accessToken || !this.roomId || !this.newMessage.trim()) return;

  const msg = this.newMessage.trim();
  this.newMessage = '';

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/send/m.room.message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify({
          msgtype: 'm.text',
          body: msg,
        }),
      }
    );

    const data = await res.json();

    if (res.ok && data.event_id) {
      this.messages.push({ id: data.event_id, body: msg, sender: this.userId });
    } else {
      this.showNotification('Не вдалося надіслати повідомлення', 'error');
    }
  } catch (e) {
    console.error('Send message error:', e);
  }
}

// --- РЕДАГУВАННЯ / ВИДАЛЕННЯ ПОВІДОМЛЕНЬ ---

function startEdit(messageId, currentBody) {
  this.editMode = messageId;
  this.editText = currentBody;
  // Використовуємо setTimeout для фокусу після оновлення DOM
  setTimeout(() => {
    const textarea = document.querySelector(`textarea[x-model="editText"]`);
    if (textarea) {
      textarea.focus();
      textarea.select();
    }
  }, 50);
}

function cancelEdit() {
  this.editMode = null;
  this.editText = '';
}

async function saveEdit(messageId) {
  if (!this.editText.trim()) return;

  try {
    // Формуємо payload відповідно до Matrix редакції (m.replace)
    const payload = {
      msgtype: 'm.text',
      body: this.editText.trim(),
      "m.new_content": {
        msgtype: 'm.text',
        body: this.editText.trim()
      },
      "m.relates_to": {
        rel_type: "m.replace",
        event_id: messageId
      }
    };

    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/send/m.room.message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify(payload)
      }
    );

    const data = await res.json();
    if (res.ok && data.event_id) {
      // Оновлюємо локально
      const msg = this.messages.find(m => m.id === messageId);
      if (msg) {
        msg.body = this.editText.trim();
        msg.edited = true;
      }
      this.cancelEdit();
    } else {
      this.showNotification('Помилка редагування: ' + (data.error || ''), 'error');
    }
  } catch (e) {
    console.error('Edit error:', e);
    this.showNotification('Помилка: ' + e.message, 'error');
  }
}

async function deleteMessage(messageId) {
  if (!confirm('Видалити повідомлення?')) return;

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/redact/${encodeURIComponent(messageId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify({ reason: 'deleted by user' })
      }
    );

    if (res.ok) {
      this.messages = this.messages.filter(m => m.id !== messageId);
      this.showNotification('Повідомлення видалено', 'success');
    } else {
      const data = await res.json();
      this.showNotification('Не вдалося видалити: ' + (data.error || ''), 'error');
    }
  } catch (e) {
    console.error('Delete error:', e);
    this.showNotification('Помилка: ' + e.message, 'error');
  }
}

// отримання повідомлень (як у методичці через /sync)
async function fetchMessages() {
  if (!this.accessToken || !this.roomId) return;
  try {
    const url = this.lastSyncToken
      ? `https://matrix.org/_matrix/client/r0/sync?since=${encodeURIComponent(this.lastSyncToken)}&timeout=30000`
      : `https://matrix.org/_matrix/client/r0/sync?timeout=30000`;

    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${this.accessToken}` }
    });
    const data = await res.json();
    if (data.next_batch) {
      this.lastSyncToken = data.next_batch;

      if (data.rooms?.join?.[this.roomId]) {
        const roomData = data.rooms.join[this.roomId];
        roomData.timeline?.events?.forEach(event => {
          if (event.type === 'm.room.message' && !this.messages.find(m => m.id === event.event_id)) {
            const newMsg = {
              id: event.event_id,
              body: event.content?.body || '',
              sender: event.sender,
              edited: false
            };
            this.messages.push(newMsg);

            // Сповіщення + звук, ТІЛЬКИ якщо:
            // 1. Повідомлення НЕ від мене
            // 2. Вкладка НЕ активна (document.hidden)
            if (event.sender !== this.userId && document.hidden) {
              // Показати desktop notification (якщо дозволено)
              this.showDesktopNotification(event.sender, event.content?.body || '');
              // Програти звук
              this.playNotificationSound();
            }
          }
        });
      }
    }
  } catch (e) {
    console.error('Fetch messages error:', e);
  } finally {
    // Запускаємо наступний sync відразу — щоб постійно слухати
    // (не викликаємо setTimeout тут, sync має timeout на серверній стороні)
    // Переконайся, що немає паралельних викликів у інших частинах коду
    setTimeout(() => {
      if (this.accessToken && this.roomId) {
        this.fetchMessages();
      }
    }, 1000); // невелика пауза, щоб уникнути спаму запитів
  }
}

// отримання учасників кімнати
async function fetchRoomMembers() {
  if (!this.accessToken || !this.roomId) return;
  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/joined_members`,
      {
        headers: { 'Authorization': `Bearer ${this.accessToken}` }
      }
    );
    const data = await res.json();

    // data.joined може бути об'єктом { userId: {display_name, avatar_url}, ... }
    const joined = data.joined || data;
    this.roomMembers = Object.entries(joined).map(([userId, info]) => ({
      userId,
      displayName: (info && info.display_name) ? info.display_name : userId.split(':')[0].substring(1),
      avatarUrl: info && info.avatar_url ? info.avatar_url : null
    }));
  } catch (e) {
    console.error('Error fetching room members:', e);
  }
}

// вийти/видалити кімнату (для себе)
async function leaveRoom(roomId) {
  if (!this.accessToken || !roomId) return;
  const confirmed = await this.askConfirmation('Ви впевнені, що хочете покинути (видалити) кімнату?');
  if (!confirmed) return;

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(roomId)}/leave`,
      {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${this.accessToken}` }
      }
    );
    const data = await res.json();
    if (res.ok) {
      this.rooms = this.rooms.filter(r => r.roomId !== roomId);
      if (this.roomId === roomId) {
        this.roomId = '';
        this.messages = [];
        this.roomMembers = [];
      }
      await this.fetchRoomsWithNames();
      this.showNotification('Кімнату покинуто.', 'success');
    } else {
      this.showNotification('Не вдалося покинути кімнату: ' + (data.error || 'Невідома помилка'), 'error');
    }
  } catch (e) {
    console.error('Leave room error:', e);
    this.showNotification('Помилка: ' + e.message, 'error');
  }
}

// викинути користувача
async function kickUser(userId) {
  if (!this.accessToken || !this.roomId || !userId) return;
  const confirmed = await this.askConfirmation(`Викинути користувача ${userId} з кімнати?`);
  if (!confirmed) return;

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/kick`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify({ user_id: userId })
      }
    );
    const data = await res.json();
    if (res.ok) {
      this.roomMembers = this.roomMembers.filter(m => m.userId !== userId);
      await this.fetchRoomMembers();
      this.showNotification(`Користувача ${userId} викинуто з кімнати.`, 'success');
    } else {
      this.showNotification('Не вдалося викинути користувача: ' + (data.error || 'Невідома помилка'), 'error');
    }
  } catch (e) {
    console.error('Kick error:', e);
    this.showNotification('Помилка: ' + e.message, 'error');
  }
}

// показ сповіщень
function showNotification(message, type = 'info', duration = 4000) {
  if (!message) return;
  if (this.notificationTimeout) {
    clearTimeout(this.notificationTimeout);
    this.notificationTimeout = null;
  }

  this.notification.message = message;
  this.notification.type = type;
  this.notification.visible = true;

  this.notificationTimeout = setTimeout(() => {
    this.notification.visible = false;
    this.notificationTimeout = null;
  }, duration);
}

// власне підтвердження дій
function askConfirmation(message) {
  return new Promise(resolve => {
    if (this.confirmDialog.resolve) {
      this.confirmDialog.resolve(false);
    }
    this.confirmDialog.message = message;
    this.confirmDialog.visible = true;
    this.confirmDialog.resolve = resolve;
  });
}

function confirmDialogYes() {
  if (typeof this.confirmDialog.resolve === 'function') {
    this.confirmDialog.resolve(true);
  }
  this.confirmDialog.visible = false;
  this.confirmDialog.message = '';
  this.confirmDialog.resolve = null;
}

function confirmDialogNo() {
  if (typeof this.confirmDialog.resolve === 'function') {
    this.confirmDialog.resolve(false);
  }
  this.confirmDialog.visible = false;
  this.confirmDialog.message = '';
  this.confirmDialog.resolve = null;
}

// --- ЗВУК ТА DESKTOP NOTIFICATIONS ---

function playNotificationSound() {
  try {
    if (!this._notificationAudio) {
      // Завантажуємо кастомний звуковий файл
      this._notificationAudio = new Audio('./assets/oringz-w427-371.mp3');
      this._notificationAudio.volume = 0.5; // 50% гучності
    }
    // Клонувати копію, щоб кілька звуків могли програватись одночасно
    const a = this._notificationAudio.cloneNode();
    a.volume = 0.5;
    a.play().catch(e => console.log('Sound blocked:', e));
  } catch (e) {
    console.log('playNotificationSound error:', e);
  }
}

function showDesktopNotification(sender, body) {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;

  const title = sender === this.userId ? 'Ти' : (sender.split(':')[0].substring(1) || sender);
  const options = {
    body: (body && body.length > 100) ? (body.substring(0, 97) + '...') : (body || ''),
    icon: './assets/icon.png',
    tag: 'matrix-chat',
    renotify: true
  };

  try {
    const notification = new Notification(title, options);
    setTimeout(() => notification.close(), 5000);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (e) {
    console.log('Notification error:', e);
  }
}

// ГОЛОВНИЙ стан Alpine
function chatApp() {
  return {
    username: '',
    password: '',
    accessToken: '',
    userId: '',
    roomId: '',
    joinRoomId: '',
    newRoomName: '',
    newRoomId: '',
    rooms: [],
    messages: [],
    newMessage: '',
    inviteUser: '',
    error: '',
    lastSyncToken: '',
    roomMembers: [],
    notification: {
      visible: false,
      message: '',
      type: 'info',
    },
    notificationTimeout: null,
    confirmDialog: {
      visible: false,
      message: '',
      resolve: null,
    },

    // для редагування
    editMode: null,
    editText: '',

    // внутрішній об'єкт аудіо (lazy)
    _notificationAudio: null,

    // init (викликається при старті Alpine)
    init() {
      // Запит дозволу на сповіщення при першому відкритті
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try {
          Notification.requestPermission().catch(() => {});
        } catch (e) { /* ignore */ }
      }
      // Необов'язкове попереднє завантаження звуку
      try {
        this._notificationAudio = new Audio('./assets/oringz-w427-371.mp3');
        this._notificationAudio.volume = 0.5;
      } catch (e) {
        console.log('Audio preload failed:', e);
      }

      // Якщо вже є токен і кімнати — стартуємо
      if (this.accessToken) {
        this.fetchRoomsWithNames();
      }
    },

    // методи
    login,
    createRoom,
    fetchRoomsWithNames,
    joinRoom,
    inviteUserToRoom,
    switchRoom,
    sendMessage,
    fetchMessages,
    fetchRoomMembers,
    leaveRoom,
    kickUser,
    showNotification,
    askConfirmation,
    confirmDialogYes,
    confirmDialogNo,

    // edit/delete + notif methods
    startEdit,
    cancelEdit,
    saveEdit,
    deleteMessage,
    playNotificationSound,
    showDesktopNotification,
  };
}
