// FILE: src/Particles.js
// П.3 «КАРТИНКА»: GPU-ЧАСТИЦЫ НА ПОИНТАХ.
// v2 ЭСТЕТИКА: мягкие градиентные шары заменены рубленым PSX-пикселем —
// квадратные крошки с целочисленным размером, зернистое (ordered-dither)
// растворение слабой альфы и яркое ядро-блик у светящихся видов. Частицы
// наконец говорят на языке остальной картинки, а не поверх неё.
//
// Почему это AAA-подход, а не «ещё один спрайт-спавнер»:
// - ВСЯ симуляция идёт в вершинном шейдере от uniform-времени: CPU за кадр
//   меняет ~9 uniform'ов и ничего не аллоцирует. Искры, дождь, споры,
//   мошки у фонарей — рисуются как один draw call на вид (9 видов = 9 вызовов).
// - Три поведенческих режима в ОДНОМ шейдере (одна GL-программа, переключения
//   — только uniform'ами):
//     MODE_WRAP   — бесконечная погода/эмбиент: частицы крутятся вокруг
//                   камеры в wrap-коробке (дождь, пепел, споры, искорки);
//     MODE_ANCHOR — вечные петли вокруг якорей (угли очага, мошки у фонарей);
//     MODE_BURST  — одноразовые вспышки (удары, пыль шагов, осколки стекла).
// - Интенсивность гасится шейдером: uIntensity отрезает часть частиц по их
//   seed — плавные переходы погоды без ребилдов буферов.
// - Туман поддержан вручную (FogExp2 сцены): частицы тонут в дымке, как всё
//   остальное, а не висят «поверх фильма».

import * as THREE from 'three';

const MODE_WRAP = 0;
const MODE_ANCHOR = 1;
const MODE_BURST = 2;

// ---------------------------------------------------------------------------
// ВИДЫ ЧАСТИЦ. Все ёмкости — в пределах разумного для PSX-рендера: итого
// ~6.2k точек девятью вызовами, и это примерно треугольник на экран в шейдере.
// ---------------------------------------------------------------------------
// ВИДЫ ЧАСТИЦ. v2: рубленый PSX-пиксель вместо мягких шаров (см. FRAG):
//   soft — 0: чёткий квадрат (вся «мелочь» мира), 1: мягкий круг (пыль/дым);
//   core — яркость ядра-пикселя (светящимся видам даёт блик для bloom).
// Размеры — честные субпиксели: мелкие светляки читаются как искры, не как мыло.
// БАГ-ФИКС №20: soft у эмбиентных видов возвращён к мягкому (≈0.55..1) —
// рубленые квадраты (0..0.2) читались как «мусор на линзе», до спринта
// мягкие круги нравились больше. Боевым видам (искры/стекло) кромка оставлена.
const KINDS = {
  rain: {
    capacity: 1500, mode: MODE_WRAP, additive: false,
    box: [46, 26, 46], fall: 23, sway: 0.15, twinkle: 0,
    size: [0.03, 0.07], color: 0x9fb4d8, alpha: 0.34, boost: 1.0,
    soft: 0.55, core: 0.1,
    windFactor: 1.0, clubSlug: 'дождь',
  },
  ash: {
    capacity: 1200, mode: MODE_WRAP, additive: false,
    box: [42, 18, 42], fall: 3.1, sway: 0.9, twinkle: 0.2,
    size: [0.035, 0.08], color: 0x8f8f99, alpha: 0.45, boost: 1.0,
    soft: 0.9, core: 0.12,
    windFactor: 0.7, clubSlug: 'пеплопад',
  },
  spore: {
    capacity: 700, mode: MODE_WRAP, additive: true,
    // БАГ-ФИКС №35: нервное мерцание (0.85→0.55) и пересвет (0.65→0.5) убраны —
    // в связке с «дыханием» из WeatherFX рой стал фоном, а не лазер-шоу.
    box: [26, 6, 26], fall: 0.3, sway: 0.8, twinkle: 0.55,
    size: [0.025, 0.06], color: 0xa7f0c0, alpha: 0.5, boost: 1.2,
    soft: 0.95, core: 0.55,
    windFactor: 0.35, clubSlug: 'споры',
  },
  mote: {
    capacity: 500, mode: MODE_WRAP, additive: true,
    // БАГ-ФИКС №35: тот же успокоитель (1.0→0.6, 0.75→0.55).
    box: [36, 12, 36], fall: -0.3, sway: 0.7, twinkle: 0.6,
    size: [0.018, 0.045], color: 0xbfe8ff, alpha: 0.55, boost: 1.15,
    soft: 0.95, core: 0.7,
    windFactor: 0.3, clubSlug: 'кристальная пыль',
  },
  ember: {
    capacity: 400, mode: MODE_ANCHOR, additive: true, orbit: 0,
    size: [0.035, 0.09], color: 0xffa94d, alpha: 0.95, boost: 1.35,
    soft: 0.8, core: 0.45,
    rise: 1.7, life: [1.6, 2.8], perAnchor: 10, clubSlug: 'угли',
  },
  midge: {
    capacity: 360, mode: MODE_ANCHOR, additive: true, orbit: 0.85,
    size: [0.022, 0.05], color: 0xd8ffb8, alpha: 0.6, boost: 1.1,
    soft: 0.7, core: 0.5,
    perAnchor: 12, clubSlug: 'мошки',
  },
  glass: {
    capacity: 300, mode: MODE_BURST, additive: true,
    gravity: 6, drag: 0.6, twinkle: 0.7,
    size: [0.045, 0.1], color: 0xcfeaff, alpha: 1.0, boost: 1.3,
    soft: 0.15, core: 0.5,
    life: [0.4, 0.95], speed: [4, 9], clubSlug: 'стекло',
  },
  spark: {
    capacity: 400, mode: MODE_BURST, additive: true,
    gravity: 10, drag: 1.15, twinkle: 0.4,
    size: [0.035, 0.085], color: 0xffffff, alpha: 1.0, boost: 1.45,
    soft: 0.2, core: 0.6,
    life: [0.22, 0.6], speed: [5, 11], clubSlug: 'искры',
  },
  dust: {
    capacity: 260, mode: MODE_BURST, additive: false,
    gravity: 1.1, drag: 2.6, grow: 2.2,
    size: [0.1, 0.24], color: 0x9a8a7c, alpha: 0.42, boost: 1.0,
    soft: 1.0, core: 0.0,
    life: [0.5, 1.15], speed: [0.8, 2.4], clubSlug: 'пыль',
  },
};

