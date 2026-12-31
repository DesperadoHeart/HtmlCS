(function () {
  'use strict';

  const M = window.Math3D;
  const MapData = window.ShipMap;

  // =========================================================================
  // DOM Elements
  // =========================================================================
  const canvas = document.getElementById('gameCanvas');
  const lobbyEl = document.getElementById('lobby');
  const hudEl = document.getElementById('hud');
  const scopeEl = document.getElementById('scopeOverlay');
  const scopeSvgEl = document.getElementById('scopeSvg');
  const scopeZoomBadgeEl = document.getElementById('scopeZoomBadge');
  const dmgVigEl = document.getElementById('damageVignette');
  const smokeVigEl = document.getElementById('smokeVignette');
  const flashOverlayEl = document.getElementById('flashOverlay');
  const dmgDirArcEl = document.getElementById('dmgDirArc');
  const streakBannerEl = document.getElementById('streakBanner');
  const crosshairEl = document.getElementById('crosshair');
  const hitmarkerEl = document.getElementById('hitmarker');
  const centerBannerEl = document.getElementById('centerBanner');
  const killFeedEl = document.getElementById('killFeed');
  const perfBadgeEl = document.getElementById('perfBadge');
  const scoreboardEl = document.getElementById('scoreboard');
  const radarCanvas = document.getElementById('radarCanvas');
  const radarCtx = radarCanvas.getContext('2d');

  const connDotEl = document.getElementById('connDot');
  const lanAddrEl = document.getElementById('lanAddressText');
  const playerNameEl = document.getElementById('playerName');
  const botSliderEl = document.getElementById('botCountSlider');
  const botValEl = document.getElementById('botCountVal');
  const sensSliderEl = document.getElementById('sensSlider');
  const sensValEl = document.getElementById('sensVal');
  const btnPlayEl = document.getElementById('btnPlay');

  const modeTabsEl = document.getElementById('modeTabs');
  const lanPanelEl = document.getElementById('lanPanel');
  const lanCreateViewEl = document.getElementById('lanCreateView');
  const lanJoinViewEl = document.getElementById('lanJoinView');
  const serverNotRunningBoxEl = document.getElementById('serverNotRunningBox');
  const roomNameInputEl = document.getElementById('roomNameInput');
  const joinHostInputEl = document.getElementById('joinHostInput');
  const joinCodeInputEl = document.getElementById('joinCodeInput');
  const roomListBoxEl = document.getElementById('roomListBox');
  const hostInviteBoxEl = document.getElementById('hostInviteBox');
  const roomRoleBadgeEl = document.getElementById('roomRoleBadge');
  const roomCodeLabelEl = document.getElementById('roomCodeLabel');
  const inviteUrlInputEl = document.getElementById('inviteUrlInput');
  const lobbyErrorEl = document.getElementById('lobbyError');
  const lobbyFooterEl = document.getElementById('lobbyFooter');

  const scoreCTEl = document.getElementById('scoreCT');
  const scoreTEl = document.getElementById('scoreT');
  const winGoalEl = document.getElementById('winGoal');
  const hpValEl = document.getElementById('hpValue');
  const hpBarEl = document.getElementById('hpBar');
  const myTeamBadgeEl = document.getElementById('myTeamBadge');
  const postureBadgeEl = document.getElementById('postureBadge');
  const reloadKeyHintEl = document.getElementById('reloadKeyHint');
  const reloadBarWrapEl = document.getElementById('reloadBarWrap');
  const reloadBarFillEl = document.getElementById('reloadBarFill');
  const weaponNameEl = document.getElementById('weaponName');
  const ammoClipEl = document.getElementById('ammoClip');
  const ammoResEl = document.getElementById('ammoReserve');
  const chatLogEl = document.getElementById('chatLog');
  const chatInputEl = document.getElementById('chatInput');

  // =========================================================================
  // Core Subsystems
  // =========================================================================
  const renderer = new window.Renderer(canvas);
  window.ProceduralTextures.buildAllTextures(renderer);
  const sound = new window.SoundEngine();

  // Precompute static map draw items (colliders + visual superstructure)
  const staticDrawItems = [];
  for (const b of MapData.boxes) {
    const model = M.fromTRS(M.mat4(), b.x, b.y, b.z, 0, b.rotY || 0, 0, b.w, b.h, b.d);
    staticDrawItems.push({
      model,
      mat: b.mat,
      color: b.color,
      uvX: b.uvScale || 1,
      uvY: b.uvScale || 1,
      castShadow: b.castShadow,
    });
  }
  for (const v of MapData.visuals) {
    const model = M.fromTRS(M.mat4(), v.x, v.y, v.z, v.rotX || 0, v.rotY || 0, v.rotZ || 0, v.w, v.h, v.d);
    staticDrawItems.push({
      model,
      mat: v.mat,
      color: v.color,
      uvX: v.uvScale || 1,
      uvY: v.uvScale || 1,
      castShadow: v.castShadow,
    });
  }
  // Merge all static map geometry into 1 Shadow Mega-Batch + 1 Lit Batch per material (~90% fewer draw calls!)
  renderer.buildStaticBatches(staticDrawItems);

  // =========================================================================
  // Game State
  // =========================================================================
  let inGame = false;
  let joined = false;
  let pointerLocked = false;
  let chatOpen = false;
  let selectedTeam = 'CT';
  let selectedPrimary = 'm4a1';
  let selectedMode = 'solo';     // 'solo' | 'lan'
  let lanAction = 'create';      // 'create' | 'join'
  let selectedWinScore = 40;
  let currentRoomCode = '';
  let amHost = false;
  let serverLanIPs = [];
  let serverPort = 3000;
  let lanServerOnline = false;
  let mouseSens = 1.0;
  try {
    const savedSens = parseFloat(localStorage.getItem('htmlcs_mouse_sens'));
    if (!isNaN(savedSens) && savedSens >= 0.2 && savedSens <= 3.0) mouseSens = savedSens;
  } catch (e) {}
  sensSliderEl.value = mouseSens.toFixed(2);
  sensValEl.textContent = mouseSens.toFixed(2);

  function setMouseSens(val, showToast) {
    mouseSens = Math.round(M.clamp(val, 0.2, 3.0) * 100) / 100;
    sensSliderEl.value = mouseSens.toFixed(2);
    sensValEl.textContent = mouseSens.toFixed(2);
    try { localStorage.setItem('htmlcs_mouse_sens', mouseSens.toFixed(2)); } catch (e) {}
    if (showToast) showBanner(`鼠标灵敏度: ${mouseSens.toFixed(2)}`, 1000);
  }
  sensSliderEl.addEventListener('input', () => setMouseSens(parseFloat(sensSliderEl.value), false));

  const me = {
    id: null,
    name: '特种兵01',
    team: 'CT',
    x: 0, y: 0.05, z: -24,
    smoothY: 0.05,
    vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0,
    strafeRoll: 0,
    eyeH: 1.62,
    crouch: false,
    crouchToggled: false,
    lean: 0,
    leanOffsetX: 0,
    leanOffsetZ: 0,
    airCrouched: false,
    grounded: true,
    hp: 100,
    alive: true,
    weapon: 'm4a1',
    prevWeapon: 'deagle',
    primary: 'm4a1',
    zoomStage: 0,
    currentFov: 74,
    adsAmt: 0,
    ammo: {
      m4a1: { clip: 30, res: 90 },
      ak47: { clip: 30, res: 90 },
      awp: { clip: 10, res: 30 },
      p90: { clip: 50, res: 150 },
      shotgun: { clip: 7, res: 35 },
      rpg: { clip: 1, res: 4 },
      deagle: { clip: 7, res: 35 },
      knife: { clip: 0, res: 0 },
      he: { clip: 1, res: 0 },
      smoke: { clip: 1, res: 0 },
      flash: { clip: 1, res: 0 },
    },
    reloading: false,
    reloadEnd: 0,
    reloadStart: 0,
    nextFireAt: 0,
    recoil: 0,
    sprayCount: 0,
    lastShotAt: 0,
    equipAmt: 0,
    landDip: 0,
    wasGrounded: true,
    bobPhase: 0,
    swayX: 0,
    swayY: 0,
    stepTimer: 0,
  };

  // Authentic CS-style recoil spray patterns (pitch climb, yaw horizontal sway per consecutive shot)
  const SPRAY_PATTERNS = {
    ak47: [
      [0.010, 0.000], [0.018, 0.002], [0.025, -0.003], [0.028, 0.005], [0.026, -0.008],
      [0.020, 0.012], [0.014, 0.016], [0.008, 0.018], [0.005, -0.016], [0.004, -0.020],
      [0.003, -0.018], [0.003, 0.015], [0.003, 0.018], [0.002, -0.014],
    ],
    m4a1: [
      [0.007, 0.000], [0.012, 0.001], [0.016, -0.002], [0.018, 0.003], [0.016, -0.005],
      [0.012, 0.008], [0.008, 0.011], [0.005, 0.010], [0.004, -0.011], [0.003, -0.013],
      [0.002, 0.010], [0.002, 0.012],
    ],
  };

  // Remote players, grenades, flying rockets & smokes
  const remotePlayers = new Map();
  let worldGrenades = [];
  let worldRockets = [];
  let worldSmokes = [];
  let lastScoreboardData = [];
  let scoreCT = 0, scoreT = 0;

  // Visual FX arrays
  const tracers = [];     // { ox, oy, oz, ex, ey, ez, life, maxLife, color }
  const particles = [];   // { x, y, z, vx, vy, vz, size, life, maxLife, color, dark, shell, blood }
  const decals = [];      // bullet holes on containers & crates (ring buffer max 60)
  const bloodDecals = []; // arterial blood splatters on deck & walls behind hit enemies (max 45)
  let cameraShake = 0;
  let flashAlpha = 0;
  let muzzleStarTimer = 0;
  let muzzleFlashSeed = 0;
  let muzzleFlashRot = 0;
  let killStreak = 0;
  let lastKillAt = 0;
  let streakTimer = null;
  let dmgArcTimer = null;
  let hitmarkerTimer = null;
  let bannerTimer = null;
  let lanUrlDisplay = location.origin;

  // Input tracking
  const keys = {};
  let mouseDown = false;

  // =========================================================================
  // Networking
  // =========================================================================
  const net = new window.NetClient({
    onConnect: (mode, host) => {
      if (mode === 'lan') {
        lanServerOnline = true;
        connDotEl.classList.add('online');
        serverNotRunningBoxEl.classList.add('hidden');
        lanAddrEl.textContent = `已连接局域网服务: ${host}`;
      }
    },
    onDisconnect: () => {
      if (selectedMode === 'lan') {
        lanServerOnline = false;
        connDotEl.classList.remove('online');
        lanAddrEl.textContent = '局域网连接已断开';
      }
    },
    onMessage: (msg) => {
      if (msg.type === 'welcome') {
        me.id = msg.id;
        if (msg.winScore) winGoalEl.textContent = msg.winScore;
        if (typeof msg.botsPerTeam === 'number') {
          botSliderEl.value = msg.botsPerTeam;
          botValEl.textContent = msg.botsPerTeam;
        }
        if (msg.ips && msg.ips.length > 0) {
          serverLanIPs = msg.ips;
          serverPort = msg.port || 3000;
          lanUrlDisplay = `http://${msg.ips[0]}:${serverPort}`;
          lanAddrEl.textContent = `局域网服务就绪 · 本机地址: ${lanUrlDisplay}`;
          document.getElementById('sbLanInfo').textContent = lanUrlDisplay;
        }
        if (msg.rooms) renderRoomList(msg.rooms);
      } else if (msg.type === 'room_list') {
        if (msg.ips && msg.ips.length > 0) { serverLanIPs = msg.ips; serverPort = msg.port || 3000; }
        renderRoomList(msg.rooms || []);
      } else if (msg.type === 'room_error') {
        showLobbyError(msg.text || '加入房间失败');
      } else if (msg.type === 'host_changed') {
        amHost = (msg.hostId === me.id);
        updateHostInviteUI();
      } else if (msg.type === 'joined') {
        joined = true;
        hideLobbyError();
        me.team = msg.team;
        me.x = msg.x; me.y = msg.y; me.z = msg.z; me.smoothY = msg.y;
        me.vx = me.vy = me.vz = 0;
        me.yaw = msg.yaw; me.pitch = 0;
        me.hp = msg.hp; me.alive = true;
        if (msg.winScore) winGoalEl.textContent = msg.winScore;
        currentRoomCode = msg.roomCode || '';
        amHost = !!msg.isHost;
        updateHostInviteUI();
        resetAllAmmo();
        updateTeamBadge();
        updateHUD();
        inGame = true;
        lobbyEl.classList.add('hidden');
        hudEl.classList.remove('hidden');
        lockPointer();
      } else if (msg.type === 'respawn') {
        if (msg.id === me.id) {
          me.x = msg.x; me.y = msg.y; me.z = msg.z; me.smoothY = msg.y;
          me.vx = me.vy = me.vz = 0;
          me.yaw = msg.yaw; me.pitch = 0;
          me.hp = msg.hp; me.alive = true;
          clearScope();
          resetAllAmmo();
          hideBanner();
          updateHUD();
        } else {
          const rp = remotePlayers.get(msg.id);
          if (rp) {
            rp.x = rp.tx = msg.x;
            rp.y = rp.ty = msg.y;
            rp.z = rp.tz = msg.z;
            rp.alive = true;
            rp.hp = msg.hp;
          }
        }
      } else if (msg.type === 'state') {
        scoreCT = msg.scoreCT;
        scoreT = msg.scoreT;
        scoreCTEl.textContent = scoreCT;
        scoreTEl.textContent = scoreT;
        lastScoreboardData = msg.players || [];
        worldGrenades = msg.grenades || [];
        worldRockets = msg.rockets || [];
        worldSmokes = msg.smokes || [];

        const seen = new Set();
        for (const p of lastScoreboardData) {
          if (p.id === me.id) {
            me.hp = p.hp;
            me.alive = p.alive;
            continue;
          }
          seen.add(p.id);
          let rp = remotePlayers.get(p.id);
          if (!rp) {
            rp = {
              id: p.id, name: p.name, team: p.team, isBot: p.isBot,
              x: p.x, y: p.y, z: p.z, tx: p.x, ty: p.y, tz: p.z,
              yaw: p.yaw, tyaw: p.yaw, pitch: p.pitch, tpitch: p.pitch,
              crouch: p.crouch, lean: p.lean || 0, tlean: p.lean || 0, airborne: !!p.airborne, hp: p.hp, alive: p.alive, weapon: p.weapon,
              moveSpeed: 0, animPhase: Math.random() * 6.28, lastFiredAt: 0,
            };
            remotePlayers.set(p.id, rp);
          } else {
            rp.tx = p.x; rp.ty = p.y; rp.tz = p.z;
            rp.tyaw = p.yaw; rp.tpitch = p.pitch;
            rp.crouch = p.crouch; rp.tlean = p.lean || 0; rp.airborne = !!p.airborne; rp.hp = p.hp; rp.alive = p.alive;
            rp.weapon = p.weapon; rp.team = p.team; rp.name = p.name;
          }
        }
        for (const id of remotePlayers.keys()) {
          if (!seen.has(id)) remotePlayers.delete(id);
        }
        if (!scoreboardEl.classList.contains('hidden')) renderScoreboard();
      } else if (msg.type === 'shot') {
        if (!msg.melee) spawnTracer(msg.ox, msg.oy, msg.oz, msg.ex, msg.ey, msg.ez, [1.0, 0.85, 0.45]);
        if (msg.hitPlayer) {
          spawnBloodSplatter(msg.ex, msg.ey, msg.ez, msg.dx || 0, msg.dy || 0, msg.dz || 0, !!msg.headshot, !!msg.melee);
        } else if (!msg.melee) {
          spawnImpactParticles(msg.ex, msg.ey, msg.ez, [1.0, 0.82, 0.42], 6);
          if (inGame) {
            const idist = Math.hypot(msg.ex - me.x, msg.ey - (me.y + me.eyeH), msg.ez - me.z);
            if (idist < 22) sound.playImpact('metal', idist, calcStereoPan(msg.ex, msg.ez));
          }
        }
        const rp = remotePlayers.get(msg.id);
        if (rp) {
          rp.lastFiredAt = performance.now();
          if (!msg.melee) { rp.flashTimer = 0.065; rp.flashSeed = Math.random() * 10; }
        }
        const d = Math.hypot(msg.ox - me.x, msg.oy - (me.y + me.eyeH), msg.oz - me.z);
        if (inGame) sound.playShot(msg.weapon, d, calcStereoPan(msg.ox, msg.oz));
      } else if (msg.type === 'hit_confirm') {
        sound.playHit(msg.headshot, msg.killed, !!msg.melee);
        if (typeof msg.hx === 'number') {
          spawnBloodSplatter(msg.hx, msg.hy, msg.hz, msg.dx || 0, msg.dy || 0, msg.dz || 0, !!msg.headshot, !!msg.melee || !!msg.killed);
        }
        hitmarkerEl.classList.add('show');
        hitmarkerEl.classList.toggle('hs', !!msg.headshot);
        clearTimeout(hitmarkerTimer);
        hitmarkerTimer = setTimeout(() => hitmarkerEl.classList.remove('show'), 140);
      } else if (msg.type === 'damaged') {
        me.hp = msg.hp;
        updateHUD();
        dmgVigEl.classList.add('hit');
        setTimeout(() => dmgVigEl.classList.remove('hit'), 160);
        // Directional damage indicator arc relative to player yaw
        if (typeof msg.fromX === 'number' && typeof msg.fromZ === 'number') {
          const toAttacker = Math.atan2(msg.fromX - me.x, msg.fromZ - me.z);
          const relDeg = ((me.yaw - toAttacker) * 180) / Math.PI;
          dmgDirArcEl.style.transform = `rotate(${relDeg.toFixed(1)}deg)`;
          dmgDirArcEl.style.opacity = '1';
          clearTimeout(dmgArcTimer);
          dmgArcTimer = setTimeout(() => { dmgDirArcEl.style.opacity = '0'; }, 550);
        }
      } else if (msg.type === 'kill') {
        scoreCTEl.textContent = msg.scoreCT;
        scoreTEl.textContent = msg.scoreT;
        addKillFeed(msg);
        if (msg.killerId === me.id && msg.victimId !== me.id) {
          const nowMs = performance.now();
          killStreak = (nowMs - lastKillAt < 5500) ? killStreak + 1 : 1;
          lastKillAt = nowMs;
          const labels = ['', msg.headshot ? 'HEADSHOT 爆头!' : '', 'DOUBLE KILL 双杀!', 'TRIPLE KILL 三杀!', 'QUADRA KILL 四杀!', 'ACE 五杀超神!'];
          const text = labels[Math.min(killStreak, 5)];
          if (text) {
            streakBannerEl.textContent = text;
            streakBannerEl.classList.remove('hidden');
            clearTimeout(streakTimer);
            streakTimer = setTimeout(() => streakBannerEl.classList.add('hidden'), 1800);
          }
        }
        if (msg.victimId === me.id) {
          me.alive = false;
          killStreak = 0;
          clearScope();
          showBanner(`你被 ${msg.killerName} (${msg.weapon}${msg.headshot ? ' 爆头' : ''}) 击杀<br><span style="font-size:14px;color:#9fb3c8">3.5 秒后复活...</span>`, 3400);
        }
      } else if (msg.type === 'round_over') {
        const winText = msg.winner === 'CT' ? '保卫者 (CT) 获得胜利!' : '潜伏者 (T) 获得胜利!';
        showBanner(`${winText}<br><span style="font-size:15px;color:#f6ad55">CT ${msg.scoreCT} : ${msg.scoreT} T · 即将开始新回合</span>`, 6200);
      } else if (msg.type === 'match_reset') {
        hideBanner();
        addChatLine({ system: true, text: '新回合已开始！运输船全员重新部署！' });
      } else if (msg.type === 'grenade_bounce') {
        const d = Math.hypot(msg.x - me.x, msg.y - (me.y + me.eyeH), msg.z - me.z);
        if (inGame) sound.playBounce(d, calcStereoPan(msg.x, msg.z));
      } else if (msg.type === 'rocket_launch') {
        const d = Math.hypot(msg.x - me.x, msg.y - (me.y + me.eyeH), msg.z - me.z);
        if (inGame) sound.playShot('rpg', d, calcStereoPan(msg.x, msg.z));
      } else if (msg.type === 'explode') {
        const d = Math.hypot(msg.x - me.x, msg.y - (me.y + me.eyeH), msg.z - me.z);
        if (inGame) {
          sound.playExplosion(d, calcStereoPan(msg.x, msg.z));
          cameraShake = Math.max(cameraShake, Math.max(0, 1 - d / (msg.heavy ? 22 : 16)) * (msg.heavy ? 0.65 : 0.42));
        }
        renderer.muzzleLight.pos = [msg.x, msg.y + 0.8, msg.z];
        renderer.muzzleLight.intensity = msg.heavy ? 24.0 : 16.0;
        spawnExplosionFX(msg.x, msg.y, msg.z, msg.heavy);
      } else if (msg.type === 'smoke_deploy') {
        const d = Math.hypot(msg.x - me.x, msg.y - (me.y + me.eyeH), msg.z - me.z);
        if (inGame) sound.playSmoke(d, calcStereoPan(msg.x, msg.z));
      } else if (msg.type === 'flash_pop') {
        handleFlashPop(msg.x, msg.y, msg.z);
      } else if (msg.type === 'chat') {
        addChatLine(msg);
      }
    },
  });
  // =========================================================================
  // UI Wiring (Solo vs LAN Mode, Create Host, Join Room, Invite Link Copy)
  // =========================================================================
  function showLobbyError(txt) {
    lobbyErrorEl.textContent = txt;
    lobbyErrorEl.classList.remove('hidden');
  }
  function hideLobbyError() {
    lobbyErrorEl.classList.add('hidden');
  }

  function updateHostInviteUI() {
    if (selectedMode === 'lan' && currentRoomCode) {
      hostInviteBoxEl.classList.remove('hidden');
      roomRoleBadgeEl.textContent = amHost ? '你是房主' : '已加入房间';
      roomRoleBadgeEl.style.background = amHost ? '#e07a24' : '#2b6cb0';
      roomCodeLabelEl.textContent = `房间号: ${currentRoomCode}`;
      const base = serverLanIPs.length > 0 ? `http://${serverLanIPs[0]}:${serverPort}` : `http://${net.serverHost}`;
      inviteUrlInputEl.value = `${base}/?room=${currentRoomCode}`;
      document.getElementById('sbLanInfo').textContent = `房间 ${currentRoomCode} · ${inviteUrlInputEl.value}`;
    } else {
      hostInviteBoxEl.classList.add('hidden');
    }
  }

  function renderRoomList(list) {
    if (!list || list.length === 0) {
      roomListBoxEl.innerHTML = '<div class="room-empty">当前服务器暂无活跃房间，可切换到「创建游戏」当房主</div>';
      return;
    }
    roomListBoxEl.innerHTML = list.map((r) =>
      `<div class="room-item">` +
        `<div><b>${escapeHtml(r.name)}</b> <span style="color:#f6ad55">#${escapeHtml(r.code)}</span>` +
        `<div style="font-size:11px;color:#8fa6bc">房主: ${escapeHtml(r.hostName)} · 真人 ${r.humans} · 比分 ${r.scoreCT}:${r.scoreT}</div></div>` +
        `<button class="mini-btn accent-btn" data-join-code="${escapeHtml(r.code)}">加入</button>` +
      `</div>`
    ).join('');
    roomListBoxEl.querySelectorAll('[data-join-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        joinCodeInputEl.value = btn.dataset.joinCode;
        btnPlayEl.click();
      });
    });
  }

  function updatePlayButtonLabel() {
    if (joined && inGame) {
      btnPlayEl.textContent = '继续战斗';
    } else if (selectedMode === 'solo') {
      btnPlayEl.textContent = '开始单机实战';
    } else if (lanAction === 'create') {
      btnPlayEl.textContent = '创建房间并作为房主开战';
    } else {
      btnPlayEl.textContent = '加入局域网房间';
    }
  }

  async function checkLocalLanServer(customHost) {
    hideLobbyError();
    const targetHost = customHost || ((location.protocol === 'http:' || location.protocol === 'https:') ? location.host : 'localhost:3000');
    lanAddrEl.textContent = `正在检测局域网服务 (${targetHost})...`;
    connDotEl.classList.remove('online');
    const info = await net.probeServer(targetHost);
    if (info && info.ok) {
      lanServerOnline = true;
      serverLanIPs = info.ips || [];
      serverPort = info.port || 3000;
      net.serverHost = targetHost;
      connDotEl.classList.add('online');
      serverNotRunningBoxEl.classList.add('hidden');
      const lanStr = serverLanIPs.length > 0 ? `http://${serverLanIPs[0]}:${serverPort}` : `http://${targetHost}`;
      lanAddrEl.textContent = `局域网服务运行中 · 邀请地址: ${lanStr}`;
      renderRoomList(info.rooms || []);
      return true;
    } else {
      lanServerOnline = false;
      connDotEl.classList.remove('online');
      lanAddrEl.textContent = `未检测到局域网服务 (${targetHost})`;
      if (lanAction === 'create') serverNotRunningBoxEl.classList.remove('hidden');
      renderRoomList([]);
      return false;
    }
  }

  function setMode(mode) {
    selectedMode = mode;
    hideLobbyError();
    modeTabsEl.querySelectorAll('.mode-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    lanPanelEl.classList.toggle('hidden', mode !== 'lan');
    lobbyFooterEl.textContent = mode === 'solo'
      ? '单机模式零依赖离线即玩 · 切换上方「局域网联机」可创建房间邀请好友'
      : '房主创建房间后可一键复制局域网地址发给同 Wi-Fi 好友直接加入';
    updatePlayButtonLabel();
    if (mode === 'lan') {
      const parsed = net.parseHostInput(joinHostInputEl.value);
      checkLocalLanServer(lanAction === 'join' && joinHostInputEl.value.trim() ? parsed.host : null);
    }
  }

  function setLanAction(action) {
    lanAction = action;
    hideLobbyError();
    document.querySelectorAll('#lanSubTabs .sub-tab').forEach((b) => b.classList.toggle('active', b.dataset.action === action));
    lanCreateViewEl.classList.toggle('hidden', action !== 'create');
    lanJoinViewEl.classList.toggle('hidden', action !== 'join');
    if (action === 'join') serverNotRunningBoxEl.classList.add('hidden');
    updatePlayButtonLabel();
    if (selectedMode === 'lan') {
      const parsed = net.parseHostInput(joinHostInputEl.value);
      checkLocalLanServer(action === 'join' && joinHostInputEl.value.trim() ? parsed.host : null);
    }
  }

  modeTabsEl.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });
  document.querySelectorAll('#lanSubTabs .sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => setLanAction(btn.dataset.action));
  });
  document.querySelectorAll('#winScoreSelect .choice-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#winScoreSelect .choice-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedWinScore = parseInt(btn.dataset.score, 10) || 40;
    });
  });

  document.getElementById('btnCopyInvite').addEventListener('click', () => {
    const val = inviteUrlInputEl.value;
    if (!val) return;
    navigator.clipboard && navigator.clipboard.writeText(val).catch(() => {});
    const b = document.getElementById('btnCopyInvite');
    b.textContent = '已复制 ✓';
    setTimeout(() => { b.textContent = '复制地址'; }, 1600);
  });

  document.getElementById('btnCopyCmd').addEventListener('click', () => {
    navigator.clipboard && navigator.clipboard.writeText('node server.js').catch(() => {});
    const b = document.getElementById('btnCopyCmd');
    b.textContent = '已复制 ✓';
    setTimeout(() => { b.textContent = '复制命令'; }, 1600);
  });

  document.getElementById('btnRetryServer').addEventListener('click', () => checkLocalLanServer());

  document.getElementById('btnRefreshRooms').addEventListener('click', () => {
    const parsed = net.parseHostInput(joinHostInputEl.value);
    if (parsed.roomCode) joinCodeInputEl.value = parsed.roomCode;
    checkLocalLanServer(parsed.host);
  });

  joinHostInputEl.addEventListener('input', () => {
    const parsed = net.parseHostInput(joinHostInputEl.value);
    if (parsed.roomCode) joinCodeInputEl.value = parsed.roomCode;
  });

  // Start background preview with solo bots or parse URL invite params (?room=XXXX / ?action=host)
  const urlParams = new URLSearchParams(location.search);
  const urlRoom = urlParams.get('room');
  const urlAction = urlParams.get('action');
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    joinHostInputEl.value = location.host;
  }
  if (urlRoom) {
    joinCodeInputEl.value = urlRoom;
    setMode('lan');
    setLanAction('join');
  } else if (urlAction === 'host') {
    setMode('lan');
    setLanAction('create');
  } else {
    // Default ready in Solo mode with live background orbital view
    net.startSolo();
  }
  document.querySelectorAll('#teamSelect .choice-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#teamSelect .choice-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedTeam = btn.dataset.team;
    });
  });

  document.querySelectorAll('#weaponSelect .choice-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#weaponSelect .choice-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedPrimary = btn.dataset.weapon;
    });
  });

  botSliderEl.addEventListener('input', () => {
    botValEl.textContent = botSliderEl.value;
    if (joined) {
      net.send({ type: 'set_bots', count: parseInt(botSliderEl.value, 10) });
    }
  });

  function lockPointer() {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) {}
  }

  btnPlayEl.addEventListener('click', async () => {
    sound.init();
    hideLobbyError();
    me.name = playerNameEl.value.trim() || '特种兵01';
    me.primary = selectedPrimary;
    me.weapon = selectedPrimary;

    // If already in an active match and just resuming from pause/B menu
    if (joined && inGame && ((selectedMode === 'solo' && net.mode === 'solo') || (selectedMode === 'lan' && net.mode === 'lan' && currentRoomCode))) {
      if (me.team !== selectedTeam) net.send({ type: 'switch_team' });
      lobbyEl.classList.add('hidden');
      hudEl.classList.remove('hidden');
      updateHUD();
      lockPointer();
      return;
    }

    if (selectedMode === 'solo') {
      currentRoomCode = '';
      amHost = false;
      updateHostInviteUI();
      if (net.mode !== 'solo' || !net.local) net.startSolo();
      net.send({
        type: 'join',
        name: me.name,
        team: selectedTeam,
        botsPerTeam: parseInt(botSliderEl.value, 10),
      });
      return;
    }

    // LAN Mode: Create Room (Host) or Join Room
    let targetHost = (location.protocol === 'http:' || location.protocol === 'https:') ? location.host : 'localhost:3000';
    let roomCode = '';
    if (lanAction === 'join') {
      const parsed = net.parseHostInput(joinHostInputEl.value);
      targetHost = parsed.host || targetHost;
      roomCode = joinCodeInputEl.value.trim() || parsed.roomCode || '';
    }

    btnPlayEl.disabled = true;
    btnPlayEl.textContent = lanAction === 'create' ? '正在创建局域网房间...' : '正在连接房主...';
    try {
      await net.connectLAN(targetHost);
      if (lanAction === 'create') {
        net.send({
          type: 'create_room',
          name: me.name,
          team: selectedTeam,
          roomName: roomNameInputEl.value.trim() || `${me.name} 的运输船`,
          botsPerTeam: parseInt(botSliderEl.value, 10),
          winScore: selectedWinScore,
        });
      } else {
        net.send({
          type: 'join_room',
          name: me.name,
          team: selectedTeam,
          roomCode,
        });
      }
    } catch (err) {
      showLobbyError(lanAction === 'create'
        ? '未检测到本地局域网服务，请先双击「启动局域网CS.command / .bat」或运行 node server.js'
        : `无法连接到 ${targetHost}，请确认房主已启动服务且在同一局域网内`);
      if (lanAction === 'create') serverNotRunningBoxEl.classList.remove('hidden');
    } finally {
      btnPlayEl.disabled = false;
      updatePlayButtonLabel();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
    if (!pointerLocked && inGame && !chatOpen) {
      mouseDown = false;
      lobbyEl.classList.remove('hidden');
      btnPlayEl.textContent = '继续战斗';
    }
  });

  canvas.addEventListener('mousedown', (e) => {
    if (!inGame || chatOpen) return;
    sound.init();
    if (!pointerLocked) {
      lockPointer();
      return;
    }
    if (e.button === 0) {
      mouseDown = true;
      const w = MapData.WEAPONS[me.weapon];
      if (w && w.grenade) tryThrowGrenade('full');
      else tryFire();
    } else if (e.button === 2) {
      const w = MapData.WEAPONS[me.weapon];
      if (w && w.grenade) tryThrowGrenade('lob');
      else if (w && w.melee) tryFire(true);
      else toggleScope();
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseDown = false;
  });

  window.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('mousemove', (e) => {
    if (!pointerLocked || !me.alive) return;
    // Scale mouse sensitivity smoothly with user setting & current FOV magnification
    const sens = 0.0022 * mouseSens * (me.currentFov / 74);
    me.yaw -= e.movementX * sens;
    me.pitch = M.clamp(me.pitch - e.movementY * sens, -1.42, 1.42);
    me.swayX = M.clamp(me.swayX - e.movementX * 0.00025, -0.028, 0.028);
    me.swayY = M.clamp(me.swayY + e.movementY * 0.00025, -0.022, 0.022);
  });

  window.addEventListener('wheel', (e) => {
    if (!pointerLocked) return;
    const order = [me.primary, 'deagle', 'knife'];
    if (me.ammo.he.clip > 0) order.push('he');
    if (me.ammo.smoke.clip > 0) order.push('smoke');
    if (me.ammo.flash.clip > 0) order.push('flash');
    const idx = Math.max(0, order.indexOf(me.weapon));
    const next = order[(idx + (e.deltaY > 0 ? 1 : order.length - 1)) % order.length];
    switchWeapon(next);
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (chatOpen) {
      if (e.key === 'Enter') {
        const text = chatInputEl.value.trim();
        if (text) net.send({ type: 'chat', text });
        chatInputEl.value = '';
        chatInputEl.classList.add('hidden');
        chatOpen = false;
        lockPointer();
      } else if (e.key === 'Escape') {
        chatInputEl.classList.add('hidden');
        chatOpen = false;
      }
      return;
    }

    keys[e.code] = true;

    if (!inGame) return;

    if (e.code === 'Tab') {
      e.preventDefault();
      scoreboardEl.classList.remove('hidden');
      renderScoreboard();
    } else if (e.code === 'KeyC' && !e.repeat) {
      me.crouchToggled = !me.crouchToggled;
    } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
      switchWeapon(me.primary);
    } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
      switchWeapon('deagle');
    } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
      switchWeapon('knife');
    } else if (e.code === 'Digit4' || e.code === 'Numpad4') {
      if (me.ammo.he.clip > 0) switchWeapon('he');
    } else if (e.code === 'Digit5' || e.code === 'Numpad5') {
      if (me.ammo.smoke.clip > 0) switchWeapon('smoke');
    } else if (e.code === 'Digit6' || e.code === 'Numpad6') {
      if (me.ammo.flash.clip > 0) switchWeapon('flash');
    } else if (e.code === 'KeyF' && !e.repeat) {
      if (me.prevWeapon && me.prevWeapon !== me.weapon) {
        const pw = MapData.WEAPONS[me.prevWeapon];
        if (pw && (!pw.grenade || me.ammo[me.prevWeapon].clip > 0)) switchWeapon(me.prevWeapon);
      }
    } else if (e.code === 'KeyR') {
      startReload();
    } else if (e.code === 'BracketLeft') {
      setMouseSens(mouseSens - 0.1, true);
    } else if (e.code === 'BracketRight') {
      setMouseSens(mouseSens + 0.1, true);
    } else if (e.code === 'KeyB') {
      document.exitPointerLock();
      lobbyEl.classList.remove('hidden');
      btnPlayEl.textContent = '应用配置并继续';
    } else if (e.code === 'KeyT' && pointerLocked) {
      e.preventDefault();
      chatOpen = true;
      document.exitPointerLock();
      chatInputEl.classList.remove('hidden');
      chatInputEl.focus();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'Tab') {
      scoreboardEl.classList.add('hidden');
    }
  });

  // =========================================================================
  // Weapon & Combat Logic
  // =========================================================================
  function resetAllAmmo() {
    for (const k of Object.keys(MapData.WEAPONS)) {
      const w = MapData.WEAPONS[k];
      me.ammo[k] = { clip: w.magSize, res: w.reserve };
    }
    me.reloading = false;
  }

  function switchWeapon(id) {
    if (!MapData.WEAPONS[id] || me.weapon === id) return;
    me.prevWeapon = me.weapon;
    me.weapon = id;
    me.reloading = false;
    me.sprayCount = 0;
    me.equipAmt = 1.0;
    reloadBarWrapEl.classList.add('hidden');
    clearScope();
    updateHUD();
  }

  function renderScopeReticle(style) {
    if (style === 'sniper') {
      // Classic AWP Mil-Dot Sniper Reticle with rangefinder ticks
      scopeSvgEl.innerHTML =
        `<circle cx="200" cy="200" r="192" fill="none" stroke="rgba(0,0,0,0.9)" stroke-width="6"/>` +
        `<line x1="0" y1="200" x2="145" y2="200" stroke="#0b0e12" stroke-width="2.2"/>` +
        `<line x1="255" y1="200" x2="400" y2="200" stroke="#0b0e12" stroke-width="2.2"/>` +
        `<line x1="200" y1="0" x2="200" y2="145" stroke="#0b0e12" stroke-width="2.2"/>` +
        `<line x1="200" y1="255" x2="200" y2="400" stroke="#0b0e12" stroke-width="2.2"/>` +
        `<line x1="145" y1="200" x2="255" y2="200" stroke="#0b0e12" stroke-width="1"/>` +
        `<line x1="200" y1="145" x2="200" y2="255" stroke="#0b0e12" stroke-width="1"/>` +
        // Mil-dots
        `<circle cx="165" cy="200" r="1.8" fill="#111"/><circle cx="182" cy="200" r="1.8" fill="#111"/>` +
        `<circle cx="218" cy="200" r="1.8" fill="#111"/><circle cx="235" cy="200" r="1.8" fill="#111"/>` +
        `<circle cx="200" cy="165" r="1.8" fill="#111"/><circle cx="200" cy="182" r="1.8" fill="#111"/>` +
        `<circle cx="200" cy="218" r="1.8" fill="#111"/><circle cx="200" cy="235" r="1.8" fill="#111"/>` +
        `<circle cx="200" cy="200" r="2.2" fill="#ff3b3b"/>`;
    } else if (style === 'acog') {
      // M4A1-S 2x ACOG Tactical Chevron Optic
      scopeSvgEl.innerHTML =
        `<circle cx="200" cy="200" r="126" fill="none" stroke="rgba(16,22,28,0.92)" stroke-width="8"/>` +
        `<circle cx="200" cy="200" r="121" fill="none" stroke="rgba(99,179,237,0.3)" stroke-width="1.5"/>` +
        `<line x1="95" y1="200" x2="176" y2="200" stroke="rgba(15,20,25,0.85)" stroke-width="1.6"/>` +
        `<line x1="224" y1="200" x2="305" y2="200" stroke="rgba(15,20,25,0.85)" stroke-width="1.6"/>` +
        `<line x1="200" y1="212" x2="200" y2="305" stroke="rgba(15,20,25,0.85)" stroke-width="1.6"/>` +
        `<line x1="190" y1="228" x2="210" y2="228" stroke="rgba(15,20,25,0.85)" stroke-width="1.4"/>` +
        `<line x1="193" y1="248" x2="207" y2="248" stroke="rgba(15,20,25,0.85)" stroke-width="1.4"/>` +
        `<polyline points="191,208 200,198 209,208" fill="none" stroke="#ff3e3e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else if (style === 'reddot') {
      // AK-47 2x Tactical Red-Dot Ring
      scopeSvgEl.innerHTML =
        `<circle cx="200" cy="200" r="110" fill="none" stroke="rgba(18,22,26,0.92)" stroke-width="7"/>` +
        `<circle cx="200" cy="200" r="22" fill="none" stroke="rgba(255,68,68,0.82)" stroke-width="1.8"/>` +
        `<line x1="168" y1="200" x2="178" y2="200" stroke="rgba(255,68,68,0.85)" stroke-width="1.8"/>` +
        `<line x1="222" y1="200" x2="232" y2="200" stroke="rgba(255,68,68,0.85)" stroke-width="1.8"/>` +
        `<line x1="200" y1="168" x2="200" y2="178" stroke="rgba(255,68,68,0.85)" stroke-width="1.8"/>` +
        `<line x1="200" y1="222" x2="200" y2="232" stroke="rgba(255,68,68,0.85)" stroke-width="1.8"/>` +
        `<circle cx="200" cy="200" r="2.6" fill="#ff3838"/>`;
    }
  }

  function clearScope() {
    me.zoomStage = 0;
    scopeEl.classList.add('hidden');
    scopeEl.classList.remove('scope-sniper', 'scope-acog', 'scope-reddot');
    crosshairEl.classList.remove('hidden');
  }

  function toggleScope() {
    const w = MapData.WEAPONS[me.weapon];
    if (!w || !w.zoomLevels || w.zoomLevels.length === 0 || !me.alive || me.reloading) return;

    me.zoomStage = (me.zoomStage + 1) % (w.zoomLevels.length + 1);
    sound.playScope(me.zoomStage);

    if (me.zoomStage === 0) {
      clearScope();
    } else {
      const z = w.zoomLevels[me.zoomStage - 1];
      if (w.scopeStyle === 'ads') {
        // Deagle 1.5x ADS: keep 3D gun centered & crosshair crisp
        scopeEl.classList.add('hidden');
        crosshairEl.classList.remove('hidden');
      } else {
        scopeEl.classList.remove('hidden', 'scope-sniper', 'scope-acog', 'scope-reddot');
        scopeEl.classList.add('scope-' + w.scopeStyle);
        scopeZoomBadgeEl.textContent = z.label;
        renderScopeReticle(w.scopeStyle);
        crosshairEl.classList.add('hidden');
      }
    }
  }

  function startReload() {
    if (!me.alive || me.reloading) return;
    const w = MapData.WEAPONS[me.weapon];
    if (!w || w.melee) return;
    const a = me.ammo[me.weapon];
    if (a.clip >= w.magSize || a.res <= 0) return;

    me.reloading = true;
    clearScope();
    me.reloadStart = performance.now();
    me.reloadEnd = me.reloadStart + w.reloadTime * 1000;
    reloadBarWrapEl.classList.remove('hidden');
    reloadBarFillEl.style.width = '0%';
    sound.playReload();
    updateHUD();
    showBanner('正在换弹...', w.reloadTime * 1000);
  }

  function handleFlashPop(fx, fy, fz) {
    renderer.muzzleLight.pos = [fx, fy + 0.3, fz];
    renderer.muzzleLight.intensity = 22.0;
    spawnImpactParticles(fx, fy + 0.2, fz, [0.95, 0.98, 1.0], 14);
    if (!inGame || !me.alive) return;

    const ex = me.x, ey = me.y + me.eyeH, ez = me.z;
    const dx = fx - ex, dy = fy - ey, dz = fz - ez;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 28) return;

    // Check wall occlusion
    const wall = MapData.raycastMap(ex, ey, ez, dx / dist, dy / dist, dz / dist, dist - 0.2);
    if (wall) {
      sound.playFlash(0.2);
      return;
    }

    // Look angle factor: looking directly at flash = full blind; turning away = minimal glare
    const lookX = Math.sin(me.yaw) * Math.cos(me.pitch);
    const lookY = Math.sin(me.pitch);
    const lookZ = Math.cos(me.yaw) * Math.cos(me.pitch);
    const dot = (dx * lookX + dy * lookY + dz * lookZ) / Math.max(0.001, dist);
    const angleFactor = dot > 0.2 ? 1.0 : (dot > -0.2 ? 0.55 : 0.18);
    const distFactor = Math.max(0.15, 1 - dist / 26);
    const intensity = Math.min(1.0, angleFactor * distFactor * 1.35);

    flashAlpha = Math.max(flashAlpha, intensity * 1.35);
    sound.playFlash(intensity);
  }

  function addBulletDecal(x, y, z, nx, ny, nz) {
    decals.push({ x: x + nx * 0.012, y: y + ny * 0.012, z: z + nz * 0.012, nx, ny, nz });
    if (decals.length > 60) decals.shift();
  }

  function addBloodDecal(x, y, z, nx, ny, nz, size) {
    const isFloor = Math.abs(ny) > 0.7;
    bloodDecals.push({
      x: x + nx * 0.012, y: y + ny * 0.012, z: z + nz * 0.012,
      nx, ny, nz,
      size: size || (isFloor ? (0.42 + Math.random() * 0.34) : (0.58 + Math.random() * 0.44)),
      rot: isFloor ? Math.random() * Math.PI * 2 : (Math.random() - 0.5) * 0.26,
      variant: isFloor ? 2 : (Math.random() < 0.5 ? 0 : 1),
      age: 0,
    });
    if (bloodDecals.length > 48) bloodDecals.shift();
  }

  /**
   * Realistic Multi-Layered Blood Splatter (Fine Crimson Spray Mist + Velocity-Stretched Arterial Streaks + Textured Organic Wall/Deck Splatters!)
   */
  function spawnBloodSplatter(x, y, z, dx, dy, dz, headshot, heavy) {
    const count = headshot ? 28 : (heavy ? 24 : 15);
    const mistCount = headshot ? 3 : (heavy ? 2 : 2);

    // 1. Tight dark-crimson arterial aerosol spray mist (rendered via FBM volumetric shader)
    for (let i = 0; i < mistCount; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 0.12,
        y: y + (Math.random() - 0.5) * 0.12,
        z: z + (Math.random() - 0.5) * 0.12,
        vx: dx * (1.3 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.9,
        vy: 0.15 + (Math.random() - 0.5) * 0.65,
        vz: dz * (1.3 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.9,
        size: (headshot ? 0.32 : 0.22) + Math.random() * 0.14,
        life: 0.28 + Math.random() * 0.16,
        maxLife: 0.44,
        color: [0.42, 0.02, 0.025],
        dark: true,
      });
    }

    // 2. High-speed directional arterial blood streaks (velocity-aligned organic splashes!)
    for (let i = 0; i < count; i++) {
      const fwdPush = i < count * 0.68 ? (2.6 + Math.random() * 4.2) : (-0.8 + Math.random() * 1.5);
      const darkShade = 0.36 + Math.random() * 0.34;
      particles.push({
        x: x + (Math.random() - 0.5) * 0.10,
        y: y + (Math.random() - 0.5) * 0.10,
        z: z + (Math.random() - 0.5) * 0.10,
        vx: dx * fwdPush + (Math.random() - 0.5) * 2.6,
        vy: dy * fwdPush + 0.5 + Math.random() * 2.4,
        vz: dz * fwdPush + (Math.random() - 0.5) * 2.6,
        size: (headshot ? 0.036 : 0.028) + Math.random() * 0.028,
        life: 0.38 + Math.random() * 0.34,
        maxLife: 0.72,
        color: [darkShade, 0.015, 0.02],
        blood: true,
      });
    }

    // 3. Classic CS Wall Blood Splatter! Cast ray behind victim onto nearby container/crate (< 4.2m)
    const dirLen = Math.hypot(dx, dy, dz);
    if (dirLen > 0.1) {
      const wallHit = MapData.raycastMap(x, y, z, dx / dirLen, dy / dirLen, dz / dirLen, 4.2);
      if (wallHit) {
        addBloodDecal(wallHit.x, wallHit.y, wallHit.z, wallHit.nx, wallHit.ny, wallHit.nz, headshot ? (0.85 + Math.random() * 0.35) : (0.58 + Math.random() * 0.32));
      }
    }
  }

  function spawnShellCasing() {
    const rightX = -Math.cos(me.yaw), rightZ = Math.sin(me.yaw);
    const fwdX = Math.sin(me.yaw), fwdZ = Math.cos(me.yaw);
    particles.push({
      x: me.x + rightX * 0.22 + fwdX * 0.35,
      y: me.y + me.eyeH - 0.12,
      z: me.z + rightZ * 0.22 + fwdZ * 0.35,
      vx: rightX * (2.2 + Math.random() * 1.0) + me.vx * 0.4,
      vy: 1.4 + Math.random() * 0.8,
      vz: rightZ * (2.2 + Math.random() * 1.0) + me.vz * 0.4,
      size: 0.032,
      life: 0.55,
      maxLife: 0.55,
      color: [0.95, 0.78, 0.28],
      shell: true,
    });
  }

  function tryThrowGrenade(power) {
    if (!me.alive || !pointerLocked) return;
    const w = MapData.WEAPONS[me.weapon];
    if (!w || !w.grenade) return;
    const a = me.ammo[me.weapon];
    if (!a || a.clip <= 0) return;

    a.clip--;
    me.recoil = 0.8;
    sound.playThrow();

    const ox = me.x + me.leanOffsetX;
    const oy = me.y + me.eyeH - 0.1 - Math.abs(me.lean) * 0.08;
    const oz = me.z + me.leanOffsetZ;
    const dx = Math.sin(me.yaw) * Math.cos(me.pitch);
    const dy = Math.sin(me.pitch);
    const dz = Math.cos(me.yaw) * Math.cos(me.pitch);

    net.send({ type: 'throw_grenade', kind: w.id, ox, oy, oz, dx, dy, dz, power });
    updateHUD();

    // Auto switch back to primary weapon smoothly after throwing
    setTimeout(() => {
      if (me.weapon === w.id && me.ammo[w.id].clip <= 0) {
        switchWeapon(me.primary);
      }
    }, 260);
  }

  function spawnExplosionFX(x, y, z, heavy) {
    const mult = heavy ? 1.5 : 1.0;
    // Bright fire core & flying sparks
    for (let i = 0; i < Math.round(26 * mult); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (2.5 + Math.random() * 8.5) * mult;
      particles.push({
        x, y: y + 0.25, z,
        vx: Math.cos(a) * spd,
        vy: (2.2 + Math.random() * 7.5) * mult,
        vz: Math.sin(a) * spd,
        size: (0.14 + Math.random() * 0.24) * mult,
        life: 0.45 + Math.random() * 0.40,
        maxLife: 0.85,
        color: i < 16 ? [1.0, 0.74, 0.20] : [1.0, 0.32, 0.06],
      });
    }
    // Dark billowing blast smoke puffs
    for (let i = 0; i < Math.round(14 * mult); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (1.0 + Math.random() * 3.8) * mult;
      particles.push({
        x: x + (Math.random() - 0.5) * 0.9 * mult,
        y: y + 0.45,
        z: z + (Math.random() - 0.5) * 0.9 * mult,
        vx: Math.cos(a) * spd,
        vy: 1.6 + Math.random() * 3.2,
        vz: Math.sin(a) * spd,
        size: (0.95 + Math.random() * 0.95) * mult,
        life: 1.2 + Math.random() * 0.8,
        maxLife: 2.0,
        color: [0.20, 0.20, 0.22],
        dark: true,
      });
    }
  }

  let lastKnifeHeavy = false;

  function tryFire(heavyMelee) {
    if (!me.alive || me.reloading || !pointerLocked) return;
    const now = performance.now();
    if (now < me.nextFireAt) return;

    const w = MapData.WEAPONS[me.weapon];
    const a = me.ammo[me.weapon];
    if (!w.melee) {
      if (a.clip <= 0) {
        startReload();
        return;
      }
      a.clip--;
    } else {
      lastKnifeHeavy = !!heavyMelee;
    }

    // Reset spray counter if player paused firing (> 380ms) for crisp tap/burst accuracy
    if (now - me.lastShotAt > 380) me.sprayCount = 0;
    const shotIdx = me.sprayCount;
    me.sprayCount = Math.min(20, me.sprayCount + 1);
    me.lastShotAt = now;

    me.nextFireAt = now + (w.melee && heavyMelee ? 760 : w.fireRate * 1000);
    me.recoil = Math.min(1.0, me.recoil + (w.melee ? 1.0 : (w.id === 'awp' ? 1.0 : 0.48)));

    // Authentic CS inaccuracy: pinpoint first-shot when still/counter-strafed, high penalty when moving or airborne!
    const speed = Math.hypot(me.vx, me.vz);
    let spread = shotIdx === 0 ? w.spread * 0.45 : w.spread * (1 + Math.min(shotIdx, 8) * 0.24);
    if (!me.grounded) spread += w.moveSpread * 3.8;
    else if (speed > 1.2) spread += w.moveSpread * Math.min(1.4, speed / 4.5);
    if (me.crouch) spread *= 0.55;
    if (me.zoomStage > 0) spread *= (w.scopeStyle === 'sniper' ? 0.08 : 0.38);

    const ox = me.x + me.leanOffsetX;
    const oy = me.y + me.eyeH - Math.abs(me.lean) * 0.08;
    const oz = me.z + me.leanOffsetZ;

    // Apply CS spray pattern offset + dynamic spread
    const pat = SPRAY_PATTERNS[w.id];
    const patEntry = pat ? pat[Math.min(shotIdx, pat.length - 1)] : null;
    const yawJ = me.yaw + (Math.random() - 0.5) * spread + (patEntry ? patEntry[1] * 0.45 : 0);
    const pitchJ = me.pitch + (Math.random() - 0.5) * spread + (patEntry ? patEntry[0] * 0.45 : 0);
    const dx = Math.sin(yawJ) * Math.cos(pitchJ);
    const dy = Math.sin(pitchJ);
    const dz = Math.cos(yawJ) * Math.cos(pitchJ);

    // Apply camera recoil kick following spray pattern (tighter while scoped or crouching)
    const recoilScale = (me.zoomStage > 0 ? 0.62 : 1.0) * (me.crouch ? 0.78 : 1.0);
    if (patEntry) {
      me.pitch = M.clamp(me.pitch + patEntry[0] * recoilScale, -1.42, 1.42);
      me.yaw += patEntry[1] * recoilScale;
    } else {
      me.pitch = M.clamp(me.pitch + w.recoilPitch * recoilScale, -1.42, 1.42);
      me.yaw += (Math.random() - 0.5) * w.recoilYaw * recoilScale;
    }

    // Sound & Muzzle Flash Light + randomized starburst flash seed
    sound.playShot(w.id, 0);
    if (!w.melee) {
      muzzleFlashSeed = Math.random() * 12.0;
      muzzleFlashRot = Math.random() * Math.PI * 2;
      renderer.muzzleLight.pos = [ox + dx * 0.8, oy + dy * 0.8, oz + dz * 0.8];
      renderer.muzzleLight.intensity = w.id === 'm4a1' ? 2.4 : (w.id === 'rpg' ? 9.5 : 5.4);
    }

    // RPG-7 Rocket Launch (projectile handled authoritatively by server/local engine!)
    if (w.projectile === 'rocket') {
      cameraShake = Math.max(cameraShake, 0.22);
      muzzleStarTimer = 0.09;
      // Backblast smoke puff
      particles.push({
        x: ox + dx * 0.8, y: oy - 0.05 + dy * 0.8, z: oz + dz * 0.8,
        vx: dx * 1.2, vy: 0.6, vz: dz * 1.2,
        size: 0.55, life: 0.65, maxLife: 0.65, color: [0.72, 0.74, 0.78], dark: true,
      });
      net.send({ type: 'fire', weapon: w.id, ox, oy, oz, dx, dy, dz, heavy: !!heavyMelee });
    } else if (w.pellets && w.pellets > 1) {
      // Multi-pellet Shotgun (XM1014 fires 8 buckshot pellets in a cone!)
      const rightX = -Math.cos(me.yaw), rightZ = Math.sin(me.yaw);
      spawnShellCasing();
      muzzleStarTimer = 0.065;
      for (let p = 0; p < w.pellets; p++) {
        const py = me.yaw + (Math.random() - 0.5) * spread * 1.5;
        const pp = me.pitch + (Math.random() - 0.5) * spread * 1.5;
        const pdx = Math.sin(py) * Math.cos(pp), pdy = Math.sin(pp), pdz = Math.cos(py) * Math.cos(pp);
        const phit = MapData.raycastMap(ox, oy, oz, pdx, pdy, pdz, w.range);
        const pex = phit ? phit.x : ox + pdx * w.range;
        const pey = phit ? phit.y : oy + pdy * w.range;
        const pez = phit ? phit.z : oz + pdz * w.range;
        spawnTracer(ox + rightX * 0.16 + pdx * 0.6, oy - 0.10 + pdy * 0.6, oz + rightZ * 0.16 + pdz * 0.6, pex, pey, pez, [1.0, 0.88, 0.50]);
        if (phit) {
          spawnImpactParticles(phit.x + phit.nx * 0.03, phit.y + phit.ny * 0.03, phit.z + phit.nz * 0.03, [1.0, 0.84, 0.44], 2);
          if (p % 2 === 0) addBulletDecal(phit.x, phit.y, phit.z, phit.nx, phit.ny, phit.nz);
        }
        net.send({ type: 'fire', weapon: w.id, ox, oy, oz, dx: pdx, dy: pdy, dz: pdz });
      }
    } else {
      // Standard Hitscan Rifle / SMG / Sniper / Pistol / Knife
      const hit = MapData.raycastMap(ox, oy, oz, dx, dy, dz, w.range);
      const ex = hit ? hit.x : ox + dx * w.range;
      const ey = hit ? hit.y : oy + dy * w.range;
      const ez = hit ? hit.z : oz + dz * w.range;

      if (!w.melee) {
        const rightX = -Math.cos(me.yaw);
        const rightZ = Math.sin(me.yaw);
        spawnTracer(ox + rightX * 0.16 + dx * 0.65, oy - 0.10 + dy * 0.65, oz + rightZ * 0.16 + dz * 0.65, ex, ey, ez, [1.0, 0.92, 0.58]);
        spawnShellCasing();
        if (w.id !== 'awp') sound.playShellClink();
        muzzleStarTimer = w.id === 'm4a1' ? 0.032 : 0.055;
        if (shotIdx >= 2) {
          particles.push({
            x: ox + rightX * 0.16 + dx * 0.9, y: oy - 0.09 + dy * 0.9, z: oz + rightZ * 0.16 + dz * 0.9,
            vx: (Math.random() - 0.5) * 0.3, vy: 0.45, vz: (Math.random() - 0.5) * 0.3,
            size: 0.14, life: 0.38, maxLife: 0.38, color: [0.75, 0.78, 0.82], dark: true,
          });
        }
        if (hit) {
          const isWood = hit.box && hit.box.mat === 'crate_wood';
          const sparkCol = isWood ? [0.76, 0.56, 0.32] : [1.0, 0.86, 0.44];
          spawnImpactParticles(hit.x + hit.nx * 0.03, hit.y + hit.ny * 0.03, hit.z + hit.nz * 0.03, sparkCol, isWood ? 6 : 9);
          sound.playImpact(isWood ? 'wood' : 'metal', hit.dist, calcStereoPan(hit.x, hit.z));
          particles.push({
            x: hit.x + hit.nx * 0.06, y: hit.y + hit.ny * 0.06, z: hit.z + hit.nz * 0.06,
            vx: hit.nx * 0.5, vy: 0.35, vz: hit.nz * 0.5,
            size: 0.28, life: 0.45, maxLife: 0.45, color: isWood ? [0.68, 0.54, 0.38] : [0.55, 0.58, 0.62], dark: true,
          });
          addBulletDecal(hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz);
        }
      }
      net.send({ type: 'fire', weapon: w.id, ox, oy, oz, dx, dy, dz, heavy: !!heavyMelee });
    }

    // Auto unscope after AWP shot
    if (w.id === 'awp' && me.zoomStage > 0) {
      clearScope();
    }

    updateHUD();
    if (!w.melee && a.clip === 0 && a.res > 0) {
      setTimeout(() => { if (me.ammo[me.weapon].clip === 0) startReload(); }, 180);
    }
  }

  // =========================================================================
  // Visual FX Helpers (Tracers & Impact Sparks)
  // =========================================================================
  function spawnTracer(ox, oy, oz, ex, ey, ez, color) {
    tracers.push({ ox, oy, oz, ex, ey, ez, life: 0.075, maxLife: 0.075, color });
  }

  function spawnImpactParticles(x, y, z, color, count) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x, y, z,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 1.0 + Math.random() * 3.2,
        vz: (Math.random() - 0.5) * 4.5,
        size: 0.035 + Math.random() * 0.04,
        life: 0.25 + Math.random() * 0.22,
        maxLife: 0.47,
        color,
      });
    }
  }

  // =========================================================================
  // HUD & Radar Helpers
  // =========================================================================
  function updateTeamBadge() {
    myTeamBadgeEl.textContent = me.team === 'CT' ? 'CT 保卫者' : 'T 潜伏者';
    myTeamBadgeEl.style.background = me.team === 'CT' ? 'rgba(46, 125, 210, 0.48)' : 'rgba(224, 85, 42, 0.48)';
    myTeamBadgeEl.style.borderColor = me.team === 'CT' ? 'rgba(99, 179, 237, 0.55)' : 'rgba(246, 135, 85, 0.55)';
  }

  function updateHUD() {
    hpValEl.textContent = Math.max(0, Math.round(me.hp));
    hpBarEl.style.width = `${Math.max(0, Math.min(100, me.hp))}%`;
    hpBarEl.style.background = me.hp > 35 ? 'linear-gradient(90deg, #38a169, #68d391)' : 'linear-gradient(90deg, #c53030, #fc8181)';

    const w = MapData.WEAPONS[me.weapon];
    const a = me.ammo[me.weapon];
    weaponNameEl.textContent = w.name;
    ammoClipEl.textContent = w.melee ? '∞' : a.clip;
    ammoResEl.textContent = (w.melee || w.grenade) ? '' : a.res;

    // Reload key hint state
    if (w.melee || w.grenade) {
      reloadKeyHintEl.innerHTML = '<kbd>F</kbd> 切回武器';
      reloadKeyHintEl.className = 'reload-key-hint';
    } else if (me.reloading) {
      reloadKeyHintEl.innerHTML = '换弹中...';
      reloadKeyHintEl.className = 'reload-key-hint reloading';
    } else if (a.clip < w.magSize && a.res > 0) {
      const low = a.clip <= Math.ceil(w.magSize * 0.3);
      reloadKeyHintEl.innerHTML = low ? '<kbd>R</kbd> 弹药不足·换弹' : '<kbd>R</kbd> 手动换弹';
      reloadKeyHintEl.className = low ? 'reload-key-hint low' : 'reload-key-hint';
    } else {
      reloadKeyHintEl.innerHTML = '<kbd>R</kbd> 手动换弹';
      reloadKeyHintEl.className = 'reload-key-hint';
    }

    document.querySelectorAll('.weapon-slots .slot').forEach((el) => {
      const slot = parseInt(el.dataset.slot, 10);
      const active =
        (slot === 1 && me.weapon === me.primary) ||
        (slot === 2 && me.weapon === 'deagle') ||
        (slot === 3 && me.weapon === 'knife') ||
        (slot === 4 && me.weapon === 'he') ||
        (slot === 5 && me.weapon === 'smoke') ||
        (slot === 6 && me.weapon === 'flash');
      el.classList.toggle('active', active);
      if (slot === 4) el.style.opacity = me.ammo.he.clip > 0 ? '1' : '0.35';
      if (slot === 5) el.style.opacity = me.ammo.smoke.clip > 0 ? '1' : '0.35';
      if (slot === 6) el.style.opacity = me.ammo.flash.clip > 0 ? '1' : '0.35';
    });
  }

  function showBanner(html, durationMs) {
    centerBannerEl.innerHTML = html;
    centerBannerEl.classList.remove('hidden');
    clearTimeout(bannerTimer);
    if (durationMs) {
      bannerTimer = setTimeout(() => centerBannerEl.classList.add('hidden'), durationMs);
    }
  }
  function hideBanner() {
    clearTimeout(bannerTimer);
    centerBannerEl.classList.add('hidden');
  }

  function addKillFeed(msg) {
    const item = document.createElement('div');
    item.className = 'kf-item';
    item.innerHTML =
      `<span class="${msg.killerTeam === 'CT' ? 'kf-ct' : 'kf-t'}">${escapeHtml(msg.killerName)}</span>` +
      `<span class="kf-w">[${escapeHtml(msg.weapon)}]</span>` +
      `<span class="${msg.victimTeam === 'CT' ? 'kf-ct' : 'kf-t'}">${escapeHtml(msg.victimName)}</span>` +
      (msg.headshot ? `<span class="kf-hs">爆头</span>` : '');
    killFeedEl.prepend(item);
    while (killFeedEl.children.length > 5) killFeedEl.lastChild.remove();
    setTimeout(() => item.remove(), 6000);
  }

  function addChatLine(msg) {
    const line = document.createElement('div');
    line.className = 'chat-line' + (msg.system ? ' chat-sys' : '');
    if (msg.system) {
      line.textContent = `[系统] ${msg.text}`;
    } else {
      const cls = msg.team === 'CT' ? 'kf-ct' : 'kf-t';
      line.innerHTML = `<span class="${cls}">${escapeHtml(msg.name)}:</span> ${escapeHtml(msg.text)}`;
    }
    chatLogEl.appendChild(line);
    while (chatLogEl.children.length > 6) chatLogEl.firstChild.remove();
  }

  function renderScoreboard() {
    document.getElementById('sbScoreCT').textContent = scoreCT;
    document.getElementById('sbScoreT').textContent = scoreT;
    const ctRows = [], tRows = [];
    const sorted = [...lastScoreboardData].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    for (const p of sorted) {
      const row = `<tr style="${p.id === me.id ? 'background:rgba(246,173,85,0.16);font-weight:700' : ''}">` +
        `<td>${escapeHtml(p.name)}${p.isBot ? ' <span style="opacity:.5;font-size:11px">[AI]</span>' : ''}</td>` +
        `<td>${p.kills}</td><td>${p.deaths}</td>` +
        `<td style="color:${p.alive ? '#68d391' : '#fc8181'}">${p.alive ? '存活' : '阵亡'}</td></tr>`;
      if (p.team === 'CT') ctRows.push(row);
      else tRows.push(row);
    }
    document.getElementById('sbBodyCT').innerHTML = ctRows.join('');
    document.getElementById('sbBodyT').innerHTML = tRows.join('');
  }

  function drawRadar(now) {
    const w = radarCanvas.width, h = radarCanvas.height;
    radarCtx.clearRect(0, 0, w, h);

    // Map [-15..15] X -> [14..150], [-28..28] Z -> [10..154]
    const toRX = (x) => (x + 15) / 30 * (w - 20) + 10;
    const toRY = (z) => (z + 28) / 56 * (h - 16) + 8;

    // Ship deck outline
    radarCtx.fillStyle = 'rgba(42, 62, 82, 0.65)';
    radarCtx.strokeStyle = 'rgba(130, 180, 225, 0.45)';
    radarCtx.lineWidth = 1.5;
    radarCtx.fillRect(toRX(-14), toRY(-27), toRX(14) - toRX(-14), toRY(27) - toRY(-27));
    radarCtx.strokeRect(toRX(-14), toRY(-27), toRX(14) - toRX(-14), toRY(27) - toRY(-27));

    // Containers & Crates
    for (const b of MapData.boxes) {
      if (b.h > 4.0 || b.y < 0) continue; // skip deck & outer walls
      radarCtx.fillStyle = b.mat === 'crate_wood' ? 'rgba(180, 138, 84, 0.6)' : 'rgba(120, 150, 180, 0.55)';
      const x1 = toRX(b.minX), y1 = toRY(b.minZ);
      radarCtx.fillRect(x1, y1, Math.max(2, toRX(b.maxX) - x1), Math.max(2, toRY(b.maxZ) - y1));
    }

    // Active smoke clouds on radar
    for (const sm of worldSmokes) {
      const grow = Math.min(1, (sm.age || 0) / 1100);
      const fade = Math.min(1, (sm.rem || 0) / 2500);
      radarCtx.fillStyle = `rgba(195, 210, 222, ${(0.55 * grow * fade).toFixed(2)})`;
      radarCtx.beginPath();
      radarCtx.arc(toRX(sm.x), toRY(sm.z), (sm.radius / 30) * (w - 20) * grow, 0, Math.PI * 2);
      radarCtx.fill();
    }

    // Teammates only on radar (never show enemies!)
    for (const rp of remotePlayers.values()) {
      if (!rp.alive || rp.team !== me.team) continue;
      radarCtx.fillStyle = '#4fd1c5';
      radarCtx.beginPath();
      radarCtx.arc(toRX(rp.x), toRY(rp.z), 3.6, 0, Math.PI * 2);
      radarCtx.fill();
    }

    // Self + FOV cone
    const mx = toRX(me.x), my = toRY(me.z);
    radarCtx.fillStyle = 'rgba(246, 224, 94, 0.22)';
    radarCtx.beginPath();
    radarCtx.moveTo(mx, my);
    const dirAngle = Math.atan2(Math.cos(me.yaw), Math.sin(me.yaw));
    radarCtx.arc(mx, my, 24, dirAngle - 0.5, dirAngle + 0.5);
    radarCtx.closePath();
    radarCtx.fill();

    radarCtx.fillStyle = '#f6e05e';
    radarCtx.beginPath();
    radarCtx.arc(mx, my, 4, 0, Math.PI * 2);
    radarCtx.fill();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // 3D Stereo Panning helper (-1 left .. +1 right relative to player view direction)
  function calcStereoPan(wx, wz) {
    const dx = wx - me.x, dz = wz - me.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return 0;
    const rightX = -Math.cos(me.yaw), rightZ = Math.sin(me.yaw);
    return M.clamp((dx * rightX + dz * rightZ) / len, -0.9, 0.9);
  }

  // Detect exact surface beneath player's boots for realistic material footsteps (wood crate vs container vs steel deck)
  function detectFootSurface() {
    if (me.y <= 0.15) return 'deck';
    const hit = MapData.raycastMap(me.x, me.y + 0.12, me.z, 0, -1, 0, 0.45);
    if (hit && hit.box) {
      if (hit.box.mat === 'crate_wood') return 'wood';
      if (hit.box.mat && hit.box.mat.startsWith('container_')) return 'container';
    }
    return 'deck';
  }

  // =========================================================================
  // Main Simulation & Render Loop
  // =========================================================================
  let lastTime = performance.now();
  let lastNetSend = 0;

  function updateLocalPlayer(dt, now) {
    // Reload progress & completion
    if (me.reloading) {
      const prog = M.clamp((now - me.reloadStart) / Math.max(1, me.reloadEnd - me.reloadStart), 0, 1);
      reloadBarFillEl.style.width = `${Math.round(prog * 100)}%`;
      if (now >= me.reloadEnd) {
        const w = MapData.WEAPONS[me.weapon];
        const a = me.ammo[me.weapon];
        const need = w.magSize - a.clip;
        const take = Math.min(need, a.res);
        a.clip += take;
        a.res -= take;
        me.reloading = false;
        reloadBarWrapEl.classList.add('hidden');
        updateHUD();
      }
    }

    // Recoil, equip animation, landing dip, camera shake, flash blind & sway decay
    me.recoil = Math.max(0, me.recoil - dt * 5.4);
    me.equipAmt = Math.max(0, me.equipAmt - dt * 4.5);
    me.landDip = Math.max(0, me.landDip - dt * 5.5);
    cameraShake = Math.max(0, cameraShake - dt * 1.4);
    muzzleStarTimer = Math.max(0, muzzleStarTimer - dt);
    if (flashAlpha > 0) {
      // CS-style plateau at full white followed by smooth visual recovery
      flashAlpha = Math.max(0, flashAlpha - dt * (flashAlpha > 1.0 ? 0.34 : 0.48));
      const vis = Math.min(1, flashAlpha);
      flashOverlayEl.style.opacity = vis.toFixed(3);
      canvas.style.filter = vis > 0.05 ? `brightness(${(1 + vis * 1.6).toFixed(2)}) contrast(${(1 + vis * 0.4).toFixed(2)})` : '';
    } else if (canvas.style.filter) {
      canvas.style.filter = '';
    }
    me.swayX *= Math.pow(0.001, dt);
    me.swayY *= Math.pow(0.001, dt);
    renderer.muzzleLight.intensity = Math.max(0, renderer.muzzleLight.intensity - dt * 36);

    // Check if local player camera is inside any active smoke cloud
    let smokeCover = 0;
    for (const sm of worldSmokes) {
      const grow = Math.min(1, (sm.age || 0) / 1100);
      const fade = Math.min(1, (sm.rem || 0) / 2500);
      const effR = sm.radius * grow;
      const d = Math.hypot(me.x - sm.x, (me.y + me.eyeH) - (sm.y + 1.3), me.z - sm.z);
      if (d < effR) {
        const amt = (1 - d / Math.max(0.1, effR)) * 1.4 * fade;
        if (amt > smokeCover) smokeCover = amt;
      }
    }
    smokeVigEl.style.opacity = Math.min(0.96, smokeCover).toFixed(3);

    if (!inGame || !me.alive) return;

    // Auto-fire
    const w = MapData.WEAPONS[me.weapon];
    if (mouseDown && pointerLocked && w && w.auto) {
      tryFire();
    }

    // Crouch (C toggle OR Ctrl hold) + Left/Right Tactical Lean (Q / E)
    const holdCtrl = !!(keys.ControlLeft || keys.ControlRight);
    const wantCrouch = holdCtrl || me.crouchToggled;
    const prevCrouch = me.crouch;
    me.crouch = wantCrouch;

    // Classic CS Mid-Air Crouch-Jump Leg Tuck! (Tucking legs mid-air lifts feet +0.34m to vault tall boxes/containers)
    if (!me.grounded && me.crouch && !prevCrouch && !me.airCrouched) {
      me.y += 0.34;
      me.eyeH -= 0.34;
      me.airCrouched = true;
    }
    if (me.grounded) me.airCrouched = false;

    const targetEye = me.crouch ? 1.12 : 1.62;
    me.eyeH += (targetEye - me.eyeH) * Math.min(1, dt * 14);

    // Smooth Q (Left Lean = -1) / E (Right Lean = +1) with wall-clip prevention
    const wantLean = pointerLocked ? ((keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0)) : 0;
    me.lean += (wantLean - me.lean) * Math.min(1, dt * 13);
    if (Math.abs(me.lean) < 0.005) me.lean = 0;

    const leanRightX = -Math.cos(me.yaw), leanRightZ = Math.sin(me.yaw);
    let leanDist = me.lean * 0.46;
    if (Math.abs(leanDist) > 0.01) {
      const sign = Math.sign(leanDist);
      const wallHit = MapData.raycastMap(me.x, me.y + me.eyeH, me.z, leanRightX * sign, 0, leanRightZ * sign, Math.abs(leanDist) + 0.24);
      if (wallHit) leanDist = sign * Math.max(0, wallHit.dist - 0.24);
    }
    me.leanOffsetX = leanRightX * leanDist;
    me.leanOffsetZ = leanRightZ * leanDist;

    // Live posture + lean HUD indicator
    const isLeaning = Math.abs(me.lean) > 0.25;
    postureBadgeEl.classList.toggle('crouching', me.crouch || isLeaning);
    if (me.lean < -0.25) postureBadgeEl.innerHTML = '<kbd>Q</kbd> 左探头' + (me.crouch ? '·蹲' : '');
    else if (me.lean > 0.25) postureBadgeEl.innerHTML = '<kbd>E</kbd> 右探头' + (me.crouch ? '·蹲' : '');
    else if (!me.grounded && me.crouch) postureBadgeEl.innerHTML = '<kbd>空格</kbd>+<kbd>Ctrl</kbd> 蹲跳中';
    else postureBadgeEl.innerHTML = me.crouch ? '<kbd>C</kbd>/<kbd>Ctrl</kbd> 下蹲中' : '<kbd>C</kbd>/<kbd>Q</kbd><kbd>E</kbd> 站立';

    // WASD Movement
    let fwd = 0, strafe = 0;
    if (pointerLocked) {
      if (keys.KeyW) fwd += 1;
      if (keys.KeyS) fwd -= 1;
      if (keys.KeyD) strafe += 1;
      if (keys.KeyA) strafe -= 1;
    }

    const fwdX = Math.sin(me.yaw), fwdZ = Math.cos(me.yaw);
    const rightX = -Math.cos(me.yaw), rightZ = Math.sin(me.yaw);

    let mx = fwdX * fwd + rightX * strafe;
    let mz = fwdZ * fwd + rightZ * strafe;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 0.001) { mx /= mLen; mz /= mLen; }

    // Weapon-specific CS movement speeds + crisp counter-strafing ground friction
    let maxSpeed = 5.75;
    if (me.weapon === 'knife' || (w && w.grenade)) maxSpeed = 6.75;
    else if (me.weapon === 'p90') maxSpeed = 6.25;
    else if (me.weapon === 'deagle') maxSpeed = 6.15;
    else if (me.weapon === 'awp' || me.weapon === 'rpg') maxSpeed = 4.95;
    if (me.crouch) maxSpeed = 2.85;
    else if (keys.ShiftLeft || keys.ShiftRight) maxSpeed = 3.25;
    else if (me.zoomStage > 0) maxSpeed = w && w.scopeStyle === 'sniper' ? 2.95 : 4.1;

    // Smooth FOV & ADS interpolation
    const targetFov = (me.zoomStage > 0 && w && w.zoomLevels[me.zoomStage - 1])
      ? w.zoomLevels[me.zoomStage - 1].fov
      : 74;
    me.currentFov += (targetFov - me.currentFov) * Math.min(1, dt * 16);
    const targetAds = (me.zoomStage > 0 && w && w.scopeStyle === 'ads') ? 1 : 0;
    me.adsAmt += (targetAds - me.adsAmt) * Math.min(1, dt * 16);

    // Crisp CS counter-strafing acceleration & stopping friction
    const accel = me.grounded ? (mLen > 0.01 ? 15.5 : 18.0) : 2.6;
    me.vx += (mx * maxSpeed - me.vx) * Math.min(1, accel * dt);
    me.vz += (mz * maxSpeed - me.vz) * Math.min(1, accel * dt);

    // Jump & Classic CS Crouch-Jump (holding Ctrl/C + Space gives extra vault clearance!)
    if (pointerLocked && keys.Space && me.grounded) {
      me.vy = me.crouch ? 8.35 : 7.55;
      me.grounded = false;
      if (me.crouch) me.airCrouched = true;
    }

    // Gravity + AABB collision with Transport Ship + landing dip & sound
    const prevVy = me.vy;
    me.vy -= 21.5 * dt;
    const playerH = me.crouch ? 1.25 : 1.78;
    const vel = { x: me.vx, y: me.vy, z: me.vz };
    me.grounded = MapData.resolvePlayerMove(me, vel, 0.36, playerH, dt);
    me.vx = vel.x; me.vy = vel.y; me.vz = vel.z;

    if (me.grounded && !me.wasGrounded && prevVy < -3.5) {
      me.landDip = Math.min(1.0, Math.abs(prevVy) / 10.0);
      sound.playFootstep(detectFootSurface(), true);
    }
    me.wasGrounded = me.grounded;

    // Smooth 3D stair vertical interpolation + subtle lateral strafe camera banking
    me.smoothY += (me.y - me.smoothY) * Math.min(1, dt * (me.grounded ? 18 : 28));
    const targetStrafeRoll = (pointerLocked ? ((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0)) : 0) * 0.026;
    me.strafeRoll += (targetStrafeRoll - me.strafeRoll) * Math.min(1, dt * 10);

    if (me.y < -1.5) {
      me.y = 0.05; me.smoothY = 0.05; me.vy = 0;
    }

    // Walk bob & surface-aware footsteps
    const hSpeed = Math.hypot(me.vx, me.vz);
    if (me.grounded && hSpeed > 0.8) {
      me.bobPhase += dt * (me.crouch ? 6.5 : 10.5);
      me.stepTimer -= dt;
      if (me.stepTimer <= 0 && !keys.ShiftLeft && !me.crouch) {
        sound.playFootstep(detectFootSurface(), false);
        me.stepTimer = 0.40;
      }
    }

    // Dynamic crosshair spread expansion
    const gap = Math.round(5 + Math.min(16, hSpeed * 1.4 + me.recoil * 18));
    crosshairEl.querySelector('.ch-top').style.bottom = gap + 'px';
    crosshairEl.querySelector('.ch-bottom').style.top = gap + 'px';
    crosshairEl.querySelector('.ch-left').style.right = gap + 'px';
    crosshairEl.querySelector('.ch-right').style.left = gap + 'px';

    // Network position sync (20 Hz)
    if (now - lastNetSend > 50 && joined) {
      lastNetSend = now;
      net.send({
        type: 'move',
        x: me.x, y: me.y, z: me.z,
        yaw: me.yaw, pitch: me.pitch,
        crouch: me.crouch, lean: me.lean, weapon: me.weapon,
      });
    }
  }

  function updateRemotePlayersAndFX(dt) {
    const smooth = Math.min(1, dt * 14);
    for (const rp of remotePlayers.values()) {
      const dx = rp.tx - rp.x;
      const dz = rp.tz - rp.z;
      rp.moveSpeed = Math.min(1, Math.hypot(dx, dz) * 4.5);
      rp.x += dx * smooth;
      rp.y += (rp.ty - rp.y) * smooth;
      rp.z += dz * smooth;
      rp.yaw = M.lerpAngle(rp.yaw, rp.tyaw, smooth);
      rp.pitch = M.lerp(rp.pitch, rp.tpitch, smooth);
      rp.lean = M.lerp(rp.lean || 0, rp.tlean || 0, smooth);
      if (rp.flashTimer > 0) rp.flashTimer = Math.max(0, rp.flashTimer - dt);
    }

    for (let i = tracers.length - 1; i >= 0; i--) {
      tracers[i].life -= dt;
      if (tracers[i].life <= 0) tracers.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += (p.dark ? 0.9 : -13.5) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      // Brass shell casings bounce off ship deck; blood droplets splatter onto deck!
      if (p.shell && p.y < 0.02) {
        p.y = 0.02;
        p.vy = -p.vy * 0.45;
        p.vx *= 0.65;
        p.vz *= 0.65;
      } else if (p.blood && p.y <= 0.02) {
        if (Math.random() < 0.28) addBloodDecal(p.x, 0.01, p.z, 0, 1, 0, 0.36 + Math.random() * 0.34);
        particles.splice(i, 1);
      }
    }
    for (let i = 0; i < bloodDecals.length; i++) {
      bloodDecals[i].age += dt;
    }
  }

  function hideViewmodelCheck() {
    const curW = MapData.WEAPONS[me.weapon];
    return !!(me.zoomStage > 0 && curW && curW.scopeStyle && curW.scopeStyle !== 'ads');
  }

  const fxMat = M.mat4();
  let fpsFrames = 0;
  let fpsLastCheck = performance.now();

  function renderFrame(now) {
    requestAnimationFrame(renderFrame);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const timeSec = now * 0.001;

    updateLocalPlayer(dt, now);
    updateRemotePlayersAndFX(dt);

    // 1. Camera Selection (computed before passes for distance LOD + tactical lean offset & roll)
    let camPos, camYaw, camPitch, fovDeg, camRoll = 0;
    if (inGame) {
      const hSpd = Math.hypot(me.vx, me.vz);
      const bobAmt = me.grounded ? Math.min(1, hSpd / 5.5) : 0;
      const headBobY = Math.sin(me.bobPhase * 2.0) * 0.032 * bobAmt;
      const headBobX = Math.cos(me.bobPhase) * 0.018 * bobAmt;
      const rX = -Math.cos(me.yaw), rZ = Math.sin(me.yaw);
      const shakeX = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.25 : 0;
      const shakeY = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.25 : 0;
      camPos = [
        me.x + me.leanOffsetX + rX * headBobX + shakeX,
        me.smoothY + me.eyeH + headBobY - me.landDip * 0.14 - Math.abs(me.lean) * 0.08 + shakeY,
        me.z + me.leanOffsetZ + rZ * headBobX,
      ];
      camYaw = me.yaw + shakeX * 0.3;
      camPitch = me.pitch + shakeY * 0.3;
      fovDeg = me.currentFov;
      camRoll = me.lean * 0.16 + me.strafeRoll;
    } else {
      const a = timeSec * 0.16;
      camPos = [Math.sin(a) * 24, 11.5 + Math.sin(a * 1.7) * 1.5, Math.cos(a) * 26];
      camYaw = Math.atan2(-camPos[0], -camPos[2]);
      camPitch = -0.34;
      fovDeg = 64;
    }

    // 2. Shadow Map Pass (1 static mega-batch draw call + dynamic soldiers/grenades)
    renderer.beginShadowPass();
    renderer.drawStaticShadows();
    for (const rp of remotePlayers.values()) {
      window.ProceduralModels.renderCharacter(renderer, rp, timeSec, true);
    }
    for (const g of worldGrenades) {
      window.ProceduralModels.renderWorldGrenade(renderer, g, timeSec, true);
    }
    for (const rk of worldRockets) {
      window.ProceduralModels.renderWorldRocket(renderer, rk, true);
    }
    renderer.endShadowPass();

    // 3. Main PBR Lit Pass (Sky + Ocean + Batched Transport Ship + LOD Articulated Soldiers)
    renderer.beginMainPass(camPos, camYaw, camPitch, fovDeg, timeSec, camRoll);
    renderer.drawStaticWorld();
    for (const rp of remotePlayers.values()) {
      const dist = Math.hypot(rp.x - camPos[0], rp.z - camPos[2]);
      window.ProceduralModels.renderCharacter(renderer, rp, timeSec, false, dist);
    }
    for (const g of worldGrenades) {
      window.ProceduralModels.renderWorldGrenade(renderer, g, timeSec, false);
    }
    for (const rk of worldRockets) {
      window.ProceduralModels.renderWorldRocket(renderer, rk, false);
      // Emit blazing exhaust smoke & orange sparks behind flying RPG warhead!
      particles.push({
        x: rk.x, y: rk.y, z: rk.z,
        vx: (Math.random() - 0.5) * 0.8, vy: 0.35 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.8,
        size: 0.42, life: 0.55, maxLife: 0.55, color: [0.76, 0.78, 0.82], dark: true,
      });
      particles.push({
        x: rk.x, y: rk.y, z: rk.z,
        vx: (Math.random() - 0.5) * 1.4, vy: (Math.random() - 0.5) * 1.4, vz: (Math.random() - 0.5) * 1.4,
        size: 0.14, life: 0.14, maxLife: 0.14, color: [1.0, 0.65, 0.18],
      });
      renderer.muzzleLight.pos = [rk.x, rk.y, rk.z];
      renderer.muzzleLight.intensity = Math.max(renderer.muzzleLight.intensity, 6.5);
    }

    // 4. Additive FX Pass (Traveling Bullet Tracers & Sparks)
    if (tracers.length > 0 || particles.length > 0 || muzzleStarTimer > 0) {
      renderer.beginFXPass(false);
      // High-speed traveling bullet tracer slug (streaks forward along trajectory!)
      for (const tr of tracers) {
        const prog = 1 - (tr.life / tr.maxLife);
        const dx = tr.ex - tr.ox, dy = tr.ey - tr.oy, dz = tr.ez - tr.oz;
        const totalLen = Math.hypot(dx, dy, dz);
        const segLen = Math.min(totalLen, Math.max(2.4, totalLen * 0.35));
        const headT = Math.min(1, prog * 1.35 + 0.15);
        const tailT = Math.max(0, headT - segLen / Math.max(0.1, totalLen));
        const midT = (headT + tailT) * 0.5;
        const mx = tr.ox + dx * midT;
        const my = tr.oy + dy * midT;
        const mz = tr.oz + dz * midT;
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, Math.hypot(dx, dz) || 0.001);
        M.fromTRS(fxMat, mx, my, mz, pitch, yaw, 0, 0.022, 0.022, (headT - tailT) * totalLen);
        const alpha = (tr.life / tr.maxLife) * 0.92;
        renderer.drawFXBox(fxMat, [tr.color[0], tr.color[1], tr.color[2], alpha], 'box');
      }
      for (const p of particles) {
        if (p.dark || p.blood) continue;
        if (p.shell) {
          M.fromTRS(fxMat, p.x, p.y, p.z, timeSec * 18, timeSec * 14, 0, 0.016, 0.016, 0.048);
          renderer.drawFXBox(fxMat, [p.color[0], p.color[1], p.color[2], 0.95]);
        } else {
          const s = p.size * (p.life / p.maxLife);
          M.fromTRS(fxMat, p.x, p.y, p.z, 0, 0, 0, s, s, s);
          renderer.drawFXBox(fxMat, [p.color[0], p.color[1], p.color[2], p.life / p.maxLife]);
        }
      }
      renderer.endFXPass();
    }

    // 4a-bis. World-Space Procedural Starburst Muzzle Flashes on Firing Soldiers
    let anyRemoteFlash = false;
    for (const rp of remotePlayers.values()) { if (rp.flashTimer > 0 && rp.alive) { anyRemoteFlash = true; break; } }
    if (anyRemoteFlash) {
      renderer.beginFlashPass(false);
      for (const rp of remotePlayers.values()) {
        if (!rp.alive || !(rp.flashTimer > 0)) continue;
        const fy = rp.y + (rp.crouch ? 0.98 : 1.32);
        const fx = rp.x + Math.sin(rp.yaw) * 0.95 - Math.cos(rp.yaw) * 0.14;
        const fz = rp.z + Math.cos(rp.yaw) * 0.95 + Math.sin(rp.yaw) * 0.14;
        const silenced = rp.weapon === 'm4a1';
        const sz = silenced ? 0.24 : (rp.weapon === 'awp' || rp.weapon === 'rpg' ? 0.62 : 0.44);
        renderer.drawMuzzleFlash(fx, fy, fz, sz, rp.flashSeed * 2.1, rp.flashSeed, Math.min(1, rp.flashTimer / 0.045), silenced);
      }
      renderer.endFlashPass();
    }

    // 4b. Alpha-Blended Bullet Decals & Velocity-Stretched Airborne Blood Streaks
    const hasBloodDrops = particles.some((p) => p.blood);
    if (decals.length > 0 || hasBloodDrops) {
      renderer.beginFXPass(true);
      for (const dec of decals) {
        const sx = Math.abs(dec.nx) > 0.5 ? 0.01 : 0.09;
        const sy = Math.abs(dec.ny) > 0.5 ? 0.01 : 0.09;
        const sz = Math.abs(dec.nz) > 0.5 ? 0.01 : 0.09;
        M.fromTRS(fxMat, dec.x, dec.y, dec.z, 0, 0, 0, sx, sy, sz);
        renderer.drawFXBox(fxMat, [0.06, 0.06, 0.07, 0.82], 'box');
      }
      for (const p of particles) {
        if (!p.blood) continue;
        const ratio = p.life / p.maxLife;
        const spd = Math.hypot(p.vx, p.vy, p.vz);
        const yaw = Math.atan2(p.vx, p.vz);
        const pitch = -Math.atan2(p.vy, Math.hypot(p.vx, p.vz) || 0.001);
        const w = p.size * (0.18 + 0.14 * ratio);
        const len = p.size * (1.1 + Math.min(2.0, spd * 0.26));
        M.fromTRS(fxMat, p.x, p.y, p.z, pitch, yaw, 0, w, w, len);
        renderer.drawFXBox(fxMat, [p.color[0] * 0.85, p.color[1], p.color[2], Math.min(0.88, ratio * 1.15)], 'sphere');
      }
      renderer.endFXPass();
    }

    // 4b-bis. Realistic Procedural Textured Blood Splatters on Walls, Containers, Crates & Deck!
    if (bloodDecals.length > 0) {
      renderer.beginDecalPass(camPos);
      for (let i = 0; i < bloodDecals.length; i++) {
        const bd = bloodDecals[i];
        // Fresh arterial red darkens naturally slightly as it dries over 12 seconds
        const dry = Math.min(1, (bd.age || 0) / 14);
        const tint = [1.0 - dry * 0.28, 1.0 - dry * 0.35, 1.0 - dry * 0.30];
        renderer.drawBloodDecal(bd.x, bd.y, bd.z, bd.nx, bd.ny, bd.nz, bd.size, bd.rot, bd.variant, 0.94, tint);
      }
      renderer.endDecalPass();
    }

    // 4c. Volumetric FBM Billboard Smoke Pass (Organic Turbulent Clouds + Explosion/RPG Smoke!)
    const hasDarkParticles = particles.some((p) => p.dark);
    if (worldSmokes.length > 0 || hasDarkParticles) {
      // Collect all smoke puffs and sort back-to-front by distance from camera for crisp volumetric depth!
      const puffs = [];
      for (const p of particles) {
        if (!p.dark) continue;
        const ratio = p.life / p.maxLife;
        const dx = p.x - camPos[0], dy = p.y - camPos[1], dz = p.z - camPos[2];
        puffs.push({
          x: p.x, y: p.y, z: p.z,
          size: p.size * (1.85 - ratio * 0.75),
          rot: p.x * 1.7 + timeSec * 0.4,
          seed: (p.x * 3.1 + p.z * 2.3) % 19,
          alpha: ratio * 0.72,
          tint: p.color,
          d2: dx * dx + dy * dy + dz * dz,
        });
      }

      // 22-puff organic volumetric smoke dome per smoke grenade
      const SMOKE_DOME = [
        [ 0.0, 1.35,  0.0, 2.9], [ 0.0, 2.45,  0.0, 2.5], [ 0.0, 0.65,  0.0, 2.6],
        [-1.6, 1.15,  0.8, 2.4], [ 1.6, 1.20, -0.8, 2.4], [ 0.8, 1.15,  1.6, 2.4], [-0.8, 1.20, -1.6, 2.4],
        [-2.2, 0.95, -1.0, 2.2], [ 2.2, 1.00,  1.0, 2.2], [ 1.1, 0.95, -2.2, 2.2], [-1.1, 1.00,  2.2, 2.2],
        [-1.2, 2.15,  1.0, 2.2], [ 1.2, 2.20, -1.0, 2.2], [ 1.0, 2.15,  1.2, 2.2], [-1.0, 2.20, -1.2, 2.2],
        [-2.6, 1.10,  0.2, 2.0], [ 2.6, 1.10, -0.2, 2.0], [ 0.2, 1.10,  2.6, 2.0], [-0.2, 1.10, -2.6, 2.0],
        [ 0.5, 2.95, -0.4, 2.0], [-0.5, 2.90,  0.5, 2.0], [ 0.0, 1.75,  0.0, 2.8],
      ];
      const smokeTint = [0.92, 0.94, 0.96];
      for (const sm of worldSmokes) {
        const grow = Math.min(1, (sm.age || 0) / 1350);
        const easeGrow = 1 - Math.pow(1 - grow, 2.4);
        const fade = Math.min(1, (sm.rem || 0) / 2800);
        const baseAlpha = 0.86 * easeGrow * fade;
        if (baseAlpha <= 0.01) continue;
        for (let k = 0; k < SMOKE_DOME.length; k++) {
          const po = SMOKE_DOME[k];
          const swirl = timeSec * (0.28 + (k % 4) * 0.06) + k * 1.618;
          const bx = sm.x + po[0] * easeGrow + Math.sin(swirl) * 0.26;
          const by = sm.y + po[1] * easeGrow + Math.cos(swirl * 0.7) * 0.14;
          const bz = sm.z + po[2] * easeGrow + Math.cos(swirl) * 0.26;
          const dx = bx - camPos[0], dy = by - camPos[1], dz = bz - camPos[2];
          puffs.push({
            x: bx, y: by, z: bz,
            size: po[3] * (0.45 + 0.55 * easeGrow),
            rot: k * 0.9 + timeSec * (k % 2 ? 0.18 : -0.15),
            seed: k * 2.31,
            alpha: baseAlpha,
            tint: smokeTint,
            d2: dx * dx + dy * dy + dz * dz,
          });
        }
      }

      puffs.sort((a, b) => b.d2 - a.d2);
      renderer.beginSmokePass(camPos, timeSec);
      for (let i = 0; i < puffs.length; i++) {
        const pf = puffs[i];
        renderer.drawSmokePuff(pf.x, pf.y, pf.z, pf.size, pf.rot, pf.seed, pf.alpha, pf.tint);
      }
      renderer.endSmokePass();
    }

    // 5. First-Person 3D Weapon Viewmodel Pass (hidden when inside full optic overlay)
    const hideViewmodel = hideViewmodelCheck();
    if (inGame && me.alive && !hideViewmodel) {
      renderer.beginViewmodelPass(camYaw, camPitch, 62);
      const reloadProgress = me.reloading
        ? M.clamp((now - me.reloadStart) / Math.max(1, me.reloadEnd - me.reloadStart), 0, 1)
        : 0;
      window.ProceduralModels.renderViewmodel(renderer, me.weapon, {
        team: me.team,
        bobPhase: me.bobPhase,
        moveAmt: me.grounded ? Math.min(1, Math.hypot(me.vx, me.vz) / 6.0) : 0,
        swayX: me.swayX,
        swayY: me.swayY,
        recoil: me.recoil,
        reloading: me.reloading,
        reloadProgress,
        adsAmt: me.adsAmt,
        equipAmt: me.equipAmt,
        landDip: me.landDip,
        clip: me.ammo[me.weapon] ? me.ammo[me.weapon].clip : 1,
        heavyStab: lastKnifeHeavy,
      });

      // Exact barrel-locked First-Person Procedural Starburst Muzzle Flash!
      if (muzzleStarTimer > 0) {
        const MUZZLE_OFFSETS = {
          m4a1:    [0.215, -0.175, -1.24, 0.15, true],
          ak47:    [0.215, -0.185, -1.16, 0.28, false],
          awp:     [0.215, -0.170, -1.36, 0.36, false],
          p90:     [0.215, -0.180, -0.82, 0.21, false],
          shotgun: [0.215, -0.170, -1.18, 0.38, false],
          rpg:     [0.235, -0.145, -1.35, 0.46, false],
          deagle:  [0.200 * (1 - me.adsAmt), -0.155 + me.adsAmt * 0.125, -0.76, 0.26, false],
        };
        const mo = MUZZLE_OFFSETS[me.weapon];
        if (mo) {
          const intensity = Math.min(1, muzzleStarTimer / 0.032);
          renderer.beginFlashPass(true);
          renderer.drawMuzzleFlash(mo[0] + me.swayX, mo[1] + me.swayY, mo[2], mo[3] * (0.85 + 0.3 * intensity), muzzleFlashRot, muzzleFlashSeed, intensity, mo[4]);
          renderer.endFlashPass();
        }
      }
    }

    // 6. Radar Minimap & Live FPS/Draw-Call Counter
    if (inGame) {
      drawRadar(now);
      fpsFrames++;
      if (now - fpsLastCheck >= 500) {
        const fps = Math.round((fpsFrames * 1000) / (now - fpsLastCheck));
        perfBadgeEl.textContent = `${fps} FPS · ${renderer.drawCalls} DC`;
        fpsFrames = 0;
        fpsLastCheck = now;
      }
    }
  }

  requestAnimationFrame(renderFrame);
})();
