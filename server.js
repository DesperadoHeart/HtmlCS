'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const ShipMap = require('./public/js/map.js');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const TICK_RATE = 20;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WSClient {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.roomId = null;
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
        for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }

      this.buffer = this.buffer.subarray(totalLen);

      if (opcode === 0x8) {
        this.close();
        return;
      } else if (opcode === 0x9) {
        this._sendRaw(0xA, payload);
      } else if (opcode === 0x1 && this.onMessage) {
        try { this.onMessage(payload.toString('utf8')); } catch (e) {}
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
    try { this.socket.write(Buffer.concat([header, dataBuf])); } catch (e) { this._cleanup(); }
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
// Multi-Room LAN Match Simulation
// ============================================================================
let nextEntityId = 1;
const clients = new Map(); // clientId -> WSClient
const rooms = new Map();   // roomCode -> Room

const BOT_NAMES_CT = ['Alpha-01', 'Ghost-CT', 'Viper-CT', 'Eagle-CT', 'Frost-CT'];
const BOT_NAMES_T = ['Cobra-T', 'Reaper-T', 'Nomad-T', 'Jackal-T', 'Blaze-T'];
const BOT_WEAPONS = ['m4a1', 'ak47', 'ak47', 'deagle', 'awp'];

function genRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

class Room {
  constructor(code, name, hostId, hostName, botsPerTeam, winScore) {
    this.code = code;
    this.name = name || `${hostName} 的运输船房间`;
    this.hostId = hostId;
    this.hostName = hostName || '房主';
    this.clients = new Set(); // clientIds
    this.players = new Map(); // entityId -> state
    this.grenades = [];
    this.rockets = [];
    this.smokes = [];
    this.scoreCT = 0;
    this.scoreT = 0;
    this.winScore = Math.max(10, Math.min(200, Number(winScore) || 40));
    this.botsPerTeam = Math.max(0, Math.min(5, Number(botsPerTeam ?? 3)));
    this.roundOver = false;
    this.roundResetAt = 0;
    this.createdAt = Date.now();
    this.syncBots();
  }

  getSummary() {
    let humans = 0;
    for (const p of this.players.values()) if (!p.isBot) humans++;
    return {
      code: this.code,
      name: this.name,
      hostName: this.hostName,
      humans,
      totalPlayers: this.players.size,
      botsPerTeam: this.botsPerTeam,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      winScore: this.winScore,
    };
  }

  broadcast(msg, excludeId) {
    const raw = JSON.stringify(msg);
    for (const cid of this.clients) {
      if (cid === excludeId) continue;
      const c = clients.get(cid);
      if (c) c.send(raw);
    }
  }

  getSpawnPoint(team) {
    const list = ShipMap.spawns[team] || ShipMap.spawns.CT;
    let best = list[Math.floor(Math.random() * list.length)];
    let bestScore = -1e9;
    for (const sp of list) {
      let minEnemy = 999, minMate = 999;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - sp.x, p.z - sp.z);
        if (p.team !== team && d < minEnemy) minEnemy = d;
        if (p.team === team && d < minMate) minMate = d;
      }
      const score = minEnemy + Math.min(minMate, 4) * 3 + Math.random() * 2;
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    return { x: best.x, y: best.y, z: best.z, yaw: best.yaw };
  }

  createPlayerState(id, name, team, isBot) {
    const sp = this.getSpawnPoint(team);
    return {
      id,
      name: name || (team === 'CT' ? '保卫者' : '潜伏者'),
      team,
      isBot: !!isBot,
      x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0,
      yaw: sp.yaw, pitch: 0, crouch: false, lean: 0, grounded: true, hp: 100, alive: true,
      weapon: team === 'CT' ? 'm4a1' : 'ak47',
      kills: 0, deaths: 0, respawnAt: 0,
      spawnProtectUntil: Date.now() + 1800,
      wpIndex: Math.floor(Math.random() * ShipMap.waypoints.length),
      nextFireAt: 0,
      nextNadeAt: Date.now() + 8000 + Math.random() * 12000,
      blindUntil: 0,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeSwitchAt: 0, stuckTimer: 0, lastX: sp.x, lastZ: sp.z,
    };
  }

  respawnPlayer(p) {
    const sp = this.getSpawnPoint(p.team);
    p.x = sp.x; p.y = sp.y; p.z = sp.z; p.vx = p.vy = p.vz = 0;
    p.yaw = sp.yaw; p.pitch = 0; p.crouch = false; p.hp = 100; p.alive = true;
    p.respawnAt = 0; p.spawnProtectUntil = Date.now() + 1600;
    if (p.isBot) {
      p.weapon = BOT_WEAPONS[Math.floor(Math.random() * BOT_WEAPONS.length)];
      p.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length);
    }
    this.broadcast({ type: 'respawn', id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp });
  }

  syncBots() {
    for (const team of ['CT', 'T']) {
      const teamHumans = [], teamBots = [];
      for (const p of this.players.values()) {
        if (p.team === team) {
          if (p.isBot) teamBots.push(p);
          else teamHumans.push(p);
        }
      }
      const finalTarget = this.botsPerTeam === 0 ? 0 : Math.max(0, this.botsPerTeam - Math.max(0, teamHumans.length - 1));
      while (teamBots.length < finalTarget) {
        const id = 'bot_' + (nextEntityId++);
        const names = team === 'CT' ? BOT_NAMES_CT : BOT_NAMES_T;
        const bot = this.createPlayerState(id, names[teamBots.length % names.length], team, true);
        bot.weapon = team === 'CT' ? (teamBots.length === 2 ? 'awp' : 'm4a1') : (teamBots.length === 2 ? 'awp' : 'ak47');
        this.players.set(id, bot);
        teamBots.push(bot);
      }
      while (teamBots.length > finalTarget) {
        const b = teamBots.pop();
        this.players.delete(b.id);
      }
    }
  }

  resetMatch() {
    this.scoreCT = 0;
    this.scoreT = 0;
    this.roundOver = false;
    this.grenades.length = 0;
    this.rockets.length = 0;
    this.smokes.length = 0;
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      this.respawnPlayer(p);
    }
    this.broadcast({ type: 'match_reset', scoreCT: 0, scoreT: 0 });
  }

  addHuman(client, name, team) {
    this.clients.add(client.id);
    client.roomId = this.code;
    const p = this.createPlayerState(client.id, name, team, false);
    this.players.set(client.id, p);
    if (!this.hostId || !this.clients.has(this.hostId)) {
      this.hostId = client.id;
      this.hostName = p.name;
    }
    this.syncBots();
    client.send({
      type: 'joined',
      id: p.id,
      team: p.team,
      x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp,
      roomCode: this.code,
      roomName: this.name,
      isHost: this.hostId === client.id,
      hostName: this.hostName,
      winScore: this.winScore,
      botsPerTeam: this.botsPerTeam,
    });
    this.broadcast({ type: 'chat', system: true, text: `${p.name} 加入了房间 ${this.code} (${team === 'CT' ? '保卫者 CT' : '潜伏者 T'})` });
  }

  removeHuman(clientId) {
    this.clients.delete(clientId);
    const p = this.players.get(clientId);
    if (p) {
      this.players.delete(clientId);
      this.broadcast({ type: 'chat', system: true, text: `${p.name} 离开了房间` });
    }
    if (this.clients.size === 0) {
      rooms.delete(this.code);
      return;
    }
    if (this.hostId === clientId) {
      // Transfer host to next human player
      const nextHostId = this.clients.values().next().value;
      const nextHost = this.players.get(nextHostId);
      this.hostId = nextHostId;
      this.hostName = nextHost ? nextHost.name : '房主';
      this.broadcast({ type: 'host_changed', hostId: this.hostId, hostName: this.hostName });
      this.broadcast({ type: 'chat', system: true, text: `房主已变更为 ${this.hostName}` });
    }
    this.syncBots();
  }

  recordKill(killer, victim, weaponShort, headshot) {
    victim.alive = false;
    victim.deaths++;
    victim.respawnAt = Date.now() + 3500;
    if (killer && killer.id !== victim.id) {
      killer.kills++;
      if (killer.team === 'CT') this.scoreCT++;
      else this.scoreT++;
    }
    this.broadcast({
      type: 'kill',
      killerId: killer ? killer.id : '',
      killerName: killer ? killer.name : '',
      killerTeam: killer ? killer.team : 'CT',
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      weapon: weaponShort,
      headshot: !!headshot,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
    });
    if (this.scoreCT >= this.winScore || this.scoreT >= this.winScore) {
      this.roundOver = true;
      this.roundResetAt = Date.now() + 6500;
      this.broadcast({
        type: 'round_over',
        winner: this.scoreCT >= this.winScore ? 'CT' : 'T',
        scoreCT: this.scoreCT,
        scoreT: this.scoreT,
      });
    }
  }

  handleShot(shooter, ox, oy, oz, dx, dy, dz, weaponId, heavyMelee) {
    if (!shooter || !shooter.alive || this.roundOver) return;
    const w = ShipMap.WEAPONS[weaponId] || ShipMap.WEAPONS.m4a1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;

    // RPG-7 launches a real flying 3D rocket warhead!
    if (w.projectile === 'rocket') {
      const spd = 34.0;
      this.rockets.push({
        id: 'r_' + (nextEntityId++),
        ownerId: shooter.id,
        ownerName: shooter.name,
        ownerTeam: shooter.team,
        x: ox + dx * 0.6, y: oy + dy * 0.6, z: oz + dz * 0.6,
        vx: dx * spd, vy: dy * spd, vz: dz * spd,
        expiresAt: Date.now() + 4500,
      });
      this.broadcast({ type: 'rocket_launch', id: shooter.id, x: ox, y: oy, z: oz }, shooter.isBot ? null : shooter.id);
      return;
    }

    const mapHit = ShipMap.raycastMap(ox, oy, oz, dx, dy, dz, w.range);
    let hitT = mapHit ? mapHit.dist : w.range;
    let hitPlayer = null, hitHead = false;

    for (const target of this.players.values()) {
      if (target.id === shooter.id || !target.alive || target.team === shooter.team) continue;
      const h = target.crouch ? 1.25 : 1.78;
      const tHead = ShipMap.rayIntersectsBox(ox, oy, oz, dx, dy, dz, {
        minX: target.x - 0.24, maxX: target.x + 0.24,
        minY: target.y + h - 0.34, maxY: target.y + h + 0.08,
        minZ: target.z - 0.24, maxZ: target.z + 0.24,
      }, hitT);
      if (tHead >= 0 && tHead < hitT) { hitT = tHead; hitPlayer = target; hitHead = true; }

      const tBody = ShipMap.rayIntersectsBox(ox, oy, oz, dx, dy, dz, {
        minX: target.x - 0.38, maxX: target.x + 0.38,
        minY: target.y, maxY: target.y + h - 0.30,
        minZ: target.z - 0.38, maxZ: target.z + 0.38,
      }, hitT);
      if (tBody >= 0 && tBody < hitT) { hitT = tBody; hitPlayer = target; hitHead = false; }
    }

    const ex = ox + dx * hitT, ey = oy + dy * hitT, ez = oz + dz * hitT;
    this.broadcast({
      type: 'shot',
      id: shooter.id,
      weapon: w.id,
      ox, oy, oz,
      ex, ey, ez,
      dx, dy, dz,
      hitPlayer: hitPlayer ? hitPlayer.id : null,
      headshot: hitHead,
      melee: !!w.melee,
    }, shooter.isBot ? null : shooter.id);

    if (hitPlayer && Date.now() >= hitPlayer.spawnProtectUntil) {
      const baseDmg = (w.melee && heavyMelee) ? 105 : w.damage;
      const dmg = Math.round(baseDmg * (hitHead ? w.headMult : 1));
      hitPlayer.hp = Math.max(0, hitPlayer.hp - dmg);
      const sc = clients.get(shooter.id);
      if (sc) sc.send({
        type: 'hit_confirm', targetId: hitPlayer.id, damage: dmg, headshot: hitHead, killed: hitPlayer.hp <= 0,
        hx: ex, hy: ey, hz: ez, dx, dy, dz, melee: !!w.melee,
      });
      const vc = clients.get(hitPlayer.id);
      if (vc) vc.send({ type: 'damaged', hp: hitPlayer.hp, fromX: shooter.x, fromZ: shooter.z, damage: dmg, headshot: hitHead });
      if (hitPlayer.hp <= 0) this.recordKill(shooter, hitPlayer, w.shortName, hitHead);
    }
  }

  spawnGrenade(thrower, kind, ox, oy, oz, dx, dy, dz, power) {
    if (!thrower || !thrower.alive || this.roundOver) return;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;
    const validKind = kind === 'smoke' ? 'smoke' : (kind === 'flash' ? 'flash' : 'he');
    const speed = power === 'lob' ? 9.5 : 17.5;
    const fuse = validKind === 'flash' ? 1450 : (validKind === 'smoke' ? 1650 : 2100);
    this.grenades.push({
      id: 'g_' + (nextEntityId++),
      kind: validKind,
      ownerId: thrower.id,
      ownerName: thrower.name,
      ownerTeam: thrower.team,
      x: ox + dx * 0.45, y: oy + dy * 0.45, z: oz + dz * 0.45,
      vx: dx * speed, vy: dy * speed + (power === 'lob' ? 2.4 : 4.2), vz: dz * speed,
      detonateAt: Date.now() + fuse,
    });
  }

  isBlockedBySmoke(x1, y1, z1, x2, y2, z2) {
    for (const s of this.smokes) {
      const vx = x2 - x1, vy = y2 - y1, vz = z2 - z1;
      const lsq = vx * vx + vy * vy + vz * vz;
      if (lsq < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((s.x - x1) * vx + (s.y + 1.4 - y1) * vy + (s.z - z1) * vz) / lsq));
      if (Math.hypot(x1 + vx * t - s.x, y1 + vy * t - (s.y + 1.4), z1 + vz * t - s.z) < s.radius * 0.88) return true;
    }
    return false;
  }

  tick(dt, now) {
    if (this.roundOver && now >= this.roundResetAt) this.resetMatch();

    for (const p of this.players.values()) {
      if (!p.alive) {
        if (p.respawnAt && now >= p.respawnAt) this.respawnPlayer(p);
        continue;
      }
      if (!p.isBot) continue;

      let target = null, bestDist = 42;
      const eyeY = p.y + 1.55;
      for (const other of this.players.values()) {
        if (!other.alive || other.team === p.team) continue;
        const dx = other.x - p.x, dy = (other.y + 1.35) - eyeY, dz = other.z - p.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < bestDist && !ShipMap.raycastMap(p.x, eyeY, p.z, dx / dist, dy / dist, dz / dist, dist - 0.35) && !this.isBlockedBySmoke(p.x, eyeY, p.z, other.x, other.y + 1.35, other.z)) {
          bestDist = dist; target = other;
        }
      }

      const speed = 4.6;
      if (p.blindUntil && now < p.blindUntil) {
        p.vx *= 0.9; p.vz *= 0.9; p.yaw += dt * 2.5;
      } else if (target) {
        const dx = target.x - p.x, dy = (target.y + 1.32) - eyeY, dz = target.z - p.z;
        const desiredYaw = Math.atan2(dx, dz), desiredPitch = Math.atan2(dy, Math.hypot(dx, dz) || 0.001);
        let diff = desiredYaw - p.yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
        p.yaw += diff * Math.min(1, dt * 8); p.pitch += (desiredPitch - p.pitch) * Math.min(1, dt * 8);
        if (now > p.strafeSwitchAt) {
          p.strafeDir = Math.random() < 0.5 ? -1 : 1;
          p.crouch = Math.random() < 0.35; // Tactical combat crouch!
          if (p.grounded && Math.random() < 0.16) { p.vy = 7.4; p.grounded = false; } // Occasional jump-peek!
          p.strafeSwitchAt = now + 700 + Math.random() * 1100;
        }
        const fwdF = bestDist > 16 ? 0.45 : (bestDist < 6 ? -0.45 : 0);
        p.vx = Math.sin(p.yaw) * speed * fwdF + Math.cos(p.yaw) * p.strafeDir * speed * 0.65;
        p.vz = Math.cos(p.yaw) * speed * fwdF - Math.sin(p.yaw) * p.strafeDir * speed * 0.65;
        if (bestDist > 8 && bestDist < 22 && now >= p.nextNadeAt && !this.roundOver && this.grenades.length < 4) {
          p.nextNadeAt = now + 15000 + Math.random() * 15000;
          this.spawnGrenade(p, Math.random() < 0.55 ? 'he' : (Math.random() < 0.6 ? 'smoke' : 'flash'), p.x, eyeY, p.z, dx / bestDist, dy / bestDist + 0.16, dz / bestDist, 'full');
        }
        if (Math.abs(diff) < 0.22 && now >= p.nextFireAt && !this.roundOver) {
          const w = ShipMap.WEAPONS[p.weapon] || ShipMap.WEAPONS.m4a1;
          p.nextFireAt = now + Math.max(w.fireRate * 2200, 260) + Math.random() * 240;
          const inc = p.weapon === 'awp' ? 0.038 : 0.068;
          this.handleShot(p, p.x, eyeY, p.z, Math.sin(p.yaw) * Math.cos(p.pitch) + (Math.random() - 0.5) * inc, Math.sin(p.pitch) + (Math.random() - 0.5) * inc, Math.cos(p.yaw) * Math.cos(p.pitch) + (Math.random() - 0.5) * inc, p.weapon);
        }
      } else {
        p.crouch = false;
        const wp = ShipMap.waypoints[p.wpIndex] || ShipMap.waypoints[0];
        const dx = wp.x - p.x, dz = wp.z - p.z, dist = Math.hypot(dx, dz);
        const dyWp = (wp.y || 0) - p.y;
        if (dist < 1.6 && Math.abs(dyWp) < 1.2) {
          p.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length);
        } else {
          let diff = Math.atan2(dx, dz) - p.yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
          p.yaw += diff * Math.min(1, dt * 6); p.pitch *= 0.85; p.vx = (dx / dist) * speed; p.vz = (dz / dist) * speed;
          // Jump up onto crates, stairs, or containers when climbing to elevated 3D waypoints!
          if (p.grounded && (dyWp > 0.35 || (wp.jump && dist < 3.0))) {
            p.vy = 7.9; p.grounded = false;
          }
        }
        if (Math.hypot(p.x - p.lastX, p.z - p.lastZ) < 0.05) {
          p.stuckTimer += dt;
          if (p.stuckTimer > 0.35 && p.grounded) { p.vy = 7.8; p.grounded = false; } // Vault obstacle!
          if (p.stuckTimer > 0.9) { p.wpIndex = Math.floor(Math.random() * ShipMap.waypoints.length); p.stuckTimer = 0; }
        } else p.stuckTimer = 0;
        p.lastX = p.x; p.lastZ = p.z;
      }
      p.vy -= 22 * dt;
      p.grounded = ShipMap.resolvePlayerMove(p, { x: p.vx, y: p.vy, z: p.vz }, 0.36, p.crouch ? 1.25 : 1.78, dt);
      if (p.y < 0) { p.y = 0; p.vy = 0; p.grounded = true; }
    }

    // Flying RPG-7 Rockets (high-speed impact + huge radial blast)
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rk = this.rockets[i];
      rk.vy -= 2.4 * dt; // subtle realistic rocket arc
      const stepX = rk.vx * dt, stepY = rk.vy * dt, stepZ = rk.vz * dt;
      const stepDist = Math.hypot(stepX, stepY, stepZ);
      let hitPos = null;

      if (stepDist > 1e-5) {
        const dx = stepX / stepDist, dy = stepY / stepDist, dz = stepZ / stepDist;
        const mapHit = ShipMap.raycastMap(rk.x, rk.y, rk.z, dx, dy, dz, stepDist + 0.15);
        if (mapHit) hitPos = { x: mapHit.x, y: mapHit.y, z: mapHit.z };
        for (const t of this.players.values()) {
          if (!t.alive || t.id === rk.ownerId || t.team === rk.ownerTeam) continue;
          const h = t.crouch ? 1.25 : 1.78;
          const pt = ShipMap.rayIntersectsBox(rk.x, rk.y, rk.z, dx, dy, dz, {
            minX: t.x - 0.45, maxX: t.x + 0.45, minY: t.y, maxY: t.y + h, minZ: t.z - 0.45, maxZ: t.z + 0.45,
          }, stepDist + 0.2);
          if (pt >= 0) { hitPos = { x: rk.x + dx * pt, y: rk.y + dy * pt, z: rk.z + dz * pt }; break; }
        }
      }

      if (hitPos || now >= rk.expiresAt) {
        const bx = hitPos ? hitPos.x : rk.x;
        const by = hitPos ? hitPos.y : rk.y;
        const bz = hitPos ? hitPos.z : rk.z;
        this.rockets.splice(i, 1);
        this.broadcast({ type: 'explode', x: bx, y: by, z: bz, radius: 8.2, heavy: true });
        const owner = this.players.get(rk.ownerId);
        for (const t of this.players.values()) {
          if (!t.alive || (t.id !== rk.ownerId && t.team === rk.ownerTeam) || now < t.spawnProtectUntil) continue;
          const dist = Math.hypot(t.x - bx, (t.y + 1) - by, t.z - bz);
          if (dist > 8.2) continue;
          const wall = dist > 0.4 && ShipMap.raycastMap(bx, by + 0.15, bz, (t.x - bx) / dist, (t.y + 1 - by) / dist, (t.z - bz) / dist, dist - 0.3);
          const dmg = Math.round(140 * (1 - dist / 8.2) * (wall ? 0.25 : 1) * (t.id === rk.ownerId ? 0.65 : 1));
          if (dmg <= 0) continue;
          t.hp = Math.max(0, t.hp - dmg);
          const vc = clients.get(t.id);
          if (vc) vc.send({ type: 'damaged', hp: t.hp, fromX: bx, fromZ: bz, damage: dmg, headshot: false });
          if (t.id !== rk.ownerId) {
            const oc = clients.get(rk.ownerId);
            if (oc) oc.send({ type: 'hit_confirm', targetId: t.id, damage: dmg, headshot: false, killed: t.hp <= 0 });
          }
          if (t.hp <= 0) this.recordKill(owner, t, 'RPG-7', false);
        }
      } else {
        rk.x += stepX; rk.y += stepY; rk.z += stepZ;
      }
    }

    // Grenades & Smokes
    const r = 0.12;
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      let bounced = false;
      g.x += g.vx * dt;
      for (const b of ShipMap.boxes) if (g.y + r > b.minY && g.y - r < b.maxY && g.z + r > b.minZ && g.z - r < b.maxZ && g.x + r > b.minX && g.x - r < b.maxX) { g.x = g.vx > 0 ? b.minX - r : b.maxX + r; g.vx = -g.vx * 0.52; bounced = true; }
      g.z += g.vz * dt;
      for (const b of ShipMap.boxes) if (g.y + r > b.minY && g.y - r < b.maxY && g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ) { g.z = g.vz > 0 ? b.minZ - r : b.maxZ + r; g.vz = -g.vz * 0.52; bounced = true; }
      g.vy -= 18.5 * dt; g.y += g.vy * dt;
      for (const b of ShipMap.boxes) if (g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ && g.y + r > b.minY && g.y - r < b.maxY) {
        if (g.vy < 0) { g.y = b.maxY + r; if (Math.abs(g.vy) > 1.4) bounced = true; g.vy = -g.vy * 0.42; if (Math.abs(g.vy) < 0.7) g.vy = 0; g.vx *= 0.78; g.vz *= 0.78; }
        else { g.y = b.minY - r; g.vy = -g.vy * 0.45; bounced = true; }
      }
      if (bounced) this.broadcast({ type: 'grenade_bounce', x: g.x, y: g.y, z: g.z });
      if (now >= g.detonateAt) {
        this.grenades.splice(i, 1);
        if (g.kind === 'he') {
          this.broadcast({ type: 'explode', x: g.x, y: g.y, z: g.z, radius: 7.2 });
          const owner = this.players.get(g.ownerId);
          for (const t of this.players.values()) {
            if (!t.alive || (t.id !== g.ownerId && t.team === g.ownerTeam) || now < t.spawnProtectUntil) continue;
            const dist = Math.hypot(t.x - g.x, (t.y + 1) - g.y, t.z - g.z);
            if (dist > 7.2) continue;
            const wall = dist > 0.35 && ShipMap.raycastMap(g.x, g.y + 0.15, g.z, (t.x - g.x) / dist, (t.y + 1 - g.y) / dist, (t.z - g.z) / dist, dist - 0.25);
            const dmg = Math.round(112 * (1 - dist / 7.2) * (wall ? 0.22 : 1) * (t.id === g.ownerId ? 0.55 : 1));
            if (dmg <= 0) continue;
            t.hp = Math.max(0, t.hp - dmg);
            const vc = clients.get(t.id);
            if (vc) vc.send({ type: 'damaged', hp: t.hp, fromX: g.x, fromZ: g.z, damage: dmg, headshot: false });
            if (t.id !== g.ownerId) {
              const oc = clients.get(g.ownerId);
              if (oc) oc.send({ type: 'hit_confirm', targetId: t.id, damage: dmg, headshot: false, killed: t.hp <= 0 });
            }
            if (t.hp <= 0) this.recordKill(owner, t, '手雷', false);
          }
        } else if (g.kind === 'flash') {
          this.broadcast({ type: 'flash_pop', x: g.x, y: g.y, z: g.z });
          for (const p of this.players.values()) {
            if (!p.alive || !p.isBot) continue;
            const dist = Math.hypot(g.x - p.x, g.y - (p.y + 1.55), g.z - p.z);
            if (dist < 22 && !ShipMap.raycastMap(p.x, p.y + 1.55, p.z, (g.x - p.x) / dist, (g.y - p.y - 1.55) / dist, (g.z - p.z) / dist, dist - 0.25)) p.blindUntil = now + 2800;
          }
        } else {
          const sm = { id: g.id, x: g.x, y: Math.max(0.1, g.y), z: g.z, radius: 4.1, createdAt: now, until: now + 14000 };
          this.smokes.push(sm);
          this.broadcast({ type: 'smoke_deploy', id: sm.id, x: sm.x, y: sm.y, z: sm.z, radius: sm.radius, duration: 14000 });
        }
      }
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) if (now >= this.smokes[i].until) this.smokes.splice(i, 1);

    if (this.clients.size === 0) return;

    const snapshot = [];
    for (const p of this.players.values()) {
      snapshot.push({
        id: p.id, name: p.name, team: p.team, isBot: p.isBot,
        x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, z: Math.round(p.z * 100) / 100,
        yaw: Math.round(p.yaw * 1000) / 1000, pitch: Math.round(p.pitch * 1000) / 1000,
        crouch: p.crouch, lean: Math.round((p.lean || 0) * 100) / 100, airborne: !p.grounded, hp: p.hp, alive: p.alive, weapon: p.weapon, kills: p.kills, deaths: p.deaths,
      });
    }

    this.broadcast({
      type: 'state',
      t: now,
      roomCode: this.code,
      hostId: this.hostId,
      hostName: this.hostName,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      winScore: this.winScore,
      botsPerTeam: this.botsPerTeam,
      players: snapshot,
      grenades: this.grenades.map((g) => ({ id: g.id, kind: g.kind, x: Math.round(g.x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(g.z * 100) / 100 })),
      rockets: this.rockets.map((rk) => ({ id: rk.id, x: Math.round(rk.x * 100) / 100, y: Math.round(rk.y * 100) / 100, z: Math.round(rk.z * 100) / 100, vx: Math.round(rk.vx * 10) / 10, vy: Math.round(rk.vy * 10) / 10, vz: Math.round(rk.vz * 10) / 10 })),
      smokes: this.smokes.map((s) => ({ id: s.id, x: Math.round(s.x * 100) / 100, y: Math.round(s.y * 100) / 100, z: Math.round(s.z * 100) / 100, radius: s.radius, age: now - s.createdAt, rem: Math.max(0, s.until - now) })),
    });
  }
}

