(function (root) {
  'use strict';

  const M = root.Math3D;
  // Zero-GC pre-allocated scratch matrices (eliminates per-frame Float32Array allocations)
  const _m = M.mat4();
  const _local = M.mat4();
  const _rootM = M.mat4();
  const _hipM = M.mat4();
  const _kneeM = M.mat4();
  const _torsoM = M.mat4();
  const _headM = M.mat4();
  const _aimM = M.mat4();
  const _limbM = M.mat4();
  const _tmpM = M.mat4();
  const _vmRoot = M.mat4();
  const _gRoot = M.mat4();
  const _handM = M.mat4();
  const _finM = M.mat4();

  /**
   * Sculpted 5-Finger Articulated Tactical Gloved Hand + Wrist + Forearm Sleeve
   * Zero-allocation helper supporting realistic grip poses:
   *   - 'trigger': right hand gripping pistol grip, index finger extended on trigger, thumb wrapped
   *   - 'foregrip': left support hand cradling handguard with modern tactical C-clamp thumb
   *   - 'knife': firm saber grip wrapping handle with thumb braced against crossguard
   *   - 'grenade': fingers wrapped around canister/body, thumb pressing safety spoon
   */
  function drawTacticalHand(renderer, parentMat, x, y, z, rx, ry, rz, isLeft, gripStyle, sleeveMat) {
    const s = isLeft ? -1 : 1;
    M.fromTRS(_tmpM, x, y, z, rx, ry, rz, 1, 1, 1);
    M.multiply(_handM, parentMat, _tmpM);

    const gloveCol = [0.46, 0.50, 0.55];
    const fingerCol = [0.40, 0.44, 0.49];
    const knuckleCol = [0.24, 0.27, 0.31];
    const cuffCol = [0.30, 0.34, 0.38];

    const dh = (tx, ty, tz, rx2, ry2, rz2, sx, sy, sz, mat, col, shape) =>
      drawPart(renderer, _handM, tx, ty, tz, rx2, ry2, rz2, sx, sy, sz, mat, col, false, shape || 'bevelBox');

    // 1. Organic Sculpted Palm + Carbon Knuckle Guard + Seamless Tapered Forearm
    dh(0, 0, 0, Math.PI * 0.5, 0, 0, 0.072, 0.088, 0.040, 'metal_dark', gloveCol, 'humanTorso');
    dh(0, 0.015, -0.022, 0, 0, 0, 0.064, 0.012, 0.022, 'metal_gun', knuckleCol, 'bevelBox');
    dh(0, -0.002, 0.052, Math.PI * 0.5, 0, 0, 0.058, 0.042, 0.044, 'metal_dark', cuffCol, 'cyl');
    dh(0, -0.012, 0.210, Math.PI * 0.5 + 0.05, 0, 0, 0.088, 0.30, 0.084, sleeveMat, [1, 1, 1], 'humanLimb');

    // 2. 4 Continuous Organic Sculpted Fingers (1 seamless curved mesh per finger — ZERO block/ball joints!)
    const fX = [-0.024 * s, -0.008 * s, 0.008 * s, 0.024 * s];
    const fLen = [0.066, 0.073, 0.068, 0.056];
    for (let i = 0; i < 4; i++) {
      const isTrigger = (gripStyle === 'trigger' && i === 0);
      const meshName = isTrigger ? 'fingerTrigger' : 'fingerCurled';
      const pitchOff = isTrigger ? 0.06 : (gripStyle === 'foregrip' ? 0.12 : -0.14);
      const spreadYaw = (i - 1.5) * -0.05 * s;
      dh(fX[i], 0.003, -0.036, pitchOff, spreadYaw, 0, 0.0165, 0.0165, fLen[i], 'metal_dark', fingerCol, meshName);
    }

    // 3. Continuous Organic Sculpted Opposable Thumb
    const tYaw = gripStyle === 'foregrip' ? (0.30 * s) : (gripStyle === 'knife' ? (0.20 * s) : (0.52 * s));
    const tPitch = gripStyle === 'foregrip' ? 0.14 : (gripStyle === 'knife' ? -0.10 : -0.25);
    dh(-0.034 * s, 0.004, -0.006, tPitch, tYaw, 0.25 * s, 0.019, 0.019, 0.062, 'metal_dark', gloveCol, 'fingerThumb');
  }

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
  function renderCharacter(renderer, p, timeSec, isShadow, distToCam) {
    const isCT = p.team === 'CT';
    const uniformMat = isCT ? 'camo_ct' : 'camo_t';
    const pantsColor = isCT ? [0.88, 0.92, 0.98] : [0.92, 0.88, 0.80];
    const vestColor = isCT ? [0.72, 0.80, 0.92] : [0.46, 0.42, 0.36];
    const gearDark = [0.66, 0.70, 0.75];
    const showFineDetail = !isShadow && (distToCam === undefined || distToCam < 26);

    const speed = Math.min(1, p.moveSpeed || 0);
    const phase = timeSec * 10.6 + (p.animPhase || 0);
    const stride = Math.sin(phase) * speed;
    const lift = Math.max(0, Math.cos(phase)) * speed;
    const bounce = Math.abs(Math.cos(phase)) * 0.032 * speed;
    const torsoTwist = Math.sin(phase) * 0.075 * speed;
    const breathe = Math.sin(timeSec * 2.5 + (p.animPhase || 0)) * 0.007;
    const crouchDrop = p.crouch ? 0.34 : 0;

    const rootMat = M.fromTRS(_rootM, p.x, p.y, p.z, 0, p.yaw, 0, 1, 1, 1);

    if (!p.alive) {
      M.translate(rootMat, rootMat, 0, 0.16, 0);
      M.rotateX(rootMat, rootMat, Math.PI * 0.5);
    }

    // Continuous Organic Muscular Limb Helper (1 seamless sculpted humanLimb mesh — ZERO block/sphere stacking!)
    const drawOrganicLimb = (parent, x, y, z, rx, ry, rz, diam, len, mat, col) => {
      M.fromTRS(_tmpM, x, y, z, rx, ry, rz, 1, 1, 1);
      M.multiply(_limbM, parent, _tmpM);
      drawPart(renderer, _limbM, 0, 0, 0, 0, 0, 0, diam, len, diam, mat, col, isShadow, 'humanLimb');
    };

    // --- 2-SEGMENT ARTICULATED ORGANIC LEGS (Muscular Thigh -> Knee -> Calf -> Sculpted Combat Boot) ---
    const isAir = !!p.airborne;
    const drawLeg = (s) => {
      const hipY = 0.86 - crouchDrop + bounce;
      const hipSwing = isAir
        ? (s > 0 ? -0.55 : -0.25)
        : (p.crouch ? -0.68 : (stride * 0.60 * s - 0.06 * speed));
      const kneeBend = isAir
        ? (s > 0 ? 1.05 : 0.65)
        : (p.crouch ? 1.18 : Math.max(0.06, -stride * s * 0.68 + 0.16 * lift));

      M.fromTRS(_tmpM, s * 0.118, hipY, 0, hipSwing, 0, 0, 1, 1, 1);
      const hipMat = M.multiply(_hipM, rootMat, _tmpM);
      drawOrganicLimb(hipMat, 0, -0.20, 0, 0, 0, 0, 0.195, 0.45, uniformMat, pantsColor);
      if (s > 0 && showFineDetail) {
        drawPart(renderer, hipMat, 0.088, -0.19, 0.01, 0, 0, 0, 0.055, 0.16, 0.10, 'metal_dark', gearDark, false, 'bevelBox');
      }

      M.fromTRS(_tmpM, 0, -0.40, 0, kneeBend, 0, 0, 1, 1, 1);
      const kneeMat = M.multiply(_kneeM, hipMat, _tmpM);
      drawPart(renderer, kneeMat, 0, 0.005, 0.060, 0, 0, 0, 0.115, 0.125, 0.058, 'metal_dark', vestColor, isShadow, 'bevelBox');
      drawOrganicLimb(kneeMat, 0, -0.19, 0, 0, 0, 0, 0.162, 0.42, uniformMat, pantsColor);
      // Continuous Sculpted Combat Boot (1 seamless mesh!)
      drawPart(renderer, kneeMat, 0, -0.39, 0.055, 0, 0, 0, 0.145, 0.165, 0.255, 'metal_dark', [0.46, 0.49, 0.54], isShadow, 'humanBoot');
    };
    drawLeg(-1);
    drawLeg(1);

    // --- CONTINUOUS ORGANIC SCULPTED HUMAN TORSO (Pelvis -> Waist -> Chest -> Shoulders -> Neck Base) ---
    const pelvisY = 0.89 - crouchDrop + bounce;
    const torsoLean = p.crouch ? 0.20 : (0.04 + 0.08 * speed);
    const leanRoll = (p.lean || 0) * 0.36;
    const leanShiftX = -(p.lean || 0) * 0.14;
    M.fromTRS(_tmpM, leanShiftX, pelvisY + 0.06, 0, torsoLean, torsoTwist, leanRoll, 1, 1, 1);
    const torsoMat = M.multiply(_torsoM, rootMat, _tmpM);

    // ONE continuous sculpted athletic torso mesh!
    drawPart(renderer, torsoMat, 0, 0.24, 0, 0, 0, 0, 0.54, 0.66, 0.52, uniformMat, [1, 1, 1], isShadow, 'humanTorso');
    // Contoured Ballistic Plate Carrier (beveled, hugging the organic chest)
    drawPart(renderer, torsoMat, 0, 0.28, 0.02, 0, 0, 0, 0.36, 0.34, 0.27, 'metal_dark', vestColor, isShadow, 'bevelBox');
    drawPart(renderer, torsoMat, 0, 0.01, 0, 0, 0, 0, 0.38, 0.068, 0.25, 'metal_dark', gearDark, isShadow, 'cyl');
    if (showFineDetail) {
      drawPart(renderer, torsoMat, -0.10, 0.18, 0.158, 0, 0, 0, 0.076, 0.13, 0.052, uniformMat, [0.85, 0.85, 0.88], false, 'bevelBox');
      drawPart(renderer, torsoMat,  0.00, 0.18, 0.158, 0, 0, 0, 0.076, 0.13, 0.052, uniformMat, [0.85, 0.85, 0.88], false, 'bevelBox');
      drawPart(renderer, torsoMat,  0.10, 0.18, 0.158, 0, 0, 0, 0.076, 0.13, 0.052, uniformMat, [0.85, 0.85, 0.88], false, 'bevelBox');
      drawPart(renderer, torsoMat, 0, 0.35, 0.156, 0, 0, 0, 0.13, 0.048, 0.018, isCT ? 'visor_ct' : 'accent_t', [1, 1, 1], false, 'bevelBox');
      drawPart(renderer, torsoMat, 0, 0.28, -0.175, 0, 0, 0, 0.27, 0.34, 0.13, uniformMat, [0.78, 0.80, 0.82], false, 'bevelBox');
      drawPart(renderer, torsoMat, -0.125, 0.56, -0.13, -0.15, 0, 0.08, 0.012, 0.34, 0.012, 'metal_dark', [0.45, 0.48, 0.52], false, 'cyl');
    }

    // --- CONTINUOUS SCULPTED HUMAN HEAD & FAST HELMET ---
    const pitchClamped = Math.max(-0.55, Math.min(0.55, p.pitch || 0));
    drawPart(renderer, torsoMat, 0, 0.50 + breathe, 0, 0, 0, 0, 0.115, 0.10, 0.115, isCT ? 'metal_dark' : 'skin', [0.95, 0.95, 0.95], isShadow, 'cyl');
    if (!isCT && showFineDetail) {
      drawPart(renderer, torsoMat, 0, 0.48 + breathe, 0.01, 0, 0, 0, 0.185, 0.08, 0.185, 'camo_t', [0.95, 0.90, 0.82], false, 'humanTorso');
    }
    M.fromTRS(_tmpM, 0, 0.61 + breathe, 0.01, -pitchClamped * 0.65 - torsoLean * 0.7, -torsoTwist * 0.5, 0, 1, 1, 1);
    const headMat = M.multiply(_headM, torsoMat, _tmpM);

    if (isCT) {
      drawPart(renderer, headMat, 0, 0.00, 0, 0, 0, 0, 0.22, 0.255, 0.23, 'metal_dark', [0.76, 0.80, 0.88], isShadow, 'humanHead');
      drawPart(renderer, headMat, 0, 0.025, 0, 0, 0, 0, 0.275, 0.24, 0.285, 'camo_ct', [0.88, 0.96, 1.12], isShadow, 'humanHelmet');
      if (!isShadow) {
        drawPart(renderer, headMat, 0, 0.005, 0.078, 0, 0, 0, 0.205, 0.072, 0.11, 'visor_ct', [1, 1, 1], false, 'bevelBox');
      }
      if (showFineDetail) {
        drawPart(renderer, headMat, 0, 0.082, 0.128, -0.25, 0, 0, 0.06, 0.048, 0.036, 'metal_gun', [0.9, 0.95, 1.0], false, 'bevelBox');
        drawPart(renderer, headMat, -0.035, 0.115, 0.122, 0.4, 0, 0, 0.036, 0.072, 0.036, 'metal_dark', [0.55, 0.6, 0.68], false, 'cyl');
        drawPart(renderer, headMat,  0.035, 0.115, 0.122, 0.4, 0, 0, 0.036, 0.072, 0.036, 'metal_dark', [0.55, 0.6, 0.68], false, 'cyl');
        drawPart(renderer, headMat, -0.126, -0.008, -0.01, 0, 0, Math.PI * 0.5, 0.078, 0.050, 0.084, 'metal_dark', [0.52, 0.58, 0.66], false, 'cyl');
        drawPart(renderer, headMat,  0.126, -0.008, -0.01, 0, 0, Math.PI * 0.5, 0.078, 0.050, 0.084, 'metal_dark', [0.52, 0.58, 0.66], false, 'cyl');
      }
    } else {
      drawPart(renderer, headMat, 0, 0.00, 0, 0, 0, 0, 0.22, 0.26, 0.23, 'skin', [1, 1, 1], isShadow, 'humanHead');
      drawPart(renderer, headMat, 0, -0.045, 0.015, 0, 0, 0, 0.225, 0.14, 0.23, 'metal_dark', [0.52, 0.48, 0.42], isShadow, 'humanHead');
      drawPart(renderer, headMat, 0, 0.048, -0.004, 0, 0, 0, 0.255, 0.17, 0.26, 'accent_t', [1.05, 1.0, 0.95], isShadow, 'humanHelmet');
      drawPart(renderer, headMat, 0, 0.072, -0.008, 0, 0, 0, 0.238, 0.16, 0.245, 'camo_t', [0.85, 0.78, 0.68], isShadow, 'humanHelmet');
      if (showFineDetail) {
        drawPart(renderer, headMat, -0.044, 0.012, 0.098, 0, 0, 0, 0.070, 0.048, 0.044, 'metal_dark', [0.30, 0.32, 0.36], false, 'bevelBox');
        drawPart(renderer, headMat,  0.044, 0.012, 0.098, 0, 0, 0, 0.070, 0.048, 0.044, 'metal_dark', [0.30, 0.32, 0.36], false, 'bevelBox');
      }
    }

    // --- ORGANIC MUSCULAR ARMS + EQUIPPED 3D WEAPON ---
    M.fromTRS(_tmpM, 0, 0.38, 0.04, -pitchClamped - torsoLean, -torsoTwist * 0.6, 0, 1, 1, 1);
    const aimMat = M.multiply(_aimM, torsoMat, _tmpM);

    // Right Arm (continuous organic bicep + forearm + beveled glove)
    drawOrganicLimb(aimMat,  0.235, -0.08, 0.07, 1.05, 0, -0.15, 0.145, 0.28, uniformMat, [0.95, 0.95, 0.95]);
    drawOrganicLimb(aimMat,  0.185, -0.14, 0.29, 1.38, -0.35, 0, 0.122, 0.28, uniformMat, [0.95, 0.95, 0.95]);
    drawPart(renderer, aimMat,  0.135, -0.10, 0.42, 0, 0, 0, 0.082, 0.078, 0.095, 'metal_dark', [0.52, 0.56, 0.62], isShadow, 'bevelBox');

    // Left Arm (continuous organic bicep + forearm + beveled glove)
    drawOrganicLimb(aimMat, -0.220, -0.08, 0.10, 1.12, 0.25, 0.15, 0.145, 0.28, uniformMat, [0.95, 0.95, 0.95]);
    drawOrganicLimb(aimMat, -0.030, -0.13, 0.38, 1.42, 0.78, 0, 0.122, 0.34, uniformMat, [0.95, 0.95, 0.95]);
    drawPart(renderer, aimMat,  0.120, -0.09, 0.55, 0, 0, 0, 0.082, 0.076, 0.095, 'metal_dark', [0.52, 0.56, 0.62], isShadow, 'bevelBox');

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
    } else if (wId === 'p90') {
      drawPart(renderer, aimMat, 0.13, -0.06, 0.44, 0, 0, 0, 0.072, 0.11, 0.46, 'metal_dark', [0.85, 0.88, 0.92], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13,  0.01, 0.46, 0, 0, 0, 0.048, 0.032, 0.34, 'metal_gun', [0.95, 0.92, 0.82], isShadow, 'box');
    } else if (wId === 'shotgun') {
      drawPart(renderer, aimMat, 0.13, -0.06, 0.48, 0, 0, 0, 0.060, 0.092, 0.64, 'metal_dark', [0.88, 0.90, 0.94], isShadow, 'box');
      drawPart(renderer, aimMat, 0.13, -0.02, 0.86, Math.PI * 0.5, 0, 0, 0.036, 0.42, 0.036, 'metal_gun', [1, 1, 1], isShadow, 'cyl');
      drawPart(renderer, aimMat, 0.13, -0.06, 0.84, Math.PI * 0.5, 0, 0, 0.032, 0.38, 0.032, 'metal_dark', [0.8, 0.82, 0.86], isShadow, 'cyl');
    } else if (wId === 'rpg') {
      drawPart(renderer, aimMat, 0.18, 0.02, 0.42, Math.PI * 0.5, 0, 0, 0.075, 1.05, 0.075, 'awp_olive', [0.95, 1.0, 0.92], isShadow, 'cyl');
      drawPart(renderer, aimMat, 0.18, 0.02, 0.98, Math.PI * 0.5, 0, 0, 0.125, 0.24, 0.125, 'awp_olive', [0.85, 0.92, 0.80], isShadow, 'taperUp');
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

    let slashYaw = 0, slashZ = 0, slashX = 0, slashPitch = 0, slashRoll = 0;
    if (weaponId === 'knife' && state.recoil > 0.01) {
      const s = Math.sin(state.recoil * Math.PI);
      if (state.heavyStab) {
        // Heavy right-click forward plunge thrust
        slashZ = -s * 0.34;
        slashX = -s * 0.14;
        slashPitch = -s * 0.38;
        slashRoll = s * 0.45;
      } else {
        // Fast left-click diagonal cross-slash
        slashYaw = s * 1.15;
        slashZ = -s * 0.24;
        slashX = -s * 0.26;
        slashRoll = s * 0.72;
      }
    }

    const adsT = state.adsAmt || 0;
    const defaultX = weaponId === 'deagle' ? 0.20 : weaponId === 'knife' ? 0.22 : 0.215;
    const defaultY = weaponId === 'deagle' ? -0.21 : -0.215;
    const defaultZ = weaponId === 'awp' ? -0.45 : -0.43;

    const baseX = (defaultX * (1 - adsT)) + bobX * (1 - adsT * 0.7) + swayX * (1 - adsT * 0.6) + slashX;
    const baseY = (defaultY + adsT * 0.125) + bobY * (1 - adsT * 0.7) + swayY * (1 - adsT * 0.6) + reloadY + equipDrop + landDip;
    const baseZ = (defaultZ + adsT * 0.08) + recoilZ + slashZ;

    const rootMat = M.fromTRS(_vmRoot, baseX, baseY, baseZ, recoilPitch + reloadPitch + slashPitch, slashYaw, reloadRoll + slashRoll, 1, 1, 1);
    const sleeveMat = state.team === 'CT' ? 'camo_ct' : 'camo_t';
    // Default to smooth chamfered 'bevelBox' for all first-person firearm parts so every edge catches metallic sheen!
    const d = (tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, shape) =>
      drawPart(renderer, rootMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, false, shape || 'bevelBox');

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
      // Articulated 5-Finger Tactical Gloved Hands (Trigger Grip + C-Clamp Foregrip!)
      drawTacticalHand(renderer, rootMat, 0.028, -0.072, 0.115, -0.25, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.042, -0.042, -0.255, 0.12, 0.42, 1.35, true, 'foregrip', sleeveMat);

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
      // Articulated 5-Finger Tactical Gloved Hands
      drawTacticalHand(renderer, rootMat, 0.028, -0.072, 0.115, -0.25, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.042, -0.040, -0.255, 0.12, 0.42, 1.35, true, 'foregrip', sleeveMat);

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
      drawTacticalHand(renderer, rootMat, 0.028, -0.072, 0.140, -0.22, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.044, -0.052, -0.265, 0.12, 0.42, 1.35, true, 'foregrip', sleeveMat);

    } else if (weaponId === 'p90') {
      // --- P90 Futuristic Bullpup SMG (Top Horizontal 50-Round Magazine) ---
      d(0, -0.01, 0.04, 0, 0, 0, 0.074, 0.125, 0.46, 'metal_dark', [0.86, 0.90, 0.95]);
      // Top horizontal 50-round translucent-look ammo magazine
      const magLift = state.reloading ? 0.09 * Math.sin((state.reloadProgress || 0) * Math.PI) : 0;
      d(0, 0.066 + magLift, -0.02, 0, 0, 0, 0.052, 0.032, 0.34, 'wood_ak', [0.92, 0.84, 0.65]);
      // Upper receiver bridge + Reflex Sight
      d(0, 0.092, -0.18, 0, 0, 0, 0.044, 0.042, 0.14, 'metal_gun', [0.95, 0.98, 1.0]);
      d(0, 0.124, -0.18, 0, 0, 0, 0.038, 0.032, 0.065, 'metal_dark', [0.88, 0.90, 0.95]);
      d(0, 0.124, -0.19, 0, 0, 0, 0.0055, 0.0055, 0.0055, 'reticle_glow', [1, 0.25, 0.25], 'sphere');
      // Compact shrouded barrel + muzzle flash hider
      d(0, 0.022, -0.26, Math.PI * 0.5, 0, 0, 0.032, 0.16, 0.032, 'metal_gun', [1, 1, 1], 'cyl');
      drawTacticalHand(renderer, rootMat, 0.028, -0.062, 0.085, -0.18, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.044, -0.042, -0.155, 0.12, 0.38, 1.35, true, 'foregrip', sleeveMat);

    } else if (weaponId === 'shotgun') {
      // --- XM1014 Tactical Semi-Auto Combat Shotgun ---
      d(0, 0.008, 0.02, 0, 0, 0, 0.064, 0.092, 0.34, 'metal_dark', [0.88, 0.90, 0.94]);
      // Side shell saddle with 4 red 12-gauge shells!
      for (let s = 0; s < 4; s++) {
        d(-0.036, 0.012, -0.06 + s * 0.036, 0, 0, 0, 0.016, 0.048, 0.016, 'container_red', [1.1, 0.95, 0.95], 'cyl');
      }
      // Animated bolt carrier
      d(0.033, 0.022, -0.02 + boltKick, 0, 0, 0, 0.008, 0.024, 0.085, 'metal_chrome', [0.9, 0.92, 0.96]);
      // Heavy cylindrical barrel + full-length under-barrel tubular magazine + ribbed forend
      d(0, 0.032, -0.44, Math.PI * 0.5, 0, 0, 0.036, 0.58, 0.036, 'metal_gun', [0.95, 0.98, 1.0], 'cyl');
      d(0, -0.008, -0.42, Math.PI * 0.5, 0, 0, 0.032, 0.54, 0.032, 'metal_dark', [0.82, 0.85, 0.90], 'cyl');
      d(0, -0.012, -0.26, 0, 0, 0, 0.058, 0.062, 0.24, 'metal_dark', [0.76, 0.78, 0.82]);
      // Ghost-ring rear sight + front bead sight
      d(0, 0.066, 0.02, 0, 0, 0, 0.028, 0.028, 0.020, 'metal_dark', [1, 1, 1]);
      d(0, 0.056, -0.71, 0, 0, 0, 0.010, 0.018, 0.012, 'reticle_glow', [1, 0.4, 0.2], 'sphere');
      // Grip & Stock
      d(0, -0.085, 0.14, -0.32, 0, 0, 0.042, 0.13, 0.062, 'metal_dark', [0.78, 0.80, 0.84]);
      d(0, -0.01, 0.30, 0, 0, 0, 0.050, 0.11, 0.24, 'metal_dark', [0.84, 0.86, 0.90]);
      drawTacticalHand(renderer, rootMat, 0.028, -0.072, 0.145, -0.22, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.044, -0.045, -0.255, 0.12, 0.42, 1.35, true, 'foregrip', sleeveMat);

    } else if (weaponId === 'rpg') {
      // --- RPG-7 Heavy Rocket Propelled Grenade Launcher ---
      // Main olive-steel launch tube + laminated wood middle heat-shield + rear flared exhaust cone
      d(0.02, 0.06, -0.05, Math.PI * 0.5, 0, 0, 0.076, 0.98, 0.076, 'metal_gun', [0.84, 0.88, 0.90], 'cyl');
      d(0.02, 0.06, -0.02, Math.PI * 0.5, 0, 0, 0.088, 0.36, 0.088, 'wood_ak', [1.08, 0.98, 0.90], 'cyl');
      d(0.02, 0.06,  0.46, Math.PI * 0.5, 0, 0, 0.105, 0.14, 0.105, 'metal_dark', [0.75, 0.78, 0.82], 'taperUp');
      // Folding front iron sight leaf
      d(0.02, 0.135, -0.44, 0, 0, 0, 0.034, 0.075, 0.014, 'metal_dark', [1, 1, 1]);
      // PG-7V Explosive Warhead protruding from muzzle (hidden when empty until reloaded!)
      if (state.clip > 0 || (state.reloading && state.reloadProgress > 0.55)) {
        const loadSlide = state.reloading ? (1 - state.reloadProgress) * -0.25 : 0;
        d(0.02, 0.06, -0.60 + loadSlide, Math.PI * 0.5, 0, 0, 0.068, 0.16, 0.068, 'awp_olive', [0.95, 1.02, 0.88], 'cyl');
        d(0.02, 0.06, -0.74 + loadSlide, Math.PI * 0.5, 0, 0, 0.135, 0.22, 0.135, 'awp_olive', [0.90, 0.98, 0.82], 'sphere');
        d(0.02, 0.06, -0.88 + loadSlide, -Math.PI * 0.5, 0, 0, 0.095, 0.18, 0.095, 'awp_olive', [0.85, 0.94, 0.78], 'taperUp');
        d(0.02, 0.06, -0.97 + loadSlide, Math.PI * 0.5, 0, 0, 0.028, 0.05, 0.028, 'metal_chrome', [1, 1, 1], 'cyl');
      }
      // Dual vertical grips + hands
      d(0.02, -0.05, -0.18, -0.12, 0, 0, 0.038, 0.13, 0.055, 'wood_ak', [1, 1, 1]);
      d(0.02, -0.05,  0.08, -0.15, 0, 0, 0.038, 0.13, 0.055, 'wood_ak', [1, 1, 1]);
      drawTacticalHand(renderer, rootMat, 0.048, -0.048, -0.175, -0.15, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.015, -0.048, 0.085, 0.10, 0.35, 1.25, true, 'foregrip', sleeveMat);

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
      // Two-handed tactical pistol grip (Right trigger hand + Left support hand cupping grip)
      drawTacticalHand(renderer, rootMat, 0.026, -0.058, 0.032, -0.22, -0.10, -1.25, false, 'trigger', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.032, -0.068, 0.025, -0.18, 0.28, 1.25, true, 'foregrip', sleeveMat);

    } else if (weaponId === 'he') {
      d(0, 0.02, -0.02, 0.1, 0, -0.1, 0.105, 0.125, 0.105, 'awp_olive', [1.0, 1.05, 0.95], 'sphere');
      d(0, 0.04, -0.02, 0.1, 0, -0.1, 0.102, 0.022, 0.102, 'hazard', [1.05, 1.0, 0.85], 'cyl');
      d(0, 0.095, -0.02, 0.1, 0, -0.1, 0.044, 0.042, 0.044, 'metal_gun', [1, 1, 1], 'cyl');
      d(0.052, 0.045, -0.02, 0.1, 0, -0.22, 0.016, 0.105, 0.024, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.048, 0.095, -0.02, 0, 0, 0, 0.036, 0.036, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      drawTacticalHand(renderer, rootMat, 0.036, -0.015, 0.005, -0.10, -0.12, -1.28, false, 'grenade', sleeveMat);

    } else if (weaponId === 'smoke') {
      d(0, 0.02, -0.02, 0.08, 0, -0.08, 0.078, 0.155, 0.078, 'metal_gun', [0.85, 0.92, 0.94], 'cyl');
      d(0, 0.05, -0.02, 0.08, 0, -0.08, 0.082, 0.028, 0.082, 'visor_ct', [0.95, 1.0, 1.0], 'cyl');
      d(0, 0.112, -0.02, 0.08, 0, -0.08, 0.044, 0.036, 0.044, 'metal_dark', [0.9, 0.92, 0.95], 'cyl');
      d(0.045, 0.055, -0.02, 0.08, 0, -0.16, 0.014, 0.115, 0.022, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.042, 0.112, -0.02, 0, 0, 0, 0.034, 0.034, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      drawTacticalHand(renderer, rootMat, 0.032, -0.018, 0.005, -0.10, -0.12, -1.28, false, 'grenade', sleeveMat);

    } else if (weaponId === 'flash') {
      d(0, 0.02, -0.02, 0.08, 0, -0.08, 0.072, 0.150, 0.072, 'metal_chrome', [0.85, 0.88, 0.94], 'cyl');
      d(0, 0.045, -0.02, 0.08, 0, -0.08, 0.076, 0.028, 0.076, 'container_blue', [1.1, 1.25, 1.4], 'cyl');
      d(0, -0.02, -0.02, 0.08, 0, -0.08, 0.076, 0.018, 0.076, 'metal_dark', [0.7, 0.72, 0.78], 'cyl');
      d(0, 0.108, -0.02, 0.08, 0, -0.08, 0.042, 0.036, 0.042, 'metal_dark', [0.9, 0.92, 0.95], 'cyl');
      d(0.042, 0.055, -0.02, 0.08, 0, -0.16, 0.014, 0.11, 0.022, 'metal_dark', [0.85, 0.88, 0.92]);
      d(-0.040, 0.108, -0.02, 0, 0, 0, 0.032, 0.032, 0.012, 'metal_chrome', [1.1, 1.1, 1.1], 'sphere');
      drawTacticalHand(renderer, rootMat, 0.032, -0.018, 0.005, -0.10, -0.12, -1.28, false, 'grenade', sleeveMat);

    } else {
      // --- Sculpted M9 Bayonet Combat Knife (Realistic Compact CS Proportions!) ---
      M.fromTRS(_tmpM, 0.01, 0.05, -0.08, 0.28, -0.52, 0.44, 0.66, 0.66, 0.66);
      const kMat = M.multiply(_aimM, rootMat, _tmpM);
      const dk = (tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, shape) =>
        drawPart(renderer, kMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, mat, col, false, shape || 'bevelBox');

      // Pommel buttcap + Ribbed ergonomic oval grip handle (along knife local Y: -0.135 .. 0.00)
      dk(0, -0.138, 0, 0, 0, 0, 0.035, 0.020, 0.045, 'metal_chrome', [0.95, 0.98, 1.0], 'cyl');
      dk(0, -0.068, 0, 0, 0, 0, 0.032, 0.132, 0.041, 'metal_dark', [0.44, 0.48, 0.52], 'cyl');
      for (let r = -2; r <= 2; r++) {
        dk(0, -0.068 + r * 0.022, 0, 0, 0, 0, 0.036, 0.008, 0.045, 'awp_olive', [0.76, 0.82, 0.72], 'cyl');
      }
      // Sculpted Steel Crossguard (y = 0.00) + Iconic M9 Bayonet Barrel Ring on spine (+Z)
      dk(0,  0.000, 0.004, 0, 0, 0, 0.022, 0.014, 0.098, 'metal_gun', [0.95, 0.98, 1.02], 'bevelBox');
      dk(0,  0.000, 0.046, 0, 0, Math.PI * 0.5, 0.026, 0.018, 0.026, 'metal_chrome', [0.96, 0.98, 1.02], 'cyl');

      // TRUE SCULPTED 3D HOLLOW-GROUND CLIP-POINT BLADE (base flush at y = 0.004, tip at y = 0.284!)
      dk(0,  0.144, 0.000, 0, 0, 0, 0.012, 0.280, 0.050, 'metal_chrome', [1.10, 1.14, 1.20], 'blade');
      // Dark fuller blood-groove inlaid cleanly along both blade flats
      dk(0,  0.105, 0.008, 0, 0, 0, 0.013, 0.135, 0.009, 'metal_dark', [0.34, 0.38, 0.44], 'bevelBox');
      // 5 Crisp Serrated Sawback Teeth seated flush along the upper spine (+Z = +0.024)
      for (let t = 0; t < 5; t++) {
        dk(0, 0.038 + t * 0.020, 0.024, 0, 0, 0, 0.007, 0.010, 0.009, 'metal_gun', [0.90, 0.94, 0.98], 'bevelBox');
      }

      // Articulated 5-Finger Saber-Grip Hand wrapping M9 Bayonet handle + Seamless Forearm + CQB Left Balance Hand
      drawTacticalHand(renderer, kMat, 0.034, -0.068, 0.005, -0.18, -0.18, -1.42, false, 'knife', sleeveMat);
      drawTacticalHand(renderer, rootMat, -0.30, -0.09, -0.04, 0.18, 0.42, 0.85, true, 'foregrip', sleeveMat);
    }
  }

  function renderWorldGrenade(renderer, g, timeSec, isShadow) {
    const spin = timeSec * 7.5 + (g.phase || 0);
    const rootMat = M.fromTRS(_gRoot, g.x, g.y, g.z, spin, spin * 0.7, 0, 1, 1, 1);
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

  function renderWorldRocket(renderer, rk, isShadow) {
    const yaw = Math.atan2(rk.vx, rk.vz);
    const pitch = -Math.atan2(rk.vy, Math.hypot(rk.vx, rk.vz) || 0.001);
    const rootMat = M.fromTRS(_gRoot, rk.x, rk.y, rk.z, pitch, yaw, 0, 1, 1, 1);
    // Stabilizer body + flared warhead + blazing thruster glow
    drawPart(renderer, rootMat, 0, 0, -0.16, Math.PI * 0.5, 0, 0, 0.075, 0.45, 0.075, 'metal_gun', [0.9, 0.92, 0.95], isShadow, 'cyl');
    drawPart(renderer, rootMat, 0, 0,  0.14, Math.PI * 0.5, 0, 0, 0.16, 0.28, 0.16, 'awp_olive', [0.95, 1.02, 0.85], isShadow, 'sphere');
    if (!isShadow) {
      drawPart(renderer, rootMat, 0, 0, -0.40, 0, 0, 0, 0.14, 0.14, 0.20, 'reticle_glow', [1.0, 0.72, 0.25], false, 'sphere');
    }
  }

  root.ProceduralModels = {
    renderCharacter,
    renderViewmodel,
    renderWorldGrenade,
    renderWorldRocket,
  };
})(window);
