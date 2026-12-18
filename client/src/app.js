const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  accent: '#8b5cf6',
  activeServer: 'lightchat',
  activeChannel: 'general',
  voiceChannel: null,
  muted: false,
  deafened: false,
  streaming: false,
  streamSource: null,
  streamTab: 'screens',
  emojiOpen: false
};

const servers = [
  {
    id: 'lightchat', name: 'LightChat', tag: 'LC', color: '#8b5cf6',
    channels: [
      { id: 'general', type: 'text', name: 'general', topic: 'Il punto di partenza della community', unread: 0, messages: [
        { author: 'Mira', init: 'M', color: '#f59e0b', time: '10:42', text: 'Benvenuto su LightChat Nova. Nuovo layout, nuova energia ✨', reactions: ['👋 4', '✨ 2'] },
        { author: 'Leo', init: 'L', color: '#22d3ee', time: '10:44', text: 'Il pannello a destra mostra chi è online e chi è in vocale. Finalmente si capisce qualcosa.', reactions: ['💯 3'] },
        { author: 'Colom', init: 'C', color: '#8b5cf6', time: '10:46', text: 'Ho aggiunto anche la creazione server e le pagine separate per ogni canale.', own: true, reactions: ['🚀 2'] }
      ]},
      { id: 'off-topic', type: 'text', name: 'off-topic', topic: 'Caos controllato e conversazioni random', unread: 12, messages: [
        { author: 'Nina', init: 'N', color: '#fb7185', time: '09:18', text: 'Domanda seria: pizza con l’ananas oppure denuncia?', reactions: ['🍍 1', '🚨 7'] },
        { author: 'Leo', init: 'L', color: '#22d3ee', time: '09:20', text: 'Ho appena visto un setup con tre monitor e una sola tazza. Coraggio.', reactions: ['☕ 5'] },
        { author: 'Mira', init: 'M', color: '#f59e0b', time: '09:24', text: 'Off-topic è ufficialmente il canale con la densità di caos più alta del server.', reactions: ['😂 4'] }
      ]},
      { id: 'design', type: 'text', name: 'design', topic: 'UI, dettagli e ossessione per i pixel', unread: 3, messages: [
        { author: 'Sofia', init: 'S', color: '#5eead4', time: '11:02', text: 'Il nuovo design non copia Discord: pannelli flottanti, timeline dei messaggi e accento personalizzabile.', reactions: ['🎨 6'] },
        { author: 'Colom', init: 'C', color: '#8b5cf6', time: '11:06', text: 'Il colore si cambia dalle impostazioni in alto a destra. Prova il mint.', own: true, reactions: ['✅ 2'] }
      ]},
      { id: 'lounge', type: 'voice', name: 'Lounge', topic: 'Chiacchiere senza impegno', participants: [
        { name: 'Mira', init: 'M', color: '#f59e0b', speaking: true },
        { name: 'Leo', init: 'L', color: '#22d3ee', speaking: false }
      ]},
      { id: 'gaming', type: 'voice', name: 'Gaming', topic: 'Coop, rank e bestemmie moderate', participants: [] }
    ]
  },
  {
    id: 'studio', name: 'Studio', tag: 'ST', color: '#22d3ee',
    channels: [
      { id: 'brief', type: 'text', name: 'brief', topic: 'Obiettivi, idee e decisioni', unread: 0, messages: [
        { author: 'Sofia', init: 'S', color: '#5eead4', time: '08:30', text: 'Oggi chiudiamo il flusso di creazione server e la pagina streaming.', reactions: ['📌 2'] },
        { author: 'Colom', init: 'C', color: '#8b5cf6', time: '08:34', text: 'Sto lavorando alle sorgenti: schermi, finestre e schede separate.', own: true }
      ]},
      { id: 'feedback', type: 'text', name: 'feedback', topic: 'Note sul prodotto', unread: 4, messages: [
        { author: 'Nina', init: 'N', color: '#fb7185', time: '12:01', text: 'La lista dei partecipanti in vocale è chiara. Mi piace che si veda subito chi parla.', reactions: ['👏 3'] }
      ]},
      { id: 'meeting', type: 'voice', name: 'Meeting', topic: 'Call di prodotto', participants: [{ name: 'Sofia', init: 'S', color: '#5eead4', speaking: false }] }
    ]
  },
  {
    id: 'afterhours', name: 'After Hours', tag: 'AH', color: '#fb7185',
    channels: [
      { id: 'lobby', type: 'text', name: 'lobby', topic: 'La notte è giovane', unread: 0, messages: [
        { author: 'Leo', init: 'L', color: '#22d3ee', time: '23:12', text: 'Qualcuno per una call alle 2 di notte?', reactions: ['🌙 2'] }
      ]},
      { id: 'chill', type: 'voice', name: 'Chill', topic: 'Musica e silenzi', participants: [{ name: 'Nina', init: 'N', color: '#fb7185', speaking: true }] }
    ]
  }
];

