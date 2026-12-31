'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const ShipMap = require('./public/js/map.js');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const WIN_SCORE = 40;
const TICK_RATE = 20; // 20 Hz state broadcast & bot simulation

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ============================================================================
// Minimal Zero-Dependency RFC 6455 WebSocket Server
// ============================================================================
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WSClient {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.onMessage = null;
    this.onClose = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._cleanup());
    socket.on('error', () => this._cleanup());
  }

  _cleanup() {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) this.onClose();
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (this.buffer.length < totalLen) return;

      let payload = this.buffer.subarray(offset + maskLen, totalLen);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ mask[i & 3];
        }
        payload = unmasked;
      }

      this.buffer = this.buffer.subarray(totalLen);

      if (opcode === 0x8) {
        // Close
        this.close();
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        this._sendRaw(0xA, payload);
      } else if (opcode === 0x1) {
        // Text frame
        if (this.onMessage) {
          try {
            this.onMessage(payload.toString('utf8'));
          } catch (e) {
            // ignore malformed message
          }
        }
      }
    }
  }

  _sendRaw(opcode, dataBuf) {
    if (this.closed || this.socket.destroyed) return;
    const len = dataBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, dataBuf]));
    } catch (e) {
      this._cleanup();
    }
  }

  send(obj) {
    if (this.closed) return;
    const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
    this._sendRaw(0x1, Buffer.from(str, 'utf8'));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this._sendRaw(0x8, Buffer.alloc(0));
      this.socket.end();
    } catch (e) {}
    if (this.onClose) this.onClose();
  }
}

// ============================================================================
// Game State & Match Management
// ============================================================================
let nextEntityId = 1;
const clients = new Map(); // id -> WSClient
const players = new Map(); // id -> player state (humans + bots)
const grenades = [];       // active flying/bouncing grenades
const smokes = [];         // active smoke clouds { id, x, y, z, radius, createdAt, until }

const match = {
  scoreCT: 0,
  scoreT: 0,
  winScore: WIN_SCORE,
  botsPerTeam: 3,
  roundOver: false,
  roundResetAt: 0,
};

const BOT_NAMES_CT = ['Alpha-01', 'Ghost-CT', 'Viper-CT', 'Eagle-CT', 'Frost-CT'];
const BOT_NAMES_T = ['Cobra-T', 'Reaper-T', 'Nomad-T', 'Jackal-T', 'Blaze-T'];
const BOT_WEAPONS = ['m4a1', 'ak47', 'ak47', 'deagle', 'awp'];

function getSpawnPoint(team) {
  const list = ShipMap.spawns[team] || ShipMap.spawns.CT;
  // Pick spawn farthest from enemies or random
  let best = list[Math.floor(Math.random() * list.length)];
  let bestScore = -1e9;
  for (const sp of list) {
    let minEnemyDist = 999;
    let minMateDist = 999;
    for (const p of players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - sp.x, p.z - sp.z);
      if (p.team !== team && d < minEnemyDist) minEnemyDist = d;
      if (p.team === team && d < minMateDist) minMateDist = d;
    }
    const score = minEnemyDist + Math.min(minMateDist, 4) * 3 + Math.random() * 2;
    if (score > bestScore) {
      bestScore = score;
      best = sp;
    }
  }
  return { x: best.x, y: best.y, z: best.z, yaw: best.yaw };
}

function createPlayerState(id, name, team, isBot) {
  const sp = getSpawnPoint(team);
  return {
    id,
    name: name || (team === 'CT' ? '保卫者' : '潜伏者'),
    team,
    isBot: !!isBot,
    x: sp.x,
    y: sp.y,
    z: sp.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: sp.yaw,
    pitch: 0,
    crouch: false,
    hp: 100,
    alive: true,
    weapon: team === 'CT' ? 'm4a1' : 'ak47',
    kills: 0,
    deaths: 0,
    respawnAt: 0,
    spawnProtectUntil: Date.now() + 1800,
    // Bot AI fields
    wpIndex: Math.floor(Math.random() * ShipMap.waypoints.length),
    nextFireAt: 0,
    nextNadeAt: Date.now() + 8000 + Math.random() * 12000,
    blindUntil: 0,
    strafeDir: Math.random() < 0.5 ? -1 : 1,
    strafeSwitchAt: 0,
    stuckTimer: 0,
    lastX: sp.x,
    lastZ: sp.z,
  };
}

