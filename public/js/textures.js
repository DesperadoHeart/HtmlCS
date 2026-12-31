(function (root) {
  'use strict';

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function addNoise(ctx, w, h, alpha, mono) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    let seed = 1337;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 2 * alpha;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + (mono ? n : (rnd() - 0.5) * 2 * alpha)));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + (mono ? n : (rnd() - 0.5) * 2 * alpha)));
    }
    ctx.putImageData(img, 0, 0);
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

    // Subtle weathering & rust streaks along bottom
    const rust = ctx.createLinearGradient(0, 400, 0, 485);
    rust.addColorStop(0, 'rgba(72, 38, 18, 0)');
    rust.addColorStop(1, 'rgba(72, 38, 18, 0.34)');
    ctx.fillStyle = rust;
    ctx.fillRect(24, 400, 464, 85);

    // Crisp maritime stencil markings
    ctx.fillStyle = 'rgba(245, 248, 250, 0.85)';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(codeText, 44, 102);
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = 'rgba(240, 244, 248, 0.68)';
    ctx.fillText('MAX GROSS  30,480 KG', 44, 128);
    ctx.fillText('TARE        2,250 KG', 44, 148);

    // Cargo stripe badge on right
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(360, 72, 108, 42);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('CARGO', 376, 101);

    // Scratches
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) {
      const sx = 30 + ((i * 73) % 440);
      const sy = 50 + ((i * 119) % 400);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 18 + (i % 15), sy + ((i % 2) ? 6 : -5));
      ctx.stroke();
    }

    addNoise(ctx, 512, 512, 9, true);
    return c;
  }

  // 2. Wooden Military Supply Crate Texture
  function genCrateTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#9b7346';
    ctx.fillRect(0, 0, 512, 512);

    // Horizontal planks
    const plankH = 64;
    for (let y = 0; y < 512; y += plankH) {
      const shade = ((y / plankH) % 2 === 0) ? '#a47b4d' : '#8f683e';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, plankH - 2);
      // Wood grain lines
      ctx.strokeStyle = 'rgba(65, 40, 18, 0.22)';
      ctx.lineWidth = 1.5;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        const gy = y + 6 + g * 10;
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(170, gy + (g % 2 ? 3 : -3), 340, gy - 2, 512, gy + 1);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(35, 20, 8, 0.55)';
      ctx.fillRect(0, y + plankH - 3, 512, 3);
    }

    // Diagonal brace
    ctx.save();
    ctx.beginPath();
    ctx.rect(42, 42, 428, 428);
    ctx.clip();
    ctx.translate(256, 256);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#b48957';
    ctx.fillRect(-340, -32, 680, 64);
    ctx.strokeStyle = 'rgba(42, 24, 10, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-340, -32, 680, 64);
    ctx.restore();

    // Outer thick wooden frame
    ctx.fillStyle = '#b28755';
    ctx.fillRect(0, 0, 512, 44);
    ctx.fillRect(0, 468, 512, 44);
    ctx.fillRect(0, 0, 44, 512);
    ctx.fillRect(468, 0, 44, 512);

    ctx.strokeStyle = 'rgba(38, 22, 10, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 508, 508);
    ctx.strokeRect(44, 44, 424, 424);

    // Metal corner brackets & nails
    ctx.fillStyle = '#3a3f44';
    const cs = 38;
    ctx.fillRect(0, 0, cs, cs);
    ctx.fillRect(512 - cs, 0, cs, cs);
    ctx.fillRect(0, 512 - cs, cs, cs);
    ctx.fillRect(512 - cs, 512 - cs, cs, cs);

    ctx.fillStyle = '#1e2124';
    for (const [nx, ny] of [[12,12],[26,12],[12,26],[498,12],[484,12],[498,26],[12,498],[26,498],[498,498],[484,498]]) {
      ctx.beginPath(); ctx.arc(nx, ny, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Military stencil
    ctx.fillStyle = 'rgba(30, 24, 18, 0.68)';
    ctx.font = 'bold 28px monospace';
    ctx.fillText('SUPPLY 5.56', 70, 96);

    addNoise(ctx, 512, 512, 11, true);
    return c;
  }

  // 3. Riveted Steel Ship Deck Texture
  function genDeckTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#4a535d';
    ctx.fillRect(0, 0, 512, 512);

    // Steel plate grid
    for (let y = 0; y < 512; y += 128) {
      for (let x = 0; x < 512; x += 256) {
        const shade = ((x / 256 + y / 128) % 2 === 0) ? '#4e5863' : '#46505a';
        ctx.fillStyle = shade;
        ctx.fillRect(x + 2, y + 2, 252, 124);
        ctx.strokeStyle = 'rgba(20, 25, 30, 0.6)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, 253, 125);
        // Plate rivets
        ctx.fillStyle = 'rgba(210, 220, 230, 0.25)';
        for (let rx = x + 16; rx < x + 248; rx += 32) {
          ctx.fillRect(rx, y + 8, 4, 4);
          ctx.fillRect(rx, y + 114, 4, 4);
        }
      }
    }

    // Subtle diamond-plate non-slip hatch
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let i = -512; i < 1024; i += 24) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i + 512, 0); ctx.lineTo(i, 512); ctx.stroke();
    }

    addNoise(ctx, 512, 512, 10, true);
    return c;
  }

  // 4. Naval Bulkhead Wall Texture
  function genWallHullTex() {
    const c = makeCanvas(512, 512);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#6a7886');
    g.addColorStop(0.75, '#596673');
    g.addColorStop(1, '#434d58');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Panel seams & ribs
    ctx.strokeStyle = 'rgba(25, 32, 38, 0.45)';
    ctx.lineWidth = 3;
    for (let x = 0; x < 512; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x + 3, 0, 3, 512);
    }
    for (let y = 128; y < 512; y += 128) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    // Lower hazard stripe accent
    ctx.fillStyle = '#d4a024';
    ctx.fillRect(0, 466, 512, 46);
    ctx.fillStyle = '#1f2328';
    for (let x = -64; x < 576; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 466); ctx.lineTo(x + 24, 466);
      ctx.lineTo(x - 10, 512); ctx.lineTo(x - 34, 512);
      ctx.closePath(); ctx.fill();
    }

    addNoise(ctx, 512, 512, 8, true);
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

  // 7. Brushed Gunmetal & Wood Stock & Tactical Armor
  function genGunMetalTex(baseHex, streakAlpha) {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      ctx.fillStyle = (y % 4 === 0) ? `rgba(255,255,255,${streakAlpha})` : `rgba(0,0,0,${streakAlpha})`;
      ctx.fillRect(0, y, 256, 1);
    }
    addNoise(ctx, 256, 256, 6, true);
    return c;
  }

  function genWoodStockTex() {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#7e4926';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 5) {
      ctx.strokeStyle = (y % 10 === 0) ? 'rgba(48, 22, 8, 0.35)' : 'rgba(165, 102, 52, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + 4, 170, y - 4, 256, y);
      ctx.stroke();
    }
    addNoise(ctx, 256, 256, 6, true);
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

    // Subtle ripstop weave lines
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 8) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    addNoise(ctx, 256, 256, 6, true);
    return c;
  }

  function buildAllTextures(renderer) {
    renderer.uploadTexture('container_red', genContainerTex('#b43a2e', '#7b221a', '#d4584a', 'CS-401'), { roughness: 0.45, metallic: 0.35 });
    renderer.uploadTexture('container_blue', genContainerTex('#275b88', '#173a59', '#3f7eb3', 'CT-804'), { roughness: 0.45, metallic: 0.35 });
    renderer.uploadTexture('container_green', genContainerTex('#2d6e52', '#1b4734', '#448f6e', 'NV-209'), { roughness: 0.48, metallic: 0.32 });
    renderer.uploadTexture('container_yellow', genContainerTex('#c88d26', '#8a5d12', '#e2ad47', 'CG-772'), { roughness: 0.46, metallic: 0.30 });
    renderer.uploadTexture('container_grey', genContainerTex('#5e6873', '#3b434b', '#7f8b96', 'SH-118'), { roughness: 0.44, metallic: 0.42 });

    renderer.uploadTexture('crate_wood', genCrateTex(), { roughness: 0.78, metallic: 0.05 });
    renderer.uploadTexture('deck_steel', genDeckTex(), { roughness: 0.50, metallic: 0.45 });
    renderer.uploadTexture('wall_hull', genWallHullTex(), { roughness: 0.52, metallic: 0.38 });
    renderer.uploadTexture('hull_red', genSolidWeatheredTex('#7a2622', 'rgba(0,0,0,0.22)', 9), { roughness: 0.60, metallic: 0.25 });
    renderer.uploadTexture('bridge_white', genSolidWeatheredTex('#dde3e9', 'rgba(30,45,60,0.18)', 5), { roughness: 0.42, metallic: 0.12 });
    renderer.uploadTexture('bridge_glass', genBridgeGlassTex(), { roughness: 0.12, metallic: 0.75 });
    renderer.uploadTexture('hazard', genHazardTex(), { roughness: 0.50, metallic: 0.15 });

    // Weapons & Characters
    renderer.uploadTexture('metal_dark', genGunMetalTex('#2a2f36', 0.06), { roughness: 0.34, metallic: 0.65 });
    renderer.uploadTexture('metal_gun', genGunMetalTex('#464e58', 0.08), { roughness: 0.26, metallic: 0.80 });
    renderer.uploadTexture('metal_chrome', genGunMetalTex('#b5bec7', 0.10), { roughness: 0.16, metallic: 0.92 });
    renderer.uploadTexture('wood_ak', genWoodStockTex(), { roughness: 0.58, metallic: 0.06 });
    renderer.uploadTexture('awp_olive', genTacticalFabricTex('#4a5c3d', '#3b4b30', '#586b49', '#2f3d26'), { roughness: 0.62, metallic: 0.12 });
    renderer.uploadTexture('camo_ct', genTacticalFabricTex('#273950', '#1c2a3c', '#324a66', '#16202e'), { roughness: 0.68, metallic: 0.12 });
    renderer.uploadTexture('camo_t', genTacticalFabricTex('#8a7352', '#6e583b', '#a18965', '#4f4434'), { roughness: 0.72, metallic: 0.08 });
    renderer.uploadTexture('skin', genSolidWeatheredTex('#d7a583', null, 4), { roughness: 0.78, metallic: 0.02 });
    renderer.uploadTexture('visor_ct', genSolidWeatheredTex('#35b7e8', null, 2), { roughness: 0.12, metallic: 0.85, emissive: 0.18 });
    renderer.uploadTexture('accent_t', genSolidWeatheredTex('#d44d2a', null, 3), { roughness: 0.55, metallic: 0.10, emissive: 0.06 });
    renderer.uploadTexture('reticle_glow', genSolidWeatheredTex('#ff3838', null, 0), { roughness: 0.2, metallic: 0.0, emissive: 1.2 });
  }

  root.ProceduralTextures = { buildAllTextures };
})(window);