const emojis = ['😀','😂','🥹','😎','🤔','👀','🔥','✨','💜','🚀','🎧','🎮','👋','💯','🍕','☕','🌙','✅','🤝','🎨','📌','⚡','💡','🫶'];

const sources = {
  screens: [
    { id: 'screen-1', name: 'Schermo 1', meta: '2560 × 1440 · Display principale' },
    { id: 'screen-2', name: 'Schermo 2', meta: '1920 × 1080 · Secondario' }
  ],
  windows: [
    { id: 'win-1', name: 'Visual Studio Code', meta: 'LightChat · 1440 × 900' },
    { id: 'win-2', name: 'Figma', meta: 'Nova UI · 1600 × 1000' },
    { id: 'win-3', name: 'Spotify', meta: 'Lofi Beats · 1280 × 720' },
    { id: 'win-4', name: 'Terminal', meta: 'PowerShell · 1200 × 760' }
  ],
  tabs: [
    { id: 'tab-1', name: 'LiveKit Docs', meta: 'Chrome · docs.livekit.io' },
    { id: 'tab-2', name: 'GitHub', meta: 'Chrome · rust-sdks' },
    { id: 'tab-3', name: 'YouTube', meta: 'Chrome · Lofi Girl' },
    { id: 'tab-4', name: 'Figma', meta: 'Chrome · Nova Board' }
  ]
};

const iconHash = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>`;
const iconVoice = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
const iconScreen = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`;
const iconWindow = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M7 6h.01"/></svg>`;
const iconTab = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h6l2 2h8v10H4V7Z"/></svg>`;

function getServer() { return servers.find((server) => server.id === state.activeServer) || servers[0]; }
function getChannel(id = state.activeChannel) { return getServer().channels.find((channel) => channel.id === id); }

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const value = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}
function lighten(hex, percent = 20) {
  const { r, g, b } = hexToRgb(hex);
  const mix = (v) => Math.min(255, Math.round(v + (255 - v) * (percent / 100)));
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function applyAccent(color, save = true) {
  const { r, g, b } = hexToRgb(color);
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty('--accent-bright', lighten(color, 18));
  document.documentElement.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);
  document.documentElement.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
  state.accent = color;
  $('#colorPicker').value = color;
  $$('#swatches button').forEach((button) => button.classList.toggle('active', button.dataset.color.toLowerCase() === color.toLowerCase()));
  if (save) localStorage.setItem('lightchat-nova-accent', color);
}

function renderServers() {
  const list = $('#serverList');
  list.innerHTML = '';
  servers.forEach((server) => {
    const button = el('button', 'server-btn' + (server.id === state.activeServer ? ' active' : ''));
    button.title = server.name;
    button.dataset.server = server.id;
    button.style.setProperty('--server-color', server.color);
    const glyph = el('span', 'server-glyph', server.tag);
    button.append(glyph);
    button.addEventListener('click', () => selectServer(server.id));
    list.append(button);
  });
}

