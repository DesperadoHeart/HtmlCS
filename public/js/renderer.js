(function (root) {
  'use strict';

  const M = root.Math3D;

  // =========================================================================
  // Shaders (WebGL2 GLSL ES 3.00 — Cook-Torrance PBR + Procedural Bump + Poisson Shadows)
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
    uniform float uBumpStrength;

    // Dynamic muzzle flash / explosion point light
    uniform vec3 uPointPos;
    uniform vec3 uPointColor;
    uniform float uPointIntensity;

    out vec4 outColor;

    // Clean deterministic 9-tap Gaussian-weighted PCF soft shadows (zero salt-and-pepper noise!)
    float calcShadow(vec4 lightPos, vec3 N, vec3 L) {
      if (uUseShadow < 0.5) return 1.0;
      vec3 proj = lightPos.xyz / lightPos.w;
      proj = proj * 0.5 + 0.5;
      if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;

      float bias = max(0.0020 * (1.0 - dot(N, L)), 0.00065);
      vec2 texel = vec2(1.15 / 2048.0);
      float shadow = 0.0;
      float wSum = 0.0;
      for (int x = -1; x <= 1; x++) {
        for (int y = -1; y <= 1; y++) {
          float w = (x == 0 && y == 0) ? 4.0 : ((x == 0 || y == 0) ? 2.0 : 1.0);
          float d = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel).r;
          shadow += ((proj.z - bias > d) ? 0.0 : 1.0) * w;
          wSum += w;
        }
      }
      return shadow / wSum;
    }

    vec3 acesToneMap(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Smooth low-frequency world-space macro weathering (breaks texture tiling & varies surface roughness with ZERO pixel grain!)
    float macroHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float macroNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(macroHash(i), macroHash(i + vec2(1.0, 0.0)), f.x),
        mix(macroHash(i + vec2(0.0, 1.0)), macroHash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    void main() {
      vec3 texCol = texture(uTex, vUV).rgb;
      vec3 albedo = pow(texCol * uColor, vec3(2.2));

      vec3 Ng = normalize(vNormal);
      // Clean analytical vertex normal (no noisy 2x2 screen-space dFdx/dFdy specular sparkle!)
      vec3 N = Ng;

      // Smooth meter-scale world weathering & spatially-varying roughness (photorealistic damp/oily/weathered breakup!)
      float macroVar = 0.5;
      if (uUseShadow > 0.5) {
        vec2 wp2 = (abs(Ng.y) > 0.6) ? vWorldPos.xz : (abs(Ng.x) > 0.6 ? vWorldPos.zy : vWorldPos.xy);
        float m1 = macroNoise(wp2 * 0.42);
        float m2 = macroNoise(wp2 * 1.15 + vec2(7.3, 4.1));
        macroVar = m1 * 0.65 + m2 * 0.35;
        albedo *= mix(0.86, 1.09, macroVar);
      }

      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      float NdotL = max(dot(N, L), 0.0);
      float NdotV = max(dot(N, V), 0.001);
      float NdotH = max(dot(N, H), 0.0);
      float VdotH = max(dot(V, H), 0.0);
      float shadow = calcShadow(vLightPos, Ng, L);

      // Cook-Torrance GGX Microfacet Specular PBR with spatially-varying roughness!
      float r = clamp(uRoughness + (uUseShadow > 0.5 ? (macroVar - 0.5) * 0.24 : 0.0), 0.08, 0.98);
      float a2 = r * r * r * r;
      float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
      float D = a2 / (3.14159 * denom * denom + 1e-5);
      float k = (r + 1.0) * (r + 1.0) * 0.125;
      float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k + 1e-5));
      vec3 F0 = mix(vec3(0.04), albedo, uMetallic);
      vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);
      vec3 spec = (D * G * F) / (4.0 * NdotV * NdotL + 0.001);
      vec3 kD = (vec3(1.0) - F) * (1.0 - uMetallic);

      // Direct golden sunlight (crisp high-contrast daylight realism!)
      vec3 direct = (kD * albedo / 3.14159 + spec * 0.92) * uSunColor * 2.82 * NdotL * shadow;

      // Ground contact AO (subtle realistic crevice darkening where containers/crates meet deck)
      float contactAO = 1.0;
      if (uUseShadow > 0.5 && abs(Ng.y) < 0.7 && vWorldPos.y >= -0.05 && vWorldPos.y < 0.65) {
        contactAO = mix(0.62, 1.0, smoothstep(0.0, 0.58, vWorldPos.y));
      }

      // Hemisphere sky/ocean IBL ambient (calibrated so shadows stay rich & deep, never milky)
      float hemi = N.y * 0.5 + 0.5;
      vec3 skyAmb = vec3(0.28, 0.46, 0.70);
      vec3 gndAmb = vec3(0.12, 0.11, 0.11);
      vec3 ambient = mix(gndAmb, skyAmb, hemi) * albedo * 0.66 * contactAO;

      // Rich Maritime Environment IBL Reflection (deep ocean -> crisp horizon band -> sky -> sun glint!)
      vec3 R = reflect(-V, N);
      float ry = R.y;
      vec3 envGround = vec3(0.07, 0.10, 0.14);
      vec3 envHorizon = vec3(0.84, 0.88, 0.92);
      vec3 envSky = vec3(0.22, 0.46, 0.76);
      vec3 envCol = ry < 0.0
        ? mix(envHorizon, envGround, smoothstep(0.0, -0.45, ry))
        : mix(envHorizon, envSky, smoothstep(0.0, 0.65, ry));
      // Controlled horizon specular band & reflected sun lobe on machined metal
      float horBand = exp(-ry * ry * 32.0) * (1.0 - r * 0.86);
      float reflSun = pow(max(dot(R, L), 0.0), mix(96.0, 10.0, r));
      envCol += vec3(0.95, 0.98, 1.0) * horBand * 0.36 + uSunColor * reflSun * (1.05 - r * 0.78);

      float fresnelV = pow(1.0 - NdotV, 4.0);
      float vmBoost = (uUseShadow < 0.5) ? 1.14 : 1.0;
      vec3 iblSpec = envCol * mix(F0, vec3(1.0), fresnelV * 0.82) * (1.0 - r * 0.80) * (0.30 + 0.82 * uMetallic) * contactAO * vmBoost;

      // Subtle cool rim fill on first-person weapons so shadowed sides stay sculpted & readable
      vec3 vmFill = vec3(0.0);
      if (uUseShadow < 0.5) {
        vec3 fillDir = normalize(vec3(-0.65, 0.45, 0.60));
        vec3 Hfill = normalize(fillDir + V);
        float fillSpec = pow(max(dot(N, Hfill), 0.0), mix(64.0, 14.0, r));
        vmFill = (albedo * max(dot(N, fillDir), 0.0) * 0.16 + mix(F0, vec3(1.0), 0.25) * fillSpec * (0.32 + 0.52 * uMetallic)) * vec3(0.65, 0.80, 1.0);
      }

      // Dynamic muzzle flash / explosion point light
      vec3 pointLight = vec3(0.0);
      if (uPointIntensity > 0.01) {
        vec3 toP = uPointPos - vWorldPos;
        float dist = length(toP);
        vec3 PL = toP / max(dist, 0.001);
        float atten = uPointIntensity / (1.0 + 0.12 * dist * dist);
        float pNdotL = max(dot(N, PL), 0.0);
        pointLight = albedo * uPointColor * pNdotL * atten;
      }

      vec3 color = ambient + direct + iblSpec + vmFill + pointLight + albedo * uEmissive;

      // Atmospheric coastal maritime fog matching realistic pale sea horizon
      if (uFogDensity > 0.0) {
        float dist = length(vWorldPos - uCamPos);
        float fogFactor = clamp(1.0 - exp(-dist * uFogDensity), 0.0, 0.88);
        vec3 fogColor = vec3(0.62, 0.67, 0.72);
        float sunAmt = max(dot(normalize(vWorldPos - uCamPos), L), 0.0);
        fogColor = mix(fogColor, vec3(0.92, 0.84, 0.72), pow(sunAmt, 5.0) * 0.45);
        color = mix(color, fogColor, fogFactor);
      }

      // Photorealistic ACES Filmic Tone Mapping + Tactical Military Color Grade (natural desaturation & grounded shadows)
      color = acesToneMap(color);
      color = pow(color, vec3(1.0 / 2.2));
      float lumaG = dot(color, vec3(0.299, 0.587, 0.114));
      color = mix(vec3(lumaG), color, 0.84);
      color = clamp((color - 0.5) * 1.07 + 0.5, 0.0, 1.0);
      outColor = vec4(color, 1.0);
    }
  `;

  // Procedural Skybox Shader (Sun, Atmospheric Mie Scattering, Soft Volumetric Clouds)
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

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
      return v;
    }

    void main() {
      vec4 nearP = uInvVP * vec4(vNDC, -1.0, 1.0);
      vec4 farP  = uInvVP * vec4(vNDC,  1.0, 1.0);
      vec3 dir = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);

      float y = clamp(dir.y, 0.0, 1.0);
      // Photorealistic coastal maritime sky (muted slate-blue zenith + misty pale sea horizon, never cartoon cyan!)
      vec3 zenith  = vec3(0.19, 0.30, 0.44);
      vec3 midSky  = vec3(0.46, 0.56, 0.66);
      vec3 horizon = vec3(0.75, 0.78, 0.80);

      vec3 col = mix(horizon, midSky, pow(y, 0.40));
      col = mix(col, zenith, pow(y, 1.15));

      vec3 sunDir = normalize(uSunDir);
      float sunDot = max(dot(dir, sunDir), 0.0);
      col += vec3(0.96, 0.82, 0.62) * pow(sunDot, 6.0) * 0.36;
      col += vec3(1.0, 0.95, 0.86) * pow(sunDot, 80.0) * 0.82;
      col += vec3(1.5, 1.40, 1.24) * smoothstep(0.9986, 0.9994, sunDot);

      if (dir.y > 0.020) {
        vec2 uv = dir.xz / (dir.y + 0.16) * 1.35 + vec2(uTime * 0.006, uTime * 0.002);
        float c1 = fbm(uv);
        float c2 = fbm(uv * 2.3 + vec2(4.2, -1.8));
        float cloudMask = smoothstep(0.42, 0.78, c1 * 0.72 + c2 * 0.28) * smoothstep(0.020, 0.22, dir.y);
        // Realistic lit cloud tops & cool shaded grey cloud bellies
        vec3 cloudBase = mix(vec3(0.56, 0.60, 0.65), vec3(0.88, 0.90, 0.91), smoothstep(0.45, 0.82, c2));
        vec3 cloudCol = mix(cloudBase, vec3(0.98, 0.91, 0.82), pow(sunDot, 3.0) * 0.55);
        col = mix(col, cloudCol, cloudMask * 0.78);
      }

      if (dir.y < 0.0) {
        col = mix(horizon, vec3(0.08, 0.16, 0.24), clamp(-dir.y * 8.0, 0.0, 1.0));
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
      float w1 = sin(p.x * 0.35 + uTime * 1.8) * cos(p.y * 0.28 + uTime * 1.4);
      float w2 = sin(p.x * 0.92 - uTime * 2.3 + p.y * 0.65) * 0.45;
      float w3 = cos(p.x * 1.7 + p.y * 1.5 - uTime * 2.9) * 0.22;
      vec3 N = normalize(vec3((w1 + w2) * 0.15, 1.0, (w2 + w3) * 0.15));

      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 deepCol = vec3(0.03, 0.14, 0.26);
      vec3 skyRefl = vec3(0.42, 0.64, 0.82);
      vec3 col = mix(deepCol, skyRefl, clamp(fresnel * 0.86 + 0.12, 0.0, 1.0));

      float spec = pow(max(dot(N, H), 0.0), 160.0);
      col += vec3(1.2, 1.0, 0.76) * spec * 1.35;

      float dist = length(vWorldPos - uCamPos);
      float fog = clamp(1.0 - exp(-dist * 0.0085), 0.0, 0.95);
      col = mix(col, vec3(0.70, 0.79, 0.85), fog);
      outColor = vec4(col, 1.0);
    }
  `;

  // Unlit Additive / Alpha FX Shader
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

  // Textured Wet Surface Decal Shader (Realistic Organic Blood Splatters with Wet Specular Sheen!)
  const DECAL_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec2 aCorner; // -1..1 quad
    uniform mat4 uVP;
    uniform vec3 uCenter;
    uniform vec3 uRight;
    uniform vec3 uUp;
    uniform float uSize;
    out vec2 vUV;
    out vec3 vWorldPos;
    void main() {
      vec3 wp = uCenter + (uRight * aCorner.x + uUp * aCorner.y) * uSize;
      vUV = aCorner * 0.5 + 0.5;
      vWorldPos = wp;
      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const DECAL_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    in vec3 vWorldPos;
    uniform sampler2D uTex;
    uniform vec3 uNormal;
    uniform vec3 uCamPos;
    uniform vec3 uSunDir;
    uniform float uAlpha;
    uniform vec3 uTint;
    out vec4 outColor;
    void main() {
      vec4 tex = texture(uTex, vUV);
      float a = tex.a * uAlpha;
      if (a < 0.02) discard;

      vec3 N = normalize(uNormal);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(V + L);

      // Wet arterial blood lighting: rich shaded crimson + glossy wet highlight sheen
      float NdotL = max(dot(N, L), 0.0);
      float diff = 0.48 + 0.52 * NdotL;
      float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.34 * smoothstep(0.35, 0.85, tex.a);
      vec3 col = tex.rgb * uTint * diff + vec3(0.95, 0.78, 0.74) * spec;
      outColor = vec4(col, a);
    }
  `;

  // Volumetric Procedural FBM Billboard Smoke Shader (Wispy Edges + Directional Sun Self-Shadowing)
  const SMOKE_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec2 aCorner; // -1..1 quad
    uniform mat4 uVP;
    uniform vec3 uCamRight;
    uniform vec3 uCamUp;
    uniform vec3 uCenter;
    uniform float uSize;
    uniform float uRot;

    out vec2 vLocal;
    out vec3 vWorldPos;

    void main() {
      float c = cos(uRot), s = sin(uRot);
      vec2 r = vec2(aCorner.x * c - aCorner.y * s, aCorner.x * s + aCorner.y * c);
      vec3 wp = uCenter + (uCamRight * r.x + uCamUp * r.y) * uSize;
      vLocal = aCorner;
      vWorldPos = wp;
      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const SMOKE_FS = `#version 300 es
    precision highp float;
    in vec2 vLocal;
    in vec3 vWorldPos;

    uniform vec3 uSunDir;
    uniform vec3 uCamRight;
    uniform vec3 uCamUp;
    uniform vec3 uCamPos;
    uniform float uTime;
    uniform float uSeed;
    uniform float uAlpha;
    uniform vec3 uTint;

    out vec4 outColor;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.52;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.04 + vec2(17.3, 9.1);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      float r2 = dot(vLocal, vLocal);
      if (r2 > 1.0) discard;
      float r = sqrt(r2);

      // Organic billowing FBM turbulence (zero hard circle edges!)
      vec2 uv = vLocal * 1.85 + vec2(uSeed * 3.7, uSeed * 2.1);
      vec2 drift = vec2(sin(uTime * 0.35 + uSeed) * 0.25, -uTime * 0.22);
      float n1 = fbm(uv + drift);
      float n2 = fbm(uv * 1.9 - drift * 1.3 + n1 * 0.8);

      float radial = smoothstep(1.0, 0.12, r);
      float density = smoothstep(0.24, 0.82, radial * (0.62 + 0.72 * n2));
      float alpha = density * uAlpha;
      if (alpha < 0.015) discard;

      // Soft ground fade so bottom of smoke blends smoothly into ship deck
      alpha *= smoothstep(-0.25, 0.35, vWorldPos.y);

      // Volumetric 3D spherical normal + FBM detail for realistic sunlit top & shadowed core
      vec3 camFwd = normalize(uCamPos - vWorldPos);
      float nz = sqrt(max(0.0, 1.0 - r2));
      vec3 N = normalize(
        uCamRight * (vLocal.x + (n1 - 0.5) * 0.7) +
        uCamUp    * (vLocal.y + (n2 - 0.5) * 0.7) +
        camFwd    * nz
      );

      vec3 L = normalize(uSunDir);
      float NdotL = dot(N, L) * 0.5 + 0.5; // Half-Lambert soft subsurface wrap lighting
      float sunScatter = pow(max(dot(-camFwd, L), 0.0), 4.0) * (1.0 - density * 0.55);

      // Warm sunlit cream-grey rim vs cool maritime slate shadow core
      vec3 shadowCol = uTint * vec3(0.46, 0.52, 0.58);
      vec3 litCol    = uTint * vec3(0.95, 0.94, 0.92);
      vec3 col = mix(shadowCol, litCol, smoothstep(0.15, 0.92, NdotL * (0.78 + 0.32 * n1)));
      col += vec3(0.98, 0.86, 0.68) * sunScatter * 0.35;

      // Distance maritime fog blend
      float dist = length(vWorldPos - uCamPos);
      float fog = clamp(1.0 - exp(-dist * 0.0082), 0.0, 0.85);
      col = mix(col, vec3(0.58, 0.69, 0.80), fog);

      outColor = vec4(col, alpha);
    }
  `;

  // Procedural Starburst Muzzle Flash Shader (White-Hot Core + Jagged Plasma Petals + Halo)
  const FLASH_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec2 aCorner;
    uniform mat4 uVP;
    uniform vec3 uCamRight;
    uniform vec3 uCamUp;
    uniform vec3 uCenter;
    uniform float uSize;
    uniform float uRot;
    out vec2 vLocal;
    void main() {
      float c = cos(uRot), s = sin(uRot);
      vec2 r = vec2(aCorner.x * c - aCorner.y * s, aCorner.x * s + aCorner.y * c);
      vec3 wp = uCenter + (uCamRight * r.x + uCamUp * r.y) * uSize;
      vLocal = aCorner;
      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const FLASH_FS = `#version 300 es
    precision highp float;
    in vec2 vLocal;
    uniform float uSeed;
    uniform float uIntensity;
    uniform float uSilenced;
    out vec4 outColor;

    float hash(float n) { return fract(sin(n) * 43758.5453); }

    void main() {
      float r = length(vLocal);
      if (r > 1.0) discard;
      float ang = atan(vLocal.y, vLocal.x);

      // Randomized multi-lobe muzzle gas jets (unique shape every shot!)
      float lobes = 0.42
        + 0.28 * pow(max(0.0, cos(ang * 3.0 + uSeed * 6.28)), 2.0)
        + 0.22 * pow(max(0.0, sin(ang * 5.0 - uSeed * 11.3)), 3.0)
        + 0.16 * pow(max(0.0, cos(ang * 7.0 + uSeed * 17.7)), 4.0);
      // Horizontal muzzle brake side-jets
      float sideJet = pow(abs(cos(ang)), 10.0) * 0.45 * (1.0 - uSilenced * 0.85);
      float reach = clamp(lobes + sideJet, 0.22, 1.0);

      // Jagged flame body
      float flame = smoothstep(reach, reach * 0.12, r);
      // White-hot incandescent bore core
      float core = exp(-r * r * (uSilenced > 0.5 ? 28.0 : 14.0));
      // Soft atmospheric warm bloom halo
      float halo = exp(-r * r * 3.2) * 0.38;

      // Realistic blackbody temperature gradient: white -> gold -> fiery orange -> crimson tip
      vec3 outerCol = vec3(1.0, 0.28, 0.04);
      vec3 midCol   = vec3(1.0, 0.72, 0.20);
      vec3 coreCol  = vec3(1.8, 1.65, 1.35);

      vec3 col = mix(outerCol, midCol, smoothstep(0.0, 0.65, flame));
      col = mix(col, coreCol, clamp(core * 1.25, 0.0, 1.0));
      col += vec3(1.0, 0.55, 0.15) * halo;

      float alpha = clamp((flame * 0.92 + core + halo) * uIntensity, 0.0, 1.0);
      if (alpha < 0.01) discard;
      outColor = vec4(col * alpha, alpha);
    }
  `;

  // =========================================================================
  // Unit Box Geometry Data (also reused for Static Map Mega-Batching!)
  // =========================================================================
  const UNIT_BOX_VERTS = new Float32Array([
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
  const UNIT_BOX_IDX = new Uint16Array([
    0,1,2, 0,2,3,   4,5,6, 4,6,7,   8,9,10, 8,10,11,
    12,13,14, 12,14,15,  16,17,18, 16,18,19,  20,21,22, 20,22,23,
  ]);

  function uploadMesh(gl, verts, idx, useUint32) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
    return { vao, count: idx.length, indexType: useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
  }

  function createBoxMesh(gl) {
    return uploadMesh(gl, UNIT_BOX_VERTS, UNIT_BOX_IDX, false);
  }

  function createSphereMesh(gl, stacks, slices) {
    const verts = [], idx = [];
    for (let i = 0; i <= stacks; i++) {
      const v = i / stacks, phi = v * Math.PI;
      const sinP = Math.sin(phi), cosP = Math.cos(phi);
      for (let j = 0; j <= slices; j++) {
        const u = j / slices, theta = u * Math.PI * 2;
        const nx = sinP * Math.cos(theta), ny = cosP, nz = sinP * Math.sin(theta);
        verts.push(nx * 0.5, ny * 0.5, nz * 0.5, nx, ny, nz, u, v);
      }
    }
    for (let i = 0; i < stacks; i++) {
      for (let j = 0; j < slices; j++) {
        const a = i * (slices + 1) + j, b = a + slices + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  function createCylinderMesh(gl, segs) {
    const verts = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, a = u * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, -0.5, nz * 0.5, nx, 0, nz, u, 0);
      verts.push(nx * 0.5,  0.5, nz * 0.5, nx, 0, nz, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const topC = verts.length / 8;
    verts.push(0, 0.5, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, 0.5, nz * 0.5, 0, 1, 0, nx * 0.5 + 0.5, nz * 0.5 + 0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(topC, topC + 1 + i + 1, topC + 1 + i);
    const botC = verts.length / 8;
    verts.push(0, -0.5, 0, 0, -1, 0, 0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
      verts.push(nx * 0.5, -0.5, nz * 0.5, 0, -1, 0, nx * 0.5 + 0.5, nz * 0.5 + 0.5);
    }
    for (let i = 0; i < segs; i++) idx.push(botC, botC + 1 + i, botC + 1 + i + 1);
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  function createTaperedCylMesh(gl, segs, topRatio) {
    const verts = [], idx = [];
    const rB = 0.5, rT = 0.5 * topRatio;
    const slope = (rB - rT), nLen = Math.hypot(1, slope);
    const nySide = slope / nLen, nrSide = 1 / nLen;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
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
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  /**
   * Chamfered / Beveled Prism Mesh (smooth-shaded rounded edges that catch realistic metallic rim highlights!)
   * Used for all gun receivers, slides, stocks, handguards, magazines, and tactical optics.
   */
  function createBevelBoxMesh(gl) {
    const verts = [], idx = [];
    const rings = [
      { z: -0.50, s: 0.84 },
      { z: -0.44, s: 1.00 },
      { z:  0.44, s: 1.00 },
      { z:  0.50, s: 0.84 },
    ];
    // 8-point chamfered octagon cross-section in XY
    const c = 0.50, b = 0.42;
    const pts = [
      [ b,  c], [ c,  b], [ c, -b], [ b, -c],
      [-b, -c], [-c, -b], [-c,  b], [-b,  c],
    ];
    for (let r = 0; r < rings.length; r++) {
      const z = rings[r].z, s = rings[r].s;
      const nzBias = r === 0 ? -0.55 : (r === rings.length - 1 ? 0.55 : 0);
      for (let i = 0; i <= 8; i++) {
        const p = pts[i % 8];
        const x = p[0] * s, y = p[1] * s;
        let nx = p[0], ny = p[1], nz = nzBias;
        const nl = Math.hypot(nx, ny, nz) || 1;
        verts.push(x, y, z, nx / nl, ny / nl, nz / nl, i / 8, (z + 0.5));
      }
    }
    const stride = 9;
    for (let r = 0; r < rings.length - 1; r++) {
      for (let i = 0; i < 8; i++) {
        const a = r * stride + i;
        const bIdx = (r + 1) * stride + i;
        // Outward CCW winding
        idx.push(a, bIdx, a + 1, bIdx, bIdx + 1, a + 1);
      }
    }
    // Front (+Z) & Back (-Z) caps
    const fCenter = verts.length / 8;
    verts.push(0, 0, 0.50, 0, 0, 1, 0.5, 0.5);
    for (let i = 0; i <= 8; i++) {
      const p = pts[i % 8];
      verts.push(p[0] * 0.84, p[1] * 0.84, 0.50, 0, 0, 1, p[0] + 0.5, p[1] + 0.5);
    }
    for (let i = 0; i < 8; i++) idx.push(fCenter, fCenter + 1 + i + 1, fCenter + 1 + i);

    const bCenter = verts.length / 8;
    verts.push(0, 0, -0.50, 0, 0, -1, 0.5, 0.5);
    for (let i = 0; i <= 8; i++) {
      const p = pts[i % 8];
      verts.push(p[0] * 0.84, p[1] * 0.84, -0.50, 0, 0, -1, p[0] + 0.5, p[1] + 0.5);
    }
    for (let i = 0; i < 8; i++) idx.push(bCenter, bCenter + 1 + i, bCenter + 1 + i + 1);

    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  /**
   * True Sculpted 3D Bowie / M9 Bayonet Combat Blade Mesh!
   * Diamond hollow-ground bevel cross-section along Y (0 = hilt -> 1 = razor tip),
   * Z = blade width (+Z = spine, -Z = curved belly cutting edge), X = blade thickness.
   */
  function createKnifeBladeMesh(gl) {
    const verts = [], idx = [];
    // Profile stations along length y (0..1): [y, spineZ, midZ, edgeZ, halfThick]
    const prof = [
      [0.00,  0.50,  0.08, -0.45, 0.50],
      [0.18,  0.50,  0.08, -0.48, 0.48],
      [0.45,  0.48,  0.08, -0.50, 0.44],
      [0.68,  0.44,  0.06, -0.44, 0.36],
      [0.82,  0.22,  0.00, -0.28, 0.24], // Clip-point swedge dip!
      [0.93,  0.08, -0.02, -0.10, 0.12],
      [1.00,  0.00,  0.00,  0.00, 0.01], // Razor needle tip
    ];

    function pushTri(p0, p1, p2, u0, v0, u1, v1, u2, v2) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const base = verts.length / 8;
      verts.push(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0);
      verts.push(p1[0], p1[1], p1[2], nx, ny, nz, u1, v1);
      verts.push(p2[0], p2[1], p2[2], nx, ny, nz, u2, v2);
      idx.push(base, base + 1, base + 2);
    }

    function pushQuad(a, b, c, d, vA, vB) {
      pushTri(a, b, c, 0, vA, 1, vA, 1, vB);
      pushTri(a, c, d, 0, vA, 1, vB, 0, vB);
    }

    for (let i = 0; i < prof.length - 1; i++) {
      const A = prof[i], B = prof[i + 1];
      const yA = A[0] - 0.5, yB = B[0] - 0.5;
      // Right (+X) and Left (-X) spine, mid-ridge, and razor edge vertices
      const sRA = [ A[4] * 0.7, yA, A[1]], sLA = [-A[4] * 0.7, yA, A[1]];
      const sRB = [ B[4] * 0.7, yB, B[1]], sLB = [-B[4] * 0.7, yB, B[1]];
      const mRA = [ A[4],       yA, A[2]], mLA = [-A[4],       yA, A[2]];
      const mRB = [ B[4],       yB, B[2]], mLB = [-B[4],       yB, B[2]];
      const eA  = [ 0,          yA, A[3]], eB  = [ 0,          yB, B[3]];

      // Flat spine top (+Z)
      pushQuad(sLA, sRA, sRB, sLB, A[0], B[0]);
      // Upper flat bevels (spine -> fuller ridge)
      pushQuad(sRA, mRA, mRB, sRB, A[0], B[0]);
      pushQuad(mLA, sLA, sLB, mLB, A[0], B[0]);
      // Lower gleaming cutting bevels (fuller ridge -> razor edge!)
      pushQuad(mRA, eA, eB, mRB, A[0], B[0]);
      pushQuad(eA, mLA, mLB, eB, A[0], B[0]);
    }
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  /**
   * Generic Smooth Parametric Lofted 3D Mesh Generator (for true organic anatomical sculpting!)
   * rings: array of [y, rx, rz, zOff, backFlatness]
   * Generates a single continuous smooth-normal mesh with zero block seams.
   */
  function createLoftedMesh(gl, rings, segs) {
    const verts = [], idx = [];
    const R = rings.length;
    const grid = [];

    for (let r = 0; r < R; r++) {
      const [y, rx, rz, zOff = 0, shapeMode = 0] = rings[r];
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const a = u * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        // Optional subtle anatomical shaping (e.g. chest pectorals / jawline / boot toe)
        let mx = ca * rx;
        let mz = sa * rz + zOff;
        if (shapeMode === 1 && sa > 0) {
          // Subtle chest pectoral / front contour
          mz += Math.pow(sa, 2) * rx * 0.14 * (1 - 0.35 * Math.abs(ca));
        } else if (shapeMode === 2 && sa > 0) {
          // Subtle human chin/nose front taper on head
          mx *= (1 - 0.12 * sa);
          mz += Math.pow(sa, 3) * rz * 0.16;
        }
        row.push([mx, y, mz, u, r / (R - 1)]);
      }
      grid.push(row);
    }

    // Compute smooth averaged vertex normals across loft grid
    for (let r = 0; r < R; r++) {
      for (let s = 0; s <= segs; s++) {
        const p = grid[r][s];
        const pL = grid[r][(s - 1 + segs) % segs];
        const pR = grid[r][(s + 1) % segs];
        const pD = grid[Math.max(0, r - 1)][s];
        const pU = grid[Math.min(R - 1, r + 1)][s];
        const tx = pR[0] - pL[0], ty = pR[1] - pL[1], tz = pR[2] - pL[2];
        const bx = pU[0] - pD[0], by = pU[1] - pD[1], bz = pU[2] - pD[2];
        // Outward normal: tangent x bitangent (or inverted if needed -> verify: s increases CCW in XZ: +X -> +Z, so t = (-sin, 0, cos), b = (0, +1, 0), b x t = (-cos, 0, -sin); t x b = (cos, 0, sin) = OUTWARD!)
        let nx = ty * bz - tz * by;
        let ny = tz * bx - tx * bz;
        let nz = tx * by - ty * bx;
        if (r === 0) { nx = 0; ny = -1; nz = 0; }
        else if (r === R - 1) { nx = 0; ny = 1; nz = 0; }
        const nl = Math.hypot(nx, ny, nz) || 1;
        verts.push(p[0], p[1], p[2], nx / nl, ny / nl, nz / nl, p[3], p[4]);
      }
    }

    const stride = segs + 1;
    for (let r = 0; r < R - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * stride + s;
        const b = (r + 1) * stride + s;
        // Outward CCW winding matching t x b
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  /**
   * Continuous Organic Curved Finger Mesh (1 seamless sculpted mesh from knuckle -> joint -> tapered fingertip!)
   * Zero ball-and-stick seams. Extends along -Z and curves downward (-Y) naturally.
   */
  function createCurvedFingerMesh(gl, curlAmt) {
    const segs = 10;
    const steps = 8;
    const verts = [], idx = [];
    const rings = [];

    let py = 0, pz = 0, ang = 0;
    const totalLen = 1.0;
    const dl = totalLen / steps;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Subtle anatomical knuckle swell at t=0.45 and smooth taper to rounded fingertip at t=1.0
      const swell = 1.0 + 0.08 * Math.exp(-Math.pow((t - 0.45) * 6, 2));
      const rad = (i === steps) ? 0.005 : (0.50 * (1.0 - 0.28 * t) * swell * (i === steps - 1 ? 0.78 : 1.0));
      const cy = Math.cos(ang), sy = Math.sin(ang);
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        // Local circle in XY plane rotated by current pitch `ang` around X
        const lx = ca * rad;
        const ly = sa * rad * 0.90; // slightly oval cross-section like a real finger!
        const wx = lx;
        const wy = py + ly * cy;
        const wz = pz + ly * sy;
        row.push([wx, wy, wz, s / segs, t]);
      }
      rings.push(row);
      ang += (curlAmt / steps) * (0.6 + 0.8 * t);
      py -= Math.sin(ang) * dl;
      pz -= Math.cos(ang) * dl;
    }

    for (let r = 0; r <= steps; r++) {
      for (let s = 0; s <= segs; s++) {
        const p = rings[r][s];
        const pL = rings[r][(s - 1 + segs) % segs];
        const pR = rings[r][(s + 1) % segs];
        const pD = rings[Math.max(0, r - 1)][s];
        const pU = rings[Math.min(steps, r + 1)][s];
        const tx = pR[0] - pL[0], ty = pR[1] - pL[1], tz = pR[2] - pL[2];
        const bx = pU[0] - pD[0], by = pU[1] - pD[1], bz = pU[2] - pD[2];
        let nx = ty * bz - tz * by;
        let ny = tz * bx - tx * bz;
        let nz = tx * by - ty * bx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        verts.push(p[0], p[1], p[2], nx / nl, ny / nl, nz / nl, p[3], p[4]);
      }
    }

    const stride = segs + 1;
    for (let r = 0; r < steps; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * stride + s;
        const b = (r + 1) * stride + s;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return uploadMesh(gl, new Float32Array(verts), new Uint16Array(idx), false);
  }

  function createOceanMesh(gl, size, segs, yLevel) {
    const verts = [], idx = [];
    for (let z = 0; z <= segs; z++) {
      for (let x = 0; x <= segs; x++) {
        verts.push((x / segs - 0.5) * size, yLevel, (z / segs - 0.5) * size);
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
    gl.shaderSource(vs, vsSrc); gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error('VS error: ' + gl.getShaderInfoLog(vs));
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSrc); gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error('FS error: ' + gl.getShaderInfoLog(fs));
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
    return prog;
  }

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
  // High-Performance WebGL2 Renderer (Zero-GC Hot Loop + Static Mega-Batching)
  // =========================================================================
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance', alpha: false });
      if (!gl) throw new Error('浏览器不支持 WebGL2');
      this.gl = gl;

      this.shadowProg = compileProgram(gl, SHADOW_VS, SHADOW_FS);
      this.litProg = compileProgram(gl, LIT_VS, LIT_FS);
      this.skyProg = compileProgram(gl, SKY_VS, SKY_FS);
      this.waterProg = compileProgram(gl, WATER_VS, WATER_FS);
      this.fxProg = compileProgram(gl, FX_VS, FX_FS);
      this.decalProg = compileProgram(gl, DECAL_VS, DECAL_FS);
      this.smokeProg = compileProgram(gl, SMOKE_VS, SMOKE_FS);
      this.flashProg = compileProgram(gl, FLASH_VS, FLASH_FS);

      // Unit billboard quad (-1..1) for volumetric FBM smoke puffs
      this.quadVao = gl.createVertexArray();
      gl.bindVertexArray(this.quadVao);
      const qvbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, qvbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindVertexArray(null);

      this.boxMesh = createBoxMesh(gl);
      this.bevelBoxMesh = createBevelBoxMesh(gl);
      this.bladeMesh = createKnifeBladeMesh(gl);
      this.sphereMesh = createSphereMesh(gl, 12, 16);
      this.cylMesh = createCylinderMesh(gl, 16);
      this.taperUpMesh = createTaperedCylMesh(gl, 14, 0.72);
      this.taperDownMesh = createTaperedCylMesh(gl, 14, 1.28);

      // Continuous Organic Sculpted Humanoid & Hand Meshes (zero block-stacking!)
      this.humanTorsoMesh = createLoftedMesh(gl, [
        [-0.50, 0.01, 0.01,  0.00, 0], // pelvis base
        [-0.44, 0.36, 0.25,  0.00, 0], // hips
        [-0.26, 0.33, 0.23,  0.01, 0], // athletic waist taper
        [-0.04, 0.40, 0.27,  0.02, 1], // ribcage
        [ 0.18, 0.48, 0.30,  0.03, 1], // broad pectoral chest
        [ 0.34, 0.50, 0.27,  0.01, 1], // upper shoulders
        [ 0.43, 0.28, 0.20,  0.00, 0], // trapezius slope
        [ 0.50, 0.14, 0.14,  0.00, 0], // neck base
      ], 18);

      this.humanHeadMesh = createLoftedMesh(gl, [
        [-0.50, 0.01, 0.01,  0.00, 0],
        [-0.44, 0.24, 0.26,  0.04, 2], // sculpted chin
        [-0.28, 0.36, 0.40,  0.05, 2], // jawline
        [-0.05, 0.44, 0.47,  0.04, 2], // cheekbones & nose bridge
        [ 0.18, 0.46, 0.49,  0.01, 0], // brow & temples
        [ 0.38, 0.40, 0.43, -0.02, 0], // upper cranium
        [ 0.48, 0.20, 0.22, -0.02, 0],
        [ 0.50, 0.01, 0.01, -0.02, 0],
      ], 18);

      this.humanHelmetMesh = createLoftedMesh(gl, [
        [-0.18, 0.48, 0.50, -0.03, 0], // rear nape rim
        [ 0.02, 0.50, 0.52, -0.01, 0], // side ear-cutout rim
        [ 0.22, 0.48, 0.50,  0.01, 0], // brow dome
        [ 0.39, 0.38, 0.40,  0.00, 0], // upper crown
        [ 0.48, 0.18, 0.19,  0.00, 0],
        [ 0.50, 0.01, 0.01,  0.00, 0],
      ], 18);

      this.humanLimbMesh = createLoftedMesh(gl, [
        [-0.50, 0.01, 0.01, 0, 0],
        [-0.46, 0.34, 0.34, 0, 0], // distal joint (ankle/wrist/knee)
        [-0.24, 0.41, 0.42, 0, 0], // lower muscle taper
        [ 0.06, 0.49, 0.50, 0, 0], // athletic muscle belly (bicep/quad/calf)
        [ 0.32, 0.51, 0.51, 0, 0], // upper fullness
        [ 0.46, 0.42, 0.42, 0, 0], // proximal joint
        [ 0.50, 0.01, 0.01, 0, 0],
      ], 14);

      this.humanBootMesh = createLoftedMesh(gl, [
        [-0.50, 0.01, 0.01,  0.00, 0],
        [-0.44, 0.48, 0.50,  0.06, 0], // lugged sole
        [-0.18, 0.46, 0.48,  0.05, 0], // contoured toe box
        [ 0.10, 0.38, 0.36, -0.04, 0], // instep curve
        [ 0.44, 0.36, 0.35, -0.08, 0], // ankle collar
        [ 0.50, 0.01, 0.01, -0.08, 0],
      ], 14);

      this.fingerCurledMesh = createCurvedFingerMesh(gl, 1.85);   // naturally curled gripping finger
      this.fingerTriggerMesh = createCurvedFingerMesh(gl, 0.52);  // extended trigger finger
      this.fingerThumbMesh = createCurvedFingerMesh(gl, 0.72);    // sculpted opposable thumb

      this.meshes = {
        box: this.boxMesh,
        bevelBox: this.bevelBoxMesh,
        blade: this.bladeMesh,
        sphere: this.sphereMesh,
        cyl: this.cylMesh,
        taperUp: this.taperUpMesh,
        taperDown: this.taperDownMesh,
        humanTorso: this.humanTorsoMesh,
        humanHead: this.humanHeadMesh,
        humanHelmet: this.humanHelmetMesh,
        humanLimb: this.humanLimbMesh,
        humanBoot: this.humanBootMesh,
        fingerCurled: this.fingerCurledMesh,
        fingerTrigger: this.fingerTriggerMesh,
        fingerThumb: this.fingerThumbMesh,
      };
      this.oceanMesh = createOceanMesh(gl, 420, 44, -3.8);
      this.emptyVao = gl.createVertexArray();
      this._boundVao = null;

      // Golden-hour directional sun
      const sx = 0.56, sy = 0.66, sz = -0.49;
      const sl = Math.hypot(sx, sy, sz);
      this.sunDir = [sx / sl, sy / sl, sz / sl];
      this.sunColor = [1.34, 1.15, 0.92];

      // 2048x2048 Shadow Map FBO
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
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const lightProj = M.ortho(M.mat4(), -38, 38, -38, 38, 1, 130);
      const lightView = M.lookAt(M.mat4(), [this.sunDir[0] * 55, this.sunDir[1] * 55, this.sunDir[2] * 55], [0, 1, 0], [0, 1, 0]);
      this.lightVP = M.multiply(M.mat4(), lightProj, lightView);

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
        uBumpStrength: gl.getUniformLocation(this.litProg, 'uBumpStrength'),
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
      this.uDecal = {
        uVP: gl.getUniformLocation(this.decalProg, 'uVP'),
        uCenter: gl.getUniformLocation(this.decalProg, 'uCenter'),
        uRight: gl.getUniformLocation(this.decalProg, 'uRight'),
        uUp: gl.getUniformLocation(this.decalProg, 'uUp'),
        uSize: gl.getUniformLocation(this.decalProg, 'uSize'),
        uTex: gl.getUniformLocation(this.decalProg, 'uTex'),
        uNormal: gl.getUniformLocation(this.decalProg, 'uNormal'),
        uCamPos: gl.getUniformLocation(this.decalProg, 'uCamPos'),
        uSunDir: gl.getUniformLocation(this.decalProg, 'uSunDir'),
        uAlpha: gl.getUniformLocation(this.decalProg, 'uAlpha'),
        uTint: gl.getUniformLocation(this.decalProg, 'uTint'),
      };
      this.uSmoke = {
        uVP: gl.getUniformLocation(this.smokeProg, 'uVP'),
        uCamRight: gl.getUniformLocation(this.smokeProg, 'uCamRight'),
        uCamUp: gl.getUniformLocation(this.smokeProg, 'uCamUp'),
        uCamPos: gl.getUniformLocation(this.smokeProg, 'uCamPos'),
        uSunDir: gl.getUniformLocation(this.smokeProg, 'uSunDir'),
        uTime: gl.getUniformLocation(this.smokeProg, 'uTime'),
        uCenter: gl.getUniformLocation(this.smokeProg, 'uCenter'),
        uSize: gl.getUniformLocation(this.smokeProg, 'uSize'),
        uRot: gl.getUniformLocation(this.smokeProg, 'uRot'),
        uSeed: gl.getUniformLocation(this.smokeProg, 'uSeed'),
        uAlpha: gl.getUniformLocation(this.smokeProg, 'uAlpha'),
        uTint: gl.getUniformLocation(this.smokeProg, 'uTint'),
      };
      this.uFlash = {
        uVP: gl.getUniformLocation(this.flashProg, 'uVP'),
        uCamRight: gl.getUniformLocation(this.flashProg, 'uCamRight'),
        uCamUp: gl.getUniformLocation(this.flashProg, 'uCamUp'),
        uCenter: gl.getUniformLocation(this.flashProg, 'uCenter'),
        uSize: gl.getUniformLocation(this.flashProg, 'uSize'),
        uRot: gl.getUniformLocation(this.flashProg, 'uRot'),
        uSeed: gl.getUniformLocation(this.flashProg, 'uSeed'),
        uIntensity: gl.getUniformLocation(this.flashProg, 'uIntensity'),
        uSilenced: gl.getUniformLocation(this.flashProg, 'uSilenced'),
      };

      this.textures = {};
      this.materials = {};
      this.staticShadowBatch = null;
      this.staticLitBatches = [];

      // Pre-allocated zero-GC scratch matrices
      this.identityMat = M.identity(M.mat4());
      this.projMat = M.mat4();
      this.viewMat = M.mat4();
      this.vpMat = M.mat4();
      this.invVpMat = M.mat4();
      this.skyViewMat = M.mat4();
      this.skyVpMat = M.mat4();
      this.vmProjMat = M.mat4();
      this.vmVpMat = M.mat4();
      this.localSunVec = new Float32Array(3);
      this.lookTarget = [0, 0, 0];
      this.upVec = [0, 1, 0];
      this.whiteCol = [1, 1, 1];
      this.muzzleLight = { pos: [0, 0, 0], color: [1.0, 0.72, 0.32], intensity: 0 };
      this.drawCalls = 0;

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
    }

    /**
     * Merges all static map boxes into 1 mega-batch for Shadow Pass & 1 batch per material for Main Pass.
     * Cuts ~170 static draw calls/frame down to ~12!
     */
    buildStaticBatches(items) {
      const gl = this.gl;
      const byMat = new Map();
      const shadowVerts = [], shadowIdx = [];
      let shadowVertCount = 0;

      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        const m = it.model;
        const uvX = it.uvX || 1, uvY = it.uvY || uvX;

        if (!byMat.has(it.mat)) byMat.set(it.mat, { verts: [], idx: [], vCount: 0 });
        const bucket = byMat.get(it.mat);

        const baseLit = bucket.vCount;
        const baseSh = shadowVertCount;

        for (let v = 0; v < 24; v++) {
          const o = v * 8;
          const px = UNIT_BOX_VERTS[o], py = UNIT_BOX_VERTS[o + 1], pz = UNIT_BOX_VERTS[o + 2];
          const nx = UNIT_BOX_VERTS[o + 3], ny = UNIT_BOX_VERTS[o + 4], nz = UNIT_BOX_VERTS[o + 5];
          const u = UNIT_BOX_VERTS[o + 6] * uvX, tv = UNIT_BOX_VERTS[o + 7] * uvY;

          const wx = m[0] * px + m[4] * py + m[8] * pz + m[12];
          const wy = m[1] * px + m[5] * py + m[9] * pz + m[13];
          const wz = m[2] * px + m[6] * py + m[10] * pz + m[14];

          let wnx = m[0] * nx + m[4] * ny + m[8] * nz;
          let wny = m[1] * nx + m[5] * ny + m[9] * nz;
          let wnz = m[2] * nx + m[6] * ny + m[10] * nz;
          const nl = Math.hypot(wnx, wny, wnz) || 1;
          wnx /= nl; wny /= nl; wnz /= nl;

          bucket.verts.push(wx, wy, wz, wnx, wny, wnz, u, tv);
          if (it.castShadow) shadowVerts.push(wx, wy, wz, wnx, wny, wnz, u, tv);
        }

        for (let i = 0; i < UNIT_BOX_IDX.length; i++) {
          bucket.idx.push(baseLit + UNIT_BOX_IDX[i]);
          if (it.castShadow) shadowIdx.push(baseSh + UNIT_BOX_IDX[i]);
        }
        bucket.vCount += 24;
        if (it.castShadow) shadowVertCount += 24;
      }

      this.staticShadowBatch = shadowIdx.length > 0
        ? uploadMesh(gl, new Float32Array(shadowVerts), new Uint32Array(shadowIdx), true)
        : null;

      this.staticLitBatches = [];
      for (const [mat, b] of byMat.entries()) {
        this.staticLitBatches.push({
          mat,
          mesh: uploadMesh(gl, new Float32Array(b.verts), new Uint32Array(b.idx), true),
        });
      }
    }

    drawStaticShadows() {
      if (!this.staticShadowBatch) return;
      const gl = this.gl;
      const m = this.staticShadowBatch;
      gl.bindVertexArray(m.vao);
      this._boundVao = m.vao;
      gl.uniformMatrix4fv(this.uShadow.uModel, false, this.identityMat);
      gl.drawElements(gl.TRIANGLES, m.count, m.indexType, 0);
      this.drawCalls++;
    }

    drawStaticWorld() {
      const gl = this.gl;
      gl.uniformMatrix4fv(this.uLit.uModel, false, this.identityMat);
      gl.uniform3fv(this.uLit.uColor, this.whiteCol);
      gl.uniform2f(this.uLit.uUVScale, 1, 1);

      for (let i = 0; i < this.staticLitBatches.length; i++) {
        const b = this.staticLitBatches[i];
        const tex = this.textures[b.mat] || this.textures.metal_dark;
        if (this._boundTex !== tex) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          this._boundTex = tex;
        }
        const mp = this.materials[b.mat] || { roughness: 0.55, metallic: 0.15, emissive: 0, bump: 0.18 };
        gl.uniform1f(this.uLit.uRoughness, mp.roughness);
        gl.uniform1f(this.uLit.uMetallic, mp.metallic);
        gl.uniform1f(this.uLit.uEmissive, mp.emissive);
        gl.uniform1f(this.uLit.uBumpStrength, mp.bump !== undefined ? mp.bump : 0.18);
        gl.bindVertexArray(b.mesh.vao);
        this._boundVao = b.mesh.vao;
        gl.drawElements(gl.TRIANGLES, b.mesh.count, b.mesh.indexType, 0);
        this.drawCalls++;
      }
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
      const wrapMode = (matProps && matProps.clamp) ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) {
        const maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
        gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, maxAniso));
      }
      this.textures[name] = tex;
      this.materials[name] = Object.assign({ roughness: 0.55, metallic: 0.15, emissive: 0, bump: 0.18 }, matProps || {});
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
      this.drawCalls = 0;
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.shadowProg);
      gl.uniformMatrix4fv(this.uShadow.uLightVP, false, this.lightVP);
      this._boundVao = null;
      this._bindMesh('box');
      gl.cullFace(gl.FRONT);
    }

    drawShadowBox(modelMat, shape) {
      const gl = this.gl;
      const mesh = this._bindMesh(shape || 'box');
      gl.uniformMatrix4fv(this.uShadow.uModel, false, modelMat);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      this.drawCalls++;
    }

    endShadowPass() {
      const gl = this.gl;
      gl.cullFace(gl.BACK);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    beginMainPass(camPos, camYaw, camPitch, fovDeg, timeSec, camRoll) {
      const gl = this.gl;
      this.resize();
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      M.perspective(this.projMat, (fovDeg * Math.PI) / 180, aspect, 0.08, 360);

      const fwdX = Math.sin(camYaw) * Math.cos(camPitch);
      const fwdY = Math.sin(camPitch);
      const fwdZ = Math.cos(camYaw) * Math.cos(camPitch);
      this.lookTarget[0] = camPos[0] + fwdX;
      this.lookTarget[1] = camPos[1] + fwdY;
      this.lookTarget[2] = camPos[2] + fwdZ;

      // Apply camera roll for left/right tactical lean
      const roll = camRoll || 0;
      if (Math.abs(roll) > 0.0001) {
        const rightX = -Math.cos(camYaw), rightZ = Math.sin(camYaw);
        const sr = Math.sin(roll), cr = Math.cos(roll);
        this.upVec[0] = rightX * sr;
        this.upVec[1] = cr;
        this.upVec[2] = rightZ * sr;
      } else {
        this.upVec[0] = 0; this.upVec[1] = 1; this.upVec[2] = 0;
      }
      M.lookAt(this.viewMat, camPos, this.lookTarget, this.upVec);
      M.multiply(this.vpMat, this.projMat, this.viewMat);

      // 1. Skybox pass (zero allocation)
      this.skyViewMat.set(this.viewMat);
      this.skyViewMat[12] = this.skyViewMat[13] = this.skyViewMat[14] = 0;
      M.multiply(this.skyVpMat, this.projMat, this.skyViewMat);
      invertMat4(this.invVpMat, this.skyVpMat);

      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.skyProg);
      gl.uniformMatrix4fv(this.uSky.uInvVP, false, this.invVpMat);
      gl.uniform3fv(this.uSky.uSunDir, this.sunDir);
      gl.uniform1f(this.uSky.uTime, timeSec);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.drawCalls++;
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
      this.drawCalls++;

      // 3. Setup Lit PBR Scene shader
      gl.useProgram(this.litProg);
      gl.uniformMatrix4fv(this.uLit.uVP, false, this.vpMat);
      gl.uniformMatrix4fv(this.uLit.uLightVP, false, this.lightVP);
      gl.uniform3fv(this.uLit.uCamPos, camPos);
      gl.uniform3fv(this.uLit.uSunDir, this.sunDir);
      gl.uniform3fv(this.uLit.uSunColor, this.sunColor);
      gl.uniform1f(this.uLit.uUseShadow, 1.0);
      gl.uniform1f(this.uLit.uFogDensity, 0.0052);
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
      const mp = this.materials[matName] || { roughness: 0.55, metallic: 0.15, emissive: 0, bump: 0.12 };
      gl.uniformMatrix4fv(this.uLit.uModel, false, modelMat);
      gl.uniform3fv(this.uLit.uColor, color || this.whiteCol);
      gl.uniform2f(this.uLit.uUVScale, uvScaleX || 1, uvScaleY || uvScaleX || 1);
      gl.uniform1f(this.uLit.uRoughness, overrideProps && overrideProps.roughness !== undefined ? overrideProps.roughness : mp.roughness);
      gl.uniform1f(this.uLit.uMetallic, overrideProps && overrideProps.metallic !== undefined ? overrideProps.metallic : mp.metallic);
      gl.uniform1f(this.uLit.uEmissive, overrideProps && overrideProps.emissive !== undefined ? overrideProps.emissive : mp.emissive);
      gl.uniform1f(this.uLit.uBumpStrength, mp.bump !== undefined ? mp.bump : 0.12);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      this.drawCalls++;
    }

    beginFXPass(alphaBlend) {
      const gl = this.gl;
      gl.useProgram(this.fxProg);
      gl.uniformMatrix4fv(this.uFX.uVP, false, this.vpMat);
      this._boundVao = null;
      this._bindMesh('box');
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, alphaBlend ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
      gl.depthMask(false);
    }

    drawFXBox(modelMat, rgba, shape) {
      const gl = this.gl;
      const mesh = this._bindMesh(shape || 'box');
      gl.uniformMatrix4fv(this.uFX.uModel, false, modelMat);
      gl.uniform4fv(this.uFX.uColor, rgba);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      this.drawCalls++;
    }

    endFXPass() {
      const gl = this.gl;
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    beginDecalPass(camPos) {
      const gl = this.gl;
      gl.useProgram(this.decalProg);
      gl.uniformMatrix4fv(this.uDecal.uVP, false, this.vpMat);
      gl.uniform3fv(this.uDecal.uCamPos, camPos);
      gl.uniform3fv(this.uDecal.uSunDir, this.sunDir);
      gl.uniform1i(this.uDecal.uTex, 0);
      gl.bindVertexArray(this.quadVao);
      this._boundVao = this.quadVao;
      this._boundTex = null;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2.0, -2.0);
    }

    drawBloodDecal(x, y, z, nx, ny, nz, size, rot, variant, alpha, tint) {
      const gl = this.gl;
      const texName = variant === 0 ? 'blood_splat_0' : (variant === 1 ? 'blood_splat_1' : 'blood_splat_2');
      const tex = this.textures[texName];
      if (!tex) return;
      if (this._boundTex !== tex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        this._boundTex = tex;
      }

      // Compute orthonormal tangent basis aligned to surface normal (vertical walls keep gravity drips pointing DOWN!)
      let bx, by, bz, ux, uy, uz;
      if (Math.abs(ny) > 0.7) {
        bx = 1; by = 0; bz = 0;
        ux = 0; uy = 0; uz = ny > 0 ? -1 : 1;
      } else {
        ux = 0; uy = 1; uz = 0;
        // right = normalize(up x normal)
        bx = uy * nz - uz * ny;
        by = uz * nx - ux * nz;
        bz = ux * ny - uy * nx;
        const bl = Math.hypot(bx, by, bz) || 1;
        bx /= bl; by /= bl; bz /= bl;
      }

      const c = Math.cos(rot), s = Math.sin(rot);
      const rx = bx * c + ux * s, ry = by * c + uy * s, rz = bz * c + uz * s;
      const tx = -bx * s + ux * c, ty = -by * s + uy * c, tz = -bz * s + uz * c;

      gl.uniform3f(this.uDecal.uCenter, x, y, z);
      gl.uniform3f(this.uDecal.uRight, rx, ry, rz);
      gl.uniform3f(this.uDecal.uUp, tx, ty, tz);
      gl.uniform3f(this.uDecal.uNormal, nx, ny, nz);
      gl.uniform1f(this.uDecal.uSize, size);
      gl.uniform1f(this.uDecal.uAlpha, alpha);
      gl.uniform3fv(this.uDecal.uTint, tint);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.drawCalls++;
    }

    endDecalPass() {
      const gl = this.gl;
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    beginSmokePass(camPos, timeSec) {
      const gl = this.gl;
      gl.useProgram(this.smokeProg);
      gl.uniformMatrix4fv(this.uSmoke.uVP, false, this.vpMat);
      // Extract camera Right & Up basis directly from viewMat columns/rows
      gl.uniform3f(this.uSmoke.uCamRight, this.viewMat[0], this.viewMat[4], this.viewMat[8]);
      gl.uniform3f(this.uSmoke.uCamUp,    this.viewMat[1], this.viewMat[5], this.viewMat[9]);
      gl.uniform3fv(this.uSmoke.uCamPos, camPos);
      gl.uniform3fv(this.uSmoke.uSunDir, this.sunDir);
      gl.uniform1f(this.uSmoke.uTime, timeSec);
      gl.bindVertexArray(this.quadVao);
      this._boundVao = this.quadVao;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
    }

    drawSmokePuff(x, y, z, size, rot, seed, alpha, tint) {
      const gl = this.gl;
      gl.uniform3f(this.uSmoke.uCenter, x, y, z);
      gl.uniform1f(this.uSmoke.uSize, size);
      gl.uniform1f(this.uSmoke.uRot, rot);
      gl.uniform1f(this.uSmoke.uSeed, seed);
      gl.uniform1f(this.uSmoke.uAlpha, alpha);
      gl.uniform3fv(this.uSmoke.uTint, tint);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.drawCalls++;
    }

    endSmokePass() {
      const gl = this.gl;
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    beginFlashPass(isViewmodel) {
      const gl = this.gl;
      gl.useProgram(this.flashProg);
      if (isViewmodel) {
        gl.uniformMatrix4fv(this.uFlash.uVP, false, this.vmProjMat);
        gl.uniform3f(this.uFlash.uCamRight, 1, 0, 0);
        gl.uniform3f(this.uFlash.uCamUp,    0, 1, 0);
      } else {
        gl.uniformMatrix4fv(this.uFlash.uVP, false, this.vpMat);
        gl.uniform3f(this.uFlash.uCamRight, this.viewMat[0], this.viewMat[4], this.viewMat[8]);
        gl.uniform3f(this.uFlash.uCamUp,    this.viewMat[1], this.viewMat[5], this.viewMat[9]);
      }
      gl.bindVertexArray(this.quadVao);
      this._boundVao = this.quadVao;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // Additive blazing plasma glow
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
    }

    drawMuzzleFlash(x, y, z, size, rot, seed, intensity, silenced) {
      const gl = this.gl;
      gl.uniform3f(this.uFlash.uCenter, x, y, z);
      gl.uniform1f(this.uFlash.uSize, size);
      gl.uniform1f(this.uFlash.uRot, rot);
      gl.uniform1f(this.uFlash.uSeed, seed);
      gl.uniform1f(this.uFlash.uIntensity, intensity);
      gl.uniform1f(this.uFlash.uSilenced, silenced ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.drawCalls++;
    }

    endFlashPass() {
      const gl = this.gl;
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    beginViewmodelPass(camYaw, camPitch, fovDeg) {
      const gl = this.gl;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      M.perspective(this.vmProjMat, (fovDeg * Math.PI) / 180, aspect, 0.02, 12);

      const fwdX = Math.sin(camYaw) * Math.cos(camPitch);
      const fwdY = Math.sin(camPitch);
      const fwdZ = Math.cos(camYaw) * Math.cos(camPitch);
      const rightX = -Math.cos(camYaw), rightZ = Math.sin(camYaw);
      const upX = fwdY * rightZ;
      const upY = fwdZ * rightX - fwdX * rightZ;
      const upZ = -fwdY * rightX;

      const s = this.sunDir;
      this.localSunVec[0] = s[0] * rightX + s[2] * rightZ;
      this.localSunVec[1] = s[0] * upX + s[1] * upY + s[2] * upZ;
      this.localSunVec[2] = -(s[0] * fwdX + s[1] * fwdY + s[2] * fwdZ);

      gl.useProgram(this.litProg);
      gl.uniformMatrix4fv(this.uLit.uVP, false, this.vmProjMat);
      gl.uniform3f(this.uLit.uCamPos, 0, 0, 0);
      gl.uniform3fv(this.uLit.uSunDir, this.localSunVec);
      gl.uniform3fv(this.uLit.uSunColor, this.sunColor);
      gl.uniform1f(this.uLit.uUseShadow, 0.0);
      gl.uniform1f(this.uLit.uFogDensity, 0.0);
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
