(function (root) {
  'use strict';

  const M = root.Math3D;
  const _m = M.mat4();
  const _local = M.mat4();

  function drawPart(renderer, parentMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, matName, color, isShadow, shape) {
    M.fromTRS(_local, tx, ty, tz, rx, ry, rz, sx, sy, sz);
    M.multiply(_m, parentMat, _local);
    if (isShadow) {
      renderer.drawShadowBox(_m, shape || 'box');
    } else {
      renderer.drawLitBox(_m, matName, color || [1, 1, 1], 1, 1, null, shape || 'box');
    }
  }

  // =========================================================================
  // 1. Anatomically Tapered Tactical 3D Soldier Model (CT 保卫者 & T 潜伏者)
  // =========================================================================
  function renderCharacter(renderer, p, timeSec, isShadow) {
    const isCT = p.team === 'CT';
    const uniformMat = isCT ? 'camo_ct' : 'camo_t';
    const pantsColor = isCT ? [0.88, 0.92, 0.98] : [0.92, 0.88, 0.80];
    const vestColor = isCT ? [0.72, 0.80, 0.92] : [0.46, 0.42, 0.36];
    const gearDark = [0.66, 0.70, 0.75];

    const speed = Math.min(1, p.moveSpeed || 0);
    const phase = timeSec * 10.6 + (p.animPhase || 0);
    const stride = Math.sin(phase) * speed;
    const lift = Math.max(0, Math.cos(phase)) * speed;
    const bounce = Math.abs(Math.cos(phase)) * 0.032 * speed;
    const torsoTwist = Math.sin(phase) * 0.075 * speed;
    const breathe = Math.sin(timeSec * 2.5 + (p.animPhase || 0)) * 0.007;
    const crouchDrop = p.crouch ? 0.34 : 0;

    const rootMat = M.fromTRS(M.mat4(), p.x, p.y, p.z, 0, p.yaw, 0, 1, 1, 1);

    if (!p.alive) {
      M.translate(rootMat, rootMat, 0, 0.16, 0);
      M.rotateX(rootMat, rootMat, Math.PI * 0.5);
    }

    // Tapered anatomical limb helper
    const drawTaperLimb = (parent, x, y, z, rx, ry, rz, diam, len, mat, col, meshType) => {
      const m = M.multiply(M.mat4(), parent, M.fromTRS(M.mat4(), x, y, z, rx, ry, rz, 1, 1, 1));
      drawPart(renderer, m, 0, 0, 0, 0, 0, 0, diam, len, diam, mat, col, isShadow, meshType);
      const topD = meshType === 'taperDown' ? diam * 1.18 : diam * 0.82;
      const botD = meshType === 'taperDown' ? diam * 0.86 : diam * 1.02;
      drawPart(renderer, m, 0,  len * 0.48, 0, 0, 0, 0, topD, topD * 0.9, topD, mat, col, isShadow, 'sphere');
      drawPart(renderer, m, 0, -len * 0.48, 0, 0, 0, 0, botD, botD * 0.9, botD, mat, col, isShadow, 'sphere');
    };

    // --- 2-SEGMENT ARTICULATED LEGS (Tapered Thigh -> Armored Knee -> Tapered Calf -> Boot) ---
    const drawLeg = (s) => {
      const hipY = 0.86 - crouchDrop + bounce;
      const hipSwing = p.crouch ? -0.68 : (stride * 0.60 * s - 0.06 * speed);
      const kneeBend = p.crouch ? 1.18 : Math.max(0.06, -stride * s * 0.68 + 0.16 * lift);

      const hipMat = M.multiply(M.mat4(), rootMat, M.fromTRS(M.mat4(), s * 0.122, hipY, 0, hipSwing, 0, 0, 1, 1, 1));
      // Tapered thigh (wider at hip, slimmer at knee)
      drawTaperLimb(hipMat, 0, -0.20, 0, 0, 0, 0, 0.155, 0.36, uniformMat, pantsColor, 'taperDown');
      if (s > 0 && !isShadow) {
        // Drop-leg tactical holster + thigh retention straps
        drawPart(renderer, hipMat, 0.082, -0.19, 0.01, 0, 0, 0, 0.055, 0.16, 0.10, 'metal_dark', gearDark, false, 'box');
        drawPart(renderer, hipMat, 0, -0.15, 0, 0, 0, 0, 0.185, 0.025, 0.185, 'metal_dark', [0.45, 0.48, 0.52], false, 'cyl');
        drawPart(renderer, hipMat, 0, -0.24, 0, 0, 0, 0, 0.175, 0.025, 0.175, 'metal_dark', [0.45, 0.48, 0.52], false, 'cyl');
      }

      const kneeMat = M.multiply(M.mat4(), hipMat, M.fromTRS(M.mat4(), 0, -0.40, 0, kneeBend, 0, 0, 1, 1, 1));
      // Hard-shell tactical knee pad + rear strap
      drawPart(renderer, kneeMat, 0, 0.005, 0.062, 0, 0, 0, 0.118, 0.128, 0.065, 'metal_dark', vestColor, isShadow, 'sphere');
      if (!isShadow) {
        drawPart(renderer, kneeMat, 0, 0, -0.01, 0, 0, 0, 0.145, 0.032, 0.145, 'metal_dark', [0.4, 0.42, 0.46], false, 'cyl');
      }
      // Tapered shin/calf
      drawTaperLimb(kneeMat, 0, -0.19, 0, 0, 0, 0, 0.132, 0.34, uniformMat, pantsColor, 'taperDown');

      // Sculpted combat boot (ankle collar + laces guard + heel + tread sole + rounded toe)
      drawPart(renderer, kneeMat, 0, -0.37, 0.01, 0, 0, 0, 0.138, 0.12, 0.155, 'metal_dark', gearDark, isShadow, 'cyl');
      drawPart(renderer, kneeMat, 0, -0.42, 0.055, 0, 0, 0, 0.138, 0.088, 0.245, 'metal_dark', [0.50, 0.52, 0.56], isShadow, 'box');
      drawPart(renderer, kneeMat, 0, -0.415, 0.145, 0, 0, 0, 0.132, 0.082, 0.105, 'metal_dark', [0.50, 0.52, 0.56], isShadow, 'sphere');
    };
    drawLeg(-1);
    drawLeg(1);

    // --- PELVIS & BATTLE BELT + SIDE DUMP POUCH ---
    const pelvisY = 0.89 - crouchDrop + bounce;
    drawPart(renderer, rootMat, 0, pelvisY, 0, 0, 0, 0, 0.38, 0.19, 0.24, uniformMat, pantsColor, isShadow, 'sphere');
    drawPart(renderer, rootMat, 0, pelvisY + 0.055, 0, 0, 0, 0, 0.38, 0.072, 0.245, 'metal_dark', gearDark, isShadow, 'cyl');
    if (!isShadow) {
      drawPart(renderer, rootMat, -0.19, pelvisY + 0.02, -0.02, 0, 0, 0, 0.07, 0.13, 0.11, uniformMat, [0.8, 0.8, 0.82], false, 'box');
    }

    // --- V-TAPERED ATHLETIC TORSO + PLATE CARRIER + TACTICAL RIG ---
    const torsoLean = p.crouch ? 0.20 : (0.04 + 0.08 * speed);
    const torsoMat = M.multiply(M.mat4(), rootMat, M.fromTRS(M.mat4(), 0, pelvisY + 0.06, 0, torsoLean, torsoTwist, 0, 1, 1, 1));
    // Athletic V-taper torso (waist -> broad shoulders)
    drawPart(renderer, torsoMat, 0, 0.22, 0, 0, 0, 0, 0.33, 0.38, 0.23, uniformMat, [1, 1, 1], isShadow, 'taperDown');
    drawPart(renderer, torsoMat, 0, 0.40, 0.01, 0, 0, 0, 0.46, 0.22, 0.27, uniformMat, [1, 1, 1], isShadow, 'sphere');
    // Sculpted Front & Back Ballistic Plate Carrier
    drawPart(renderer, torsoMat, 0, 0.29, 0.025, 0, 0, 0, 0.36, 0.34, 0.25, 'metal_dark', vestColor, isShadow, 'box');
    drawPart(renderer, torsoMat, 0, 0.43, 0.01, 0, 0, 0, 0.38, 0.10, 0.24, 'metal_dark', vestColor, isShadow, 'sphere');
    // Angled padded shoulder straps
    drawPart(renderer, torsoMat, -0.13, 0.45, 0.02, 0, 0, 0.18, 0.08, 0.12, 0.22, 'metal_dark', vestColor, isShadow, 'box');
    drawPart(renderer, torsoMat,  0.13, 0.45, 0.02, 0, 0, -0.18, 0.08, 0.12, 0.22, 'metal_dark', vestColor, isShadow, 'box');

    if (!isShadow) {
      // 3 MOLLE Rifle Mag Pouches + Admin Pouch + Team Patch
      drawPart(renderer, torsoMat, -0.10, 0.19, 0.158, 0, 0, 0, 0.078, 0.135, 0.055, uniformMat, [0.85, 0.85, 0.88], false, 'box');
      drawPart(renderer, torsoMat,  0.00, 0.19, 0.158, 0, 0, 0, 0.078, 0.135, 0.055, uniformMat, [0.85, 0.85, 0.88], false, 'box');
      drawPart(renderer, torsoMat,  0.10, 0.19, 0.158, 0, 0, 0, 0.078, 0.135, 0.055, uniformMat, [0.85, 0.85, 0.88], false, 'box');
      // Team chest insignia + Radio PTT unit on left strap
      drawPart(renderer, torsoMat, 0, 0.36, 0.154, 0, 0, 0, 0.13, 0.05, 0.02, isCT ? 'visor_ct' : 'accent_t', [1, 1, 1], false, 'box');
      drawPart(renderer, torsoMat, -0.13, 0.37, 0.152, 0, 0, 0, 0.04, 0.065, 0.035, 'metal_dark', [0.45, 0.48, 0.52], false, 'box');
      // Tactical hydration/assault pack + whip radio antenna
      drawPart(renderer, torsoMat, 0, 0.29, -0.175, 0, 0, 0, 0.27, 0.35, 0.13, uniformMat, [0.78, 0.80, 0.82], false, 'sphere');
      drawPart(renderer, torsoMat, -0.125, 0.56, -0.13, -0.15, 0, 0.08, 0.012, 0.34, 0.012, 'metal_dark', [0.45, 0.48, 0.52], false, 'cyl');
    }

    // --- NECK & SCULPTED HEAD + FAST HELMET / DUAL NVG (CT) OR SHEMAGH + GOGGLES (T) ---
    const pitchClamped = Math.max(-0.55, Math.min(0.55, p.pitch || 0));
    drawPart(renderer, torsoMat, 0, 0.49 + breathe, 0, 0, 0, 0, 0.12, 0.10, 0.12, isCT ? 'metal_dark' : 'skin', [0.95, 0.95, 0.95], isShadow, 'cyl');
    if (!isCT && !isShadow) {
      // Tactical desert shemagh scarf around neck for T
      drawPart(renderer, torsoMat, 0, 0.48 + breathe, 0.01, 0, 0, 0, 0.19, 0.085, 0.19, 'camo_t', [0.95, 0.90, 0.82], false, 'sphere');
    }
    const headMat = M.multiply(M.mat4(), torsoMat, M.fromTRS(M.mat4(), 0, 0.60 + breathe, 0.01, -pitchClamped * 0.65 - torsoLean * 0.7, -torsoTwist * 0.5, 0, 1, 1, 1));

    if (isCT) {
      // CT: Balaclava head + High-cut FAST Helmet + ARC Side Rails + Dual-Tube NVG (stowed up) + Peltor Comms + Cyan Visor
      drawPart(renderer, headMat, 0, -0.01, 0, 0, 0, 0, 0.215, 0.245, 0.225, 'metal_dark', [0.76, 0.80, 0.88], isShadow, 'sphere');
      drawPart(renderer, headMat, 0, 0.045, -0.01, 0, 0, 0, 0.265, 0.195, 0.28, 'camo_ct', [0.88, 0.96, 1.12], isShadow, 'sphere');
      if (!isShadow) {
        // Forehead NVG Shroud + Dual NVG tubes folded on brow
        drawPart(renderer, headMat, 0, 0.082, 0.128, -0.25, 0, 0, 0.06, 0.05, 0.038, 'metal_gun', [0.9, 0.95, 1.0], false, 'box');
        drawPart(renderer, headMat, -0.036, 0.115, 0.122, 0.4, 0, 0, 0.038, 0.075, 0.038, 'metal_dark', [0.55, 0.6, 0.68], false, 'cyl');
        drawPart(renderer, headMat,  0.036, 0.115, 0.122, 0.4, 0, 0, 0.038, 0.075, 0.038, 'metal_dark', [0.55, 0.6, 0.68], false, 'cyl');
        // Rear helmet counterweight pouch
        drawPart(renderer, headMat, 0, 0.035, -0.145, 0, 0, 0, 0.09, 0.055, 0.04, 'metal_dark', [0.6, 0.65, 0.72], false, 'box');
        // Glowing cyan ballistic wrap visor
        drawPart(renderer, headMat, 0, 0.005, 0.075, 0, 0, 0, 0.21, 0.078, 0.118, 'visor_ct', [1, 1, 1], false, 'sphere');
        // Dual tactical comms ear-pro cups + boom mic
        drawPart(renderer, headMat, -0.128, -0.01, -0.01, 0, 0, Math.PI * 0.5, 0.080, 0.052, 0.088, 'metal_dark', [0.52, 0.58, 0.66], false, 'cyl');
        drawPart(renderer, headMat,  0.128, -0.01, -0.01, 0, 0, Math.PI * 0.5, 0.080, 0.052, 0.088, 'metal_dark', [0.52, 0.58, 0.66], false, 'cyl');
      }
    } else {
      // T: Sculpted head + lower tactical mask + crimson headband + desert cap + ballistic goggles
      drawPart(renderer, headMat, 0, -0.01, 0, 0, 0, 0, 0.215, 0.25, 0.225, 'skin', [1, 1, 1], isShadow, 'sphere');
      drawPart(renderer, headMat, 0, -0.052, 0.015, 0, 0, 0, 0.228, 0.148, 0.232, 'metal_dark', [0.52, 0.48, 0.42], isShadow, 'sphere');
      drawPart(renderer, headMat, 0, 0.055, -0.005, 0, 0, 0, 0.242, 0.105, 0.248, 'accent_t', [1.05, 1.0, 0.95], isShadow, 'sphere');
      drawPart(renderer, headMat, 0, 0.085, -0.01, 0, 0, 0, 0.228, 0.10, 0.238, 'camo_t', [0.85, 0.78, 0.68], isShadow, 'sphere');
      if (!isShadow) {
        drawPart(renderer, headMat, -0.044, 0.012, 0.098, 0, 0, 0, 0.072, 0.052, 0.046, 'metal_dark', [0.30, 0.32, 0.36], false, 'sphere');
        drawPart(renderer, headMat,  0.044, 0.012, 0.098, 0, 0, 0, 0.072, 0.052, 0.046, 'metal_dark', [0.30, 0.32, 0.36], false, 'sphere');
      }
    }

    // --- ARTICULATED 2-SEGMENT TAPERED ARMS + EQUIPPED 3D WEAPON ---
    const aimMat = M.multiply(M.mat4(), torsoMat, M.fromTRS(M.mat4(), 0, 0.38, 0.04, -pitchClamped - torsoLean, -torsoTwist * 0.6, 0, 1, 1, 1));
    drawPart(renderer, aimMat, -0.245, 0.01, -0.02, 0, 0, 0, 0.165, 0.165, 0.17, uniformMat, [0.95, 0.95, 0.98], isShadow, 'sphere');
    drawPart(renderer, aimMat,  0.245, 0.01, -0.02, 0, 0, 0, 0.165, 0.165, 0.17, uniformMat, [0.95, 0.95, 0.98], isShadow, 'sphere');

    // Right Arm (tapered bicep -> elbow -> tapered forearm -> gloved hand)
    drawTaperLimb(aimMat,  0.245, -0.09, 0.07, 1.05, 0, -0.15, 0.115, 0.24, uniformMat, [0.95, 0.95, 0.95], 'taperDown');
    drawTaperLimb(aimMat,  0.185, -0.14, 0.30, 1.38, -0.35, 0, 0.098, 0.24, uniformMat, [0.95, 0.95, 0.95], 'taperDown');
    drawPart(renderer, aimMat,  0.135, -0.10, 0.42, 0, 0, 0, 0.092, 0.088, 0.102, 'metal_dark', [0.56, 0.60, 0.65], isShadow, 'sphere');

    // Left Arm (tapered bicep -> elbow -> tapered forearm -> gloved hand)
    drawTaperLimb(aimMat, -0.225, -0.09, 0.10, 1.12, 0.25, 0.15, 0.115, 0.24, uniformMat, [0.95, 0.95, 0.95], 'taperDown');
    drawTaperLimb(aimMat, -0.030, -0.13, 0.38, 1.42, 0.78, 0, 0.098, 0.30, uniformMat, [0.95, 0.95, 0.95], 'taperDown');
    drawPart(renderer, aimMat,  0.120, -0.09, 0.55, 0, 0, 0, 0.092, 0.086, 0.102, 'metal_dark', [0.56, 0.60, 0.65], isShadow, 'sphere');

    // 3D World Weapon
    const wId = p.weapon || 'm4a1';
    if (wId === 'knife') {
      drawPart(renderer, aimMat, 0.16, -0.08, 0.52, 0, 0, 0, 0.024, 0.045, 0.28, 'metal_chrome', [1, 1, 1], isShadow, 'box');
    } else if (wId === 'deagle') {
      drawPart(renderer, aimMat, 0.14, -0.06, 0.50, 0, 0, 0, 0.048, 0.075, 0.28, 'metal_chrome', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.14, -0.12, 0.42, -0.2, 0, 0, 0.042, 0.11, 0.065, 'metal_dark', [1, 1, 1], isShadow, 'box');
    } else if (wId === 'awp') {
      drawPart(renderer, aimMat, 0.13, -0.06, 0.54, 0, 0, 0, 0.065, 0.10, 0.88, 'awp_olive', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.03, 1.06, Math.PI * 0.5, 0, 0, 0.034, 0.50, 0.034, 'metal_dark', [1, 1, 1], isShadow, 'cyl');
      drawPart(renderer, aimMat, 0.13,  0.04, 0.54, Math.PI * 0.5, 0, 0, 0.056, 0.36, 0.056, 'metal_dark', [1, 1, 1], isShadow, 'cyl');
    } else if (wId === 'ak47') {
      drawPart(renderer, aimMat, 0.13, -0.06, 0.48, 0, 0, 0, 0.060, 0.095, 0.58, 'metal_gun', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.06, 0.14, 0, 0, 0, 0.052, 0.10, 0.26, 'wood_ak', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.06, 0.64, 0, 0, 0, 0.064, 0.075, 0.22, 'wood_ak', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.17, 0.52, 0.25, 0, 0, 0.042, 0.21, 0.075, 'metal_dark', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.04, 0.90, Math.PI * 0.5, 0, 0, 0.028, 0.32, 0.028, 'metal_dark', [1, 1, 1], isShadow, 'cyl');
    } else {
      drawPart(renderer, aimMat, 0.13, -0.06, 0.48, 0, 0, 0, 0.062, 0.095, 0.62, 'metal_dark', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.16, 0.52, 0.12, 0, 0, 0.040, 0.19, 0.070, 'metal_gun', [1, 1, 1], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.04, 0.94, Math.PI * 0.5, 0, 0, 0.042, 0.34, 0.042, 'metal_dark', [0.8, 0.82, 0.86], isShadow, 'cyl');
    }
  }

  // =========================================================================
  // 2. High-Detail 3D First-Person Viewmodel Weapons
  // =========================================================================
  function renderViewmodel(renderer, weaponId, state) {
    const bobX = Math.cos(state.bobPhase) * 0.013 * state.moveAmt;
    const bobY = Math.abs(Math.sin(state.bobPhase)) * -0.015 * state.moveAmt;
    const swayX = state.swayX || 0;
    const swayY = state.swayY || 0;
    const recoilZ = (state.recoil || 0) * 0.078;
    const recoilPitch = (state.recoil || 0) * 0.19;
    const equipDrop = (state.equipAmt || 0) * -0.22;
    const landDip = (state.landDip || 0) * -0.06;

    let reloadY = 0, reloadRoll = 0, reloadPitch = 0;
    if (state.reloading) {
      const p = state.reloadProgress || 0;
      const curve = Math.sin(p * Math.PI);
      reloadY = -0.15 * curve;
      reloadRoll = 0.44 * curve;
      reloadPitch = 0.20 * curve;
    }

    let slashYaw = 0, slashZ = 0, slashX = 0;
    if (weaponId === 'knife' && state.recoil > 0.01) {
      const s = state.recoil;
      slashYaw = s * 0.95;
      slashZ = -s * 0.22;
      slashX = -s * 0.18;
    }

    const adsT = state.adsAmt || 0;
    const defaultX = weaponId === 'deagle' ? 0.20 : weaponId === 'knife' ? 0.22 : 0.215;
    const defaultY = weaponId === 'deagle' ? -0.21 : -0.215;
    const defaultZ = weaponId === 'awp' ? -0.45 : -0.43;

    const baseX = (defaultX * (1 - adsT)) + bobX * (1 - adsT * 0.7) + swayX * (1 - adsT * 0.6) + slashX;
    const baseY = (defaultY + adsT * 0.125) + bobY * (1 - adsT * 0.7) + swayY * (1 - adsT * 0.6) + reloadY + equipDrop + landDip;
    const baseZ = (defaultZ + adsT * 0.08) + recoilZ + slashZ;

    const rootMat = M.fromTRS(M.mat4(), baseX, baseY, baseZ, recoilPitch + reloadPitch, slashYaw, reloadRoll, 1, 1, 1);
    const sleeveMat = state.team === 'CT' ? 'camo_ct' : 'camo_t';
    const d = (tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, shape) =>
      drawPart(renderer, rootMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, false, shape || 'box');

    const boltKick = (state.recoil || 0) * 0.055;

    if (weaponId === 'm4a1') {
      // Upper & Lower Receiver + Forward Assist + Animated Bolt Carrier
      d(0, 0.01, 0.0, 0, 0, 0, 0.064, 0.092, 0.34, 'metal_dark', [0.92, 0.96, 1.0]);
      d(0.033, 0.025, -0.02 + boltKick, 0, 0, 0, 0.008, 0.024, 0.09, 'metal_chrome', [0.85, 0.88, 0.92]); // Bolt
      d(0.038, 0.005, 0.08, 0, 0, 0.3, 0.022, 0.022, 0.032, 'metal_gun', [1, 1, 1], 'cyl'); // Forward assist
      d(0, 0.062, -0.07, 0, 0, 0, 0.034, 0.014, 0.48, 'metal_gun', [1, 1, 1]); // Picatinny rail
      // EOTech Holographic Sight Hood + glowing reticle
      d(0, 0.088, 0.01, 0, 0, 0, 0.048, 0.018, 0.095, 'metal_dark', [0.88, 0.90, 0.95]);
      d(-0.022, 0.120, 0.01, 0, 0, 0, 0.007, 0.048, 0.065, 'metal_dark', [0.88, 0.90, 0.95]);
      d( 0.022, 0.120, 0.01, 0, 0, 0, 0.007, 0.048, 0.065, 'metal_dark', [0.88, 0.90, 0.95]);
      d(0, 0.145, 0.01, 0, 0, 0, 0.050, 0.007, 0.065, 'metal_dark', [0.88, 0.90, 0.95]);
      d(0, 0.120, 0.00, 0, 0, 0, 0.0055, 0.0055, 0.0055, 'reticle_glow', [1, 0.2, 0.2], 'sphere');
      // Quad-Rail Handguard + Side PEQ-15 Laser Box + Angled Foregrip
      d(0, 0.016, -0.30, 0, 0, 0, 0.058, 0.064, 0.29, 'metal_dark', [0.84, 0.87, 0.92]);
      d(0.036, 0.036, -0.33, 0, 0, 0, 0.026, 0.024, 0.095, 'camo_t', [0.95, 0.92, 0.85]); // PEQ-15 laser
      d(0, -0.028, -0.28, 0.35, 0, 0, 0.034, 0.036, 0.11, 'metal_dark', [0.75, 0.78, 0.82]); // Angled foregrip
      // Round Barrel + Matte Suppressor with end baffle ring
      d(0, 0.022, -0.50, Math.PI * 0.5, 0, 0, 0.024, 0.16, 0.024, 'metal_gun', [1, 1, 1], 'cyl');
      d(0, 0.022, -0.68, Math.PI * 0.5, 0, 0, 0.044, 0.26, 0.044, 'metal_dark', [0.74, 0.78, 0.84], 'cyl');
      d(0, 0.022, -0.81, Math.PI * 0.5, 0, 0, 0.046, 0.018, 0.046, 'metal_gun', [0.9, 0.92, 0.96], 'cyl');
      // Curved STANAG Mag + Grip + Stock
      const magDrop = state.reloading ? -0.11 * Math.sin((state.reloadProgress || 0) * Math.PI) : 0;
      d(0, -0.11 + magDrop, -0.07, 0.14, 0, 0, 0.036, 0.175, 0.070, 'metal_gun', [0.88, 0.90, 0.94]);
      d(0, -0.09, 0.11, -0.32, 0, 0, 0.040, 0.13, 0.060, 'metal_dark', [0.78, 0.80, 0.84]);
      d(0, 0.016, 0.26, Math.PI * 0.5, 0, 0, 0.042, 0.22, 0.042, 'metal_gun', [0.9, 0.9, 0.95], 'cyl');
      d(0, -0.01, 0.34, 0, 0, 0, 0.050, 0.115, 0.09, 'metal_dark', [0.85, 0.85, 0.9]);
      // Gloved Hands & Tapered Forearms
      d(0.01, -0.10, 0.13, -0.2, 0, 0, 0.074, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.04, -0.15, 0.32, Math.PI * 0.5 + 0.15, -0.12, 0, 0.088, 0.32, 0.092, sleeveMat, [1, 1, 1], 'cyl');
      d(-0.04, -0.05, -0.27, 0.05, 0.35, 0, 0.076, 0.070, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(-0.18, -0.14, -0.07, Math.PI * 0.5 + 0.22, 0.55, 0, 0.086, 0.34, 0.088, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'ak47') {
      // Stamped Receiver + Ribbed Dust Cover + Animated Charging Handle
      d(0, 0.01, 0.0, 0, 0, 0, 0.062, 0.086, 0.34, 'metal_gun', [0.86, 0.88, 0.92]);
      d(0, 0.052, 0.01, 0, 0, 0, 0.050, 0.022, 0.30, 'metal_dark', [0.88, 0.90, 0.94]);
      d(0.036, 0.028, -0.04 + boltKick, 0, 0, 0, 0.026, 0.014, 0.055, 'metal_chrome', [0.95, 0.95, 0.98]); // Charging handle
      d(0, 0.068, -0.14, 0, 0, 0, 0.030, 0.024, 0.05, 'metal_dark', [1, 1, 1]); // Rear sight leaf
      // Laminated Walnut Handguard + Steel Retainer Ferrules
      d(0, 0.005, -0.28, 0, 0, 0, 0.060, 0.064, 0.24, 'wood_ak', [1.12, 1.0, 0.92]);
      d(0, 0.006, -0.17, 0, 0, 0, 0.064, 0.068, 0.018, 'metal_dark', [0.8, 0.82, 0.86]);
      d(0, 0.006, -0.39, 0, 0, 0, 0.064, 0.068, 0.018, 'metal_dark', [0.8, 0.82, 0.86]);
      // Gas Tube + Barrel + Under-barrel Cleaning Rod + Front Sight Post + Slanted Compensator
      d(0, 0.042, -0.34, Math.PI * 0.5, 0, 0, 0.024, 0.24, 0.024, 'metal_gun', [1, 1, 1], 'cyl');
      d(0, 0.012, -0.53, Math.PI * 0.5, 0, 0, 0.025, 0.34, 0.025, 'metal_dark', [0.88, 0.90, 0.94], 'cyl');
      d(0, -0.010, -0.50, Math.PI * 0.5, 0, 0, 0.008, 0.24, 0.008, 'metal_gun', [0.9, 0.9, 0.95], 'cyl'); // Cleaning rod
      d(0, 0.052, -0.63, 0, 0, 0, 0.014, 0.064, 0.024, 'metal_dark', [1, 1, 1]);
      d(0, 0.012, -0.71, Math.PI * 0.5, 0, 0, 0.030, 0.045, 0.030, 'metal_gun', [0.95, 0.95, 0.98], 'cyl');
      // Iconic Curved Banana Mag + Wood Grip & Stock
      const magDrop = state.reloading ? -0.11 * Math.sin((state.reloadProgress || 0) * Math.PI) : 0;
      d(0, -0.095 + magDrop, -0.09, 0.22, 0, 0, 0.036, 0.14, 0.072, 'metal_dark', [0.84, 0.78, 0.74]);
      d(0, -0.185 + magDrop, -0.13, 0.42, 0, 0, 0.034, 0.12, 0.068, 'metal_dark', [0.84, 0.78, 0.74]);
      d(0, -0.09, 0.11, -0.35, 0, 0, 0.040, 0.13, 0.058, 'wood_ak', [1, 1, 1]);
      d(0, -0.015, 0.28, -0.08, 0, 0, 0.052, 0.10, 0.26, 'wood_ak', [1.05, 1.0, 0.95]);
      // Hands & Forearms
      d(0.01, -0.10, 0.13, -0.2, 0, 0, 0.074, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.04, -0.15, 0.32, Math.PI * 0.5 + 0.15, -0.12, 0, 0.088, 0.32, 0.092, sleeveMat, [1, 1, 1], 'cyl');
      d(-0.04, -0.05, -0.26, 0.05, 0.35, 0, 0.076, 0.070, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(-0.18, -0.14, -0.06, Math.PI * 0.5 + 0.22, 0.55, 0, 0.086, 0.34, 0.088, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'awp') {
      // Olive Polymer Chassis + Folded Bipod + Heavy Fluted Barrel + 3-Chamber Muzzle Brake
      d(0, -0.01, -0.04, 0, 0, 0, 0.066, 0.094, 0.56, 'awp_olive', [1.05, 1.05, 1.0]);
      d(0, -0.02, 0.30, 0, 0, 0, 0.058, 0.11, 0.22, 'awp_olive', [1.0, 1.0, 0.95]);
      d(-0.036, -0.04, -0.44, Math.PI * 0.5, 0, 0, 0.016, 0.22, 0.016, 'metal_dark', [0.7, 0.72, 0.76], 'cyl'); // Folded bipod L
      d( 0.036, -0.04, -0.44, Math.PI * 0.5, 0, 0, 0.016, 0.22, 0.016, 'metal_dark', [0.7, 0.72, 0.76], 'cyl'); // Folded bipod R
      d(0, 0.028, -0.58, Math.PI * 0.5, 0, 0, 0.030, 0.56, 0.030, 'metal_dark', [0.85, 0.88, 0.92], 'cyl');
      d(0, 0.028, -0.88, 0, 0, 0, 0.048, 0.038, 0.095, 'metal_gun', [1, 1, 1]);
      // Scope Rings + Telescopic Tube + Elevation & Windage Turrets
      d(0, 0.078, -0.04, 0, 0, 0, 0.022, 0.042, 0.025, 'metal_dark', [1, 1, 1]);
      d(0, 0.078, -0.18, 0, 0, 0, 0.022, 0.042, 0.025, 'metal_dark', [1, 1, 1]);
      d(0, 0.105, -0.11, Math.PI * 0.5, 0, 0, 0.046, 0.34, 0.046, 'metal_dark', [0.85, 0.88, 0.92], 'cyl');
      d(0, 0.136, -0.11, 0, 0, 0, 0.022, 0.022, 0.022, 'metal_gun', [1, 1, 1], 'cyl'); // Elevation turret
      d(0.030, 0.105, -0.11, 0, 0, Math.PI * 0.5, 0.020, 0.022, 0.020, 'metal_gun', [1, 1, 1], 'cyl'); // Windage turret
      d(0, 0.105, -0.29, Math.PI * 0.5, 0, 0, 0.064, 0.095, 0.064, 'metal_gun', [0.95, 0.98, 1.0], 'cyl');
      d(0, 0.105,  0.07, Math.PI * 0.5, 0, 0, 0.056, 0.075, 0.056, 'metal_gun', [0.95, 0.98, 1.0], 'cyl');
      // Animated Bolt Handle Cycling after shot
      const boltCycle = Math.sin((state.recoil || 0) * Math.PI);
      d(0.055, 0.032 + boltCycle * 0.025, 0.06 + boltCycle * 0.06, 0, 0, -0.4 + boltCycle * 0.8, 0.062, 0.016, 0.016, 'metal_chrome', [1, 1, 1]);
      const magDrop = state.reloading ? -0.10 * Math.sin((state.reloadProgress || 0) * Math.PI) : 0;
      d(0, -0.09 + magDrop, -0.12, 0, 0, 0, 0.040, 0.11, 0.09, 'metal_dark', [0.8, 0.8, 0.85]);
      d(0.01, -0.09, 0.14, -0.2, 0, 0, 0.074, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.04, -0.15, 0.34, Math.PI * 0.5 + 0.15, -0.12, 0, 0.088, 0.32, 0.092, sleeveMat, [1, 1, 1], 'cyl');
      d(-0.04, -0.06, -0.28, 0.05, 0.35, 0, 0.076, 0.070, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(-0.18, -0.15, -0.06, Math.PI * 0.5 + 0.22, 0.55, 0, 0.086, 0.34, 0.088, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'deagle') {
      const slideKick = (state.recoil || 0) * 0.065;
      // Exposed inner barrel + heavy brushed-chrome slide blowing back
      d(0, 0.042, -0.18, Math.PI * 0.5, 0, 0, 0.026, 0.22, 0.026, 'metal_dark', [0.8, 0.84, 0.88], 'cyl');
      d(0, 0.040, -0.06 + slideKick, 0, 0, 0, 0.048, 0.054, 0.24, 'metal_chrome', [1.06, 1.06, 1.10]);
      d(0, 0.046, -0.24, 0, 0, 0, 0.040, 0.044, 0.11, 'metal_chrome', [0.98, 1.0, 1.04]);
      d(0, 0.008, -0.08, 0, 0, 0, 0.044, 0.028, 0.28, 'metal_dark', [0.88, 0.90, 0.94]);
      // Glowing 3-Dot Tritium Sights
      d(0, 0.074, -0.27, 0, 0, 0, 0.008, 0.015, 0.014, 'metal_dark', [1, 1, 1]);
      d(0, 0.078, -0.265, 0, 0, 0, 0.005, 0.005, 0.005, 'visor_ct', [0.5, 1.0, 0.7], 'sphere');
      d(-0.016, 0.073, 0.04 + slideKick, 0, 0, 0, 0.009, 0.014, 0.014, 'metal_dark', [1, 1, 1]);
      d( 0.016, 0.073, 0.04 + slideKick, 0, 0, 0, 0.009, 0.014, 0.014, 'metal_dark', [1, 1, 1]);
      d(0, -0.068, 0.02, -0.28, 0, 0, 0.042, 0.135, 0.070, 'metal_dark', [0.72, 0.75, 0.80]);
      d(0.0, -0.075, 0.03, -0.22, 0, 0, 0.080, 0.086, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.05, -0.15, 0.22, Math.PI * 0.5 + 0.22, -0.18, 0, 0.086, 0.30, 0.088, sleeveMat, [1, 1, 1], 'cyl');
      d(-0.07, -0.15, 0.22, Math.PI * 0.5 + 0.22,  0.22, 0, 0.082, 0.28, 0.084, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'he') {
      d(0, 0.02, -0.02, 0.1, 0, -0.1, 0.105, 0.125, 0.105, 'awp_olive', [1.0, 1.05, 0.95], 'sphere');
      d(0, 0.04, -0.02, 0.1, 0, -0.1, 0.102, 0.022, 0.102, 'hazard', [1.05, 1.0, 0.85], 'cyl');
      d(0, 0.095, -0.02, 0.1, 0, -0.1, 0.044, 0.042, 0.044, 'metal_gun', [1, 1, 1], 'cyl');
      d(0.052, 0.045, -0.02, 0.1, 0, -0.22, 0.016, 0.105, 0.024, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.048, 0.095, -0.02, 0, 0, 0, 0.036, 0.036, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      d(0.0, -0.035, 0.01, 0.15, 0, -0.1, 0.092, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.05, -0.13, 0.20, Math.PI * 0.5 + 0.25, -0.15, 0, 0.088, 0.30, 0.090, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'smoke') {
      d(0, 0.02, -0.02, 0.08, 0, -0.08, 0.078, 0.155, 0.078, 'metal_gun', [0.85, 0.92, 0.94], 'cyl');
      d(0, 0.05, -0.02, 0.08, 0, -0.08, 0.082, 0.028, 0.082, 'visor_ct', [0.95, 1.0, 1.0], 'cyl');
      d(0, 0.112, -0.02, 0.08, 0, -0.08, 0.044, 0.036, 0.044, 'metal_dark', [0.9, 0.92, 0.95], 'cyl');
      d(0.045, 0.055, -0.02, 0.08, 0, -0.16, 0.014, 0.115, 0.022, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.042, 0.112, -0.02, 0, 0, 0, 0.034, 0.034, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      d(0.0, -0.04, 0.01, 0.15, 0, -0.1, 0.092, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.05, -0.13, 0.20, Math.PI * 0.5 + 0.25, -0.15, 0, 0.088, 0.30, 0.090, sleeveMat, [1, 1, 1], 'cyl');

    } else if (weaponId === 'flash') {
      d(0, 0.02, -0.02, 0.08, 0, -0.08, 0.072, 0.150, 0.072, 'metal_chrome', [0.85, 0.88, 0.94], 'cyl');
      d(0, 0.045, -0.02, 0.08, 0, -0.08, 0.076, 0.028, 0.076, 'container_blue', [1.1, 1.25, 1.4], 'cyl');
      d(0, -0.02, -0.02, 0.08, 0, -0.08, 0.076, 0.018, 0.076, 'metal_dark', [0.7, 0.72, 0.78], 'cyl');
      d(0, 0.108, -0.02, 0.08, 0, -0.08, 0.042, 0.036, 0.042, 'metal_dark', [0.9, 0.92, 0.95], 'cyl');
      d(0.042, 0.055, -0.02, 0.08, 0, -0.16, 0.014, 0.11, 0.022, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.040, 0.108, -0.02, 0, 0, 0, 0.032, 0.032, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      d(0.0, -0.04, 0.01, 0.15, 0, -0.1, 0.092, 0.078, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.05, -0.13, 0.20, Math.PI * 0.5 + 0.25, -0.15, 0, 0.088, 0.30, 0.090, sleeveMat, [1, 1, 1], 'cyl');

    } else {
      d(0, -0.04, 0.02, 0.35, 0, -0.2, 0.036, 0.044, 0.14, 'metal_dark', [0.7, 0.72, 0.75]);
      d(0, 0.005, -0.055, 0.35, 0, -0.2, 0.022, 0.082, 0.018, 'metal_gun', [1, 1, 1]);
      d(0, 0.065, -0.18, 0.35, 0, -0.2, 0.010, 0.048, 0.22, 'metal_chrome', [1.05, 1.08, 1.12]);
      d(0, 0.105, -0.29, 0.55, 0, -0.2, 0.009, 0.032, 0.07, 'metal_chrome', [1.05, 1.08, 1.12]);
      d(0.0, -0.045, 0.03, 0.30, 0, -0.2, 0.078, 0.082, 0.105, 'metal_dark', [0.60, 0.64, 0.68], 'sphere');
      d(0.05, -0.13, 0.20, Math.PI * 0.5 + 0.25, -0.15, 0, 0.088, 0.30, 0.090, sleeveMat, [1, 1, 1], 'cyl');
    }
  }

  function renderWorldGrenade(renderer, g, timeSec, isShadow) {
    const spin = timeSec * 7.5 + (g.phase || 0);
    const rootMat = M.fromTRS(M.mat4(), g.x, g.y, g.z, spin, spin * 0.7, 0, 1, 1, 1);
    if (g.kind === 'smoke') {
      drawPart(renderer, rootMat, 0, 0, 0, 0, 0, 0, 0.12, 0.24, 0.12, 'metal_gun', [0.85, 0.92, 0.96], isShadow, 'cyl');
      if (!isShadow) drawPart(renderer, rootMat, 0, 0.04, 0, 0, 0, 0, 0.128, 0.045, 0.128, 'visor_ct', [1, 1, 1], false, 'cyl');
    } else if (g.kind === 'flash') {
      drawPart(renderer, rootMat, 0, 0, 0, 0, 0, 0, 0.11, 0.22, 0.11, 'metal_chrome', [0.9, 0.93, 0.98], isShadow, 'cyl');
      if (!isShadow) drawPart(renderer, rootMat, 0, 0.03, 0, 0, 0, 0, 0.118, 0.042, 0.118, 'container_blue', [1.2, 1.3, 1.5], false, 'cyl');
    } else {
      drawPart(renderer, rootMat, 0, 0, 0, 0, 0, 0, 0.16, 0.19, 0.16, 'awp_olive', [1.0, 1.05, 0.95], isShadow, 'sphere');
      if (!isShadow) drawPart(renderer, rootMat, 0, 0.03, 0, 0, 0, 0, 0.158, 0.036, 0.158, 'hazard', [1.05, 1.0, 0.85], false, 'cyl');
    }
  }

  root.ProceduralModels = {
    renderCharacter,
    renderViewmodel,
    renderWorldGrenade,
  };
})(window);