function selectServer(id) {
  state.activeServer = id;
  const server = getServer();
  const firstText = server.channels.find((channel) => channel.type === 'text') || server.channels[0];
  state.activeChannel = firstText.id;
  if (state.voiceChannel && state.voiceServer !== id) leaveVoice(true);
  renderAll();
}

function renderChannels() {
  const server = getServer();
  $('#serverName').textContent = server.name;
  const channelsEl = $('#channels');
  channelsEl.innerHTML = '';
  const textChannels = server.channels.filter((channel) => channel.type === 'text');
  const voiceChannels = server.channels.filter((channel) => channel.type === 'voice');

  const textSection = el('div', 'channel-section');
  textSection.append(sectionTitle('Canali testuali'));
  textChannels.forEach((channel) => textSection.append(channelButton(channel)));
  channelsEl.append(textSection);

  const voiceSection = el('div', 'channel-section');
  voiceSection.append(sectionTitle('Canali vocali'));
  voiceChannels.forEach((channel) => {
    const wrapper = el('div');
    wrapper.append(channelButton(channel));
    if (channel.participants.length) {
      const people = el('div', 'voice-people');
      channel.participants.slice(0, 4).forEach((person) => people.append(avatar(person.init, person.color, 'stack-avatar')));
      if (channel.participants.length > 4) people.append(el('span', 'more', `+${channel.participants.length - 4}`));
      people.append(el('i', 'voice-live-dot'));
      wrapper.append(people);
    }
    voiceSection.append(wrapper);
  });
  channelsEl.append(voiceSection);
}

function sectionTitle(label) {
  const row = el('div', 'section-title');
  row.append(el('span', '', label));
  const add = el('button');
  add.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
  add.title = label.includes('testuali') ? 'Nuovo canale testuale' : 'Nuovo canale vocale';
  add.addEventListener('click', () => toast('Canale', 'Creazione canale in arrivo'));
  row.append(add);
  return row;
}

function channelButton(channel) {
  const button = el('button', 'channel' + (channel.type === 'voice' ? ' voice-channel' : '') + (channel.id === state.activeChannel ? ' active' : ''));
  button.dataset.channel = channel.id;
  button.innerHTML = `${channel.type === 'text' ? iconHash : iconVoice}<span class="channel-name">${channel.name}</span>`;
  if (channel.type === 'text' && channel.unread) button.append(el('span', 'channel-badge', String(channel.unread)));
  if (channel.type === 'voice' && state.voiceChannel === channel.id) button.append(el('i', 'voice-live-dot'));
  button.addEventListener('click', () => channel.type === 'text' ? openTextChannel(channel.id) : joinVoice(channel.id));
  return button;
}

function openTextChannel(id) {
  state.activeChannel = id;
  const channel = getChannel(id);
  if (!channel || channel.type !== 'text') return;
  $('#channelName').textContent = channel.name;
  $('#channelTopic').textContent = channel.topic;
  $('#channelGlyph').innerHTML = iconHash;
  $('#messageInput').placeholder = `Scrivi in #${channel.name}...`;
  $('#typing').classList.remove('visible');
  renderChannels();
  renderMessages();
  renderContext();
  updateCrumb();
}

function renderMessages() {
  const channel = getChannel();
  const container = $('#messages');
  container.innerHTML = '';
  if (!channel || channel.type !== 'text') return;

  container.append(divider('Oggi'));
  channel.messages.forEach((message, index) => {
    const row = el('article', 'message' + (message.own ? ' own' : ''));
    if (index === channel.messages.length - 1) row.classList.add('enter');
    const av = avatar(message.init, message.color, 'msg-avatar');
    const content = el('div', 'msg-content');
    const meta = el('div', 'msg-meta');
    meta.append(el('span', 'msg-author', message.author), el('span', 'msg-time', message.time));
    content.append(meta, el('p', 'msg-text', message.text));
    if (message.reactions?.length) {
      const reactions = el('div', 'msg-reactions');
      message.reactions.forEach((reaction) => reactions.append(el('span', 'reaction', reaction)));
      content.append(reactions);
    }
    row.append(av, content);
    container.append(row);
  });
  setTimeout(() => { container.scrollTop = container.scrollHeight; }, 30);
}