function getRoomList() {
  return Array.from(rooms.values()).map((r) => r.getSummary());
}

// Main Server Tick (20 Hz)
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  for (const room of rooms.values()) {
    room.tick(dt, now);
  }
}, 1000 / TICK_RATE);

// ============================================================================
// HTTP + WebSocket Server (with CORS so standalone file:// HTML can connect!)
// ============================================================================
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  if (urlPath === '/api/info' || urlPath === '/api/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      map: ShipMap.name,
      port: PORT,
      ips: getLanIPs(),
      rooms: getRoomList(),
    }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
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
    ips: getLanIPs(),
    port: PORT,
    rooms: getRoomList(),
  });

  client.onMessage = (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }

    if (msg.type === 'list_rooms') {
      client.send({ type: 'room_list', rooms: getRoomList(), ips: getLanIPs(), port: PORT });
      return;
    }

    if (msg.type === 'create_room') {
      // Leave previous room if any
      if (client.roomId && rooms.has(client.roomId)) rooms.get(client.roomId).removeHuman(id);
      const name = String(msg.name || '房主').trim().slice(0, 16) || '房主';
      const team = msg.team === 'T' ? 'T' : 'CT';
      const code = genRoomCode();
      const roomName = String(msg.roomName || `${name} 的运输船`).trim().slice(0, 24);
      const room = new Room(code, roomName, id, name, msg.botsPerTeam, msg.winScore);
      rooms.set(code, room);
      room.addHuman(client, name, team);
      return;
    }

    if (msg.type === 'join' || msg.type === 'join_room') {
      if (client.roomId && rooms.has(client.roomId)) rooms.get(client.roomId).removeHuman(id);
      const name = String(msg.name || '特种兵').trim().slice(0, 16) || '特种兵';
      const team = msg.team === 'T' ? 'T' : 'CT';
      const reqCode = msg.roomCode ? String(msg.roomCode).trim() : '';

      let room = reqCode ? rooms.get(reqCode) : null;
      if (!room && !reqCode) {
        // Join first active room or create one automatically
        room = rooms.values().next().value;
        if (!room) {
          const code = genRoomCode();
          room = new Room(code, `${name} 的运输船`, id, name, msg.botsPerTeam ?? 3, msg.winScore ?? 40);
          rooms.set(code, room);
        }
      }
      if (!room) {
        client.send({ type: 'room_error', text: `未找到房间号 ${reqCode}，请检查房主提供的房间号` });
        return;
      }
      room.addHuman(client, name, team);
      return;
    }

    const room = client.roomId ? rooms.get(client.roomId) : null;
    if (!room) return;

    if (msg.type === 'move') {
      const p = room.players.get(id);
      if (!p || !p.alive) return;
      p.x = Math.max(-13.6, Math.min(13.6, Number(msg.x) || 0));
      p.y = Math.max(-0.5, Math.min(10, Number(msg.y) || 0));
      p.z = Math.max(-26.8, Math.min(26.8, Number(msg.z) || 0));
      p.yaw = Number(msg.yaw) || 0;
      p.pitch = Number(msg.pitch) || 0;
      p.crouch = !!msg.crouch;
      p.lean = Math.max(-1, Math.min(1, Number(msg.lean) || 0));
      if (msg.weapon && ShipMap.WEAPONS[msg.weapon]) p.weapon = msg.weapon;
    } else if (msg.type === 'fire') {
      const p = room.players.get(id);
      if (p && p.alive) room.handleShot(p, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.weapon || p.weapon, !!msg.heavy);
    } else if (msg.type === 'throw_grenade') {
      const p = room.players.get(id);
      if (p && p.alive) room.spawnGrenade(p, msg.kind, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.power);
    } else if (msg.type === 'set_bots') {
      if (room.hostId !== id) return; // Host only
      room.botsPerTeam = Math.max(0, Math.min(5, Math.floor(Number(msg.count) || 0)));
      room.syncBots();
      room.broadcast({ type: 'chat', system: true, text: `房主将 AI 补位调整为每队 ${room.botsPerTeam} 人` });
    } else if (msg.type === 'reset_match') {
      if (room.hostId !== id) return;
      room.resetMatch();
    } else if (msg.type === 'switch_team') {
      const p = room.players.get(id);
      if (!p) return;
      p.team = p.team === 'CT' ? 'T' : 'CT';
      room.respawnPlayer(p);
      room.syncBots();
      client.send({
        type: 'joined',
        id: p.id, team: p.team, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp,
        roomCode: room.code, roomName: room.name, isHost: room.hostId === id, hostName: room.hostName,
        winScore: room.winScore, botsPerTeam: room.botsPerTeam,
      });
    } else if (msg.type === 'chat') {
      const p = room.players.get(id);
      const text = String(msg.text || '').trim().slice(0, 120);
      if (p && text) room.broadcast({ type: 'chat', name: p.name, team: p.team, text });
    }
  };

  client.onClose = () => {
    clients.delete(id);
    if (client.roomId && rooms.has(client.roomId)) {
      rooms.get(client.roomId).removeHuman(id);
    }
  };
});

function getLanIPs() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name]) {
      if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  console.log('\n=======================================================');
  console.log('  HTML CS LAN - 运输船 (多房间房主联机服务端) 已启动!');
  console.log('=======================================================');
  console.log(`  本机访问:   http://localhost:${PORT}`);
  for (const ip of ips) {
    console.log(`  局域网联机: http://${ip}:${PORT}`);
  }
  console.log('=======================================================\n');
});
