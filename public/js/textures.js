(function (root) {
  'use strict';

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function addNoise(ctx, w, h, alpha, mono) {
    // Ultra-fine imperceptible organic grain (zero visible sand/speckle noise)
    const softAlpha = alpha * 0.16;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    let seed = 1337;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 2 * softAlpha;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + (mono ? n : (rnd() - 0.5) * 2 * softAlpha)));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + (mono ? n : (rnd() - 0.5) * 2 * softAlpha)));
    }
    ctx.putImageData(img, 0, 0);
  }

  // Smooth large-scale weathering / grime / sun-bleach blotches (zero pixel static noise!)
  function addMacroWeathering(ctx, w, h, seedVal, darkRgba, lightRgba, count) {
    let seed = seedVal;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < count; i++) {
      const x = rnd() * w, y = rnd() * h;
      const r = 48 + rnd() * 130;
      const isDark = rnd() < 0.62;
      const g = ctx.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, isDark ? darkRgba : lightRgba);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  // 1. Corrugated Shipping Container Texture
  function genContainerTex(baseHex, darkHex, hiHex, codeText) {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Corrugated vertical steel ribs
    const ribW = 24;
    for (let x = 22; x < 490; x += ribW) {
      const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
      g.addColorStop(0.0, darkHex);
      g.addColorStop(0.22, hiHex);
      g.addColorStop(0.55, baseHex);
      g.addColorStop(0.82, darkHex);
      g.addColorStop(1.0, baseHex);
      ctx.fillStyle = g;
      ctx.fillRect(x, 26, ribW, 460);
    }

    // Top & Bottom structural steel rails
    ctx.fillStyle = darkHex;
    ctx.fillRect(0, 0, 512, 30);
    ctx.fillRect(0, 482, 512, 30);
    ctx.fillStyle = hiHex;
    ctx.fillRect(0, 28, 512, 4);
    ctx.fillRect(0, 480, 512, 3);

    // Side pillars & corner castings
    ctx.fillStyle = darkHex;
    ctx.fillRect(0, 0, 24, 512);
    ctx.fillRect(488, 0, 24, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(4, 4, 18, 22);
    ctx.fillRect(490, 4, 18, 22);
    ctx.fillRect(4, 486, 18, 22);
    ctx.fillRect(490, 486, 18, 22);

    // Subtle weathering & rust streaks along bottom & top seam (clean soft gradients, zero static noise)
    const topAO = ctx.createLinearGradient(0, 30, 0, 74);
    topAO.addColorStop(0, 'rgba(0, 0, 0, 0.32)');
    topAO.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topAO;
    ctx.fillRect(24, 30, 464, 44);

    const rust = ctx.createLinearGradient(0, 405, 0, 485);
    rust.addColorStop(0, 'rgba(62, 30, 14, 0)');
    rust.addColorStop(1, 'rgba(52, 24, 10, 0.42)');
    ctx.fillStyle = rust;
    ctx.fillRect(24, 405, 464, 80);

    // Subtle vertical rain/rust drip stains under top rail
    for (let rx = 46; rx < 470; rx += 64) {
      const dg = ctx.createLinearGradient(rx, 30, rx, 110 + (rx % 40));
      dg.addColorStop(0, 'rgba(40, 20, 10, 0.24)');
      dg.addColorStop(1, 'rgba(40, 20, 10, 0)');
      ctx.fillStyle = dg;
      ctx.fillRect(rx, 30, 4, 80 + (rx % 40));
    }

    // Crisp maritime stencil markings (slightly weathered industrial paint)
    ctx.fillStyle = 'rgba(225, 228, 224, 0.76)';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(codeText, 44, 102);
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = 'rgba(218, 222, 220, 0.60)';
    ctx.fillText('MAX GROSS  30,480 KG', 44, 128);
    ctx.fillText('TARE        2,250 KG', 44, 148);

    // Cargo stripe badge on right
    ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.fillRect(360, 72, 108, 42);
    ctx.fillStyle = 'rgba(228, 232, 228, 0.68)';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('CARGO', 376, 101);

    // Realistic paint-chipping & salt-spray weathering (smooth gradients + sharp scratches, zero static)
    addMacroWeathering(ctx, 512, 512, codeText.charCodeAt(0) * 131 + codeText.charCodeAt(3) * 17, 'rgba(18, 14, 12, 0.22)', 'rgba(215, 218, 212, 0.12)', 16);
    ctx.strokeStyle = 'rgba(195, 200, 204, 0.18)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 22; i++) {
      const sx = 28 + ((i * 73) % 448);
      const sy = 44 + ((i * 119) % 412);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 16 + (i % 18), sy + ((i % 2) ? 5 : -4));
      ctx.stroke();
    }

    addNoise(ctx, 512, 512, 8, true);
    return c;
  }

  // 2. Wooden Military Supply Crate Texture
  function genCrateTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#7b6145';
    ctx.fillRect(0, 0, 512, 512);

    // Horizontal weathered timber planks
    const plankH = 64;
    for (let y = 0; y < 512; y += plankH) {
      const shade = ((y / plankH) % 2 === 0) ? '#81664a' : '#72593e';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, plankH - 2);
      // Wood grain lines
      ctx.strokeStyle = 'rgba(42, 26, 12, 0.26)';
      ctx.lineWidth = 1.5;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        const gy = y + 6 + g * 10;
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(170, gy + (g % 2 ? 3 : -3), 340, gy - 2, 512, gy + 1);
        ctx.stroke();
      }
      // Realistic timber knot
      const kx = 85 + ((y * 37) % 340);
      ctx.fillStyle = 'rgba(42, 24, 10, 0.34)';
      ctx.beginPath(); ctx.ellipse(kx, y + 30, 14, 5, 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(26, 14, 6, 0.62)';
      ctx.fillRect(0, y + plankH - 3, 512, 3);
    }

    // Diagonal brace
    ctx.save();
    ctx.beginPath();
    ctx.rect(42, 42, 428, 428);
    ctx.clip();
    ctx.translate(256, 256);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#8b6f50';
    ctx.fillRect(-340, -32, 680, 64);
    ctx.strokeStyle = 'rgba(32, 18, 8, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-340, -32, 680, 64);
    ctx.restore();

    // Outer thick wooden frame with baked recessed inner AO shadow for crisp 3D depth
    ctx.fillStyle = 'rgba(16, 8, 4, 0.42)';
    ctx.fillRect(44, 44, 424, 14);
    ctx.fillRect(44, 44, 14, 424);
    ctx.fillStyle = '#896e50';
    ctx.fillRect(0, 0, 512, 44);
    ctx.fillRect(0, 468, 512, 44);
    ctx.fillRect(0, 0, 44, 512);
    ctx.fillRect(468, 0, 44, 512);
    // Crisp bevel highlight on frame edges
    ctx.fillStyle = 'rgba(230, 205, 170, 0.18)';
    ctx.fillRect(4, 4, 504, 4);
    ctx.fillRect(4, 4, 4, 504);

    ctx.strokeStyle = 'rgba(30, 16, 8, 0.78)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 508, 508);
    ctx.strokeRect(44, 44, 424, 424);

    // Oiled dark-iron corner brackets & nails
    ctx.fillStyle = '#2d3237';
    const cs = 38;
    ctx.fillRect(0, 0, cs, cs);
    ctx.fillRect(512 - cs, 0, cs, cs);
    ctx.fillRect(0, 512 - cs, cs, cs);
    ctx.fillRect(512 - cs, 512 - cs, cs, cs);

    ctx.fillStyle = '#14171a';
    for (const [nx, ny] of [[12,12],[26,12],[12,26],[498,12],[484,12],[498,26],[12,498],[26,498],[498,498],[484,498]]) {
      ctx.beginPath(); ctx.arc(nx, ny, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Military stencil + realistic dirt/moisture weathering
    ctx.fillStyle = 'rgba(24, 18, 12, 0.65)';
    ctx.font = 'bold 28px monospace';
    ctx.fillText('SUPPLY 5.56', 70, 96);
    addMacroWeathering(ctx, 512, 512, 8821, 'rgba(24, 16, 10, 0.24)', 'rgba(195, 175, 145, 0.10)', 14);

    addNoise(ctx, 512, 512, 9, true);
    return c;
  }

  // 3. Riveted Steel Ship Deck Texture
  function genDeckTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#3b434c';
    ctx.fillRect(0, 0, 512, 512);

    // Weathered naval steel plate grid
    for (let y = 0; y < 512; y += 128) {
      for (let x = 0; x < 512; x += 256) {
        const shade = ((x / 256 + y / 128) % 2 === 0) ? '#3f4750' : '#373f48';
        ctx.fillStyle = shade;
        ctx.fillRect(x + 2, y + 2, 252, 124);
        ctx.strokeStyle = 'rgba(14, 18, 22, 0.80)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, 253, 125);
        // Crisp beveled metallic plate lip highlight
        ctx.fillStyle = 'rgba(195, 208, 220, 0.11)';
        ctx.fillRect(x + 4, y + 4, 248, 2);
        ctx.fillRect(x + 4, y + 4, 2, 120);
        // Plate rivets
        ctx.fillStyle = 'rgba(180, 192, 202, 0.24)';
        for (let rx = x + 16; rx < x + 248; rx += 32) {
          ctx.fillRect(rx, y + 8, 4, 4);
          ctx.fillRect(rx, y + 114, 4, 4);
        }
      }
    }

    // Subtle diamond-plate non-slip hatch + maritime oil/salt stains
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    for (let i = -512; i < 1024; i += 24) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i + 512, 0); ctx.lineTo(i, 512); ctx.stroke();
    }
    addMacroWeathering(ctx, 512, 512, 4129, 'rgba(14, 16, 20, 0.28)', 'rgba(170, 182, 192, 0.10)', 18);

    addNoise(ctx, 512, 512, 8, true);
    return c;
  }

  // 4. Naval Bulkhead Wall Texture
  function genWallHullTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#5a646e');
    g.addColorStop(0.75, '#4b555f');
    g.addColorStop(1, '#373f48');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Panel seams & ribs
    ctx.strokeStyle = 'rgba(18, 24, 30, 0.55)';
    ctx.lineWidth = 3;
    for (let x = 0; x < 512; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
      ctx.fillStyle = 'rgba(220,230,240,0.07)';
      ctx.fillRect(x + 3, 0, 3, 512);
    }
    for (let y = 128; y < 512; y += 128) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    // Lower weathered hazard stripe accent
    ctx.fillStyle = '#a47e24';
    ctx.fillRect(0, 466, 512, 46);
    ctx.fillStyle = '#1d2024';
    for (let x = -64; x < 576; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 466); ctx.lineTo(x + 24, 466);
      ctx.lineTo(x - 10, 512); ctx.lineTo(x - 34, 512);
      ctx.closePath(); ctx.fill();
    }
    addMacroWeathering(ctx, 512, 512, 6613, 'rgba(18, 20, 24, 0.22)', 'rgba(185, 195, 205, 0.08)', 14);

    addNoise(ctx, 512, 512, 7, true);
    return c;
  }

  // 5. Industrial Hazard Stripe Texture
  function genHazardTex() {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e0a922';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#1c1f24';
    for (let x = -256; x < 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 32, 0);
      ctx.lineTo(x - 96, 256); ctx.lineTo(x - 128, 256);
      ctx.closePath(); ctx.fill();
    }
    addNoise(ctx, 256, 256, 8, true);
    return c;
  }

  // 6. Bridge White & Bridge Glass & Hull Red
  function genSolidWeatheredTex(hex, seamColor, noiseAmt) {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 256, 256);
    if (seamColor) {
      ctx.strokeStyle = seamColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 254, 126);
      ctx.strokeRect(1, 129, 254, 126);
    }
    addNoise(ctx, 256, 256, noiseAmt || 7, true);
    return c;
  }

  function genBridgeGlassTex() {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#1c3e5a');
    g.addColorStop(0.45, '#2b5e82');
    g.addColorStop(1, '#102436');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    // Diagonal sky sheen
    ctx.fillStyle = 'rgba(200, 232, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(140, 0); ctx.lineTo(60, 256); ctx.lineTo(0, 256);
    ctx.closePath(); ctx.fill();
    // Window mullions
    ctx.fillStyle = '#1b2229';
    ctx.fillRect(0, 0, 256, 14);
    ctx.fillRect(0, 242, 256, 14);
    ctx.fillRect(0, 0, 12, 256);
    ctx.fillRect(122, 0, 12, 256);
    ctx.fillRect(244, 0, 12, 256);
    return c;
  }

  // 7. Ultra-Clean Satin Anodized Gunmetal, Polished Walnut Stock & Crisp Tactical Fabric (Zero Moiré / Zero Noise)
  function genGunMetalTex(baseHex, sheenAmt) {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Smooth broad satin anodized gradient (no 1px zebra lines -> zero grazing-angle moiré!)
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, `rgba(255,255,255,${(sheenAmt * 0.42).toFixed(3)})`);
    g.addColorStop(0.32, 'rgba(255,255,255,0.0)');
    g.addColorStop(0.68, `rgba(0,0,0,${(sheenAmt * 0.35).toFixed(3)})`);
    g.addColorStop(1.0, `rgba(255,255,255,${(sheenAmt * 0.28).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle wide CNC-machined tonal sheen bands (completely smooth & alias-free)
    for (let y = 0; y < 256; y += 24) {
      const band = ctx.createLinearGradient(0, y, 0, y + 18);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.5, `rgba(255,255,255,${(sheenAmt * 0.16).toFixed(3)})`);
      band.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, y, 256, 18);
    }
    return c;
  }

  function genWoodStockTex() {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#854e29');
    g.addColorStop(0.5, '#764220');
    g.addColorStop(1, '#854e29');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 10) {
      ctx.strokeStyle = (y % 20 === 0) ? 'rgba(48, 22, 8, 0.24)' : 'rgba(175, 112, 62, 0.16)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + 5, 170, y - 5, 256, y);
      ctx.stroke();
    }
    return c;
  }

  function genTacticalFabricTex(baseHex, patch1, patch2, patch3) {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Organic multi-tone tactical camo patches (tiled cleanly)
    let seed = 4219;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cols = [patch1, patch2, patch3];
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = cols[i % cols.length];
      const x = rnd() * 256;
      const y = rnd() * 256;
      const rx = 14 + rnd() * 34;
      const ry = 10 + rnd() * 26;
      const rot = rnd() * Math.PI;
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          ctx.save();
          ctx.translate(x + ox, y + oy);
          ctx.rotate(rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Ultra-subtle ripstop fabric pattern + crisp tactical stitched panel seams
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.032)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 12) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    // Crisp double-stitched tactical garment seam lines
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(2, 2, 252, 124);
    ctx.strokeRect(2, 130, 252, 124);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(6, 6, 244, 116);
    ctx.strokeRect(6, 134, 244, 116);
    ctx.setLineDash([]);
    return c;
  }

  // 8. Realistic Organic Blood Splatter Decal (Irregular Core + High-Velocity Spray Tendrils + Micro-Droplets + Gravity Drips)
  function genBloodSplatterTex(seedVal, withDrips) {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    let seed = seedVal;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    const cx = S * 0.5 + (rnd() - 0.5) * 28;
    const cy = S * (withDrips ? 0.42 : 0.50) + (rnd() - 0.5) * 22;

    // Helper: draw irregular organic blob polygon
    function drawOrganicBlob(bx, by, baseR, lobes, jag, fillStyle) {
      ctx.beginPath();
      const pts = [];
      const n = 26;
      const p1 = rnd() * 6.28, p2 = rnd() * 6.28, p3 = rnd() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const wobble = 1.0
          + 0.24 * Math.sin(a * lobes + p1)
          + 0.16 * Math.cos(a * (lobes + 2) + p2)
          + 0.12 * Math.sin(a * 7 + p3)
          + (rnd() - 0.5) * jag;
        const r = baseR * Math.max(0.32, wobble);
        pts.push([bx + Math.cos(a) * r, by + Math.sin(a) * r]);
      }
      ctx.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
      for (let i = 0; i < n; i++) {
        const pCur = pts[i];
        const pNext = pts[(i + 1) % n];
        ctx.quadraticCurveTo(pCur[0], pCur[1], (pCur[0] + pNext[0]) * 0.5, (pCur[1] + pNext[1]) * 0.5);
      }
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }

    // 1. Directional impact spray tendrils shooting outward from the core
    const rayCount = 16 + Math.floor(rnd() * 8);
    for (let i = 0; i < rayCount; i++) {
      const ang = (i / rayCount) * Math.PI * 2 + (rnd() - 0.5) * 0.34;
      const len = 62 + rnd() * 145;
      const w0 = 5 + rnd() * 11;
      const cA = Math.cos(ang), sA = Math.sin(ang);
      const px = -sA, py = cA;
      const bend = (rnd() - 0.5) * 26;
      const startR = 16 + rnd() * 24;
      const sx = cx + cA * startR, sy = cy + sA * startR;
      const ex = cx + cA * (startR + len), ey = cy + sA * (startR + len);
      const mx = (sx + ex) * 0.5 + px * bend, my = (sy + ey) * 0.5 + py * bend;

      const grad = ctx.createLinearGradient(sx, sy, ex, ey);
      grad.addColorStop(0, 'rgba(92, 6, 9, 0.94)');
      grad.addColorStop(0.55, 'rgba(128, 10, 14, 0.86)');
      grad.addColorStop(1, 'rgba(110, 8, 12, 0.55)');

      ctx.beginPath();
      ctx.moveTo(sx + px * w0, sy + py * w0);
      ctx.quadraticCurveTo(mx + px * (w0 * 0.28), my + py * (w0 * 0.28), ex, ey);
      ctx.quadraticCurveTo(mx - px * (w0 * 0.28), my - py * (w0 * 0.28), sx - px * w0, sy - py * w0);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Detached elongated splash drop flying past the tendril tip
      if (rnd() < 0.78) {
        const gap = 10 + rnd() * 28;
        const dx = ex + cA * gap, dy = ey + sA * gap;
        if (dx > 16 && dx < S - 16 && dy > 16 && dy < S - 16) {
          ctx.save();
          ctx.translate(dx, dy);
          ctx.rotate(ang);
          ctx.fillStyle = `rgba(${85 + Math.floor(rnd() * 48)}, 7, 10, ${(0.72 + rnd() * 0.22).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, 5 + rnd() * 11, 2.2 + rnd() * 3.8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // 2. Main irregular organic arterial core + overlapping off-center blotches
    const coreGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 98);
    coreGrad.addColorStop(0, 'rgba(54, 3, 6, 0.97)');
    coreGrad.addColorStop(0.55, 'rgba(112, 8, 12, 0.93)');
    coreGrad.addColorStop(0.88, 'rgba(138, 12, 16, 0.80)');
    coreGrad.addColorStop(1, 'rgba(95, 6, 10, 0.0)');
    drawOrganicBlob(cx, cy, 62 + rnd() * 18, 3 + Math.floor(rnd() * 3), 0.34, coreGrad);

    for (let b = 0; b < 6; b++) {
      const ba = rnd() * Math.PI * 2;
      const bd = 18 + rnd() * 48;
      const br = 18 + rnd() * 28;
      const shade = 68 + Math.floor(rnd() * 56);
      drawOrganicBlob(cx + Math.cos(ba) * bd, cy + Math.sin(ba) * bd, br, 3, 0.38, `rgba(${shade}, 6, 9, ${(0.74 + rnd() * 0.20).toFixed(2)})`);
    }

    // 3. Dark coagulated inner core detail for rich liquid depth
    drawOrganicBlob(cx + (rnd() - 0.5) * 14, cy + (rnd() - 0.5) * 14, 34 + rnd() * 12, 4, 0.28, 'rgba(42, 2, 4, 0.62)');

    // 4. Gravity blood drips running straight downward (for wall splatters!)
    if (withDrips) {
      const dripCount = 3 + Math.floor(rnd() * 3);
      for (let d = 0; d < dripCount; d++) {
        const dx = cx + (rnd() - 0.5) * 95;
        const sy = cy + 20 + rnd() * 32;
        const dLen = 65 + rnd() * 145;
        const ey = Math.min(S - 18, sy + dLen);
        const w = 2.4 + rnd() * 3.6;
        const dg = ctx.createLinearGradient(dx, sy, dx, ey);
        dg.addColorStop(0, 'rgba(78, 5, 8, 0.90)');
        dg.addColorStop(0.75, 'rgba(105, 8, 11, 0.84)');
        dg.addColorStop(1, 'rgba(62, 4, 6, 0.92)');
        ctx.beginPath();
        ctx.moveTo(dx - w, sy);
        ctx.quadraticCurveTo(dx - w * 0.45, (sy + ey) * 0.5, dx - w * 0.65, ey - w * 1.4);
        ctx.arc(dx, ey - w * 0.6, w * 1.15, Math.PI, 0, true);
        ctx.quadraticCurveTo(dx + w * 0.45, (sy + ey) * 0.5, dx + w, sy);
        ctx.closePath();
        ctx.fillStyle = dg;
        ctx.fill();
      }
    }

    // 5. Fine satellite spatter droplets scattered around the impact zone
    const speckCount = 65 + Math.floor(rnd() * 30);
    for (let i = 0; i < speckCount; i++) {
      const a = rnd() * Math.PI * 2;
      const dist = 52 + Math.pow(rnd(), 0.72) * 182;
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      if (sx < 10 || sx > S - 10 || sy < 10 || sy > S - 10) continue;
      const rMajor = 1.6 + rnd() * 6.2 * (1.15 - dist / 260);
      const rMinor = rMajor * (0.38 + rnd() * 0.45);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a + (rnd() - 0.5) * 0.35);
      ctx.fillStyle = `rgba(${72 + Math.floor(rnd() * 58)}, 5, 8, ${(0.55 + rnd() * 0.38).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1.2, rMajor), Math.max(1.0, rMinor), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    return c;
  }

  function buildAllTextures(renderer) {
    // Authentic sun-bleached maritime industrial container palette (zero cartoon primary colors!)
    renderer.uploadTexture('container_red', genContainerTex('#7d342d', '#501e19', '#964840', 'CS-401'), { roughness: 0.48, metallic: 0.34, bump: 0.0 });
    renderer.uploadTexture('container_blue', genContainerTex('#284863', '#192e41', '#3d617f', 'CT-804'), { roughness: 0.48, metallic: 0.34, bump: 0.0 });
    renderer.uploadTexture('container_green', genContainerTex('#2e5140', '#1c3529', '#426b58', 'NV-209'), { roughness: 0.50, metallic: 0.30, bump: 0.0 });
    renderer.uploadTexture('container_yellow', genContainerTex('#947032', '#61471c', '#b08946', 'CG-772'), { roughness: 0.50, metallic: 0.28, bump: 0.0 });
    renderer.uploadTexture('container_grey', genContainerTex('#525b63', '#343b41', '#6b757e', 'SH-118'), { roughness: 0.46, metallic: 0.40, bump: 0.0 });

    renderer.uploadTexture('crate_wood', genCrateTex(), { roughness: 0.82, metallic: 0.04, bump: 0.0 });
    renderer.uploadTexture('deck_steel', genDeckTex(), { roughness: 0.46, metallic: 0.48, bump: 0.0 });
    renderer.uploadTexture('wall_hull', genWallHullTex(), { roughness: 0.54, metallic: 0.36, bump: 0.0 });
    renderer.uploadTexture('hull_red', genSolidWeatheredTex('#632420', 'rgba(0,0,0,0.22)', 8), { roughness: 0.62, metallic: 0.22, bump: 0.0 });
    renderer.uploadTexture('bridge_white', genSolidWeatheredTex('#c4cbd1', 'rgba(30,45,60,0.20)', 5), { roughness: 0.48, metallic: 0.10, bump: 0.0 });
    renderer.uploadTexture('bridge_glass', genBridgeGlassTex(), { roughness: 0.10, metallic: 0.85, bump: 0.0 });
    renderer.uploadTexture('hazard', genHazardTex(), { roughness: 0.54, metallic: 0.12, bump: 0.0 });

    // Weapons & Characters (authentic parkerized steel, matte polymer, honed blade, realistic military fabrics)
    renderer.uploadTexture('metal_dark', genGunMetalTex('#1a1f25', 0.04), { roughness: 0.48, metallic: 0.40, bump: 0.0 });
    renderer.uploadTexture('metal_gun', genGunMetalTex('#2e353e', 0.06), { roughness: 0.34, metallic: 0.76, bump: 0.0 });
    renderer.uploadTexture('metal_chrome', genGunMetalTex('#bfc8d1', 0.07), { roughness: 0.12, metallic: 0.96, bump: 0.0 });
    renderer.uploadTexture('wood_ak', genWoodStockTex(), { roughness: 0.38, metallic: 0.06, bump: 0.0 });
    renderer.uploadTexture('awp_olive', genTacticalFabricTex('#455739', '#37462d', '#536544', '#2c3923'), { roughness: 0.62, metallic: 0.08, bump: 0.0 });
    renderer.uploadTexture('camo_ct', genTacticalFabricTex('#24364d', '#192738', '#2e4460', '#131d2a'), { roughness: 0.76, metallic: 0.05, bump: 0.0 });
    renderer.uploadTexture('camo_t', genTacticalFabricTex('#866f4e', '#6a5438', '#9c8460', '#4c4131'), { roughness: 0.78, metallic: 0.04, bump: 0.0 });
    renderer.uploadTexture('skin', genSolidWeatheredTex('#d7a583', null, 4), { roughness: 0.78, metallic: 0.02, bump: 0.04 });
    renderer.uploadTexture('visor_ct', genSolidWeatheredTex('#35b7e8', null, 2), { roughness: 0.10, metallic: 0.88, emissive: 0.22, bump: 0.0 });
    renderer.uploadTexture('accent_t', genSolidWeatheredTex('#d44d2a', null, 3), { roughness: 0.55, metallic: 0.10, emissive: 0.06, bump: 0.08 });
    renderer.uploadTexture('reticle_glow', genSolidWeatheredTex('#ff3838', null, 0), { roughness: 0.2, metallic: 0.0, emissive: 1.4, bump: 0.0 });

    // Realistic Procedural Blood Splatter Decal Variants (3 wall/deck organic splatters)
    renderer.uploadTexture('blood_splat_0', genBloodSplatterTex(7391, true), { clamp: true });
    renderer.uploadTexture('blood_splat_1', genBloodSplatterTex(19423, true), { clamp: true });
    renderer.uploadTexture('blood_splat_2', genBloodSplatterTex(51809, false), { clamp: true });
  }

  root.ProceduralTextures = { buildAllTextures };
})(window);
