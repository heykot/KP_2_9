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
      alert('Кімнату створено!');
    } else {
      alert('Помилка створення кімнати: ' + (data.error || 'невідома'));
    }
  } catch (e) {
    console.error('Create room error:', e);
    alert('Помилка: ' + e.message);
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
      alert('Invite failed: ' + (data.error || 'Unknown error'));
    } else {
      alert('User invited');
      this.inviteUser = '';
      await this.fetchRoomMembers();
    }
  } catch (e) {
    console.error('Invite error:', e);
    alert('Invite error: ' + e.message);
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
      alert('Join failed: ' + (data.error || 'Unknown error'));
    }
  } catch (e) {
    console.error('Join room error:', e);
    alert('Join room error: ' + e.message);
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
      alert('Не вдалося надіслати повідомлення');
    }
  } catch (e) {
    console.error('Send message error:', e);
  }
}

// отримання повідомлень (як у методичці через /sync)
async function fetchMessages() {
  if (!this.accessToken || !this.roomId) return;
  try {
    const url = this.lastSyncToken
      ? `https://matrix.org/_matrix/client/r0/sync?since=${this.lastSyncToken}&timeout=30000`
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
            this.messages.push({
              id: event.event_id,
              body: event.content.body,
              sender: event.sender
            });
          }
        });
      }
    }
  } catch (e) {
    console.error('Fetch messages error:', e);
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

    this.roomMembers = Object.entries(data.joined || {}).map(([userId, info]) => ({
      userId,
      displayName: info.display_name || userId.split(':')[0].substring(1),
      avatarUrl: info.avatar_url
    }));
  } catch (e) {
    console.error('Error fetching room members:', e);
  }
}

// вийти/видалити кімнату (для себе)
async function leaveRoom(roomId) {
  if (!this.accessToken || !roomId) return;
  if (!confirm('Ви впевнені, що хочете покинути (видалити) кімнату?')) return;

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
      alert('Кімнату покинуто.');
    } else {
      alert('Не вдалося покинути кімнату: ' + (data.error || 'Невідома помилка'));
    }
  } catch (e) {
    console.error('Leave room error:', e);
    alert('Помилка: ' + e.message);
  }
}

// викинути користувача
async function kickUser(userId) {
  if (!this.accessToken || !this.roomId || !userId) return;
  if (!confirm(`Викинути користувача ${userId} з кімнати?`)) return;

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
      alert(`Користувач ${userId} викинутий з кімнати.`);
    } else {
      alert('Не вдалося викинути користувача: ' + (data.error || 'Невідома помилка'));
    }
  } catch (e) {
    console.error('Kick error:', e);
    alert('Помилка: ' + e.message);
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
  };
}
