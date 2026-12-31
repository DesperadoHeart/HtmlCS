'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');
fs.mkdirSync(DIST, { recursive: true });

function readPub(rel) {
  return fs.readFileSync(path.join(PUB, rel), 'utf8');
}

// ============================================================================
// Embedded Local Match Engine (runs automatically when opened via file://)
// Provides full AI Bot 4v4 TDM, hit detection, HE/Smoke/Flash physics & scoring
// ============================================================================
const LOCAL_NET_SHIM = `
(function (root) {
  'use strict';

  class LocalMatchEngine {
    constructor(onMessage) {
      this.onMessage = onMessage;
      this.Map = root.ShipMap;
      this.players = new Map();
      this.grenades = [];
      this.smokes = [];
      this.nextId = 1;
      this.myId = 'local_player';
      this.scoreCT = 0;
      this.scoreT = 0;
      this.winScore = 40;
      this.botsPerTeam = 3;
      this.roundOver = false;
      this.roundResetAt = 0;
      this.lastTick = Date.now();
      this.timer = null;

      this.BOT_CT = ['Alpha-01', 'Ghost-CT', 'Viper-CT', 'Eagle-CT', 'Frost-CT'];
      this.BOT_T = ['Cobra-T', 'Reaper-T', 'Nomad-T', 'Jackal-T', 'Blaze-T'];
      this.BOT_W = ['m4a1', 'ak47', 'ak47', 'deagle', 'awp'];
    }

    start() {
      this.syncBots();
      setTimeout(() => {
        this.emit({
          type: 'welcome',
          id: this.myId,
          winScore: this.winScore,
          botsPerTeam: this.botsPerTeam,
          ips: [],
          port: 3000,
          localMode: true,
        });
      }, 30);
      this.timer = setInterval(() => this.tick(), 50);
    }

    emit(msg) {
      if (this.onMessage) this.onMessage(msg);
    }

    getSpawn(team) {
      const list = this.Map.spawns[team] || this.Map.spawns.CT;
      const sp = list[Math.floor(Math.random() * list.length)];
      return { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw };
    }

    makePlayer(id, name, team, isBot) {
      const sp = this.getSpawn(team);
      return {
        id, name, team, isBot: !!isBot,
        x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0,
        yaw: sp.yaw, pitch: 0, crouch: false, hp: 100, alive: true,
        weapon: team === 'CT' ? 'm4a1' : 'ak47',
        kills: 0, deaths: 0, respawnAt: 0, spawnProtectUntil: Date.now() + 1600,
        wpIndex: Math.floor(Math.random() * this.Map.waypoints.length),
        nextFireAt: 0, nextNadeAt: Date.now() + 9000 + Math.random() * 12000,
        blindUntil: 0, strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeSwitchAt: 0, stuckTimer: 0, lastX: sp.x, lastZ: sp.z,
      };
    }

    respawn(p) {
      const sp = this.getSpawn(p.team);
      p.x = sp.x; p.y = sp.y; p.z = sp.z; p.vx = p.vy = p.vz = 0;
      p.yaw = sp.yaw; p.pitch = 0; p.crouch = false; p.hp = 100; p.alive = true;
      p.respawnAt = 0; p.spawnProtectUntil = Date.now() + 1500;
      if (p.isBot) {
        p.weapon = this.BOT_W[Math.floor(Math.random() * this.BOT_W.length)];
        p.wpIndex = Math.floor(Math.random() * this.Map.waypoints.length);
      }
      this.emit({ type: 'respawn', id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp });
    }

    syncBots() {
      for (const team of ['CT', 'T']) {
        const bots = [];
        for (const p of this.players.values()) if (p.team === team && p.isBot) bots.push(p);
        while (bots.length < this.botsPerTeam) {
          const id = 'bot_' + (this.nextId++);
          const names = team === 'CT' ? this.BOT_CT : this.BOT_T;
          const b = this.makePlayer(id, names[bots.length % names.length], team, true);
          this.players.set(id, b);
          bots.push(b);
        }
        while (bots.length > this.botsPerTeam) {
          const b = bots.pop();
          this.players.delete(b.id);
        }
      }
    }

    send(msg) {
      if (msg.type === 'join') {
        const team = msg.team === 'T' ? 'T' : 'CT';
        if (typeof msg.botsPerTeam === 'number') this.botsPerTeam = Math.max(0, Math.min(5, msg.botsPerTeam));
        const p = this.makePlayer(this.myId, msg.name || '特种兵01', team, false);
        this.players.set(this.myId, p);
        this.syncBots();
        this.emit({ type: 'joined', id: p.id, team: p.team, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp });
        this.emit({ type: 'chat', system: true, text: p.name + ' 加入了单机离线实战模式 (' + (team === 'CT' ? '保卫者 CT' : '潜伏者 T') + ')' });
      } else if (msg.type === 'move') {
        const p = this.players.get(this.myId);
        if (!p || !p.alive) return;
        p.x = msg.x; p.y = msg.y; p.z = msg.z; p.yaw = msg.yaw; p.pitch = msg.pitch;
        p.crouch = !!msg.crouch; if (msg.weapon) p.weapon = msg.weapon;
      } else if (msg.type === 'fire') {
        const p = this.players.get(this.myId);
        if (p && p.alive) this.handleShot(p, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.weapon || p.weapon);
      } else if (msg.type === 'throw_grenade') {
        const p = this.players.get(this.myId);
        if (p && p.alive) this.spawnGrenade(p, msg.kind, msg.ox, msg.oy, msg.oz, msg.dx, msg.dy, msg.dz, msg.power);
      } else if (msg.type === 'set_bots') {
        this.botsPerTeam = Math.max(0, Math.min(5, Number(msg.count) || 0));
        this.syncBots();
      } else if (msg.type === 'switch_team') {
        const p = this.players.get(this.myId);
        if (!p) return;
        p.team = p.team === 'CT' ? 'T' : 'CT';
        this.respawn(p);
        this.emit({ type: 'joined', id: p.id, team: p.team, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp });
      } else if (msg.type === 'chat') {
        const p = this.players.get(this.myId);
        if (p && msg.text) this.emit({ type: 'chat', name: p.name, team: p.team, text: msg.text });
      }
    }

    handleShot(shooter, ox, oy, oz, dx, dy, dz, weaponId) {
      if (this.roundOver) return;
      const w = this.Map.WEAPONS[weaponId] || this.Map.WEAPONS.m4a1;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len; dy /= len; dz /= len;
      const mapHit = this.Map.raycastMap(ox, oy, oz, dx, dy, dz, w.range);
      let hitT = mapHit ? mapHit.dist : w.range;
      let hitPlayer = null, hitHead = false;

      for (const t of this.players.values()) {
        if (t.id === shooter.id || !t.alive || t.team === shooter.team) continue;
        const h = t.crouch ? 1.25 : 1.78;
        const tH = this.Map.rayIntersectsBox(ox, oy, oz, dx, dy, dz, { minX: t.x - 0.24, maxX: t.x + 0.24, minY: t.y + h - 0.34, maxY: t.y + h + 0.08, minZ: t.z - 0.24, maxZ: t.z + 0.24 }, hitT);
        if (tH >= 0 && tH < hitT) { hitT = tH; hitPlayer = t; hitHead = true; }
        const tB = this.Map.rayIntersectsBox(ox, oy, oz, dx, dy, dz, { minX: t.x - 0.38, maxX: t.x + 0.38, minY: t.y, maxY: t.y + h - 0.30, minZ: t.z - 0.38, maxZ: t.z + 0.38 }, hitT);
        if (tB >= 0 && tB < hitT) { hitT = tB; hitPlayer = t; hitHead = false; }
      }

      if (shooter.id !== this.myId) {
        this.emit({ type: 'shot', id: shooter.id, weapon: w.id, ox, oy, oz, ex: ox + dx * hitT, ey: oy + dy * hitT, ez: oz + dz * hitT, hitPlayer: hitPlayer ? hitPlayer.id : null, headshot: hitHead });
      }
      if (hitPlayer && Date.now() >= hitPlayer.spawnProtectUntil) {
        const dmg = Math.round(w.damage * (hitHead ? w.headMult : 1));
        hitPlayer.hp = Math.max(0, hitPlayer.hp - dmg);
        if (shooter.id === this.myId) this.emit({ type: 'hit_confirm', targetId: hitPlayer.id, damage: dmg, headshot: hitHead, killed: hitPlayer.hp <= 0 });
        if (hitPlayer.id === this.myId) this.emit({ type: 'damaged', hp: hitPlayer.hp, fromX: shooter.x, fromZ: shooter.z, damage: dmg, headshot: hitHead });
        if (hitPlayer.hp <= 0) this.recordKill(shooter, hitPlayer, w.shortName, hitHead);
      }
    }

    recordKill(killer, victim, weaponShort, headshot) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnAt = Date.now() + 3500;
      if (killer && killer.id !== victim.id) {
        killer.kills++;
        if (killer.team === 'CT') this.scoreCT++; else this.scoreT++;
      }
      this.emit({
        type: 'kill', killerId: killer ? killer.id : '', killerName: killer ? killer.name : '', killerTeam: killer ? killer.team : 'CT',
        victimId: victim.id, victimName: victim.name, victimTeam: victim.team,
        weapon: weaponShort, headshot: !!headshot, scoreCT: this.scoreCT, scoreT: this.scoreT,
      });
      if (this.scoreCT >= this.winScore || this.scoreT >= this.winScore) {
        this.roundOver = true;
        this.roundResetAt = Date.now() + 6500;
        this.emit({ type: 'round_over', winner: this.scoreCT >= this.winScore ? 'CT' : 'T', scoreCT: this.scoreCT, scoreT: this.scoreT });
      }
    }

    spawnGrenade(thrower, kind, ox, oy, oz, dx, dy, dz, power) {
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len; dy /= len; dz /= len;
      const valid = kind === 'smoke' ? 'smoke' : (kind === 'flash' ? 'flash' : 'he');
      const spd = power === 'lob' ? 9.5 : 17.5;
      const fuse = valid === 'flash' ? 1450 : (valid === 'smoke' ? 1650 : 2100);
      this.grenades.push({
        id: 'g_' + (this.nextId++), kind: valid, ownerId: thrower.id, ownerName: thrower.name, ownerTeam: thrower.team,
        x: ox + dx * 0.45, y: oy + dy * 0.45, z: oz + dz * 0.45,
        vx: dx * spd, vy: dy * spd + (power === 'lob' ? 2.4 : 4.2), vz: dz * spd,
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

    tick() {
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTick) / 1000);
      this.lastTick = now;

      if (this.roundOver && now >= this.roundResetAt) {
        this.scoreCT = this.scoreT = 0; this.roundOver = false; this.grenades.length = 0; this.smokes.length = 0;
        for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; this.respawn(p); }
        this.emit({ type: 'match_reset', scoreCT: 0, scoreT: 0 });
      }

      for (const p of this.players.values()) {
        if (!p.alive) {
          if (p.respawnAt && now >= p.respawnAt) this.respawn(p);
          continue;
        }
        if (!p.isBot) continue;

        let target = null, bestDist = 42;
        const eyeY = p.y + 1.55;
        for (const o of this.players.values()) {
          if (!o.alive || o.team === p.team) continue;
          const dx = o.x - p.x, dy = o.y + 1.35 - eyeY, dz = o.z - p.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < bestDist && !this.Map.raycastMap(p.x, eyeY, p.z, dx / dist, dy / dist, dz / dist, dist - 0.35) && !this.isBlockedBySmoke(p.x, eyeY, p.z, o.x, o.y + 1.35, o.z)) {
            bestDist = dist; target = o;
          }
        }
        const spd = 4.6;
        if (p.blindUntil && now < p.blindUntil) {
          p.vx *= 0.9; p.vz *= 0.9; p.yaw += dt * 2.5;
        } else if (target) {
          const dx = target.x - p.x, dy = target.y + 1.32 - eyeY, dz = target.z - p.z;
          const desiredYaw = Math.atan2(dx, dz), desiredPitch = Math.atan2(dy, Math.hypot(dx, dz) || 0.001);
          let diff = desiredYaw - p.yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
          p.yaw += diff * Math.min(1, dt * 8); p.pitch += (desiredPitch - p.pitch) * Math.min(1, dt * 8);
          if (now > p.strafeSwitchAt) { p.strafeDir = Math.random() < 0.5 ? -1 : 1; p.strafeSwitchAt = now + 700 + Math.random() * 1100; }
          const fwdF = bestDist > 16 ? 0.45 : (bestDist < 6 ? -0.45 : 0);
          p.vx = Math.sin(p.yaw) * spd * fwdF + Math.cos(p.yaw) * p.strafeDir * spd * 0.65;
          p.vz = Math.cos(p.yaw) * spd * fwdF - Math.sin(p.yaw) * p.strafeDir * spd * 0.65;
          if (bestDist > 8 && bestDist < 22 && now >= p.nextNadeAt && !this.roundOver && this.grenades.length < 4) {
            p.nextNadeAt = now + 15000 + Math.random() * 15000;
            this.spawnGrenade(p, Math.random() < 0.55 ? 'he' : (Math.random() < 0.6 ? 'smoke' : 'flash'), p.x, eyeY, p.z, dx / bestDist, dy / bestDist + 0.16, dz / bestDist, 'full');
          }
          if (Math.abs(diff) < 0.22 && now >= p.nextFireAt && !this.roundOver) {
            const w = this.Map.WEAPONS[p.weapon] || this.Map.WEAPONS.m4a1;
            p.nextFireAt = now + Math.max(w.fireRate * 2200, 260) + Math.random() * 240;
            const inc = p.weapon === 'awp' ? 0.038 : 0.068;
            this.handleShot(p, p.x, eyeY, p.z, Math.sin(p.yaw) * Math.cos(p.pitch) + (Math.random() - 0.5) * inc, Math.sin(p.pitch) + (Math.random() - 0.5) * inc, Math.cos(p.yaw) * Math.cos(p.pitch) + (Math.random() - 0.5) * inc, p.weapon);
          }
        } else {
          const wp = this.Map.waypoints[p.wpIndex] || this.Map.waypoints[0];
          const dx = wp.x - p.x, dz = wp.z - p.z, dist = Math.hypot(dx, dz);
          if (dist < 1.6) p.wpIndex = Math.floor(Math.random() * this.Map.waypoints.length);
          else {
            let diff = Math.atan2(dx, dz) - p.yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
            p.yaw += diff * Math.min(1, dt * 6); p.pitch *= 0.85; p.vx = (dx / dist) * spd; p.vz = (dz / dist) * spd;
          }
          if (Math.hypot(p.x - p.lastX, p.z - p.lastZ) < 0.05) { p.stuckTimer += dt; if (p.stuckTimer > 0.7) { p.wpIndex = Math.floor(Math.random() * this.Map.waypoints.length); p.stuckTimer = 0; } } else p.stuckTimer = 0;
          p.lastX = p.x; p.lastZ = p.z;
        }
        p.vy -= 22 * dt;
        this.Map.resolvePlayerMove(p, { x: p.vx, y: p.vy, z: p.vz }, 0.36, 1.78, dt);
        if (p.y < 0) { p.y = 0; p.vy = 0; }
      }

      // Step grenades
      const r = 0.12;
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const g = this.grenades[i];
        let bounced = false;
        g.x += g.vx * dt;
        for (const b of this.Map.boxes) if (g.y + r > b.minY && g.y - r < b.maxY && g.z + r > b.minZ && g.z - r < b.maxZ && g.x + r > b.minX && g.x - r < b.maxX) { g.x = g.vx > 0 ? b.minX - r : b.maxX + r; g.vx = -g.vx * 0.52; bounced = true; }
        g.z += g.vz * dt;
        for (const b of this.Map.boxes) if (g.y + r > b.minY && g.y - r < b.maxY && g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ) { g.z = g.vz > 0 ? b.minZ - r : b.maxZ + r; g.vz = -g.vz * 0.52; bounced = true; }
        g.vy -= 18.5 * dt; g.y += g.vy * dt;
        for (const b of this.Map.boxes) if (g.x + r > b.minX && g.x - r < b.maxX && g.z + r > b.minZ && g.z - r < b.maxZ && g.y + r > b.minY && g.y - r < b.maxY) {
          if (g.vy < 0) { g.y = b.maxY + r; if (Math.abs(g.vy) > 1.4) bounced = true; g.vy = -g.vy * 0.42; if (Math.abs(g.vy) < 0.7) g.vy = 0; g.vx *= 0.78; g.vz *= 0.78; }
          else { g.y = b.minY - r; g.vy = -g.vy * 0.45; bounced = true; }
        }
        if (bounced) this.emit({ type: 'grenade_bounce', x: g.x, y: g.y, z: g.z });
        if (now >= g.detonateAt) {
          this.grenades.splice(i, 1);
          if (g.kind === 'he') {
            this.emit({ type: 'explode', x: g.x, y: g.y, z: g.z, radius: 7.2 });
            const owner = this.players.get(g.ownerId);
            for (const t of this.players.values()) {
              if (!t.alive || (t.id !== g.ownerId && t.team === g.ownerTeam) || now < t.spawnProtectUntil) continue;
              const dist = Math.hypot(t.x - g.x, (t.y + 1) - g.y, t.z - g.z);
              if (dist > 7.2) continue;
              const wall = dist > 0.35 && this.Map.raycastMap(g.x, g.y + 0.15, g.z, (t.x - g.x) / dist, (t.y + 1 - g.y) / dist, (t.z - g.z) / dist, dist - 0.25);
              const dmg = Math.round(112 * (1 - dist / 7.2) * (wall ? 0.22 : 1) * (t.id === g.ownerId ? 0.55 : 1));
              if (dmg <= 0) continue;
              t.hp = Math.max(0, t.hp - dmg);
              if (t.id === this.myId) this.emit({ type: 'damaged', hp: t.hp, fromX: g.x, fromZ: g.z, damage: dmg });
              if (g.ownerId === this.myId && t.id !== this.myId) this.emit({ type: 'hit_confirm', targetId: t.id, damage: dmg, headshot: false, killed: t.hp <= 0 });
              if (t.hp <= 0) this.recordKill(owner, t, '手雷', false);
            }
          } else if (g.kind === 'flash') {
            this.emit({ type: 'flash_pop', x: g.x, y: g.y, z: g.z });
            for (const p of this.players.values()) {
              if (!p.alive || !p.isBot) continue;
              const dist = Math.hypot(g.x - p.x, g.y - (p.y + 1.55), g.z - p.z);
              if (dist < 22 && !this.Map.raycastMap(p.x, p.y + 1.55, p.z, (g.x - p.x) / dist, (g.y - p.y - 1.55) / dist, (g.z - p.z) / dist, dist - 0.25)) p.blindUntil = now + 2800;
            }
          } else {
            const sm = { id: g.id, x: g.x, y: Math.max(0.1, g.y), z: g.z, radius: 4.1, createdAt: now, until: now + 14000 };
            this.smokes.push(sm);
            this.emit({ type: 'smoke_deploy', id: sm.id, x: sm.x, y: sm.y, z: sm.z, radius: sm.radius, duration: 14000 });
          }
        }
      }
      for (let i = this.smokes.length - 1; i >= 0; i--) if (now >= this.smokes[i].until) this.smokes.splice(i, 1);

      this.emit({
        type: 'state', t: now, scoreCT: this.scoreCT, scoreT: this.scoreT, botsPerTeam: this.botsPerTeam,
        players: Array.from(this.players.values()),
        grenades: this.grenades.map((g) => ({ id: g.id, kind: g.kind, x: g.x, y: g.y, z: g.z })),
        smokes: this.smokes.map((s) => ({ id: s.id, x: s.x, y: s.y, z: s.z, radius: s.radius, age: now - s.createdAt, rem: Math.max(0, s.until - now) })),
      });
    }
  }

  class NetClient {
    constructor(handlers) {
      this.handlers = handlers || {};
      this.ws = null;
      this.local = null;
      this.connected = false;
      this.myId = null;
    }

    connect() {
      // Automatically run in offline single-file mode if opened via file://
      if (location.protocol === 'file:' || !location.host) {
        this._startLocal();
        return;
      }
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        this.ws = new WebSocket(proto + '//' + location.host);
      } catch (e) {
        this._startLocal();
        return;
      }
      let opened = false;
      this.ws.onopen = () => {
        opened = true;
        this.connected = true;
        if (this.handlers.onConnect) this.handlers.onConnect();
      };
      this.ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.type === 'welcome') this.myId = msg.id;
        if (this.handlers.onMessage) this.handlers.onMessage(msg);
      };
      this.ws.onclose = () => {
        if (!opened) {
          this._startLocal();
        } else {
          this.connected = false;
          if (this.handlers.onDisconnect) this.handlers.onDisconnect();
        }
      };
    }

    _startLocal() {
      if (this.local) return;
      this.local = new LocalMatchEngine((msg) => {
        if (msg.type === 'welcome') this.myId = msg.id;
        if (this.handlers.onMessage) this.handlers.onMessage(msg);
      });
      this.connected = true;
      if (this.handlers.onConnect) this.handlers.onConnect();
      this.local.start();
    }

    send(obj) {
      if (this.local) this.local.send(obj);
      else if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
    }
  }

  root.NetClient = NetClient;
})(window);
`;