function divider(text) {
  const node = el('div', 'msg-divider');
  node.append(el('span', '', text));
  return node;
}

function avatar(init, color, className) {
  const node = el('span', className || 'stack-avatar', init);
  node.style.setProperty('--av', `linear-gradient(145deg, ${lighten(color, 12)}, ${color})`);
  return node;
}

function renderContext() {
  const panel = $('#contextPanel');
  panel.innerHTML = '';
  if (state.voiceChannel) renderVoiceContext(panel);
  else renderTextContext(panel);
}

function renderTextContext(panel) {
  const channel = getChannel();
  const membersCard = el('section', 'context-card');
  const title = el('div', 'context-title');
  title.append(el('strong', '', 'Online'), el('span', '', '24 membri'));
  membersCard.append(title);
  const people = el('div', 'people');
  [
    { name: 'Mira', init: 'M', color: '#f59e0b', status: 'In #general' },
    { name: 'Leo', init: 'L', color: '#22d3ee', status: 'In vocale' },
    { name: 'Sofia', init: 'S', color: '#5eead4', status: 'Design' },
    { name: 'Nina', init: 'N', color: '#fb7185', status: 'Assente', idle: true }
  ].forEach((person) => {
    const row = el('div', 'person');
    row.append(avatar(person.init, person.color, 'stack-avatar'));
    const info = el('div');
    info.append(el('strong', '', person.name), el('span', '', person.status));
    row.append(info, el('i', 'status-dot' + (person.idle ? ' idle' : '')));
    people.append(row);
  });
  membersCard.append(people);
  panel.append(membersCard);

  const about = el('section', 'context-card');
  const aboutTitle = el('div', 'context-title');
  aboutTitle.append(el('strong', '', 'Canale'), el('span', '', channel?.name || ''));
  about.append(aboutTitle);
  about.append(el('p', 'msg-text', channel?.topic || 'Nessuna descrizione.'));
  panel.append(about);
}

