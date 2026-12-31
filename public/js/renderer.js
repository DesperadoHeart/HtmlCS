(function (root) {
  'use strict';

  const M = root.Math3D;

  // =========================================================================
  // Shaders (WebGL2 GLSL ES 3.00)
  // =========================================================================
  const SHADOW_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos;
    uniform mat4 uLightVP;
    uniform mat4 uModel;
    void main() {
      gl_Position = uLightVP * uModel * vec4(aPos, 1.0);
    }
  `;

  const SHADOW_FS = `#version 300 es
    precision highp float;
    void main() {}
  `;

  const LIT_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos;
    layout(location=1) in vec3 aNormal;
    layout(location=2) in vec2 aUV;

    uniform mat4 uVP;
    uniform mat4 uModel;
    uniform mat4 uLightVP;
    uniform vec2 uUVScale;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec2 vUV;
    out vec4 vLightPos;

    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vWorldPos = wp.xyz;
      vNormal = normalize(mat3(uModel) * aNormal);
      vUV = aUV * uUVScale;
      vLightPos = uLightVP * wp;
      gl_Position = uVP * wp;
    }
  `;

  const LIT_FS = `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec2 vUV;
    in vec4 vLightPos;

    uniform sampler2D uTex;
    uniform sampler2D uShadowMap;
    uniform vec3 uColor;
    uniform vec3 uCamPos;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uRoughness;
    uniform float uMetallic;
    uniform float uEmissive;
    uniform float uUseShadow;
    uniform float uFogDensity;

    // Dynamic muzzle flash point light
    uniform vec3 uPointPos;
    uniform vec3 uPointColor;
    uniform float uPointIntensity;

    out vec4 outColor;

    float calcShadow(vec4 lightPos, vec3 N, vec3 L) {
      if (uUseShadow < 0.5) return 1.0;
      vec3 proj = lightPos.xyz / lightPos.w;
      proj = proj * 0.5 + 0.5;
      if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) {
        return 1.0;
      }
      float bias = max(0.0022 * (1.0 - dot(N, L)), 0.0007);
      float shadow = 0.0;
      vec2 texelSize = vec2(1.0 / 2048.0);
      for (int x = -1; x <= 1; x++) {
        for (int y = -1; y <= 1; y++) {
          float pcfDepth = texture(uShadowMap, proj.xy + vec2(x, y) * texelSize).r;
          shadow += (proj.z - bias > pcfDepth) ? 0.0 : 1.0;
        }
      }
      return shadow / 9.0;
    }

    vec3 acesToneMap(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      vec3 texCol = texture(uTex, vUV).rgb;
      vec3 albedo = pow(texCol * uColor, vec3(2.2)); // to linear

      vec3 N = normalize(vNormal);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      float NdotL = max(dot(N, L), 0.0);
      float shadow = calcShadow(vLightPos, N, L);

      // Hemisphere ambient (maritime sky + warm deck bounce)
      float hemi = N.y * 0.5 + 0.5;
      vec3 skyAmb = vec3(0.32, 0.48, 0.68);
      vec3 gndAmb = vec3(0.16, 0.15, 0.14);
      vec3 ambient = mix(gndAmb, skyAmb, hemi) * albedo * 0.72;

      // Specular (Blinn-Phong with Fresnel)
      float shininess = mix(140.0, 10.0, uRoughness);
      float specPow = pow(max(dot(N, H), 0.0), shininess);
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 F0 = mix(vec3(0.04), albedo, uMetallic);
      vec3 specColor = mix(F0, vec3(1.0), fresnel * 0.5) * specPow * (1.15 - uRoughness * 0.85);

      // Rim sky reflection on metallic surfaces
      vec3 rim = skyAmb * fresnel * (0.28 + 0.45 * uMetallic) * (1.0 - uRoughness * 0.6);

      vec3 direct = (albedo * (1.0 - uMetallic * 0.65) + specColor) * uSunColor * NdotL * shadow;

      // Dynamic muzzle flash point light
      vec3 pointLight = vec3(0.0);
      if (uPointIntensity > 0.01) {
        vec3 toP = uPointPos - vWorldPos;
        float dist = length(toP);
        vec3 PL = toP / max(dist, 0.001);
        float atten = uPointIntensity / (1.0 + 0.14 * dist * dist);
        float pNdotL = max(dot(N, PL), 0.0);
        pointLight = albedo * uPointColor * pNdotL * atten;
      }

      vec3 color = ambient + direct + rim + pointLight + albedo * uEmissive;

      // Atmospheric maritime distance fog
      if (uFogDensity > 0.0) {
        float dist = length(vWorldPos - uCamPos);
        float fogFactor = 1.0 - exp(-dist * uFogDensity);
        fogFactor = clamp(fogFactor, 0.0, 0.88);
        vec3 fogColor = vec3(0.56, 0.68, 0.80);
        // Warm sun-side fog scatter
        float sunAmt = max(dot(normalize(vWorldPos - uCamPos), L), 0.0);
        fogColor = mix(fogColor, vec3(0.88, 0.78, 0.62), pow(sunAmt, 5.0) * 0.45);
        color = mix(color, fogColor, fogFactor);
      }

      color = acesToneMap(color);
      color = pow(color, vec3(1.0 / 2.2));
      outColor = vec4(color, 1.0);
    }
  `;

  // Procedural Skybox Shader (Sun, Sky Gradient, Horizon Glow, Soft Drifting Clouds)
  const SKY_VS = `#version 300 es
    precision highp float;
    const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    out vec2 vNDC;
    void main() {
      vNDC = POS[gl_VertexID];
      gl_Position = vec4(vNDC, 0.9999, 1.0);
    }
  `;

  const SKY_FS = `#version 300 es
    precision highp float;
    in vec2 vNDC;
    uniform mat4 uInvVP;
    uniform vec3 uSunDir;
    uniform float uTime;
    out vec4 outColor;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p *= 2.05;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec4 nearP = uInvVP * vec4(vNDC, -1.0, 1.0);
      vec4 farP  = uInvVP * vec4(vNDC,  1.0, 1.0);
      vec3 dir = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);

      float y = clamp(dir.y, 0.0, 1.0);
      vec3 zenith = vec3(0.14, 0.34, 0.64);
      vec3 midSky = vec3(0.36, 0.58, 0.80);
      vec3 horizon = vec3(0.76, 0.82, 0.86);

      vec3 col = mix(horizon, midSky, pow(y, 0.45));
      col = mix(col, zenith, pow(y, 1.25));

      vec3 sunDir = normalize(uSunDir);
      float sunDot = max(dot(dir, sunDir), 0.0);
      // Warm atmospheric scattering around sun
      col += vec3(1.0, 0.78, 0.48) * pow(sunDot, 7.0) * 0.42;
      col += vec3(1.0, 0.94, 0.82) * pow(sunDot, 90.0) * 0.9;
      // Crisp sun disc
      col += vec3(1.4, 1.3, 1.1) * smoothstep(0.9985, 0.9994, sunDot);

      // Soft maritime clouds
      if (dir.y > 0.03) {
        vec2 uv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(uTime * 0.008, uTime * 0.004);
        float c = fbm(uv);
        float cloudMask = smoothstep(0.48, 0.78, c) * smoothstep(0.03, 0.25, dir.y);
        vec3 cloudCol = mix(vec3(0.92, 0.94, 0.97), vec3(1.0, 0.92, 0.80), pow(sunDot, 3.0) * 0.6);
        col = mix(col, cloudCol, cloudMask * 0.68);
      }

      // Below horizon ocean blend
      if (dir.y < 0.0) {
        col = mix(horizon, vec3(0.08, 0.20, 0.34), clamp(-dir.y * 8.0, 0.0, 1.0));
      }

      outColor = vec4(col, 1.0);
    }
  `;

  // Animated Ocean Water Shader
  const WATER_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos;
    uniform mat4 uVP;
    uniform float uTime;
    out vec3 vWorldPos;
    void main() {
      vec3 p = aPos;
      p.y += sin(p.x * 0.12 + uTime * 1.3) * 0.18 + cos(p.z * 0.10 + uTime * 1.05) * 0.16;
      vWorldPos = p;
      gl_Position = uVP * vec4(p, 1.0);
    }
  `;

  const WATER_FS = `#version 300 es
    precision highp float;
    in vec3 vWorldPos;
    uniform vec3 uCamPos;
    uniform vec3 uSunDir;
    uniform float uTime;
    out vec4 outColor;

    void main() {
      vec2 p = vWorldPos.xz;
      // Analytical multi-wave normal perturbation
      float w1 = sin(p.x * 0.35 + uTime * 1.8) * cos(p.y * 0.28 + uTime * 1.4);
      float w2 = sin(p.x * 0.92 - uTime * 2.3 + p.y * 0.65) * 0.45;
      float w3 = cos(p.x * 1.7 + p.y * 1.5 - uTime * 2.9) * 0.22;
      vec3 N = normalize(vec3((w1 + w2) * 0.14, 1.0, (w2 + w3) * 0.14));

      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 deepCol = vec3(0.04, 0.16, 0.28);
      vec3 skyRefl = vec3(0.42, 0.62, 0.80);
      vec3 col = mix(deepCol, skyRefl, clamp(fresnel * 0.85 + 0.12, 0.0, 1.0));

      // Sun glitter on ocean waves
      float spec = pow(max(dot(N, H), 0.0), 140.0);
      col += vec3(1.1, 0.95, 0.72) * spec * 1.25;

      // Distance horizon fog
      float dist = length(vWorldPos - uCamPos);
      float fog = clamp(1.0 - exp(-dist * 0.0085), 0.0, 0.95);
      col = mix(col, vec3(0.68, 0.77, 0.84), fog);

      outColor = vec4(col, 1.0);
    }
  `;

  // Unlit Additive/Alpha FX Shader (Tracers, Muzzle Flash, Sparks)
  const FX_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos;
    uniform mat4 uVP;
    uniform mat4 uModel;
    void main() {
      gl_Position = uVP * uModel * vec4(aPos, 1.0);
    }
  `;

  const FX_FS = `#version 300 es
    precision highp float;
    uniform vec4 uColor;
    out vec4 outColor;
    void main() {
      outColor = uColor;
    }
  `;

  // =========================================================================
  // Geometry Builders (Unit Box & Ocean Plane)
  // =========================================================================
  function createBoxMesh(gl) {
    // 24 vertices (4 per face), pos(3) + normal(3) + uv(2)
    const v = new Float32Array([
      // +Z
      -0.5,-0.5, 0.5,  0, 0, 1,  0,0,   0.5,-0.5, 0.5,  0, 0, 1,  1,0,   0.5, 0.5, 0.5,  0, 0, 1,  1,1,  -0.5, 0.5, 0.5,  0, 0, 1,  0,1,
      // -Z
       0.5,-0.5,-0.5,  0, 0,-1,  0,0,  -0.5,-0.5,-0.5,  0, 0,-1,  1,0,  -0.5, 0.5,-0.5,  0, 0,-1,  1,1,   0.5, 0.5,-0.5,  0, 0,-1,  0,1,
      // +X
       0.5,-0.5, 0.5,  1, 0, 0,  0,0,   0.5,-0.5,-0.5,  1, 0, 0,  1,0,   0.5, 0.5,-0.5,  1, 0, 0,  1,1,   0.5, 0.5, 0.5,  1, 0, 0,  0,1,
      // -X
      -0.5,-0.5,-0.5, -1, 0, 0,  0,0,  -0.5,-0.5, 0.5, -1, 0, 0,  1,0,  -0.5, 0.5, 0.5, -1, 0, 0,  1,1,  -0.5, 0.5,-0.5, -1, 0, 0,  0,1,
      // +Y
      -0.5, 0.5, 0.5,  0, 1, 0,  0,0,   0.5, 0.5, 0.5,  0, 1, 0,  1,0,   0.5, 0.5,-0.5,  0, 1, 0,  1,1,  -0.5, 0.5,-0.5,  0, 1, 0,  0,1,
      // -Y
      -0.5,-0.5,-0.5,  0,-1, 0,  0,0,   0.5,-0.5,-0.5,  0,-1, 0,  1,0,   0.5,-0.5, 0.5,  0,-1, 0,  1,1,  -0.5,-0.5, 0.5,  0,-1, 0,  0,1,
    ]);
    const idx = new Uint16Array([
      0,1,2, 0,2,3,   4,5,6, 4,6,7,   8,9,10, 8,10,11,
      12,13,14, 12,14,15,  16,17,18, 16,18,19,  20,21,22, 20,22,23,
    ]);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);

    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createSphereMesh(gl, stacks, slices) {
    const verts = [];
    const idx = [];
    for (let i = 0; i <= stacks; i++) {
      const v = i / stacks;
      const phi = v * Math.PI;
      const sinP = Math.sin(phi), cosP = Math.cos(phi);
      for (let j = 0; j <= slices; j++) {
        const u = j / slices;
        const theta = u * Math.PI * 2;
        const nx = sinP * Math.cos(theta);
        const ny = cosP;
        const nz = sinP * Math.sin(theta);
        verts.push(nx * 0.5, ny * 0.5, nz * 0.5, nx, ny, nz, u, v);
      }
    }
    for (let i = 0; i < stacks; i++) {
      for (let j = 0; j < slices; j++) {
        const a = i * (slices + 1) + j;
        const b = a + slices + 1;
        // Outward CCW winding
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createCylinderMesh(gl, segs) {
    const verts = [];
    const idx = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, -0.5, nz * 0.5, nx, 0, nz, u, 0);
      verts.push(nx * 0.5,  0.5, nz * 0.5, nx, 0, nz, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const k = i * 2;
      // Outward CCW winding: (top - bot) x (next - bot) points along (+cos a, 0, +sin a)
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const topCenter = verts.length / 8;
    verts.push(0, 0.5, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, 0.5, nz * 0.5, 0, 1, 0, nx * 0.5 + 0.5, nz * 0.5 + 0.5);
    }
    for (let i = 0; i < segs; i++) {
      idx.push(topCenter, topCenter + 1 + i + 1, topCenter + 1 + i);
    }
    const botCenter = verts.length / 8;
    verts.push(0, -0.5, 0, 0, -1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, -0.5, nz * 0.5, 0, -1, 0, nx * 0.5 + 0.5, nz * 0.5 + 0.5);
    }
    for (let i = 0; i < segs; i++) {
      idx.push(botCenter, botCenter + 1 + i, botCenter + 1 + i + 1);
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createTaperedCylMesh(gl, segs, topRatio) {
    // Tapered frustum cylinder along Y (-0.5..0.5): bottom radius 0.5, top radius 0.5 * topRatio
    const verts = [];
    const idx = [];
    const rB = 0.5, rT = 0.5 * topRatio;
    const slope = (rB - rT);
    const nLen = Math.hypot(1, slope);
    const nySide = slope / nLen, nrSide = 1 / nLen;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      verts.push(ca * rB, -0.5, sa * rB, ca * nrSide, nySide, sa * nrSide, u, 0);
      verts.push(ca * rT,  0.5, sa * rT, ca * nrSide, nySide, sa * nrSide, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const topC = verts.length / 8;
    verts.push(0, 0.5, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      verts.push(Math.cos(a) * rT, 0.5, Math.sin(a) * rT, 0, 1, 0, 0.5, 0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(topC, topC + 1 + i + 1, topC + 1 + i);
    const botC = verts.length / 8;
    verts.push(0, -0.5, 0, 0, -1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      verts.push(Math.cos(a) * rB, -0.5, Math.sin(a) * rB, 0, -1, 0, 0.5, 0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(botC, botC + 1 + i, botC + 1 + i + 1);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createOceanMesh(gl, size, segs, yLevel) {
    const verts = [];
    const idx = [];
    for (let z = 0; z <= segs; z++) {
      for (let x = 0; x <= segs; x++) {
        const px = (x / segs - 0.5) * size;
        const pz = (z / segs - 0.5) * size;
        verts.push(px, yLevel, pz);
      }
    }
    for (let z = 0; z < segs; z++) {
      for (let x = 0; x < segs; x++) {
        const i = z * (segs + 1) + x;
        idx.push(i, i + segs + 1, i + 1, i + 1, i + segs + 1, i + segs + 2);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function compileProgram(gl, vsSrc, fsSrc) {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, vsSrc);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error('VS error: ' + gl.getShaderInfoLog(vs));
    }
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error('FS error: ' + gl.getShaderInfoLog(fs));
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  // Matrix inverse for skybox ray direction
  function invertMat4(out, a) {
    const a00=a[0],a01=a[1],a02=a[2],a03=a[3],a10=a[4],a11=a[5],a12=a[6],a13=a[7],
          a20=a[8],a21=a[9],a22=a[10],a23=a[11],a30=a[12],a31=a[13],a32=a[14],a33=a[15];
    const b00=a00*a11-a01*a10, b01=a00*a12-a02*a10, b02=a00*a13-a03*a10,
          b03=a01*a12-a02*a11, b04=a01*a13-a03*a11, b05=a02*a13-a03*a12,
          b06=a20*a31-a21*a30, b07=a20*a32-a22*a30, b08=a20*a33-a23*a30,
          b09=a21*a32-a22*a31, b10=a21*a33-a23*a31, b11=a22*a33-a23*a32;
    let det = b00*b11 - b01*b10 + b02*b09 + b03*b08 - b04*b07 + b05*b06;
    if (!det) return out;
    det = 1.0 / det;
    out[0]=(a11*b11-a12*b10+a13*b09)*det; out[1]=(a02*b10-a01*b11-a03*b09)*det;
    out[2]=(a31*b05-a32*b04+a33*b03)*det; out[3]=(a22*b04-a21*b05-a23*b03)*det;
    out[4]=(a12*b08-a10*b11-a13*b07)*det; out[5]=(a00*b11-a02*b08+a03*b07)*det;
    out[6]=(a32*b02-a30*b05-a33*b01)*det; out[7]=(a20*b05-a22*b02+a23*b01)*det;
    out[8]=(a10*b10-a11*b08+a13*b06)*det; out[9]=(a01*b08-a00*b10-a03*b06)*det;
    out[10]=(a30*b04-a31*b02+a33*b00)*det; out[11]=(a21*b02-a20*b04-a23*b00)*det;
    out[12]=(a11*b07-a10*b09-a12*b06)*det; out[13]=(a00*b09-a01*b07+a02*b06)*det;
    out[14]=(a31*b01-a30*b03-a32*b00)*det; out[15]=(a20*b03-a21*b01+a22*b00)*det;
    return out;
  }

  // =========================================================================
  // Renderer Class
  // =========================================================================
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('浏览器不支持 WebGL2');
      this.gl = gl;

      this.shadowProg = compileProgram(gl, SHADOW_VS, SHADOW_FS);
      this.litProg = compileProgram(gl, LIT_VS, LIT_FS);
      this.skyProg = compileProgram(gl, SKY_VS, SKY_FS);
      this.waterProg = compileProgram(gl, WATER_VS, WATER_FS);
      this.fxProg = compileProgram(gl, FX_VS, FX_FS);

      this.boxMesh = createBoxMesh(gl);
      this.sphereMesh = createSphereMesh(gl, 12, 16);
      this.cylMesh = createCylinderMesh(gl, 16);
      this.taperUpMesh = createTaperedCylMesh(gl, 14, 0.72);   // narrower at top (calves/forearms)
      this.taperDownMesh = createTaperedCylMesh(gl, 14, 1.28); // wider at top (torso/thighs)
      this.meshes = {
        box: this.boxMesh,
        sphere: this.sphereMesh,
        cyl: this.cylMesh,
        taperUp: this.taperUpMesh,
        taperDown: this.taperDownMesh,
      };
      this.oceanMesh = createOceanMesh(gl, 420, 48, -3.8);
      this.emptyVao = gl.createVertexArray();
      this._boundVao = null;

      // Sun direction (warm afternoon maritime light casting long dramatic shadows)
      const sx = 0.56, sy = 0.68, sz = -0.47;
      const sl = Math.hypot(sx, sy, sz);
      this.sunDir = [sx / sl, sy / sl, sz / sl];
      this.sunColor = [1.25, 1.12, 0.94];

      // Shadow Map FBO (2048x2048)
      this.shadowSize = 2048;
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.shadowFBO = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Light VP matrix covering the entire Transport Ship
      const lightProj = M.ortho(M.mat4(), -38, 38, -38, 38, 1, 130);
      const lightView = M.lookAt(M.mat4(), [this.sunDir[0] * 55, this.sunDir[1] * 55, this.sunDir[2] * 55], [0, 1, 0], [0, 1, 0]);
      this.lightVP = M.multiply(M.mat4(), lightProj, lightView);

      // Cache uniform locations
      this.uShadow = {
        uLightVP: gl.getUniformLocation(this.shadowProg, 'uLightVP'),
        uModel: gl.getUniformLocation(this.shadowProg, 'uModel'),
      };
      this.uLit = {
        uVP: gl.getUniformLocation(this.litProg, 'uVP'),
        uModel: gl.getUniformLocation(this.litProg, 'uModel'),
        uLightVP: gl.getUniformLocation(this.litProg, 'uLightVP'),
        uUVScale: gl.getUniformLocation(this.litProg, 'uUVScale'),
        uTex: gl.getUniformLocation(this.litProg, 'uTex'),
        uShadowMap: gl.getUniformLocation(this.litProg, 'uShadowMap'),
        uColor: gl.getUniformLocation(this.litProg, 'uColor'),
        uCamPos: gl.getUniformLocation(this.litProg, 'uCamPos'),
        uSunDir: gl.getUniformLocation(this.litProg, 'uSunDir'),
        uSunColor: gl.getUniformLocation(this.litProg, 'uSunColor'),
        uRoughness: gl.getUniformLocation(this.litProg, 'uRoughness'),
        uMetallic: gl.getUniformLocation(this.litProg, 'uMetallic'),
        uEmissive: gl.getUniformLocation(this.litProg, 'uEmissive'),
        uUseShadow: gl.getUniformLocation(this.litProg, 'uUseShadow'),
        uFogDensity: gl.getUniformLocation(this.litProg, 'uFogDensity'),
        uPointPos: gl.getUniformLocation(this.litProg, 'uPointPos'),
        uPointColor: gl.getUniformLocation(this.litProg, 'uPointColor'),
        uPointIntensity: gl.getUniformLocation(this.litProg, 'uPointIntensity'),
      };
      this.uSky = {
        uInvVP: gl.getUniformLocation(this.skyProg, 'uInvVP'),
        uSunDir: gl.getUniformLocation(this.skyProg, 'uSunDir'),
        uTime: gl.getUniformLocation(this.skyProg, 'uTime'),
      };
      this.uWater = {
        uVP: gl.getUniformLocation(this.waterProg, 'uVP'),
        uCamPos: gl.getUniformLocation(this.waterProg, 'uCamPos'),
        uSunDir: gl.getUniformLocation(this.waterProg, 'uSunDir'),
        uTime: gl.getUniformLocation(this.waterProg, 'uTime'),
      };
      this.uFX = {
        uVP: gl.getUniformLocation(this.fxProg, 'uVP'),
        uModel: gl.getUniformLocation(this.fxProg, 'uModel'),
        uColor: gl.getUniformLocation(this.fxProg, 'uColor'),
      };

      this.textures = {};
      this.materials = {};
      this.projMat = M.mat4();
      this.viewMat = M.mat4();
      this.vpMat = M.mat4();
      this.invVpMat = M.mat4();
      this.tmpMat = M.mat4();
      this.muzzleLight = { pos: [0, 0, 0], color: [1.0, 0.72, 0.32], intensity: 0 };

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(this.canvas.clientWidth * dpr);
      const h = Math.floor(this.canvas.clientHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }

    uploadTexture(name, canvasEl, matProps) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasEl);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      // Enable anisotropic filtering if available for crisp angled ship decks
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) {
        const maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
        gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
      }
      this.textures[name] = tex;
      this.materials[name] = Object.assign({ roughness: 0.55, metallic: 0.15, emissive: 0 }, matProps || {});
    }

    _bindMesh(shape) {
      const mesh = this.meshes[shape] || this.boxMesh;
      if (this._boundVao !== mesh.vao) {
        this.gl.bindVertexArray(mesh.vao);
        this._boundVao = mesh.vao;
      }
      return mesh;
    }

    beginShadowPass() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.shadowProg);
      gl.uniformMatrix4fv(this.uShadow.uLightVP, false, this.lightVP);
      this._boundVao = null;
      this._bindMesh('box');
      gl.cullFace(gl.FRONT); // Reduces shadow acne
    }

    drawShadowBox(modelMat, shape) {
      const gl = this.gl;
      const mesh = this._bindMesh(shape || 'box');
      gl.uniformMatrix4fv(this.uShadow.uModel, false, modelMat);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }

    endShadowPass() {
      const gl = this.gl;
      gl.cullFace(gl.BACK);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    beginMainPass(camPos, camYaw, camPitch, fovDeg, timeSec) {
      const gl = this.gl;
      this.resize();
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      M.perspective(this.projMat, (fovDeg * Math.PI) / 180, aspect, 0.08, 360);

      const lookX = camPos[0] + Math.sin(camYaw) * Math.cos(camPitch);
      const lookY = camPos[1] + Math.sin(camPitch);
      const lookZ = camPos[2] + Math.cos(camYaw) * Math.cos(camPitch);
      M.lookAt(this.viewMat, camPos, [lookX, lookY, lookZ], [0, 1, 0]);
      M.multiply(this.vpMat, this.projMat, this.viewMat);

      // 1. Skybox pass (depth write off)
      const viewNoTrans = new Float32Array(this.viewMat);
      viewNoTrans[12] = viewNoTrans[13] = viewNoTrans[14] = 0;
      const skyVP = M.multiply(M.mat4(), this.projMat, viewNoTrans);
      invertMat4(this.invVpMat, skyVP);

      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.skyProg);
      gl.uniformMatrix4fv(this.uSky.uInvVP, false, this.invVpMat);
      gl.uniform3fv(this.uSky.uSunDir, this.sunDir);
      gl.uniform1f(this.uSky.uTime, timeSec);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);

      // 2. Animated Ocean pass
      gl.useProgram(this.waterProg);
      gl.uniformMatrix4fv(this.uWater.uVP, false, this.vpMat);
      gl.uniform3fv(this.uWater.uCamPos, camPos);
      gl.uniform3fv(this.uWater.uSunDir, this.sunDir);
      gl.uniform1f(this.uWater.uTime, timeSec);
      gl.bindVertexArray(this.oceanMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.oceanMesh.count, gl.UNSIGNED_SHORT, 0);

      // 3. Setup Lit Scene shader
      gl.useProgram(this.litProg);
      gl.uniformMatrix4fv(this.uLit.uVP, false, this.vpMat);
      gl.uniformMatrix4fv(this.uLit.uLightVP, false, this.lightVP);
      gl.uniform3fv(this.uLit.uCamPos, camPos);
      gl.uniform3fv(this.uLit.uSunDir, this.sunDir);
      gl.uniform3fv(this.uLit.uSunColor, this.sunColor);
      gl.uniform1f(this.uLit.uUseShadow, 1.0);
      gl.uniform1f(this.uLit.uFogDensity, 0.0082);
      gl.uniform3fv(this.uLit.uPointPos, this.muzzleLight.pos);
      gl.uniform3fv(this.uLit.uPointColor, this.muzzleLight.color);
      gl.uniform1f(this.uLit.uPointIntensity, this.muzzleLight.intensity);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.uLit.uShadowMap, 1);
      gl.uniform1i(this.uLit.uTex, 0);

      this._boundVao = null;
      this._bindMesh('box');
      this._boundTex = null;
    }

    drawLitBox(modelMat, matName, color, uvScaleX, uvScaleY, overrideProps, shape) {
      const gl = this.gl;
      const mesh = this._bindMesh(shape || 'box');
      const tex = this.textures[matName] || this.textures.metal_dark;
      if (this._boundTex !== tex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        this._boundTex = tex;
      }
      const mp = this.materials[matName] || { roughness: 0.55, metallic: 0.15, emissive: 0 };
      gl.uniformMatrix4fv(this.uLit.uModel, false, modelMat);
      gl.uniform3fv(this.uLit.uColor, color || [1, 1, 1]);
      gl.uniform2f(this.uLit.uUVScale, uvScaleX || 1, uvScaleY || uvScaleX || 1);
      gl.uniform1f(this.uLit.uRoughness, overrideProps && overrideProps.roughness !== undefined ? overrideProps.roughness : mp.roughness);
      gl.uniform1f(this.uLit.uMetallic, overrideProps && overrideProps.metallic !== undefined ? overrideProps.metallic : mp.metallic);
      gl.uniform1f(this.uLit.uEmissive, overrideProps && overrideProps.emissive !== undefined ? overrideProps.emissive : mp.emissive);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }

    beginFXPass(alphaBlend) {
      const gl = this.gl;
      gl.useProgram(this.fxProg);
      gl.uniformMatrix4fv(this.uFX.uVP, false, this.vpMat);
      this._boundVao = null;
      this._bindMesh('box');
      gl.enable(gl.BLEND);
      if (alphaBlend) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // Additive glow for tracers & flashes
      }
      gl.depthMask(false);
    }

    drawFXBox(modelMat, rgba, shape) {
      const gl = this.gl;
      const mesh = this._bindMesh(shape || 'box');
      gl.uniformMatrix4fv(this.uFX.uModel, false, modelMat);
      gl.uniform4fv(this.uFX.uColor, rgba);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }

    endFXPass() {
      const gl = this.gl;
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    beginViewmodelPass(camYaw, camPitch, fovDeg) {
      const gl = this.gl;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const vmProj = M.perspective(M.mat4(), (fovDeg * Math.PI) / 180, aspect, 0.02, 12);
      // Camera at origin looking along -Z in viewmodel space
      const vmView = M.identity(M.mat4());
      const vmVP = M.multiply(M.mat4(), vmProj, vmView);

      // Rotate sun direction into camera local space so gun lighting matches world sun!
      const cy = Math.cos(-camYaw), sy = Math.sin(-camYaw);
      const cp = Math.cos(-camPitch), sp = Math.sin(-camPitch);
      // World forward is (+sin(yaw), 0, +cos(yaw)), camera looks along -Z in viewmodel space
      // Compute world basis vectors
      const fwdX = Math.sin(camYaw) * Math.cos(camPitch);
      const fwdY = Math.sin(camPitch);
      const fwdZ = Math.cos(camYaw) * Math.cos(camPitch);
      const rightX = -Math.cos(camYaw);
      const rightY = 0;
      const rightZ = Math.sin(camYaw);
      const upX = fwdY * rightZ - fwdZ * rightY;
      const upY = fwdZ * rightX - fwdX * rightZ;
      const upZ = fwdX * rightY - fwdY * rightX;

      const s = this.sunDir;
      const localSun = [
        s[0] * rightX + s[1] * rightY + s[2] * rightZ,
        s[0] * upX + s[1] * upY + s[2] * upZ,
        -(s[0] * fwdX + s[1] * fwdY + s[2] * fwdZ),
      ];

      gl.useProgram(this.litProg);
      gl.uniformMatrix4fv(this.uLit.uVP, false, vmVP);
      gl.uniform3f(this.uLit.uCamPos, 0, 0, 0);
      gl.uniform3fv(this.uLit.uSunDir, localSun);
      gl.uniform3fv(this.uLit.uSunColor, this.sunColor);
      gl.uniform1f(this.uLit.uUseShadow, 0.0);
      gl.uniform1f(this.uLit.uFogDensity, 0.0);
      // Viewmodel muzzle light right in front of gun barrel
      gl.uniform3f(this.uLit.uPointPos, 0.15, -0.05, -0.75);
      gl.uniform3fv(this.uLit.uPointColor, this.muzzleLight.color);
      gl.uniform1f(this.uLit.uPointIntensity, this.muzzleLight.intensity * 0.65);

      this._boundVao = null;
      this._bindMesh('box');
      this._boundTex = null;
    }
  }

  root.Renderer = Renderer;
})(window);
