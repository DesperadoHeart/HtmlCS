(function (root) {
  'use strict';

  /**
   * Transport Ship (运输船) Map Definition
   * Shared by both the Node.js LAN server (collision/raycast/bots) and the WebGL2 client (rendering/physics).
   * Coordinate system:
   *   X: port (-) to starboard (+), playable deck [-13.5, 13.5]
   *   Y: up (+), deck surface at Y = 0, ocean at Y = -3.8
   *   Z: CT Base (-25) to T Base (+25), playable deck [-26.5, 26.5]
   */

  const boxes = [];
  const visuals = []; // Non-colliding decorative geometry (bridge tower, cranes, masts, railings details)

  function addBox(x, y, z, w, h, d, mat, opts) {
    // Center (x, y, z), full size (w, h, d)
    const b = {
      x, y, z, w, h, d,
      minX: x - w * 0.5, maxX: x + w * 0.5,
      minY: y - h * 0.5, maxY: y + h * 0.5,
      minZ: z - d * 0.5, maxZ: z + d * 0.5,
      mat: mat || 'crate_wood',
      uvScale: (opts && opts.uvScale) || 1,
      rotY: (opts && opts.rotY) || 0,
      color: (opts && opts.color) || [1, 1, 1],
      castShadow: (opts && opts.castShadow !== undefined) ? opts.castShadow : true,
      isCollider: true,
    };
    boxes.push(b);
    return b;
  }

  function addVisual(x, y, z, w, h, d, mat, opts) {
    const v = {
      x, y, z, w, h, d,
      mat: mat || 'wall_hull',
      uvScale: (opts && opts.uvScale) || 1,
      rotY: (opts && opts.rotY) || 0,
      rotX: (opts && opts.rotX) || 0,
      rotZ: (opts && opts.rotZ) || 0,
      color: (opts && opts.color) || [1, 1, 1],
      castShadow: (opts && opts.castShadow !== undefined) ? opts.castShadow : true,
      isCollider: false,
    };
    visuals.push(v);
    return v;
  }

  // Helper: add a shipping container resting on baseY
  function addContainer(x, baseY, z, w, h, d, mat) {
    return addBox(x, baseY + h * 0.5, z, w, h, d, mat, { uvScale: 1 });
  }

  // Helper: add a wooden supply crate resting on baseY
  function addCrate(x, baseY, z, size, hOverride) {
    const h = hOverride || size;
    return addBox(x, baseY + h * 0.5, z, size, h, size, 'crate_wood', { uvScale: 1 });
  }

  // Helper: build stairs (stepped colliders so player walks smoothly up)
  function addStairs(x, baseY, zStart, zEnd, width, height, steps, mat) {
    const dz = (zEnd - zStart) / steps;
    const stepD = Math.abs(dz);
    const stepH = height / steps;
    for (let i = 0; i < steps; i++) {
      const h = stepH * (i + 1);
      const cz = zStart + dz * (i + 0.5);
      addBox(x, baseY + h * 0.5, cz, width, h, stepD + 0.04, mat || 'deck_steel', { uvScale: 1 });
    }
  }

  // =========================================================================
  // 1. MAIN SHIP DECK & HULL BOUNDARIES
  // =========================================================================
  // Main playable deck floor (top at Y = 0)
  addBox(0, -1.5, 0, 29, 3.0, 56, 'deck_steel', { uvScale: 12, castShadow: false });

  // Outer ship hull sides (below deck into ocean)
  addVisual(0, -3.4, 0, 30.2, 2.2, 58, 'hull_red', { uvScale: 8, castShadow: false });
  // Bow & Stern angled hull extensions
  addVisual(0, -2.0, -33, 27, 4.2, 12, 'wall_hull', { uvScale: 4, castShadow: false });
  addVisual(0, -2.0, 33, 27, 4.2, 12, 'wall_hull', { uvScale: 4, castShadow: false });

  // Port & Starboard Side Bulkhead Walls (keep players on ship, tall enough for atmosphere)
  addBox(-14.2, 2.2, 0, 0.9, 4.4, 56, 'wall_hull', { uvScale: 6 });
  addBox(14.2, 2.2, 0, 0.9, 4.4, 56, 'wall_hull', { uvScale: 6 });

  // Fore & Aft End Bulkheads (behind CT & T bases)
  addBox(0, 3.0, -27.5, 29, 6.0, 1.0, 'wall_hull', { uvScale: 4 });
  addBox(0, 3.0, 27.5, 29, 6.0, 1.0, 'wall_hull', { uvScale: 4 });

  // Top hazard trim along side walls
  addVisual(-13.75, 4.45, 0, 0.35, 0.25, 55, 'hazard', { uvScale: 16, castShadow: false });
  addVisual(13.75, 4.45, 0, 0.35, 0.25, 55, 'hazard', { uvScale: 16, castShadow: false });

  // =========================================================================
  // 2. SYMMETRICAL BASE STRUCTURES (CT = -Z, T = +Z)
  // =========================================================================
  for (const side of [-1, 1]) {
    const isCT = side === -1;
    const baseMat = isCT ? 'container_blue' : 'container_red';
    const accentMat = isCT ? 'container_grey' : 'container_yellow';

    // Spawn protective baffle wall in front of spawn (prevents instant cross-map spawn kill)
    addContainer(0, 0, side * 19.2, 6.4, 2.75, 2.6, baseMat);
    // Low cover crates flanking the spawn baffle
    addCrate(-4.1, 0, side * 19.0, 1.35, 1.35);
    addCrate(4.1, 0, side * 19.0, 1.35, 1.35);

    // Elevated Side Sniper Platform (classic Transport Ship upper catwalk on one side + crate climb on the other)
    // Port side (-X) platform at base
    const platX = -10.8;
    const platZ = side * 21.5;
    addBox(platX, 1.3, platZ, 5.6, 2.6, 7.6, 'deck_steel', { uvScale: 2 });
    // Low sniper parapet wall on platform front
    addBox(platX, 3.15, platZ - side * 3.55, 5.6, 1.1, 0.45, 'wall_hull', { uvScale: 2 });
    // Stairs leading up from spawn side
    addStairs(platX + 1.5, 0, side * 26.8, side * 25.3, 2.4, 2.6, 8, 'deck_steel');
    // Second access: stairs from side corridor
    addStairs(-7.0, 0, side * 23.0, side * 20.0, 2.0, 2.6, 8, 'deck_steel');

    // Starboard side (+X) elevated container perch
    addContainer(10.6, 0, side * 21.5, 5.6, 2.6, 7.2, accentMat);
    // Climbable wooden crate steps up to starboard container
    addCrate(7.2, 0, side * 22.8, 1.35, 1.15);
    addCrate(7.2, 0, side * 21.3, 1.35, 2.05);
    // Protective crate on top of starboard container
    addCrate(10.2, 2.6, side * 18.8, 1.25, 1.15);
  }

  // =========================================================================
  // 3. ICONIC TRANSPORT SHIP CONTAINER MAZE (MID-DECK)
  // =========================================================================
  // --- Central Cross Containers (create the iconic mid-lane duel & flank splits) ---
  // Mid-Left & Mid-Right angled/offset large containers
  addContainer(-4.6, 0, -9.2, 2.7, 2.8, 6.8, 'container_red');
  addContainer(4.6, 0, 9.2, 2.7, 2.8, 6.8, 'container_blue');

  addContainer(4.6, 0, -9.2, 2.7, 2.8, 6.8, 'container_green');
  addContainer(-4.6, 0, 9.2, 2.7, 2.8, 6.8, 'container_yellow');

  // --- Centerpiece Transport Ship Twin Containers (with gap down the very center!) ---
  // Two containers straddling Z=0 with a tight central sightline and side lanes
  addContainer(-3.4, 0, 0, 2.6, 2.8, 6.4, 'container_blue');
  addContainer(3.4, 0, 0, 2.6, 2.8, 6.4, 'container_red');

  // Second-tier stacked container across the center-left/right?
  // Let's put an overhead bridge container on the port & starboard flanks for dramatic shadows & tunnel feel!
  // Port Flank (-X) Side Corridor + Overhead Container Bridge
  addContainer(-10.8, 0, -5.8, 2.7, 2.8, 5.6, 'container_yellow');
  addContainer(-10.8, 0, 5.8, 2.7, 2.8, 5.6, 'container_green');
  // Overhead container bridging across the port flank at Y = 2.8 (players run underneath!)
  addContainer(-10.8, 2.8, 0, 2.8, 2.7, 8.2, 'container_grey');

  // Starboard Flank (+X) Side Corridor + Overhead Container Bridge
  addContainer(10.8, 0, -5.8, 2.7, 2.8, 5.6, 'container_green');
  addContainer(10.8, 0, 5.8, 2.7, 2.8, 5.6, 'container_yellow');
  // Overhead container bridging across the starboard flank at Y = 2.8
  addContainer(10.8, 2.8, 0, 2.8, 2.7, 8.2, 'container_red');

  // Upper stacked accent container near mid-left & mid-right (blocks infinite cross-map air shots & adds silhouette)
  addContainer(-4.6, 2.8, -9.2, 2.5, 2.5, 4.6, 'container_grey');
  addContainer(4.6, 2.8, 9.2, 2.5, 2.5, 4.6, 'container_grey');

  // =========================================================================
  // 4. TACTICAL WOODEN CRATES (COVER, HEAD-GLITCHES & BOX-JUMP CLIMBS)
  // =========================================================================
  // Center lane tactical cover crates (symmetrical)
  addCrate(0, 0, -4.5, 1.35, 1.25);
  addCrate(0, 0, 4.5, 1.35, 1.25);

  // Climbable crate stacks to reach the center containers (Y = 2.8)!
  // From CT side onto (-3.4, 0, 0) container
  addCrate(-3.4, 0, -4.2, 1.4, 1.1);
  addCrate(-3.4, 0, -3.55, 1.3, 1.95);
  // From T side onto (3.4, 0, 0) container
  addCrate(3.4, 0, 4.2, 1.4, 1.1);
  addCrate(3.4, 0, 3.55, 1.3, 1.95);

  // Mid-flank corner cover crates
  addCrate(-7.6, 0, -13.8, 1.45, 1.35);
  addCrate(7.6, 0, 13.8, 1.45, 1.35);
  addCrate(7.6, 0, -13.8, 1.35, 1.25);
  addCrate(-7.6, 0, 13.8, 1.35, 1.25);

  // Outer lane low crates for quick peek battles
  addCrate(-7.6, 0, 0, 1.35, 1.2);
  addCrate(7.6, 0, 0, 1.35, 1.2);

  // =========================================================================
  // 5. SCENIC SHIP SUPERSTRUCTURE, CRANES & MARITIME DETAILS (VISUAL ONLY)
  // =========================================================================
  // --- Aft Bridge Superstructure (behind CT Base at Z = -33) ---
  addVisual(0, 6.5, -33.5, 22, 13, 8.5, 'bridge_white', { uvScale: 2 });
  // Bridge wing overhangs
  addVisual(0, 11.2, -31.8, 28, 2.8, 4.2, 'bridge_white', { uvScale: 2 });
  // Tinted bridge panorama windows
  addVisual(0, 11.4, -29.65, 24.5, 1.65, 0.25, 'bridge_glass', { uvScale: 6, castShadow: false });
  // Upper radar deck & funnel
  addVisual(0, 14.5, -34.2, 11, 3.2, 5.5, 'bridge_white', { uvScale: 1 });
  // Red/orange ship smokestack funnel
  addVisual(0, 17.5, -35.5, 4.2, 5.5, 3.4, 'container_red', { uvScale: 1 });
  addVisual(0, 20.4, -35.5, 4.4, 0.9, 3.6, 'metal_dark', { uvScale: 1 });
  // Radar mast & crossbars
  addVisual(0, 18.8, -32.2, 0.55, 6.5, 0.55, 'metal_dark', { uvScale: 1 });
  addVisual(0, 20.5, -32.2, 5.8, 0.3, 0.3, 'metal_dark', { uvScale: 1 });
  addVisual(0, 22.1, -32.2, 3.2, 0.35, 0.45, 'bridge_white', { uvScale: 1 });

  // --- Fore Mast & Stacked Distant Cargo (behind T Base at Z = +33) ---
  addVisual(-6.5, 2.0, 32.5, 5.2, 4.0, 6.0, 'container_blue', { uvScale: 1 });
  addVisual(0, 2.0, 32.5, 5.2, 4.0, 6.0, 'container_yellow', { uvScale: 1 });
  addVisual(6.5, 2.0, 32.5, 5.2, 4.0, 6.0, 'container_green', { uvScale: 1 });
  addVisual(-3.2, 5.6, 33.2, 5.2, 3.2, 5.6, 'container_red', { uvScale: 1 });
  addVisual(3.2, 5.6, 33.2, 5.2, 3.2, 5.6, 'container_grey', { uvScale: 1 });
  // Bow mast
  addVisual(0, 10.5, 37.5, 0.6, 15.0, 0.6, 'bridge_white', { uvScale: 1 });
  addVisual(0, 15.0, 37.5, 4.5, 0.28, 0.28, 'bridge_white', { uvScale: 1 });

  // --- Iconic Cargo Ship Deck Cranes (Port & Starboard) ---
  function addCrane(x, z, yawSign) {
    // Pedestal tower
    addVisual(x, 6.2, z, 2.2, 12.4, 2.2, 'container_yellow', { uvScale: 2 });
    // Operator cab
    addVisual(x - yawSign * 1.1, 11.2, z, 2.4, 2.6, 2.6, 'bridge_white', { uvScale: 1 });
    addVisual(x - yawSign * 2.35, 11.3, z, 0.15, 1.4, 1.8, 'bridge_glass', { uvScale: 1, castShadow: false });
    // Angled crane boom reaching over the ship
    addVisual(x - yawSign * 6.5, 16.5, z, 15.5, 1.1, 1.1, 'container_yellow', {
      uvScale: 4,
      rotZ: yawSign * -0.45,
    });
    // Support cable
    addVisual(x - yawSign * 5.2, 17.5, z, 12.0, 0.14, 0.14, 'metal_dark', {
      uvScale: 1,
      rotZ: yawSign * -0.32,
      castShadow: false,
    });
  }
  addCrane(-15.6, -11.5, -1);
  addCrane(15.6, 11.5, 1);

  // Side light poles along deck walls
  for (const lz of [-18, -6, 6, 18]) {
    addVisual(-14.4, 6.2, lz, 0.28, 3.8, 0.28, 'metal_dark', { uvScale: 1 });
    addVisual(14.4, 6.2, lz, 0.28, 3.8, 0.28, 'metal_dark', { uvScale: 1 });
    addVisual(-13.8, 8.0, lz, 1.2, 0.25, 0.6, 'bridge_white', { uvScale: 1, castShadow: false });
    addVisual(13.8, 8.0, lz, 1.2, 0.25, 0.6, 'bridge_white', { uvScale: 1, castShadow: false });
  }

  // =========================================================================
  // 6. SPAWN POINTS & BOT WAYPOINTS
  // =========================================================================
  const spawns = {
    CT: [
      { x: -3.5, y: 0.05, z: -24.5, yaw: 0 },
      { x: 0.0, y: 0.05, z: -25.0, yaw: 0 },
      { x: 3.5, y: 0.05, z: -24.5, yaw: 0 },
      { x: -6.2, y: 0.05, z: -24.2, yaw: 0 },
      { x: 6.2, y: 0.05, z: -24.2, yaw: 0 },
    ],
    T: [
      { x: -3.5, y: 0.05, z: 24.5, yaw: Math.PI },
      { x: 0.0, y: 0.05, z: 25.0, yaw: Math.PI },
      { x: 3.5, y: 0.05, z: 24.5, yaw: Math.PI },
      { x: -6.2, y: 0.05, z: 24.2, yaw: Math.PI },
      { x: 6.2, y: 0.05, z: 24.2, yaw: Math.PI },
    ],
  };

  // Tactical 3D navigation waypoints for AI bots (ground lanes, stairs, sniper platforms Y=2.6, container tops Y=2.8)
  const waypoints = [
    // Ground lanes
    { x: 0, y: 0, z: -22 }, { x: -7.5, y: 0, z: -18 }, { x: 7.5, y: 0, z: -18 },
    { x: -10.5, y: 0, z: -14 }, { x: 0, y: 0, z: -14 }, { x: 10.5, y: 0, z: -14 },
    { x: -8.2, y: 0, z: -9 }, { x: 0, y: 0, z: -9 }, { x: 8.2, y: 0, z: -9 },
    { x: -10.5, y: 0, z: 0 }, { x: -6.2, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 6.2, y: 0, z: 0 }, { x: 10.5, y: 0, z: 0 },
    { x: -8.2, y: 0, z: 9 }, { x: 0, y: 0, z: 9 }, { x: 8.2, y: 0, z: 9 },
    { x: -10.5, y: 0, z: 14 }, { x: 0, y: 0, z: 14 }, { x: 10.5, y: 0, z: 14 },
    { x: -7.5, y: 0, z: 18 }, { x: 7.5, y: 0, z: 18 }, { x: 0, y: 0, z: 22 },
    // Elevated Port Sniper Platforms (CT & T side, accessible via stairs!)
    { x: -7.0, y: 1.3, z: -21.5 }, { x: -10.5, y: 2.6, z: -20.0 },
    { x: -7.0, y: 1.3, z:  21.5 }, { x: -10.5, y: 2.6, z:  20.0 },
    // Elevated Crate-Climb Perches & Center Container Tops (jump-accessible!)
    { x: 7.2, y: 1.2, z: -22.8, jump: true }, { x: 10.0, y: 2.6, z: -20.2, jump: true },
    { x: 7.2, y: 1.2, z:  22.8, jump: true }, { x: 10.0, y: 2.6, z:  20.2, jump: true },
    { x: -3.4, y: 2.8, z: -1.5, jump: true }, { x: 3.4, y: 2.8, z: 1.5, jump: true },
  ];

  // =========================================================================
  // 7. SHARED RAYCAST & AABB COLLISION HELPERS
  // =========================================================================
  function rayIntersectsBox(ox, oy, oz, dx, dy, dz, b, maxDist) {
    let tmin = 0.0001;
    let tmax = maxDist;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (ox < b.minX || ox > b.maxX) return -1;
    } else {
      const inv = 1 / dx;
      let t1 = (b.minX - ox) * inv;
      let t2 = (b.maxX - ox) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (oy < b.minY || oy > b.maxY) return -1;
    } else {
      const inv = 1 / dy;
      let t1 = (b.minY - oy) * inv;
      let t2 = (b.maxY - oy) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (oz < b.minZ || oz > b.maxZ) return -1;
    } else {
      const inv = 1 / dz;
      let t1 = (b.minZ - oz) * inv;
      let t2 = (b.maxZ - oz) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }

    return tmin >= 0 ? tmin : -1;
  }

  function raycastMap(ox, oy, oz, dx, dy, dz, maxDist) {
    let bestT = maxDist;
    let hitBox = null;
    for (let i = 0; i < boxes.length; i++) {
      const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, boxes[i], bestT);
      if (t >= 0 && t < bestT) {
        bestT = t;
        hitBox = boxes[i];
      }
    }
    if (!hitBox) return null;
    const hx = ox + dx * bestT;
    const hy = oy + dy * bestT;
    const hz = oz + dz * bestT;
    // Compute hit normal
    const eps = 0.008;
    let nx = 0, ny = 0, nz = 0;
    if (Math.abs(hx - hitBox.minX) < eps) nx = -1;
    else if (Math.abs(hx - hitBox.maxX) < eps) nx = 1;
    else if (Math.abs(hy - hitBox.minY) < eps) ny = -1;
    else if (Math.abs(hy - hitBox.maxY) < eps) ny = 1;
    else if (Math.abs(hz - hitBox.minZ) < eps) nz = -1;
    else if (Math.abs(hz - hitBox.maxZ) < eps) nz = 1;
    else ny = 1;

    return { dist: bestT, x: hx, y: hy, z: hz, nx, ny, nz, box: hitBox };
  }

  // Player cylinder/AABB collision resolution with step-up support
  function resolvePlayerMove(pos, vel, radius, height, dt) {
    // 1. Horizontal X
    pos.x += vel.x * dt;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.y + height <= b.minY + 0.01 || pos.y >= b.maxY - 0.01) continue;
      if (pos.z + radius <= b.minZ || pos.z - radius >= b.maxZ) continue;
      if (pos.x + radius > b.minX && pos.x - radius < b.maxX) {
        // Check step-up (stairs / low ledges <= 0.42m)
        const stepH = b.maxY - pos.y;
        if (stepH > 0 && stepH <= 0.42 && canStandAt(pos.x, b.maxY, pos.z, radius, height)) {
          pos.y = b.maxY;
        } else {
          if (vel.x > 0) pos.x = b.minX - radius;
          else if (vel.x < 0) pos.x = b.maxX + radius;
          else {
            const dL = Math.abs(pos.x - (b.minX - radius));
            const dR = Math.abs(pos.x - (b.maxX + radius));
            pos.x = dL < dR ? b.minX - radius : b.maxX + radius;
          }
          vel.x = 0;
        }
      }
    }

    // 2. Horizontal Z
    pos.z += vel.z * dt;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.y + height <= b.minY + 0.01 || pos.y >= b.maxY - 0.01) continue;
      if (pos.x + radius <= b.minX || pos.x - radius >= b.maxX) continue;
      if (pos.z + radius > b.minZ && pos.z - radius < b.maxZ) {
        const stepH = b.maxY - pos.y;
        if (stepH > 0 && stepH <= 0.42 && canStandAt(pos.x, b.maxY, pos.z, radius, height)) {
          pos.y = b.maxY;
        } else {
          if (vel.z > 0) pos.z = b.minZ - radius;
          else if (vel.z < 0) pos.z = b.maxZ + radius;
          else {
            const dF = Math.abs(pos.z - (b.minZ - radius));
            const dB = Math.abs(pos.z - (b.maxZ + radius));
            pos.z = dF < dB ? b.minZ - radius : b.maxZ + radius;
          }
          vel.z = 0;
        }
      }
    }

    // 3. Vertical Y
    let grounded = false;
    pos.y += vel.y * dt;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.x + radius <= b.minX + 0.001 || pos.x - radius >= b.maxX - 0.001) continue;
      if (pos.z + radius <= b.minZ + 0.001 || pos.z - radius >= b.maxZ - 0.001) continue;
      if (pos.y < b.maxY && pos.y + height > b.minY) {
        if (vel.y <= 0 && pos.y >= b.maxY - 0.65) {
          pos.y = b.maxY;
          vel.y = 0;
          grounded = true;
        } else if (vel.y > 0) {
          pos.y = b.minY - height;
          vel.y = 0;
        }
      }
    }
    return grounded;
  }

  function canStandAt(x, y, z, radius, height) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (y + height <= b.minY + 0.02 || y >= b.maxY - 0.02) continue;
      if (x + radius <= b.minX + 0.02 || x - radius >= b.maxX - 0.02) continue;
      if (z + radius <= b.minZ + 0.02 || z - radius >= b.maxZ - 0.02) continue;
      return false;
    }
    return true;
  }

  // Weapon definitions shared between client & server
  const WEAPONS = {
    m4a1: {
      id: 'm4a1', name: 'M4A1-S 消音步枪', shortName: 'M4A1', slot: 1,
      damage: 30, headMult: 3.1, fireRate: 0.095, magSize: 30, reserve: 90,
      reloadTime: 2.1, spread: 0.012, moveSpread: 0.032, recoilPitch: 0.022, recoilYaw: 0.010,
      auto: true, range: 95,
      zoomLevels: [{ fov: 44, label: '2x' }], scopeStyle: 'acog',
    },
    ak47: {
      id: 'ak47', name: 'AK-47 突击步枪', shortName: 'AK-47', slot: 1,
      damage: 36, headMult: 3.4, fireRate: 0.11, magSize: 30, reserve: 90,
      reloadTime: 2.3, spread: 0.015, moveSpread: 0.04, recoilPitch: 0.032, recoilYaw: 0.016,
      auto: true, range: 95,
      zoomLevels: [{ fov: 46, label: '2x' }], scopeStyle: 'reddot',
    },
    awp: {
      id: 'awp', name: 'AWP 狙击步枪', shortName: 'AWP', slot: 1,
      damage: 105, headMult: 2.5, fireRate: 1.25, magSize: 10, reserve: 30,
      reloadTime: 2.8, spread: 0.002, moveSpread: 0.08, recoilPitch: 0.075, recoilYaw: 0.012,
      auto: false, range: 130,
      zoomLevels: [{ fov: 26, label: '4x' }, { fov: 11, label: '8x' }], scopeStyle: 'sniper',
    },
    p90: {
      id: 'p90', name: 'P90 战术冲锋枪', shortName: 'P90', slot: 1,
      damage: 21, headMult: 2.6, fireRate: 0.068, magSize: 50, reserve: 150,
      reloadTime: 2.4, spread: 0.018, moveSpread: 0.016, recoilPitch: 0.014, recoilYaw: 0.011,
      auto: true, range: 70,
      zoomLevels: [{ fov: 50, label: '1.5x' }], scopeStyle: 'reddot',
    },
    shotgun: {
      id: 'shotgun', name: 'XM1014 连喷霰弹', shortName: 'XM1014', slot: 1,
      damage: 18, headMult: 2.0, pellets: 8, fireRate: 0.34, magSize: 7, reserve: 35,
      reloadTime: 2.3, spread: 0.068, moveSpread: 0.025, recoilPitch: 0.062, recoilYaw: 0.018,
      auto: true, range: 36,
      zoomLevels: [{ fov: 58, label: '1.3x' }], scopeStyle: 'ads',
    },
    rpg: {
      id: 'rpg', name: 'RPG-7 火箭筒', shortName: 'RPG-7', slot: 1,
      damage: 135, headMult: 1.0, fireRate: 1.1, magSize: 1, reserve: 4,
      reloadTime: 2.7, spread: 0.006, moveSpread: 0.02, recoilPitch: 0.095, recoilYaw: 0.015,
      auto: false, range: 120, projectile: 'rocket',
      zoomLevels: [{ fov: 50, label: '1.5x' }], scopeStyle: 'acog',
    },
    deagle: {
      id: 'deagle', name: 'Desert Eagle 沙鹰', shortName: 'Deagle', slot: 2,
      damage: 48, headMult: 2.8, fireRate: 0.28, magSize: 7, reserve: 35,
      reloadTime: 1.8, spread: 0.016, moveSpread: 0.035, recoilPitch: 0.045, recoilYaw: 0.014,
      auto: false, range: 80,
      zoomLevels: [{ fov: 54, label: '1.5x' }], scopeStyle: 'ads',
    },
    knife: {
      id: 'knife', name: '战术军刀', shortName: 'Knife', slot: 3,
      damage: 65, headMult: 1.6, fireRate: 0.45, magSize: 0, reserve: 0,
      reloadTime: 0, spread: 0, moveSpread: 0, recoilPitch: 0.015, recoilYaw: 0.01,
      auto: false, range: 2.6, zoomLevels: [], scopeStyle: null, melee: true,
    },
    he: {
      id: 'he', name: '高爆手雷 HE', shortName: '手雷', slot: 4,
      damage: 105, headMult: 1.0, fireRate: 0.9, magSize: 1, reserve: 0,
      reloadTime: 0, spread: 0, moveSpread: 0, recoilPitch: 0.02, recoilYaw: 0,
      auto: false, range: 30, zoomLevels: [], scopeStyle: null, grenade: true,
    },
    smoke: {
      id: 'smoke', name: '战术烟雾弹', shortName: '烟雾弹', slot: 5,
      damage: 0, headMult: 1.0, fireRate: 0.9, magSize: 1, reserve: 0,
      reloadTime: 0, spread: 0, moveSpread: 0, recoilPitch: 0.02, recoilYaw: 0,
      auto: false, range: 30, zoomLevels: [], scopeStyle: null, grenade: true,
    },
    flash: {
      id: 'flash', name: '战术闪光弹', shortName: '闪光弹', slot: 6,
      damage: 0, headMult: 1.0, fireRate: 0.9, magSize: 1, reserve: 0,
      reloadTime: 0, spread: 0, moveSpread: 0, recoilPitch: 0.02, recoilYaw: 0,
      auto: false, range: 30, zoomLevels: [], scopeStyle: null, grenade: true,
    },
  };

  const ShipMap = {
    name: '运输船 (Transport Ship)',
    boxes,
    visuals,
    spawns,
    waypoints,
    WEAPONS,
    rayIntersectsBox,
    raycastMap,
    resolvePlayerMove,
    canStandAt,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ShipMap;
  } else {
    root.ShipMap = ShipMap;
  }
})(typeof window !== 'undefined' ? window : globalThis);