function broadcast(msg, excludeId) {
  const raw = JSON.stringify(msg);
  for (const [cid, client] of clients.entries()) {
    if (cid !== excludeId) client.send(raw);
  }
}

function respawnPlayer(p) {
  const sp = getSpawnPoint(p.team);
  p.x = sp.x;
  p.y = sp.y;
  p.z = sp.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
  p.yaw = sp.yaw;
  p.pitch = 0;
  p.crouch = false;
  p.hp = 100;
  p.alive = true;
  p.respawnAt = 0;
  p.spawnProtectUntil = Date.now() + 1600;
  if (p.isBot) {
    p.weapon = BOT_WEAPONS[Math.floor(Math.random() * BOT_WEAPONS.length)];
    p.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length);
  }
  broadcast({
    type: 'respawn',
    id: p.id,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    hp: p.hp,
  });
}

function syncBots() {
  // Maintain match.botsPerTeam bots per team (reduces bots automatically if many humans join)
  for (const team of ['CT', 'T']) {
    const teamHumans = [];
    const teamBots = [];
    for (const p of players.values()) {
      if (p.team === team) {
        if (p.isBot) teamBots.push(p);
        else teamHumans.push(p);
      }
    }
    const desiredTotal = Math.max(match.botsPerTeam, 0);
    const targetBots = Math.max(0, desiredTotal - Math.max(0, teamHumans.length - 1));
    // If botsPerTeam is 0, no bots at all
    const finalTarget = match.botsPerTeam === 0 ? 0 : targetBots;

    while (teamBots.length < finalTarget) {
      const id = 'bot_' + (nextEntityId++);
      const names = team === 'CT' ? BOT_NAMES_CT : BOT_NAMES_T;
      const name = names[teamBots.length % names.length];
      const bot = createPlayerState(id, name, team, true);
      bot.weapon = team === 'CT' ? (teamBots.length === 2 ? 'awp' : 'm4a1') : (teamBots.length === 2 ? 'awp' : 'ak47');
      players.set(id, bot);
      teamBots.push(bot);
    }
    while (teamBots.length > finalTarget) {
      const b = teamBots.pop();
      players.delete(b.id);
    }
  }
}

function resetMatch() {
  match.scoreCT = 0;
  match.scoreT = 0;
  match.roundOver = false;
  grenades.length = 0;
  smokes.length = 0;
  for (const p of players.values()) {
    p.kills = 0;
    p.deaths = 0;
    respawnPlayer(p);
  }
  broadcast({ type: 'match_reset', scoreCT: 0, scoreT: 0 });
}

// ============================================================================
// Grenades (HE Frag & Smoke) Physics + Explosion + Smoke Occlusion
// ============================================================================
function spawnGrenade(thrower, kind, ox, oy, oz, dx, dy, dz, power) {
  if (!thrower || !thrower.alive || match.roundOver) return;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  dx /= len; dy /= len; dz /= len;

  const validKind = kind === 'smoke' ? 'smoke' : (kind === 'flash' ? 'flash' : 'he');
  const speed = power === 'lob' ? 9.5 : 17.5;
  const now = Date.now();
  const fuse = validKind === 'flash' ? 1450 : (validKind === 'smoke' ? 1650 : 2100);
  const g = {
    id: 'g_' + (nextEntityId++),
    kind: validKind,
    ownerId: thrower.id,
    ownerName: thrower.name,
    ownerTeam: thrower.team,
    x: ox + dx * 0.45,
    y: oy + dy * 0.45,
    z: oz + dz * 0.45,
    vx: dx * speed,
    vy: dy * speed + (power === 'lob' ? 2.4 : 4.2),
    vz: dz * speed,
    detonateAt: now + fuse,
    bounced: false,
  };
  grenades.push(g);
}