const VERT = /* glsl */ `
  attribute vec3 aSpawn;
  attribute vec3 aVel;
  attribute vec4 aMisc; // birth/phase, life, size, seed(0..1)
  attribute vec3 aCol;

  uniform float uTime, uIntensity, uGate, uFall, uSway, uTwinkle, uBoost;
  uniform float uDrag, uGravity, uOrbitR, uRise, uAlphaBase, uGrow, uPixelScale;
  uniform vec3 uCenter, uWind, uBox, uColor;
  uniform int uMode;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vFogDepth;
  varying float vSizePx;

  void collapse() {
    gl_Position = vec4(0.0, 0.0, -3.0, 1.0); // за far-плоскостью: точка отсекается
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vSizePx = 0.0;
  }

  void main() {
    float seedV = aMisc.w;
    // Разброс яркости по seed: рой не «штампованный», а живая россыпь.
    vColor = uColor * aCol * uBoost * (0.82 + 0.36 * fract(seedV * 7.13));
    float seed = seedV;
    // Гашение интенсивностью: seed выше порога — частица спит (только wrap).
    if (uMode == 0 && uGate > 0.5 && seed > max(uIntensity, 0.02)) { collapse(); return; }

    vec3 worldPos;
    float size = aMisc.z;
    vAlpha = 1.0;

    if (uMode == 0) {
      // WRAP: бесконечный дрейф в коробке вокруг центра. Скорость у частицы
      // своя по seed, ветер влияет пропорционально uWind * uSwaySign.
      vec3 v = vec3(uWind.x, -uFall, uWind.z) * (0.72 + 0.56 * seed);
      // БАГ-ФИКС №20: поле частиц ПРИШИТО К МИРУ, а не к игроку. Вычитая
      // uCenter.x/z из фазы до mod, получаем мировую траекторию aSpawn+v*t:
      // центр движется → фаза убегает ровно настолько же → мировая позиция
      // частицы СТОИТ, пока не вылетит за кромку коробки (за-wrapится на
      // противоположную сторону). Раньше rel не знал о движении центра, и весь
      // рой плыл ВМЕСТЕ с героем — «частицы как будто за персонажем».
      vec3 rel = mod(aSpawn + v * uTime - vec3(uCenter.x, 0.0, uCenter.z), uBox);
      // Y отсчитывается ОТ ЗЕМЛИ вверх (uCenter.y — поверхность под игроком):
      // частицы больше не проваливаются сквозь террейн — убирается та самая
      // «кривизна» шаров, висящих внутри холмов.
      worldPos = vec3(uCenter.x + rel.x - 0.5 * uBox.x, uCenter.y + rel.y, uCenter.z + rel.z - 0.5 * uBox.z);
      // Лёгкий поперечный покач (пепел/споры «волнуются» в полёте).
      worldPos.x += sin(uTime * (0.7 + seed * 1.3) + seed * 41.0) * uSway * 0.4;
      worldPos.z += cos(uTime * (0.8 + seed * 1.1) + seed * 57.0) * uSway * 0.4;
      // Плавное угасание у кромок коробки — wrap не «прыгает» на глаза.
      float ey = rel.y / uBox.y;
      float ex = min(rel.x, uBox.x - rel.x) / (uBox.x * 0.5);
      float ez = min(rel.z, uBox.z - rel.z) / (uBox.z * 0.5);
      vAlpha = uAlphaBase * smoothstep(0.0, 0.07, ey) * smoothstep(1.0, 0.93, ey)
             * smoothstep(0.0, 0.12, ex) * smoothstep(0.0, 0.12, ez);
    } else if (uMode == 1) {
      // ANCHOR: вечная петля вокруг якоря. t — фаза внутри life, у каждой
      // частицы свой темп (seed), фаза стартует из aMisc.x.
      float rate = 0.75 + 0.5 * seed;
      float age = aMisc.x + uTime * rate;
      float t = mod(age, aMisc.y);
      float k = t / aMisc.y;
      if (uOrbitR > 0.01) {
        float a1 = seed * 6.2831 + t * (2.0 + seed * 2.5) * 3.0;
        float a2 = seed * 4.0 + t * 2.6;
        vec3 rel = vec3(cos(a1) * uOrbitR, sin(a2) * uOrbitR * 0.28 + 0.42, sin(a1) * uOrbitR);
        worldPos = aSpawn + rel;
        vAlpha = uAlphaBase * smoothstep(0.0, 0.15, k) * smoothstep(1.0, 0.85, k);
      } else {
        vec3 rel = vec3(sin(seed * 40.0 + t * 3.0) * 0.22, uRise * k, cos(seed * 31.0 + t * 2.7) * 0.22);
        worldPos = aSpawn + rel;
        vAlpha = uAlphaBase * (1.0 - k) * smoothstep(0.0, 0.06, k) ;
        size = aMisc.z * (1.0 - k * 0.5);
      }
    } else {
      // BURST: однократный бросок из точки. aMisc.x — момент рождения.
      float t = uTime - aMisc.x;
      if (t < 0.0 || t >= aMisc.y) { collapse(); return; }
      float k = t / aMisc.y;
      vec3 pos = aSpawn + aVel * t * max(0.0, 1.0 - uDrag * t * 0.5);
      pos.y -= 0.5 * uGravity * t * t;
      worldPos = pos;
      size = aMisc.z * (1.0 + uGrow * k) * (1.0 - 0.55 * (1.0 - uGrow) * k);
      vAlpha = uAlphaBase * (1.0 - k);
    }

    // Мерцание (мудрёных оболочек не надо: sin^2 и поехали).
    if (uTwinkle > 0.001) {
      float tw = 0.62 + 0.38 * sin(uTime * (2.0 + seed * 3.0) + seed * 90.0);
      vAlpha *= mix(1.0, tw, uTwinkle);
    }

    vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(0.6, -mv.z);
    // Размер — в ЦЕЛЫХ пикселях: кромка частицы падает ровно на пиксельную
    // сетку экрана, частица остаётся рубленой PSX-крошкой на любой дистанции.
    gl_PointSize = floor(clamp(size * uPixelScale / dist, 1.0, 34.0) + 0.5);
    vSizePx = gl_PointSize;
    vFogDepth = dist;
    // Ближе 1.2 м частица прозрачна, полностью жива только с 3 м: у носа
    // камеры больше нет гигантских мягких шаров (пожелание к размеру частиц).
    vAlpha *= smoothstep(1.2, 3.0, dist);
  }
`;