// 1. Build Standalone Playable Game HTML
let gameHtml = readPub('index.html');
const css = readPub('style.css');
const scriptsOrder = ['js/math.js', 'js/map.js', 'js/textures.js', 'js/renderer.js', 'js/models.js', 'js/audio.js'];
let bundledJs = scriptsOrder.map((f) => `/* === ${f} === */\n` + readPub(f)).join('\n\n');
bundledJs += '\n\n/* === local-net-shim === */\n' + LOCAL_NET_SHIM;
bundledJs += '\n\n/* === js/game.js === */\n' + readPub('js/game.js').replace(
  'lanAddrEl.textContent = `局域网联机地址: ${lanUrlDisplay}`;',
  'lanAddrEl.textContent = msg.localMode ? "本地离线单机模式 · 内置 AI 实战 (局域网联机请运行 node server.js)" : `局域网联机地址: ${lanUrlDisplay}`;'
);

gameHtml = gameHtml.replace('<link rel="stylesheet" href="style.css" />', `<style>\n${css}\n</style>`);
gameHtml = gameHtml.replace(
  /<script src="js\/math\.js"><\/script>[\s\S]*?<script src="js\/game\.js"><\/script>/,
  `<script>\n${bundledJs}\n</script>`
);

const gameOut = path.join(DIST, 'HTML-CS-运输船.html');
fs.writeFileSync(gameOut, gameHtml, 'utf8');

// 2. Build Standalone 3D Character Preview HTML
let previewHtml = readPub('preview.html');
const previewScripts = ['js/math.js', 'js/textures.js', 'js/renderer.js', 'js/models.js']
  .map((f) => `/* === ${f} === */\n` + readPub(f)).join('\n\n');
previewHtml = previewHtml.replace(
  /<script src="js\/math\.js"><\/script>[\s\S]*?<script src="js\/models\.js"><\/script>/,
  `<script>\n${previewScripts}\n</script>`
);
previewHtml = previewHtml.replace('href="/"', 'href="HTML-CS-运输船.html"');

const previewOut = path.join(DIST, 'HTML-CS-人物预览.html');
fs.writeFileSync(previewOut, previewHtml, 'utf8');

const kbGame = (fs.statSync(gameOut).size / 1024).toFixed(1);
const kbPreview = (fs.statSync(previewOut).size / 1024).toFixed(1);
console.log(`Built standalone HTML files:`);
console.log(`  - ${gameOut} (${kbGame} KB)`);
console.log(`  - ${previewOut} (${kbPreview} KB)`);