function stepGrenadeBounce(g, dt) {
  const r = 0.12;
  let hitWall = false;

  // X axis
  g.x += g.vx * dt;
  for (const b of ShipMap.boxes) {
    if (g.y + r > b.minY && g.y - r < b.maxY && g.z + r > b.minZ && g.z - r < b.maxZ && g.x + r > b.minX && g.x - r < b.maxX) {
      g.x = g.vx > 0 ? b.minX - r : b.maxX + r;
      g.vx = -g.vx * 0.52;
      hitWall = true;
    }
  }
  // Z axis
  g.z += g.vz * dt;
  for (const b of ShipMap.boxes) {
    if (g.y + r > b.minY && g.y - r < b.maxY && g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ) {
      g.z = g.vz > 0 ? b.minZ - r : b.maxZ + r;
      g.vz = -g.vz * 0.52;
      hitWall = true;
    }
  }
  // Y axis
  g.vy -= 18.5 * dt;
  g.y += g.vy * dt;
  for (const b of ShipMap.boxes) {
    if (g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ && g.y + r > b.minY && g.y - r < b.maxY) {
      if (g.vy < 0) {
        g.y = b.maxY + r;
        if (Math.abs(g.vy) > 1.4) hitWall = true;
        g.vy = -g.vy * 0.42;
        if (Math.abs(g.vy) < 0.7) g.vy = 0;
        g.vx *= 0.78;
        g.vz *= 0.78;
      } else {
        g.y = b.minY - r;
        g.vy = -g.vy * 0.45;
        hitWall = true;
      }
    }
  }
  if (hitWall) {
    broadcast({ type: 'grenade_bounce', x: g.x, y: g.y, z: g.z });
  }
}

function detonateHE(g) {
  const radius = 7.2;
  broadcast({ type: 'explode', x: g.x, y: g.y, z: g.z, radius });

  const owner = players.get(g.ownerId);
  for (const target of players.values()) {
    if (!target.alive) continue;
    // Friendly fire off (except reduced self-damage)
    const isSelf = target.id === g.ownerId;
    if (!isSelf && target.team === g.ownerTeam) continue;
    if (Date.now() < target.spawnProtectUntil) continue;

    const ty = target.y + (target.crouch ? 0.7 : 1.0);
    const dx = target.x - g.x;
    const dy = ty - g.y;
    const dz = target.z - g.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > radius) continue;

    // Cover check: if blocked by a solid container, reduce blast damage sharply
    let coverMult = 1.0;
    if (dist > 0.35) {
      const wall = ShipMap.raycastMap(g.x, g.y + 0.15, g.z, dx / dist, dy / dist, dz / dist, dist - 0.25);
      if (wall) coverMult = 0.22;
    }

    const falloff = 1 - (dist / radius);
    const rawDmg = Math.round(112 * falloff * coverMult * (isSelf ? 0.55 : 1.0));
    if (rawDmg <= 0) continue;

    target.hp = Math.max(0, target.hp - rawDmg);
    const victimClient = clients.get(target.id);
    if (victimClient) {
      victimClient.send({ type: 'damaged', hp: target.hp, fromX: g.x, fromZ: g.z, damage: rawDmg, headshot: false });
    }
    if (!isSelf) {
      const ownerClient = clients.get(g.ownerId);
      if (ownerClient) {
        ownerClient.send({ type: 'hit_confirm', targetId: target.id, damage: rawDmg, headshot: false, killed: target.hp <= 0 });
      }
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.deaths++;
      target.respawnAt = Date.now() + 3500;
      if (!isSelf && owner) {
        owner.kills++;
        if (g.ownerTeam === 'CT') match.scoreCT++;
        else match.scoreT++;
      }
      broadcast({
        type: 'kill',
        killerId: g.ownerId,
        killerName: g.ownerName,
        killerTeam: g.ownerTeam,
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weapon: '手雷',
        headshot: false,
        scoreCT: match.scoreCT,
        scoreT: match.scoreT,
      });

      if (match.scoreCT >= match.winScore || match.scoreT >= match.winScore) {
        match.roundOver = true;
        match.roundResetAt = Date.now() + 6500;
        broadcast({
          type: 'round_over',
          winner: match.scoreCT >= match.winScore ? 'CT' : 'T',
          scoreCT: match.scoreCT,
          scoreT: match.scoreT,
        });
      }
    }
  }
}

function detonateFlash(g, now) {
  broadcast({ type: 'flash_pop', x: g.x, y: g.y, z: g.z });
  // Blind bots that have line-of-sight to the flashbang
  for (const p of players.values()) {
    if (!p.alive || !p.isBot) continue;
    const dx = g.x - p.x;
    const dy = g.y - (p.y + 1.55);
    const dz = g.z - p.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 22) {
      const wall = ShipMap.raycastMap(p.x, p.y + 1.55, p.z, dx / dist, dy / dist, dz / dist, dist - 0.25);
      if (!wall) p.blindUntil = now + 2800;
    }
  }
}