const FRAG = /* glsl */ `
  // uSoft: 0 = рубленый квадрат (краеугольный камень PSX-вида), 1 = мягкий круг.
  uniform float uSoft;
  // uCore: яркость центрального ядра-пикселя — «блик», который ловит bloom.
  uniform float uCore;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFogDepth;
  varying float vSizePx;
  #ifdef USE_FOG
    uniform vec3 fogColor;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif

  void main() {
    if (vAlpha <= 0.004) discard;
    // Локальные координаты В ПИКСЕЛЯХ точки — кромка работает на сетке экрана.
    vec2 pc = (gl_PointCoord - 0.5) * vSizePx;
    float halfP = vSizePx * 0.5;
    // Квадрат с жёсткой кромкой (~1 px под плавность) — ни намёка на мыло.
    float mSq = max(abs(pc.x), abs(pc.y));
    float square = 1.0 - smoothstep(halfP - 1.26, halfP - 0.26, mSq);
    float r = length(pc);
    float circle = 1.0 - smoothstep(halfP * 0.55, halfP, r);
    float shape = mix(square, circle, uSoft);
    float a = shape * vAlpha;
    // РЕТРО-СТИРАНИЕ: слабая альфа гаснет упорядоченным экранным шумом.
    // БАГ-ФИКС №20: гейт завязан на uSoft — у мягких видов (эмбиент) прорежи-
    // вание почти выключено (иначе дизер съедал весь градиентный край и
    // возвращал «рубленый квадрат»), у хрустких боевых (soft≈0.2) — прежний.
    float thresh = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    float ditherGate = mix(0.965, 0.08, uSoft);
    if (a <= thresh * ditherGate) discard;
    // Ядро-блик: центр светится ярче тела — крошечные звёздочки вместо клякс.
    float core = 1.0 - smoothstep(0.0, max(1.0, halfP * 0.75), r);
    gl_FragColor = vec4(vColor * (1.0 + core * uCore), a);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
      gl_FragColor.a *= 1.0 - fogFactor * 0.82; // далёкие блёстки гаснет туман
    #endif
  }
`;