function renderVoiceContext(panel) {
  const channel = getServer().channels.find((c) => c.id === state.voiceChannel);
  if (!channel) return;
  const participants = [...channel.participants];
  if (!participants.some((p) => p.name === 'Colom')) participants.push({ name: 'Colom', init: 'C', color: state.accent, speaking: false, self: true });

  const card = el('section', 'context-card');
  const stage = el('div', 'voice-stage');
  const stageIcon = el('div', 'voice-stage-icon');
  stageIcon.innerHTML = iconVoice;
  stage.append(stageIcon, el('h3', '', channel.name), el('p', '', `${participants.length} partecipanti · 18 ms`));

  const tiles = el('div', 'voice-tiles');
  participants.forEach((person) => {
    const tile = el('div', 'voice-tile' + (person.speaking ? ' speaking' : ''));
    tile.append(avatar(person.init, person.color, 'stack-avatar'), el('span', '', person.name));
    if (person.name === 'Mira') tile.append(el('span', 'live-pill', 'LIVE'));
    tiles.append(tile);
  });
  stage.append(tiles);

  const actions = el('div', 'voice-actions-row');
  const camera = voiceAction('Fotocamera', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg>`);
  camera.addEventListener('click', () => { camera.classList.toggle('active'); toast('Fotocamera', camera.classList.contains('active') ? 'Video attivo' : 'Video disattivato'); });
  const screen = voiceAction('Schermo', iconScreen);
  screen.addEventListener('click', openStreamModal);
  const stream = voiceAction('Stream', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/></svg>`);
  stream.addEventListener('click', openStreamModal);
  const settings = voiceAction('Impostazioni', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/></svg>`);
  settings.addEventListener('click', () => toast('Audio', 'Impostazioni voce demo'));
  actions.append(camera, screen, stream, settings);
  stage.append(actions);

  const leave = el('button', 'leave-full', 'Esci dal canale vocale');
  leave.addEventListener('click', () => leaveVoice());
  stage.append(leave);

  if (state.streaming) {
    const status = el('div', 'stream-status active');
    const info = el('div');
    info.append(el('strong', '', 'Sei in diretta'), el('span', '', state.streamSource?.name || 'Schermo'));
    const stop = el('button', '', 'STOP');
    stop.addEventListener('click', stopStream);
    status.append(info, stop);
    stage.append(status);
  }

  card.append(stage);
  panel.append(card);
}

function voiceAction(label, svg) {
  const button = el('button', 'voice-action');
  button.title = label;
  button.innerHTML = svg;
  return button;
}

const voiceIdentity = 'user-' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
let voiceQueue = Promise.resolve();
function queueVoice(action) {
  voiceQueue = voiceQueue.then(action).catch((error) => {
    console.error('Voce:', error);
    toast('Errore voce', String(error));
  });
  return voiceQueue;
}

function invokeVoice(command, args = {}) {
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) return Promise.reject(new Error('Apri LightChat come applicazione desktop'));
  return invoke(command, args);
}

function joinVoice(id) {
  const server = getServer();
  const channel = server.channels.find((c) => c.id === id && c.type === 'voice');
  if (!channel) return;
  return queueVoice(async () => {
    if (state.activeServer !== server.id) return;
    if (state.voiceChannel === id && state.voiceServer === server.id) return;
    await disconnectVoice();
    await invokeVoice('join_room', { room: `${server.id}:${id}`, identity: voiceIdentity, name: 'Colom' });
    if (state.activeServer !== server.id) {
      await invokeVoice('leave_room');
      return;
    }
    state.voiceChannel = id;
    state.voiceServer = server.id;
    state.activeChannel = id;
    state.muted = false;
    state.deafened = false;
    updateVoiceButtons();
    $('#voiceMini').classList.add('active');
    $('#voiceMiniName').textContent = channel.name;
    $('#channelName').textContent = channel.name;
    $('#channelTopic').textContent = channel.topic;
    $('#channelGlyph').innerHTML = iconVoice;
    renderChannels();
    renderContext();
    updateCrumb();
    toast('Connesso', `Sei entrato in ${channel.name}`);
  });
}

async function disconnectVoice() {
  if (!state.voiceChannel) return;
  await invokeVoice('leave_room');
  if (state.streaming) stopStream(true);
  state.voiceChannel = null;
  state.voiceServer = null;
  state.muted = false;
  state.deafened = false;
  updateVoiceButtons();
  $('#voiceMini').classList.remove('active');
  const firstText = getServer().channels.find((c) => c.type === 'text');
  if (firstText) openTextChannel(firstText.id);
  renderChannels();
  renderContext();
}

function leaveVoice(silent = false) {
  return queueVoice(async () => {
    if (!state.voiceChannel) return;
    await disconnectVoice();
    if (!silent) toast('Disconnesso', 'Hai lasciato il canale vocale');
  });
}

function updateVoiceButtons() {
  $('#miniMic').classList.toggle('muted', state.muted);
  $('#muteBtn').classList.toggle('muted', state.muted);
  $('#miniDeafen').classList.toggle('deafened', state.deafened);
}

function updateCrumb() {
  $('#crumb').innerHTML = `${getServer().name} <span>/</span> ${getChannel()?.name || state.activeChannel}`;
}

function sendMessage(text) {
  const channel = getChannel();
  if (!channel || channel.type !== 'text' || !text.trim()) return;
  const now = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  channel.messages.push({ author: 'Colom', init: 'C', color: state.accent, time: now, text: text.trim(), own: true, reactions: [] });
  renderMessages();
  $('#messageInput').value = '';
  $('#typing').classList.add('visible');
  setTimeout(() => $('#typing').classList.remove('visible'), 2800);
}

function renderSources() {
  const grid = $('#sourceGrid');
  grid.innerHTML = '';
  const items = sources[state.streamTab];
  items.forEach((source, index) => {
    const card = el('button', 'source-card' + (state.streamSource?.id === source.id ? ' selected' : ''));
    const preview = el('div', 'source-preview');
    preview.innerHTML = state.streamTab === 'screens' ? iconScreen : state.streamTab === 'windows' ? iconWindow : iconTab;
    card.append(preview, el('strong', '', source.name), el('span', '', source.meta));
    card.addEventListener('click', () => {
      state.streamSource = source;
      renderSources();
    });
    grid.append(card);
    if (index === 0 && !state.streamSource) state.streamSource = source;
  });
  if (state.streamSource && !items.some((s) => s.id === state.streamSource.id)) {
    state.streamSource = items[0] || null;
    renderSources();
  }
}

function openStreamModal() {
  if (!state.voiceChannel) {
    toast('Nessun vocale', 'Entra prima in un canale vocale');
    return;
  }
  state.streamSource = sources[state.streamTab][0];
  renderSources();
  openModal('streamModal');
}

function startStream() {
  state.streaming = true;
  const quality = $('#streamQuality').value;
  $('#miniStream').classList.add('active');
  closeModal('streamModal');
  renderContext();
  toast('Diretta avviata', `${state.streamSource?.name || 'Schermo'} · ${quality.replace('@', ' · ')} fps`);
}

function stopStream(silent = false) {
  state.streaming = false;
  $('#miniStream').classList.remove('active');
  if (!silent) toast('Diretta terminata', 'La condivisione è stata interrotta');
  renderContext();
}

function openModal(id) { $('#' + id).classList.add('open'); }
function closeModal(id) { $('#' + id).classList.remove('open'); }
function toast(title, text, icon = '✦') {
  $('#toastTitle').textContent = title;
  $('#toastText').textContent = text;
  $('#toastIcon').textContent = icon;
  $('#toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('#toast').classList.remove('show'), 3000);
}

function renderAll() {
  renderServers();
  renderChannels();
  const channel = getChannel();
  if (channel?.type === 'text') {
    $('#channelName').textContent = channel.name;
    $('#channelTopic').textContent = channel.topic;
    $('#channelGlyph').innerHTML = iconHash;
    $('#messageInput').placeholder = `Scrivi in #${channel.name}...`;
    renderMessages();
  }
  renderContext();
  updateCrumb();
}