function updateGrenades(dt, now) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    stepGrenadeBounce(g, dt);
    if (now >= g.detonateAt) {
      grenades.splice(i, 1);
      if (g.kind === 'he') {
        detonateHE(g);
      } else if (g.kind === 'flash') {
        detonateFlash(g, now);
      } else {
        const dur = 14000;
        const sm = { id: g.id, x: g.x, y: Math.max(0.1, g.y), z: g.z, radius: 4.1, createdAt: now, until: now + dur };
        smokes.push(sm);
        broadcast({ type: 'smoke_deploy', id: sm.id, x: sm.x, y: sm.y, z: sm.z, radius: sm.radius, duration: dur });
      }
    }
  }
  for (let i = smokes.length - 1; i >= 0; i--) {
    if (now >= smokes[i].until) smokes.splice(i, 1);
  }
}

function isLineBlockedBySmoke(x1, y1, z1, x2, y2, z2) {
  for (let i = 0; i < smokes.length; i++) {
    const s = smokes[i];
    // Distance from smoke center to segment (p1 -> p2)
    const vx = x2 - x1, vy = y2 - y1, vz = z2 - z1;
    const lenSq = vx * vx + vy * vy + vz * vz;
    if (lenSq < 1e-6) continue;
    let t = ((s.x - x1) * vx + (s.y + 1.4 - y1) * vy + (s.z - z1) * vz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + vx * t, cy = y1 + vy * t, cz = z1 + vz * t;
    if (Math.hypot(cx - s.x, cy - (s.y + 1.4), cz - s.z) < s.radius * 0.88) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// Hit Detection & Damage Resolution
// ============================================================================
function handleShot(shooter, ox, oy, oz, dx, dy, dz, weaponId) {
  if (!shooter || !shooter.alive || match.roundOver) return;
  const w = ShipMap.WEAPONS[weaponId] || ShipMap.WEAPONS.m4a1;

  // Normalize direction
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  dx /= len; dy /= len; dz /= len;

  // Raycast against map geometry first
  const mapHit = ShipMap.raycastMap(ox, oy, oz, dx, dy, dz, w.range);
  let maxT = mapHit ? mapHit.dist : w.range;

  // Raycast against enemy players (head box + body box)
  let hitPlayer = null;
  let hitHead = false;
  let hitT = maxT;

  for (const target of players.values()) {
    if (target.id === shooter.id || !target.alive || target.team === shooter.team) continue;
    const h = target.crouch ? 1.25 : 1.78;
    const headR = 0.24;
    const bodyR = 0.38;

    // Head hitbox
    const headBox = {
      minX: target.x - headR, maxX: target.x + headR,
      minY: target.y + h - 0.34, maxY: target.y + h + 0.08,
      minZ: target.z - headR, maxZ: target.z + headR,
    };
    const tHead = ShipMap.rayIntersectsBox(ox, oy, oz, dx, dy, dz, headBox, hitT);
    if (tHead >= 0 && tHead < hitT) {
      hitT = tHead;
      hitPlayer = target;
      hitHead = true;
    }

    // Body hitbox
    const bodyBox = {
      minX: target.x - bodyR, maxX: target.x + bodyR,
      minY: target.y, maxY: target.y + h - 0.30,
      minZ: target.z - bodyR, maxZ: target.z + bodyR,
    };
    const tBody = ShipMap.rayIntersectsBox(ox, oy, oz, dx, dy, dz, bodyBox, hitT);
    if (tBody >= 0 && tBody < hitT) {
      hitT = tBody;
      hitPlayer = target;
      hitHead = false;
    }
  }

  const endX = ox + dx * hitT;
  const endY = oy + dy * hitT;
  const endZ = oz + dz * hitT;

  // Broadcast tracer/muzzle effect to other clients
  broadcast({
    type: 'shot',
    id: shooter.id,
    weapon: w.id,
    ox, oy, oz,
    ex: endX, ey: endY, ez: endZ,
    hitPlayer: hitPlayer ? hitPlayer.id : null,
    headshot: hitHead,
  }, shooter.isBot ? null : shooter.id);

  if (hitPlayer) {
    // Check spawn protection
    if (Date.now() < hitPlayer.spawnProtectUntil) return;

    const dmg = Math.round(w.damage * (hitHead ? w.headMult : 1));
    hitPlayer.hp = Math.max(0, hitPlayer.hp - dmg);

    // Notify shooter for hitmarker
    const shooterClient = clients.get(shooter.id);
    if (shooterClient) {
      shooterClient.send({
        type: 'hit_confirm',
        targetId: hitPlayer.id,
        damage: dmg,
        headshot: hitHead,
        killed: hitPlayer.hp <= 0,
      });
    }

    // Notify victim of damage direction
    const victimClient = clients.get(hitPlayer.id);
    if (victimClient) {
      victimClient.send({
        type: 'damaged',
        hp: hitPlayer.hp,
        fromX: shooter.x,
        fromZ: shooter.z,
        damage: dmg,
        headshot: hitHead,
      });
    }

    if (hitPlayer.hp <= 0) {
      hitPlayer.alive = false;
      hitPlayer.deaths++;
      hitPlayer.respawnAt = Date.now() + 3500;
      shooter.kills++;

      if (shooter.team === 'CT') match.scoreCT++;
      else match.scoreT++;

      broadcast({
        type: 'kill',
        killerId: shooter.id,
        killerName: shooter.name,
        killerTeam: shooter.team,
        victimId: hitPlayer.id,
        victimName: hitPlayer.name,
        victimTeam: hitPlayer.team,
        weapon: w.shortName,
        headshot: hitHead,
        scoreCT: match.scoreCT,
        scoreT: match.scoreT,
      });

      if (match.scoreCT >= match.winScore || match.scoreT >= match.winScore) {
        match.roundOver = true;
        match.roundResetAt = Date.now() + 6500;
        broadcast({
          type: 'round_over',
          winner: match.scoreCT >= match.winScore ? 'CT' : 'T',
          scoreCT: match.scoreCT,
          scoreT: match.scoreT,
        });
      }
    }
  }
}

// ============================================================================
// AI Bot Simulation Loop
// ============================================================================
function updateBots(dt, now) {
  for (const bot of players.values()) {
    if (!bot.isBot) continue;
    if (!bot.alive) {
      if (bot.respawnAt && now >= bot.respawnAt) respawnPlayer(bot);
      continue;
    }

    // Find closest visible enemy
    let target = null;
    let bestDist = 42;
    const eyeY = bot.y + 1.55;

    for (const other of players.values()) {
      if (!other.alive || other.team === bot.team) continue;
      const dx = other.x - bot.x;
      const dy = (other.y + 1.35) - eyeY;
      const dz = other.z - bot.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < bestDist) {
        const hit = ShipMap.raycastMap(bot.x, eyeY, bot.z, dx / dist, dy / dist, dz / dist, dist - 0.35);
        if (!hit && !isLineBlockedBySmoke(bot.x, eyeY, bot.z, other.x, other.y + 1.35, other.z)) {
          bestDist = dist;
          target = other;
        }
      }
    }

    const speed = 4.6;
    if (bot.blindUntil && now < bot.blindUntil) {
      // Flashed bot wanders blindly without shooting
      bot.vx *= 0.9;
      bot.vz *= 0.9;
      bot.yaw += dt * 2.5;
    } else if (target) {
      // Aim toward enemy & strafe tactically
      const dx = target.x - bot.x;
      const dy = (target.y + 1.32) - eyeY;
      const dz = target.z - bot.z;
      const horiz = Math.hypot(dx, dz) || 0.001;
      const desiredYaw = Math.atan2(dx, dz);
      const desiredPitch = Math.atan2(dy, horiz);

      // Smooth turn
      let diffYaw = desiredYaw - bot.yaw;
      while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
      while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
      bot.yaw += diffYaw * Math.min(1, dt * 8);
      bot.pitch += (desiredPitch - bot.pitch) * Math.min(1, dt * 8);

      if (now > bot.strafeSwitchAt) {
        bot.strafeDir = Math.random() < 0.5 ? -1 : 1;
        bot.strafeSwitchAt = now + 700 + Math.random() * 1100;
      }

      const strafeSpeed = speed * 0.65;
      const fwdFactor = bestDist > 16 ? 0.45 : (bestDist < 6 ? -0.45 : 0);
      const sx = Math.cos(bot.yaw) * bot.strafeDir;
      const sz = -Math.sin(bot.yaw) * bot.strafeDir;
      const fx = Math.sin(bot.yaw);
      const fz = Math.cos(bot.yaw);

      bot.vx = fx * speed * fwdFactor + sx * strafeSpeed;
      bot.vz = fz * speed * fwdFactor + sz * strafeSpeed;

      // Occasional tactical grenade toss by bots!
      if (bestDist > 8 && bestDist < 22 && now >= bot.nextNadeAt && !match.roundOver && grenades.length < 4) {
        bot.nextNadeAt = now + 15000 + Math.random() * 15000;
        const kind = Math.random() < 0.55 ? 'he' : (Math.random() < 0.6 ? 'smoke' : 'flash');
        spawnGrenade(bot, kind, bot.x, eyeY, bot.z, dx / bestDist, (dy / bestDist) + 0.16, dz / bestDist, 'full');
      }

      // Fire when roughly aimed
      if (Math.abs(diffYaw) < 0.22 && now >= bot.nextFireAt && !match.roundOver) {
        const w = ShipMap.WEAPONS[bot.weapon] || ShipMap.WEAPONS.m4a1;
        bot.nextFireAt = now + Math.max(w.fireRate * 1000 * 2.2, 260) + Math.random() * 240;
        // Realistic bot spread
        const inaccuracy = bot.weapon === 'awp' ? 0.038 : 0.068;
        const aimDirX = Math.sin(bot.yaw) * Math.cos(bot.pitch) + (Math.random() - 0.5) * inaccuracy;
        const aimDirY = Math.sin(bot.pitch) + (Math.random() - 0.5) * inaccuracy;
        const aimDirZ = Math.cos(bot.yaw) * Math.cos(bot.pitch) + (Math.random() - 0.5) * inaccuracy;
        handleShot(bot, bot.x, eyeY, bot.z, aimDirX, aimDirY, aimDirZ, bot.weapon);
      }
    } else {
      // Navigate waypoints
      const wp = ShipMap.waypoints[bot.wpIndex] || ShipMap.waypoints[0];
      const dx = wp.x - bot.x;
      const dz = wp.z - bot.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.6) {
        // Pick a new waypoint generally forward or random tactical spot
        bot.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length);
      } else {
        const desiredYaw = Math.atan2(dx, dz);
        let diffYaw = desiredYaw - bot.yaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        bot.yaw += diffYaw * Math.min(1, dt * 6);
        bot.pitch *= 0.85;
        bot.vx = (dx / dist) * speed;
        bot.vz = (dz / dist) * speed;
      }

      // Stuck detection
      const moved = Math.hypot(bot.x - bot.lastX, bot.z - bot.lastZ);
      if (moved < 0.05) {
        bot.stuckTimer += dt;
        if (bot.stuckTimer > 0.7) {
          bot.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length);
          bot.stuckTimer = 0;
        }
      } else {
        bot.stuckTimer = 0;
      }
      bot.lastX = bot.x;
      bot.lastZ = bot.z;
    }

    bot.vy -= 22 * dt;
    ShipMap.resolvePlayerMove(bot, { x: bot.vx, y: bot.vy, z: bot.vz }, 0.36, 1.78, dt);
    if (bot.y < 0) { bot.y = 0; bot.vy = 0; }
  }
}