/** Линейный цвет из hex (в цветовом конвее three hex задаётся как есть). */
function colVec(hex) {
  return new THREE.Vector3(
    ((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255,
    (hex & 255) / 255,
  );
}

export class ParticleFX {
  /**
   * @param {Engine} engine — нужны scene и camera.far для пиксельного масштаба.
   */
  constructor(engine) {
    this.engine = engine;
    this._time = 0;
    this.kinds = {};
    // Пиксельный масштаб: virtual height ~ 900 при fov 62°. Постцепочка рендерит
    // с pixelRatio=1, чутьё на дистанции задаём константой — дальше шейдер сам
    // делит на глубину.
    this._pixelScale = 760;

    for (const name of Object.keys(KINDS)) {
      const cfg = KINDS[name];
      const cap = cfg.capacity;
      const geo = new THREE.BufferGeometry();
      const spawn = new Float32Array(cap * 3);
      const vel = new Float32Array(cap * 3);
      const misc = new Float32Array(cap * 4);
      const col = new Float32Array(cap * 3);
      // Позиция-заглушка обязательна: three поставляет attribute position сам.
      const pos = new Float32Array(cap * 3);

      for (let i = 0; i < cap; i += 1) {
        const m = i * 4;
        misc[m + 1] = cfg.life ? cfg.life[0] + Math.random() * (cfg.life[1] - cfg.life[0]) : 1e9;
        misc[m + 2] = cfg.size[0] + Math.random() * (cfg.size[1] - cfg.size[0]);
        misc[m + 3] = Math.random();
        const c = i * 3;
        col[c] = 1; col[c + 1] = 1; col[c + 2] = 1;
        if (cfg.mode === MODE_WRAP) {
          // Стартовые смещения равномерно по коробке — дальше крутится шейдер.
          spawn[c] = Math.random() * cfg.box[0];
          spawn[c + 1] = Math.random() * cfg.box[1];
          spawn[c + 2] = Math.random() * cfg.box[2];
          misc[m] = 0;
        } else if (cfg.mode === MODE_ANCHOR) {
          // Якорь запишется через setAnchors; пока — спим «у нуля».
          misc[m] = Math.random() * 8;
        } else {
          // Все burst-частицы «мёртвые»: рождение в далёком прошлом.
          misc[m] = -1000;
        }
      }

      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSpawn', new THREE.BufferAttribute(spawn, 3));
      geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
      geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 4));
      geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));

      const uniforms = THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uGate: { value: cfg.mode === MODE_WRAP ? 1 : 0 },
          uFall: { value: cfg.fall ?? 0 },
          uSway: { value: cfg.sway ?? 0 },
          uTwinkle: { value: cfg.twinkle ?? 0 },
          uBoost: { value: cfg.boost ?? 1 },
          uDrag: { value: cfg.drag ?? 0 },
          uGravity: { value: cfg.gravity ?? 0 },
          uOrbitR: { value: cfg.orbit ?? 0 },
          uRise: { value: cfg.rise ?? 0 },
          uAlphaBase: { value: cfg.alpha ?? 1 },
          uGrow: { value: cfg.grow ?? 0 },
          uPixelScale: { value: this._pixelScale },
          uSoft: { value: cfg.soft ?? 0 },
          uCore: { value: cfg.core ?? 0 },
          uCenter: { value: new THREE.Vector3() },
          uWind: { value: new THREE.Vector3() },
          uBox: { value: cfg.box ? new THREE.Vector3(cfg.box[0], cfg.box[1], cfg.box[2]) : new THREE.Vector3(1, 1, 1) },
          uColor: { value: colVec(cfg.color) },
          uMode: { value: cfg.mode },
        },
      ]);

      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: cfg.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        fog: true,
      });

      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false; // частицы живут вокруг камеры/якорей
      points.name = `FX:${name}`;
      points.renderOrder = cfg.additive ? 12 : 11;
      this.engine.scene.add(points);

      this.kinds[name] = {
        cfg, points, mat, geo, cap,
        cursor: 0,            // кольцо записи для burst
        intensity: cfg.mode === MODE_WRAP ? 0 : 1,
      };
      // Погодные виды спят с рождения — их будит WeatherFX.
      if (cfg.mode === MODE_WRAP) mat.uniforms.uIntensity.value = 0;
    }
  }

  /**
   * Одноразовая вспышка. Ноль аллокаций: пишем в кольцевой буфер вида.
   * @param {string} kind 'spark' | 'dust' | 'glass' (любой burst-вид)
   * @param {object} [o] { color, count, speed, up, spread, lifeScale }
   */
  burst(kind, x, y, z, count = 10, o = {}) {
    const k = this.kinds[kind];
    if (!k || k.cfg.mode !== MODE_BURST) return;
    const { cfg, cap, geo } = k;
    const spawnA = geo.attributes.aSpawn.array;
    const velA = geo.attributes.aVel.array;
    const miscA = geo.attributes.aMisc.array;
    const colA = geo.attributes.aCol.array;
    const color = o.color ?? cfg.color;
    const cr = ((color >> 16) & 255) / 255;
    const cg = ((color >> 8) & 255) / 255;
    const cb = (color & 255) / 255;
    const speedMul = o.speed ?? 1;
    const upBias = o.up ?? 0.35;
    const lifeScale = o.lifeScale ?? 1;
    const n = Math.min(count, cap);

    for (let j = 0; j < n; j += 1) {
      const i = k.cursor;
      k.cursor = (k.cursor + 1) % cap;
      const s = i * 3;
      spawnA[s] = x; spawnA[s + 1] = y; spawnA[s + 2] = z;
      // Равномерный конус с подъёмом: направление + случайное по сфере.
      const az = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.15) * Math.PI;
      const sp = cfg.speed[0] + Math.random() * (cfg.speed[1] - cfg.speed[0]);
      velA[s] = Math.cos(az) * Math.cos(el) * sp * speedMul;
      velA[s + 1] = (Math.sin(el) + upBias) * sp * speedMul;
      velA[s + 2] = Math.sin(az) * Math.cos(el) * sp * speedMul;
      const m = i * 4;
      miscA[m] = this._time;
      miscA[m + 1] = (cfg.life[0] + Math.random() * (cfg.life[1] - cfg.life[0])) * lifeScale;
      miscA[m + 2] = cfg.size[0] + Math.random() * (cfg.size[1] - cfg.size[0]);
      miscA[m + 3] = Math.random();
      colA[s] = cr; colA[s + 1] = cg; colA[s + 2] = cb;
    }
    geo.attributes.aSpawn.needsUpdate = true;
    geo.attributes.aVel.needsUpdate = true;
    geo.attributes.aMisc.needsUpdate = true;
    geo.attributes.aCol.needsUpdate = true;
  }

  /**
   * Перепривязать якорный вид (угли/мошки) к новым точкам. Вызывается редко
   * (раз в пару секунд при смене обстановки), поэтому полная перезапись
   * aSpawn допустима.
   * @param {Array<{x:number,y:number,z:number}>} anchors
   */
  setAnchors(kind, anchors) {
    const k = this.kinds[kind];
    if (!k || k.cfg.mode !== MODE_ANCHOR) return;
    const per = k.cfg.perAnchor;
    const spawnA = k.geo.attributes.aSpawn.array;
    const miscA = k.geo.attributes.aMisc.array;
    const total = Math.min(k.cap, anchors.length * per);
    let w = 0;
    for (let a = 0; a < anchors.length && w < total; a += 1) {
      const p = anchors[a];
      for (let j = 0; j < per && w < total; j += 1) {
        const s = w * 3;
        spawnA[s] = p.x; spawnA[s + 1] = p.y; spawnA[s + 2] = p.z;
        const m = w * 4;
        miscA[m + 1] = k.cfg.life ? k.cfg.life[0] + Math.random() * (k.cfg.life[1] - k.cfg.life[0]) : 2.2;
        miscA[m + 2] = k.cfg.size[0] + Math.random() * (k.cfg.size[1] - k.cfg.size[0]);
        w += 1;
      }
    }
    // Остаток «паркуем» далеко под землю — они не видны, но и не болтаются у нуля.
    for (; w < k.cap; w += 1) {
      const s = w * 3;
      if (spawnA[s + 1] > -900) spawnA[s + 1] = -1200;
    }
    k.geo.attributes.aSpawn.needsUpdate = true;
    k.geo.attributes.aMisc.needsUpdate = true;
  }

  /** Центр wrap-коробок — ставится из главного цикла на игрока/камеру. */
  setCenter(x, y, z) {
    for (const name in this.kinds) {
      const k = this.kinds[name];
      if (k.cfg.mode === MODE_WRAP) k.mat.uniforms.uCenter.value.set(x, y, z);
    }
  }

  /** Ветер для погодных видов (вектор в м/с — уже с множителем сцены). */
  setWind(wx, wz) {
    for (const name in this.kinds) {
      const k = this.kinds[name];
      if (k.cfg.mode === MODE_WRAP) {
        k.mat.uniforms.uWind.value.set(wx * (k.cfg.windFactor ?? 1), 0, wz * (k.cfg.windFactor ?? 1));
      }
    }
  }

  /** Плавно менять интенсивность погодного вида (0..1). */
  setIntensity(kind, value) {
    const k = this.kinds[kind];
    if (!k) return;
    k.intensity = value;
    k.mat.uniforms.uIntensity.value = value;
  }

  /** Оттенок вида (биомная перекраска дождя/спор). */
  setTint(kind, hex) {
    const k = this.kinds[kind];
    if (k) k.mat.uniforms.uColor.value.copy(colVec(hex));
  }

  /** Явно показать/спрятать якорный вид (гасит весь draw call). */
  setKindVisible(kind, visible) {
    const k = this.kinds[kind];
    if (k) k.points.visible = visible;
  }

  update(delta) {
    this._time += delta;
    for (const name in this.kinds) {
      this.kinds[name].mat.uniforms.uTime.value = this._time;
    }
  }

  dispose() {
    for (const name in this.kinds) {
      const k = this.kinds[name];
      this.engine.scene.remove(k.points);
      k.geo.dispose();
      k.mat.dispose();
    }
    this.kinds = {};
  }
}