function bindEvents() {
  $('#composer').addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage($('#messageInput').value);
  });

  $('#addServerBtn').addEventListener('click', () => openModal('serverModal'));
  $('#createServerBtn').addEventListener('click', () => {
    const name = $('#newServerName').value.trim();
    const tag = $('#newServerTag').value.trim().toUpperCase() || name.slice(0, 2).toUpperCase();
    const color = $('#newServerColor').value;
    if (!name) { toast('Nome mancante', 'Inserisci un nome per il server'); return; }
    const id = 'server-' + Date.now();
    servers.push({
      id, name, tag: tag.slice(0, 3), color,
      channels: [
        { id: 'welcome', type: 'text', name: 'welcome', topic: 'Benvenuto nel nuovo server', unread: 0, messages: [] },
        { id: 'voice', type: 'voice', name: 'Voice', topic: 'Canale vocale', participants: [] }
      ]
    });
    state.activeServer = id;
    state.activeChannel = 'welcome';
    $('#newServerName').value = '';
    $('#newServerTag').value = '';
    closeModal('serverModal');
    renderAll();
    toast('Server creato', `${name} è pronto`);
  });

  $$('[data-close-modal]').forEach((button) => button.addEventListener('click', () => closeModal(button.dataset.closeModal)));
  $$('.modal-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => { if (event.target === backdrop) backdrop.classList.remove('open'); }));

  $('#streamTabs').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-tab]');
    if (!button) return;
    state.streamTab = button.dataset.tab;
    state.streamSource = sources[state.streamTab][0];
    $$('#streamTabs button').forEach((b) => b.classList.toggle('active', b === button));
    renderSources();
  });
  $('#startStreamBtn').addEventListener('click', startStream);
  $('#streamBitrate').addEventListener('input', (event) => { $('#bitrateValue').textContent = `${event.target.value} Mbps`; });
  $('#miniStream').addEventListener('click', openStreamModal);
  $('#leaveVoiceMini').addEventListener('click', () => leaveVoice());

  $('#miniMic').addEventListener('click', toggleMute);
  $('#muteBtn').addEventListener('click', toggleMute);
  $('#miniDeafen').addEventListener('click', toggleDeafen);

  $('#settingsBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    $('#settingsPanel').classList.toggle('open');
    $('#emojiPanel').classList.remove('open');
  });
  $('#closeSettings').addEventListener('click', () => $('#settingsPanel').classList.remove('open'));
  $$('#swatches button').forEach((button) => button.addEventListener('click', () => applyAccent(button.dataset.color)));
  $('#colorPicker').addEventListener('input', (event) => applyAccent(event.target.value));
  $('#resetColor').addEventListener('click', () => applyAccent('#8b5cf6'));

  $('#emojiBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    $('#emojiPanel').classList.toggle('open');
    $('#settingsPanel').classList.remove('open');
  });
  emojis.forEach((emoji) => {
    const button = el('button', '', emoji);
    button.addEventListener('click', () => { $('#messageInput').value += emoji; $('#messageInput').focus(); });
    $('#emojiGrid').append(button);
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('#settingsPanel') && !event.target.closest('#settingsBtn')) $('#settingsPanel').classList.remove('open');
    if (!event.target.closest('#emojiPanel') && !event.target.closest('#emojiBtn')) $('#emojiPanel').classList.remove('open');
  });

  $('#searchBtn').addEventListener('click', () => { $('#messageInput').focus(); toast('Ricerca', 'Cerca nella conversazione'); });
  $('#pinBtn').addEventListener('click', () => toast('Fissati', 'Nessun messaggio fissato'));
  $('#bellBtn').addEventListener('click', (event) => { event.currentTarget.classList.toggle('active'); toast('Notifiche', 'Preferenza aggiornata'); });
  $('#membersBtn').addEventListener('click', () => toast('Membri', '24 membri online'));
  $('#attachBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', (event) => { if (event.target.files[0]) toast('File pronto', event.target.files[0].name); event.target.value = ''; });
  $('#exploreBtn').addEventListener('click', () => toast('Esplora', 'Scopri nuovi server'));
  $('#homeBtn').addEventListener('click', () => toast('Home', 'Dashboard LightChat'));
  $('#serverMenuBtn').addEventListener('click', () => toast('Server', 'Impostazioni server'));
}

function toggleMute() {
  return queueVoice(async () => {
    if (!state.voiceChannel) return;
    const muted = !state.muted;
    await invokeVoice('set_muted', { muted });
    state.muted = muted;
    updateVoiceButtons();
    toast(muted ? 'Microfono mutato' : 'Microfono attivo', muted ? 'Nessuno ti sente' : 'Puoi parlare');
  });
}

function toggleDeafen() {
  return queueVoice(async () => {
    if (!state.voiceChannel) return;
    const deafened = !state.deafened;
    await invokeVoice('set_deafened', { deafened });
    state.deafened = deafened;
    updateVoiceButtons();
    toast(deafened ? 'Audio disattivato' : 'Audio attivo', deafened ? 'Non senti il canale' : 'Senti il canale');
  });
}

window.addEventListener('load', () => {
  const saved = localStorage.getItem('lightchat-nova-accent');
  applyAccent(saved || '#8b5cf6', false);
  bindEvents();
  renderAll();
  setTimeout(() => toast('Benvenuto', 'LightChat Nova è pronto', '✦'), 600);
});