// ============================================================================
// Main Server Tick (20 Hz)
// ============================================================================
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;

  if (match.roundOver && now >= match.roundResetAt) {
    resetMatch();
  }

  // Respawn dead human players
  for (const p of players.values()) {
    if (!p.isBot && !p.alive && p.respawnAt && now >= p.respawnAt) {
      respawnPlayer(p);
    }
  }

  updateBots(dt, now);
  updateGrenades(dt, now);

  if (clients.size === 0) return;

  const snapshot = [];
  for (const p of players.values()) {
    snapshot.push({
      id: p.id,
      name: p.name,
      team: p.team,
      isBot: p.isBot,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      yaw: Math.round(p.yaw * 1000) / 1000,
      pitch: Math.round(p.pitch * 1000) / 1000,
      crouch: p.crouch,
      hp: p.hp,
      alive: p.alive,
      weapon: p.weapon,
      kills: p.kills,
      deaths: p.deaths,
    });
  }

  broadcast({
    type: 'state',
    t: now,
    scoreCT: match.scoreCT,
    scoreT: match.scoreT,
    botsPerTeam: match.botsPerTeam,
    players: snapshot,
    grenades: grenades.map((g) => ({
      id: g.id,
      kind: g.kind,
      x: Math.round(g.x * 100) / 100,
      y: Math.round(g.y * 100) / 100,
      z: Math.round(g.z * 100) / 100,
    })),
    smokes: smokes.map((s) => ({
      id: s.id,
      x: Math.round(s.x * 100) / 100,
      y: Math.round(s.y * 100) / 100,
      z: Math.round(s.z * 100) / 100,
      radius: s.radius,
      age: now - s.createdAt,
      rem: Math.max(0, s.until - now),
    })),
  });
}, 1000 / TICK_RATE);

// ============================================================================
// HTTP + WebSocket Server
// ============================================================================
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  // API endpoint for LAN discovery info
  if (urlPath === '/api/info') {
    const ips = getLanIPs();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      map: ShipMap.name,
      port: PORT,
      ips,
      players: players.size,
      humans: clients.size,
      botsPerTeam: match.botsPerTeam,
      scoreCT: match.scoreCT,
      scoreT: match.scoreT,
    }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  // Security: prevent directory traversal
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const id = 'p_' + (nextEntityId++);
  const client = new WSClient(socket, id);
  clients.set(id, client);

  client.send({
    type: 'welcome',
    id,
    winScore: match.winScore,
    botsPerTeam: match.botsPerTeam,
    ips: getLanIPs(),
    port: PORT,
  });

  client.onMessage = (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }

    if (msg.type === 'join') {
      const name = String(msg.name || '特种兵').trim().slice(0, 16) || '特种兵';
      const team = msg.team === 'T' ? 'T' : 'CT';
      if (typeof msg.botsPerTeam === 'number') {
        match.botsPerTeam = Math.max(0, Math.min(5, Math.floor(msg.botsPerTeam)));
      }
      const p = createPlayerState(id, name, team, false);
      players.set(id, p);
      syncBots();

      client.send({
        type: 'joined',
        id: p.id,
        team: p.team,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        hp: p.hp,
      });
      broadcast({ type: 'chat', system: true, text: `${p.name} 加入了 ${team === 'CT' ? '保卫者 (CT)' : '潜伏者 (T)'}` });
    } else if (msg.type === 'move') {
      const p = players.get(id);
      if (!p || !p.alive) return;
      // Basic sanity clamping to ship bounds
      p.x = Math.max(-13.6, Math.min(13.6, Number(msg.x) || 0));
      p.y = Math.max(-0.5, Math.min(10, Number(msg.y) || 0));
      p.z = Math.max(-26.8, Math.min(26.8, Number(msg.z) || 0));
      p.yaw = Number(msg.yaw) || 0;
      p.pitch = Number(msg.pitch) || 0;
      p.crouch = !!msg.crouch;
      if (msg.weapon && ShipMap.WEAPONS[msg.weapon]) p.weapon = msg.weapon;
    } else if (msg.type === 'fire') {
      const p = players.get(id);
      if (!p || !p.alive) return;
      handleShot(p, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.weapon || p.weapon);
    } else if (msg.type === 'throw_grenade') {
      const p = players.get(id);
      if (!p || !p.alive) return;
      spawnGrenade(p, msg.kind, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.power);
    } else if (msg.type === 'set_bots') {
      match.botsPerTeam = Math.max(0, Math.min(5, Math.floor(Number(msg.count) || 0)));
      syncBots();
      broadcast({ type: 'chat', system: true, text: `AI 电脑数量已调整为每队 ${match.botsPerTeam} 人` });
    } else if (msg.type === 'switch_team') {
      const p = players.get(id);
      if (!p) return;
      p.team = p.team === 'CT' ? 'T' : 'CT';
      respawnPlayer(p);
      syncBots();
      client.send({
        type: 'joined',
        id: p.id,
        team: p.team,
        x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp,
      });
    } else if (msg.type === 'chat') {
      const p = players.get(id);
      const text = String(msg.text || '').trim().slice(0, 120);
      if (p && text) {
        broadcast({ type: 'chat', name: p.name, team: p.team, text });
      }
    }
  };

  client.onClose = () => {
    clients.delete(id);
    const p = players.get(id);
    if (p) {
      players.delete(id);
      broadcast({ type: 'chat', system: true, text: `${p.name} 离开了战场` });
      syncBots();
    }
  };
});

function getLanIPs() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name]) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

// Initialize initial bots
syncBots();

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  console.log('\n=======================================================');
  console.log('  HTML CS LAN - 运输船 (Transport Ship) 服务器已启动!');
  console.log('=======================================================');
  console.log(`  本机访问:   http://localhost:${PORT}`);
  for (const ip of ips) {
    console.log(`  局域网联机: http://${ip}:${PORT}`);
  }
  console.log('=======================================================\n');
});
