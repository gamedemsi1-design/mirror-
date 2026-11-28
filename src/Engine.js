// FILE: src/Engine.js
// Центральная обёртка: здесь живут WebGL-сцена, физический мир Cannon и намеренно
// маленький render buffer. Браузер растягивает этот буфер nearest-neighbor'ом —
// поэтому силуэты и туман выглядят как на раннем 3D железе, а не как современный рендер.
//
// PS1 update, fixed version:
// 1) applyPS1Effect() оставляет только Vertex Snapping / Jitter.
// 2) Affine Texture Mapping удалён намеренно: он нестабилен на near clipping plane.
// 3) EffectComposer использует линейные промежуточные буферы.
// 4) Final dither pass сам делает Linear -> sRGB conversion перед quantization/dithering.
//
// PSX + MODERN update (SSAO + Bloom + Grimdark Grading):
// 5) SSAOPass сразу после RenderPass: резкие (без blur) тёмные углы в линейном
//    пространстве, ДО того как glitch/dither испортят depth-согласованность кадра.
// 6) UnrealBloomPass после SSAO: магическое свечение грибов/заклинаний. Bloom
//    работает по линейным значениям, поэтому threshold отсекает всё, кроме
//    действительно ярких emissive-объектов.
// 7) Grimdark color grading внутри финального dither-пасса: десатурация, холодные
//    тени и контраст применяются В ЛИНЕЙНОМ пространстве, ПЕРЕД colorspace_fragment.
//    Сам Bayer 4x4 dithering не изменён ни на строку.
//
// Итоговая цепочка Composer (порядок строгий):
//   RenderPass -> SSAOPass -> UnrealBloomPass -> DamageGlitch -> PS1PaletteDither

import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
// ШАГ 1: современные проходы. Оба живут в examples/jsm/postprocessing.
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export const CollisionGroups = Object.freeze({
  WORLD: 1,
  PLAYER: 2,
  ENEMY: 4,
  PROJECTILE: 8,
});

// -----------------------------------------------------------------------------
// POST-PROCESSING SHADERS
// -----------------------------------------------------------------------------

/**
 * PS1-style final color pass.
 *
 * Что делает:
 * - GRIMDARK GRADING: десатурация + холодные тени + контраст (в линейном пространстве);
 * - ограничивает RGB до 5 бит на канал: 32 уровня, как приближение к 15-bit RGB;
 * - добавляет ordered dithering 4x4, чтобы вместо плавного banding была
 *   пиксельная «шахматка» старой консоли.
 *
 * ВАЖНО:
 * - промежуточные render target'ы остаются линейными;
 * - grading выполняется ДО colorspace_fragment, то есть в линейном свете —
 *   так контраст и тонировка ведут себя физически предсказуемо;
 * - затем финальный pass делает Linear -> sRGB через #include <colorspace_fragment>;
 * - quantization/dithering применяются уже к яркому sRGB-цвету (логика НЕ менялась).
 */
// CRT-LENS: «старый телевизор Зазеркалья». Лёгкий фишай-изгиб стекла,
// хроматическая кайма по краям, сканлайны, зерно плёнки и фиолетовый
// подъём теней. Один дешёвый проход — атмосферы больше, чем у SSAO,
// стоимость — копейки. Вкл/выкл из настроек (engine.setCRTLens).
const CRLensShaderDef = {
  name: 'CRLensShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(640, 360) },
    uDistort: { value: 0.075 },   // выпуклость стекла
    uAberr: { value: 0.0018 },    // базовая хроматическая кайма (ударами дёргается)
    uScan: { value: 0.16 },       // глубина сканлайнов
    uVignette: { value: 0.34 },   // затемнение углов
    uGrain: { value: 0.045 },     // зерно плёнки
    uLift: { value: 0.055 },      // фиолетовый подъём теней (сочность)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uDistort;
    uniform float uAberr;
    uniform float uScan;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uLift;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      // Бочка старого стекла: края растянуты наружу.
      vec2 uv = 0.5 + c * (1.0 + uDistort * r2 + uDistort * 0.6 * r2 * r2);

      // Хроматическая кайма растёт к краям экрана.
      vec2 dir = r2 > 0.00001 ? normalize(c) : vec2(0.0);
      float ca = uAberr * (0.35 + r2 * 3.2);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir * ca).b;

      // За пределами стекла — чернильная рамка (маскируем out-of-range).
      float inFrame = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
      col *= inFrame;

      // Сканлайны по виртуальному растру (crisp, без мерцания при resize).
      float scan = sin(uv.y * uResolution.y * 3.14159265);
      col *= 1.0 - uScan * (0.5 + 0.5 * scan * scan);

      // Виньетка стекла.
      float vig = smoothstep(0.85, 0.28, r2 * 1.55);
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Зерно плёнки: дешёвый хэш от uv+времени.
      float n = hash(vUv * uResolution + fract(uTime) * 61.7) - 0.5;
      col += n * uGrain;

      // Фиолетовый подъём теней: чёрное у нас не чёрное, а сапфировое.
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(0.16, 0.07, 0.22), uLift * (1.0 - smoothstep(0.0, 0.42, luma)));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const PS1PaletteDitherShader = {
  name: 'PS1PaletteDitherShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(320, 180) },
    // 32 уровня = 5 bit на канал. Если нужен ещё более грязный look — ставь 16 или 12.
    uColorLevels: { value: 32.0 },
    // HD-РЕТРО: шахматка едва заметна (was 0.82). На 360-720p сильный dithering
    // превращался в «грязное мыло»; теперь это лёгкая плёночная текстура.
    uDitherStrength: { value: 0.35 },

    // --- COLOR GRADING «Сказочный Сюрреализм» ---
    // Сочные кислотные цвета Алисы: фиолетовый/бирюзовый/розовый поют,
    // тени чистые (без зелёного «подъёма» — uShadowLift УДАЛЁН: он и красил
    // картинку в болотное мыло).
    uSaturation: { value: 1.25 },
    uContrast: { value: 1.05 },
    uShadowCoolness: { value: 0.15 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uColorLevels;
    uniform float uDitherStrength;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uShadowCoolness;
    varying vec2 vUv;

    // Ordered Bayer matrix 4x4:
    //  0  8  2 10
    // 12  4 14  6
    //  3 11  1  9
    // 15  7 13  5
    // Написано через if, а не dynamic array indexing, чтобы не ловить проблемы
    // на старых WebGL1/GLSL ES драйверах.
    float bayer4x4(vec2 pixel) {
      vec2 p = mod(floor(pixel), 4.0);

      if (p.y < 1.0) {
        if (p.x < 1.0) return 0.0 / 16.0;
        if (p.x < 2.0) return 8.0 / 16.0;
        if (p.x < 3.0) return 2.0 / 16.0;
        return 10.0 / 16.0;
      }

      if (p.y < 2.0) {
        if (p.x < 1.0) return 12.0 / 16.0;
        if (p.x < 2.0) return 4.0 / 16.0;
        if (p.x < 3.0) return 14.0 / 16.0;
        return 6.0 / 16.0;
      }

      if (p.y < 3.0) {
        if (p.x < 1.0) return 3.0 / 16.0;
        if (p.x < 2.0) return 11.0 / 16.0;
        if (p.x < 3.0) return 1.0 / 16.0;
        return 9.0 / 16.0;
      }

      if (p.x < 1.0) return 15.0 / 16.0;
      if (p.x < 2.0) return 7.0 / 16.0;
      if (p.x < 3.0) return 13.0 / 16.0;
      return 5.0 / 16.0;
    }

    void main() {
      // 1. Берём сырой линейный цвет из предыдущего прохода.
      vec4 source = texture2D(tDiffuse, vUv);
      gl_FragColor = source;

      // 1.5. GRIMDARK COLOR GRADING (Шаг 4).
      // Выполняется в ЛИНЕЙНОМ пространстве, строго ПЕРЕД colorspace_fragment.
      {
        vec3 graded = gl_FragColor.rgb;

        // Rec.709 luma — опорная яркость для десатурации и маски теней.
        float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));

        // a) Десатурация: мир Зазеркалья выцветший, почти трупный.
        graded = mix(vec3(luma), graded, uSaturation);

        // b) Холодные тени. Маска плавно гаснет к средним тонам, поэтому bloom
        // и яркая магия остаются тёплыми, а темнота уходит в сталь и синеву.
        float shadowMask = 1.0 - smoothstep(0.0, 0.35, luma);
        // Мультипликативный сдвиг (глушим красный, тянем синий) + микроскопический
        // additive lift, чтобы холод читался даже в почти чёрных углах после SSAO.
        vec3 cold = graded * vec3(0.90, 0.97, 1.16) + vec3(0.0, 0.0035, 0.011);
        graded = mix(graded, cold, shadowMask * uShadowCoolness);

        // (Подъём чёрного uShadowLift удалён: HD-ретро держит тени честными,
        // видимость обеспечивают яркие источники света, а не серая вуаль.)

        // c) Лёгкий контраст вокруг линейного mid-grey (0.18): тени плотнее,
        // свет чуть злее. После этого dithering получит более «драматичные» градиенты.
        graded = (graded - 0.18) * uContrast + 0.18;

        gl_FragColor.rgb = max(graded, vec3(0.0));
      }

      // 2. Переводим его в sRGB, как требует Three.js для финального вывода.
      // После этой строки gl_FragColor.rgb уже содержит яркий gamma-correct цвет.
      #include <colorspace_fragment>

      // 3. Ограничение палитры и ordered dithering применяем уже к sRGB-значениям.
      vec3 color = gl_FragColor.rgb;

      float levels = max(2.0, uColorLevels) - 1.0;
      // vUv * uResolution даёт координату пикселя именно в нашем виртуальном
      // low-res буфере, а не в CSS-размере растянутого canvas.
      float threshold = (bayer4x4(vUv * uResolution) - 0.5) * uDitherStrength;

      // Добавляем threshold в индекс палитры, а не прямо в цвет. Так dithering
      // смещает канал максимум примерно на один шаг палитры.
      vec3 quantized = floor(color * levels + threshold) / levels;
      quantized = clamp(quantized, 0.0, 1.0);

      // 4. Финальный ретро-цвет уже готов к выводу на экран.
      gl_FragColor = vec4(quantized, source.a);
    }
  `,
};

/**
 * Damage/VHS glitch pass.
 *
 * uIntensity = 0.0 — pass визуально прозрачен.
 * uIntensity = 1.0 — сильный удар: tearing, horizontal offset и chromatic aberration.
 */
const DamageGlitchShader = {
  name: 'DamageGlitchShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(320, 180) },
    uTime: { value: 0.0 },
    uIntensity: { value: 0.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uIntensity;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      float amount = clamp(uIntensity, 0.0, 1.0);
      vec2 uv = vUv;

      // Номер виртуальной строки. Важно использовать low-res buffer, а не CSS pixels.
      float row = floor(uv.y * uResolution.y);
      float frame = floor(uTime * 28.0);

      // Редкие горизонтальные «разрывы» кадра: строка получает сильный сдвиг.
      float lineNoise = hash12(vec2(row * 0.071, frame));
      float tearMask = step(0.86, lineNoise) * amount;
      float tearOffset = (hash12(vec2(row, frame + 17.0)) - 0.5) * 0.095 * tearMask;

      // Мелкая синусоидальная деформация, как у пережёванной ленты.
      float wave = sin(uv.y * 95.0 + uTime * 39.0) * 0.0042 * amount;

      // Иногда весь кадр слегка катится по вертикали.
      float verticalRoll = (hash12(vec2(frame, 91.7)) - 0.5) * 0.010 * amount;

      vec2 baseUv = uv + vec2(tearOffset + wave, verticalRoll);
      baseUv = clamp(baseUv, vec2(0.001), vec2(0.999));

      // Chromatic aberration: каналы читаются с разных X-координат.
      float chroma = (0.0025 + tearMask * 0.011 + abs(wave) * 0.75) * amount;
      vec2 redUv = clamp(baseUv + vec2(chroma, 0.0), vec2(0.001), vec2(0.999));
      vec2 greenUv = baseUv;
      vec2 blueUv = clamp(baseUv - vec2(chroma, 0.0), vec2(0.001), vec2(0.999));

      vec4 r = texture2D(tDiffuse, redUv);
      vec4 g = texture2D(tDiffuse, greenUv);
      vec4 b = texture2D(tDiffuse, blueUv);

      vec3 color = vec3(r.r, g.g, b.b);

      // Однокадровые красные/белые scanline-царапины при сильном ударе.
      float scratch = step(0.987, hash12(vec2(row * 2.13, floor(uTime * 60.0)))) * amount;
      color += vec3(0.55, 0.06, 0.12) * scratch * (0.35 + amount * 0.4);

      // Лёгкий болезненный красный сдвиг, но без полного UI flash.
      color.r += 0.075 * amount;
      color.gb *= 1.0 - 0.06 * amount;

      gl_FragColor = vec4(color, g.a);
    }
  `,
};

export class Engine {
  constructor(mountElement) {
    this.mountElement = mountElement;
    this.scene = new THREE.Scene();
    // МИСТИЧЕСКОЕ НЕБО: глубокий индиго. Фон ОБЯЗАН совпадать с цветом тумана —
    // в открытом мире это «небо», любое расхождение даёт шов на горизонте.
    this.scene.background = new THREE.Color(0x2a1545);
    // Туман мягкий (0.02, was 0.043): мир читается на десятки метров дальше,
    // дымка обволакивает, а не съедает глаза. Дальность безопасна: окно
    // стриминга расширено до 7x7 (см. ChunkManager, radius 3).
    this.scene.fog = new THREE.FogExp2(0x2a1545, 0.02);

    // far 90 -> 150: radius 3 гарантирует минимум 160 м загруженной земли,
    // а туману 0.02 на 150 м хватает, чтобы скрыть кромку (просвет ~0.01%).
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.06, 150);
    this.camera.position.set(0, 2.4, 5.4);

    // antialias:false важнее любого пост-эффекта: края обязаны быть резкими и ломаными.
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ACES вместо NoToneMapping: сказочный свет яркий (Hemisphere 3.0+), и без
    // тонмаппинга светлые склоны клиппались бы в белый. ACES мягко скругляет
    // хайлайты — «инди-ремастер», а не пересвет. Применяется в материалах ДО
    // нашего ручного sRGB-прохода, конвейер палитры не тронут.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = false;
    this.renderer.domElement.setAttribute('aria-label', 'Игровой рендер Зеркальной Тюрьмы');
    // Canvas должен получать фокус в StackBlitz/iframe, иначе WASD остаётся у
    // оболочки редактора. Player.js фокусирует именно этот элемент по клику.
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.style.outline = 'none';
    this.renderer.domElement.style.imageRendering = 'pixelated';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.mountElement.appendChild(this.renderer.domElement);

    // Виртуальное разрешение render buffer'а (HD-ретро). Обновляется в resize().
    this.renderResolution = new THREE.Vector2(640, 360);
    // Пресет качества по умолчанию — бывшее жёстко зашитое «/1.5, 360..720».
    this._quality = { div: 1.5, minH: 360, maxH: 720, ssao: true, bloom: true };

    // Post-processing создаём до первого resize(), чтобы composer сразу получил
    // правильный размер виртуального буфера.
    this._setupPostProcessing();

    this.physicsWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -24, 0),
      allowSleep: true,
    });
    this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
    this.physicsWorld.solver.iterations = 10;
    this.physicsWorld.solver.tolerance = 0.001;

    this.physicsMaterials = {
      stone: new CANNON.Material('cold-stone'),
      flesh: new CANNON.Material('unreliable-flesh'),
      spirit: new CANNON.Material('unreliable-spirit'),
      player: new CANNON.Material('slippery-player'),
    };

    this.physicsWorld.defaultContactMaterial.friction = 0.35;
    this.physicsWorld.defaultContactMaterial.restitution = 0;
    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.physicsMaterials.flesh, this.physicsMaterials.stone, {
        friction: 0.36,
        restitution: 0,
        contactEquationStiffness: 1e8,
        contactEquationRelaxation: 3,
      }),
    );
    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.physicsMaterials.flesh, this.physicsMaterials.flesh, {
        friction: 0.1,
        restitution: 0,
      }),
    );
    // ДОБАВЛЕНО: Правило для игрока. Нулевое трение о камень, чтобы WASD работал нормально.
    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.physicsMaterials.player, this.physicsMaterials.stone, {
        friction: 0.0,
        restitution: 0,
      }),
    );

    this.fixedStep = 1 / 60;
    this.elapsed = 0;
    this._rayResult = new CANNON.RaycastResult();

    // Аналитический запрос высоты рельефа: (x, z) -> y. Устанавливается
    // ChunkManager'ом при создании открытого мира и снимается в его dispose().
    //
    // ЗАЧЕМ: у cannon-es есть редкий (~0.2-1.5% лучей), но воспроизводимый
    // промах Ray vs Heightfield в сантиметровой полосе вдоль рёбер триангуляции
    // (контакты тел при этом безупречны). Для ground-check'а прыжка это значит
    // «игрок стоит на ребре — земля не найдена». raycastWorld при промахе
    // сверяется с аналитическим рельефом и возвращает синтетический хит.
    this.terrainQuery = null;
    this._terrainRayResult = new CANNON.RaycastResult();

    // --- SANITY-ЭФФЕКТ (механика Безумия) ---
    // Базовый FOV запоминаем из камеры, цвета тумана захватываются лениво при
    // первом вызове setSanityEffect (к тому моменту World уже настроил туман).
    this._sanityBaseFov = this.camera.fov;
    this._sanityGlitchFloor = 0; // постоянная VHS-дрожь при низком рассудке
    this._fogBaseColor = new THREE.Color(0x2a1545); // ленивый захват уточнит
    this._fogMadnessColor = new THREE.Color(0x8f1b34); // безумие: небо наливается малиновой кровью
    this._fogColorCaptured = false;

    // --- ФИКС SSAO-КВАДРАТОВ ВОКРУГ ПРОЗРАЧНОГО ---
    // Переиспользуемый список объектов, скрытых на время SSAO-пасса.
    this._ssaoHiddenObjects = [];
    // Предсозданный колбэк traverse: ноль замыканий на кадр.
    this._ssaoGhostCollector = (object) => {
      if (!object.visible) return;
      const material = object.material;
      if (!material) return;
      const isGhost = object.isSprite || object.isPoints ||
        (Array.isArray(material) ? material.some(isTransparentMaterial) : material.transparent === true);
      if (isGhost) {
        object.visible = false;
        this._ssaoHiddenObjects.push(object);
      }
    };
    this._resize = this.resize.bind(this);
    window.addEventListener('resize', this._resize);
    this.resize();
  }

  /**
   * Делает CanvasTexture, где каждый texel — настоящий пиксель. Все procedural
   * текстуры проекта проходят через эту функцию, поэтому фильтрация нигде не
   * «размазывает» камень, ржавчину или шахматные клетки.
   */
  createPixelTexture(width, height, paint, { repeat = false } = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: true });
    context.imageSmoothingEnabled = false;
    paint(context, width, height);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    if (repeat) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
    }
    texture.needsUpdate = true;
    return texture;
  }

  /**
   * Эмуляция PS1 Vertex Snapping / Jitter.
   *
   * Здесь больше нет affine texture mapping. Он специально удалён, потому что
   * деление UV на W нестабильно, когда треугольник пересекает near clipping plane:
   * W может стать <= 0, UV улетают в бесконечность, а экран превращается в кашу.
   */
  applyPS1Effect(material) {
    if (!material || material.isSpriteMaterial) return; // Спрайты/туман не трогаем, чтобы не сломать billboard.
    if (material.userData.ps1EffectApplied) return;
    material.userData.ps1EffectApplied = true;

    const previousOnBeforeCompile = material.onBeforeCompile;
    const previousCustomProgramCacheKey = material.customProgramCacheKey?.bind(material);

    material.onBeforeCompile = (shader, renderer) => {
      previousOnBeforeCompile?.call(material, shader, renderer);

      // Важно: сохраняем USE_BATCHING/USE_INSTANCING из оригинального three.js chunk.
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        /* glsl */`
        vec4 mvPosition = vec4(transformed, 1.0);

        #ifdef USE_BATCHING
          mvPosition = batchingMatrix * mvPosition;
        #endif

        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif

        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;

        // PS1 Vertex Snapping / Jitter.
        // HD-РЕТРО: сетка 320 (was 120, тюнилось под 270p). На 360-720p прежнее
        // значение давало 5-6-пиксельные скачки — «пьяную» геометрию. Теперь
        // дрожь субтильная: характер PSX остался, мыло и тряска ушли.
        float ps1JitterGrid = 320.0;
        gl_Position.xyz /= gl_Position.w;
        gl_Position.xy = floor(gl_Position.xy * ps1JitterGrid) / ps1JitterGrid;
        gl_Position.xyz *= gl_Position.w;
        `,
      );
    };

    material.customProgramCacheKey = () => {
      const previousKey = previousCustomProgramCacheKey ? previousCustomProgramCacheKey() : '';
      return `${previousKey}|ps1-jitter-hd-v3`;
    };

    material.needsUpdate = true;
  }

  /** Add a non-moving Cannon box. `size` is full size, not half extents. */
  addStaticBox(position, size, options = {}) {
    const p = this._asVector(position);
    const s = this._asVector(size);
    const body = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.STATIC,
      material: options.material ?? this.physicsMaterials.stone,
      collisionFilterGroup: options.group ?? CollisionGroups.WORLD,
      collisionFilterMask:
        options.mask ??
        (CollisionGroups.PLAYER | CollisionGroups.ENEMY | CollisionGroups.PROJECTILE),
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(s.x / 2, s.y / 2, s.z / 2)));
    body.position.set(p.x, p.y, p.z);
    this.physicsWorld.addBody(body);
    return body;
  }

  /**
   * Ground tests deliberately only see WORLD bodies. The player's own sphere
   * and the guard cannot convince a jump controller that it is standing on air.
   */
  raycastWorld(from, to) {
    const origin = this._asVector(from);
    const destination = this._asVector(to);
    this._rayResult.reset();
    const hit = this.physicsWorld.raycastClosest(
      new CANNON.Vec3(origin.x, origin.y, origin.z),
      new CANNON.Vec3(destination.x, destination.y, destination.z),
      {
        collisionFilterMask: CollisionGroups.WORLD,
        skipBackfaces: false,
      },
      this._rayResult,
    );
    if (hit) return this._rayResult;

    // Fallback на аналитический рельеф (см. комментарий у this.terrainQuery).
    if (this.terrainQuery) return this._raycastTerrainFallback(origin, destination);
    return null;
  }

  /**
   * Аналитическое пересечение отрезка с процедурным рельефом.
   * Вызывается ТОЛЬКО когда cannon-raycast промахнулся (<1% случаев), поэтому
   * цена восьми семплов шума здесь несущественна. Без аллокаций: результат
   * пишется в переиспользуемый this._terrainRayResult.
   */
  _raycastTerrainFallback(origin, destination) {
    const query = this.terrainQuery;
    const dx = destination.x - origin.x;
    const dy = destination.y - origin.y;
    const dz = destination.z - origin.z;

    // Старт под поверхностью — молчим, как промолчал бы и cannon.
    if (origin.y - query(origin.x, origin.z) < 0) return null;

    // Грубый марш по отрезку: ищем первый интервал, где луч ушёл под землю.
    const steps = 8;
    let previousT = 0;
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const sampleY = origin.y + dy * t;
      if (sampleY - query(origin.x + dx * t, origin.z + dz * t) < 0) {
        // Уточняем точку входа бисекцией до сантиметров.
        let lo = previousT;
        let hi = t;
        for (let k = 0; k < 5; k += 1) {
          const mid = (lo + hi) * 0.5;
          const midAbove = origin.y + dy * mid - query(origin.x + dx * mid, origin.z + dz * mid);
          if (midAbove >= 0) lo = mid;
          else hi = mid;
        }
        const hitT = (lo + hi) * 0.5;
        const px = origin.x + dx * hitT;
        const pz = origin.z + dz * hitT;
        const py = query(px, pz);

        const result = this._terrainRayResult;
        result.reset();
        result.hasHit = true;
        result.hitPointWorld.set(px, py, pz);
        // Нормаль поверхности центральными разностями той же функции высоты.
        const d = 0.25;
        result.hitNormalWorld.set(
          query(px - d, pz) - query(px + d, pz),
          2 * d,
          query(px, pz - d) - query(px, pz + d),
        );
        result.hitNormalWorld.normalize();
        result.distance = Math.sqrt(
          (px - origin.x) ** 2 + (py - origin.y) ** 2 + (pz - origin.z) ** 2,
        );
        return result;
      }
      previousT = t;
    }
    return null;
  }

  step(deltaSeconds) {
    const safeDelta = Math.min(Math.max(deltaSeconds, 0), 0.09);
    this.physicsWorld.step(this.fixedStep, safeDelta, 5);
    this.elapsed += safeDelta;

    // Глитч зависит от времени даже при нулевой intensity: это не меняет картинку,
    // но при ударе фаза уже будет живой и не будет стартовать одинаково каждый раз.
    this.damageGlitchPass.uniforms.uTime.value = this.elapsed;
  }

  /**
   * Связь Player.hurtFlash -> shader uniform.
   * Вызывай из main.js каждый кадр перед render():
   *   engine.setDamageGlitchFromHurtFlash(player.hurtFlash, 0.18);
   */
  setDamageGlitchFromHurtFlash(hurtFlash, maxHurtFlash = 0.18) {
    const normalized = THREE.MathUtils.clamp(hurtFlash / Math.max(0.0001, maxHurtFlash), 0, 1);

    // Нелинейная кривая: первые кадры удара резкие, хвост быстро затухает.
    // «Пол» от безумия: при низком sanity кадр дрожит даже без урона.
    const intensity = Math.max(Math.pow(normalized, 0.72), this._sanityGlitchFloor);
    this.damageGlitchPass.uniforms.uIntensity.value = intensity;
    // CRT: удар разламывает цвета по краям стекла (хроматический всплеск).
    if (this.crtLensPass) {
      this.crtLensPass.uniforms.uAberr.value = this._crtBaseAberr + intensity * 0.012;
    }
  }

  /** Ручной setter полезен для катсцен/боссов: engine.setDamageGlitchAmount(1). */
  setDamageGlitchAmount(intensity) {
    this.damageGlitchPass.uniforms.uIntensity.value = THREE.MathUtils.clamp(intensity, 0, 1);
  }

  /**
   * МЕХАНИКА БЕЗУМИЯ. Вызывается из main.js каждый кадр: engine.setSanityEffect(player.sanity).
   *
   * sanity >= 50 — мир нормален (эффект полностью выключен, ноль лишней работы).
   * sanity -> 0 — реальность плывёт:
   *   - FOV ползёт от базовых 62 к 110 (рыбий глаз, «мир слишком широк для глаз»);
   *   - ядовитый туман наливается кровавым багрянцем;
   *   - DamageGlitch получает постоянный «пол» интенсивности — лёгкая VHS-дрожь
   *     не прекращается, даже когда игрока никто не бьёт.
   *
   * Оптимизация: FOV движется плавным демпфером и updateProjectionMatrix()
   * вызывается ТОЛЬКО пока значение реально меняется; цвета смешиваются в
   * заранее созданных THREE.Color — ноль аллокаций на кадр.
   */
  setSanityEffect(sanity) {
    // 0 при sanity >= 50, 1 при sanity <= 0.
    const madness = THREE.MathUtils.clamp((50 - sanity) / 50, 0, 1);

    // Ленивый захват авторского цвета тумана (его настраивает World/ChunkManager).
    if (!this._fogColorCaptured && this.scene.fog) {
      this._fogBaseColor.copy(this.scene.fog.color);
      this._fogColorCaptured = true;
    }

    // FOV: плавный ход к цели, чтобы съеденный гриб не «щёлкал» перспективой.
    const targetFov = this._sanityBaseFov + (110 - this._sanityBaseFov) * madness;
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov += (targetFov - this.camera.fov) * 0.065;
      this.camera.updateProjectionMatrix();
    }

    // Туман (и небо — оно обязано совпадать с туманом, иначе виден горизонт-шов).
    if (this.scene.fog && this._fogColorCaptured) {
      this.scene.fog.color.lerpColors(this._fogBaseColor, this._fogMadnessColor, madness);
      if (this.scene.background && this.scene.background.isColor) {
        this.scene.background.copy(this.scene.fog.color);
      }
    }

    // Постоянная фоновая дрожь кадра при безумии (учитывается в
    // setDamageGlitchFromHurtFlash как нижний предел интенсивности).
    this._sanityGlitchFloor = madness * 0.16;
  }

  render() {
    // Теперь кадр идёт через RenderPass + ShaderPass'ы, а не напрямую renderer.render().
    if (this.crtLensPass && this.crtLensPass.enabled) {
      this.crtLensPass.uniforms.uTime.value = (performance.now() % 100000) * 0.001;
    }
    this.composer.render();
  }

  /**
   * ФИКС SSAO (Шаг 3): скрыть «призраков» — все transparent-материалы,
   * Sprite и Points — на время depth/normal-рендера SSAOPass.
   *
   * ПОЧЕМУ НЕ alphaTest/depthWrite: я проверил исходник SSAOPass (three r185,
   * строка 287) — глубина и нормали рендерятся через _renderOverride с
   * подменой ВСЕХ материалов сцены на MeshNormalMaterial. Override-материал
   * игнорирует alphaTest/depthWrite/opacity оригинала, поэтому спрайт тумана
   * честно печатает в depth-текстуру сплошной квад — отсюда чёрные квадраты.
   *
   * ПОЧЕМУ НЕ слои (Layer 1): слои требуют ручной разметки КАЖДОГО прозрачного
   * объекта, а у нас они рождаются в рантайме десятками (искры удара, ауры
   * снарядов, wisp-туман, пиксельные тени NPC). Один забытый layers.set(1) —
   * и артефакт вернулся. Вместо этого — автоматический сбор по признаку
   * material.transparent прямо перед пассом: O(объекты сцены) на кадр
   * (микросекунды против миллисекунд рендера), ноль аллокаций (переиспользуемый
   * массив + предсозданный колбэк), ноль ручного сопровождения.
   */
  _hideGhostsForSSAO() {
    this._ssaoHiddenObjects.length = 0;
    this.scene.traverse(this._ssaoGhostCollector);
  }

  _restoreGhostsAfterSSAO() {
    const hidden = this._ssaoHiddenObjects;
    for (let i = 0; i < hidden.length; i += 1) hidden[i].visible = true;
    hidden.length = 0;
  }

  resize() {
    const viewportWidth = Math.max(1, window.innerWidth);
    const viewportHeight = Math.max(1, window.innerHeight);
    const aspect = viewportWidth / viewportHeight;

    // HD-РЕТРО: внутреннее разрешение поднято с ~270p до 360..720p (пресет
    // качества может сдвинуть рамки — см. setVisualQuality).
    const q = this._quality ?? { div: 1.5, minH: 360, maxH: 720 };
    const virtualHeight = Math.max(q.minH, Math.min(q.maxH, Math.floor(viewportHeight / q.div)));
    const virtualWidth = Math.max(640, Math.round(virtualHeight * aspect));

    this.renderResolution.set(virtualWidth, virtualHeight);

    this.renderer.setSize(virtualWidth, virtualHeight, false);
    // composer.setSize() сам вызывает setSize() у КАЖДОГО pass'а, включая
    // SSAOPass (depth/normal/ssao targets) и UnrealBloomPass (mip-пирамида блюра).
    // Отдельно их ресайзить не нужно.
    this.composer.setSize(virtualWidth, virtualHeight);

    this.damageGlitchPass.uniforms.uResolution.value.copy(this.renderResolution);
    this.paletteDitherPass.uniforms.uResolution.value.copy(this.renderResolution);
    if (this.crtLensPass) this.crtLensPass.uniforms.uResolution.value.copy(this.renderResolution);

    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    window.removeEventListener('resize', this._resize);
    this.composer?.dispose();
    this.renderer.dispose();
  }

  _setupPostProcessing() {
    // Собственный render target вместо дефолтного HalfFloat: нам нужны грубые
    // 8-bit буферы и nearest sampling, чтобы post-chain не сглаживал low-res кадр.
    // ВАЖНО: colorSpace здесь НЕ задаём. Промежуточные буферы должны оставаться
    // линейными; Linear -> sRGB conversion выполняется только в последнем shader pass.
    const postTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    postTarget.texture.name = 'PS1.PostProcessTarget';

    this.composer = new EffectComposer(this.renderer, postTarget);
    this.composer.setPixelRatio(1);

    // ------------------------------------------------------------------
    // ПОРЯДОК СТРОГИЙ: RenderPass -> SSAO -> Bloom -> Glitch -> Dither.
    // SSAO обязан идти до glitch/dither: он читает depth/normals реальной сцены,
    // а glitch двигает пиксели — после него depth-согласованности уже нет.
    // Bloom до dither'а: свечение должно пройти через квантование палитры,
    // иначе получим "чистый" современный градиент поверх ретро-шахматки.
    // ------------------------------------------------------------------

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // ШАГ 2: SSAO — сразу после RenderPass.
    this.ssaoPass = new SSAOPass(
      this.scene,
      this.camera,
      this.renderResolution.x,
      this.renderResolution.y,
    );
    this.ssaoPass.output = SSAOPass.OUTPUT.Default;
    // Радиус в view-space юнитах. Небольшой: нам нужны контактные тени в стыках
    // пола и стен, а не размазанное глобальное затемнение всей комнаты.
    this.ssaoPass.kernelRadius = 0.55;
    // min/max нормализованы к диапазону near..far (far = 90). Узкое окно среза
    // отсекает self-occlusion на low-poly гранях и «ореолы» на дальних объектах.
    this.ssaoPass.minDistance = 0.0006; // ~5.4 см в мировых координатах
    this.ssaoPass.maxDistance = 0.025;  // ~2.25 м
    this._tuneSSAOForPSX(this.ssaoPass);

    // ФИКС SSAO-КВАДРАТОВ: оборачиваем render() пасса. Beauty-картинку SSAO
    // берёт из readBuffer (уже отрисованного RenderPass'ом СО всеми спрайтами),
    // сам он рендерит сцену только один раз — depth/normal с override-материалом.
    // Прячем прозрачное ровно на этот рендер: туман/тени в кадре остаются,
    // но в depth-буфер SSAO больше не попадают. Фиксированная сигнатура —
    // без rest-аргументов, чтобы не аллоцировать массив каждый кадр.
    const ssaoRenderOriginal = this.ssaoPass.render.bind(this.ssaoPass);
    this.ssaoPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      this._hideGhostsForSSAO();
      ssaoRenderOriginal(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      this._restoreGhostsAfterSSAO();
    };

    this.composer.addPass(this.ssaoPass);

    // ШАГ 3: Bloom — после SSAO, ДО glitch и dither.
    // Threshold 0.85 в ЛИНЕЙНОМ пространстве — это очень яркий порог (~0.94 в sRGB):
    // светиться будут только emissive-грибы и снаряды заклинаний, но не стены.
    // Требование к материалам: у светящихся объектов ставь emissiveIntensity >= 1.2,
    // чтобы они гарантированно пробивали порог даже сквозь туман.
    this.bloomPass = new UnrealBloomPass(
      this.renderResolution.clone(),
      0.95,  // strength: мягче — на 720p ореол больше не «теряется в пикселях»
      0.55,  // radius: шире и нежнее, сказочное сияние вместо жирного пятна
      0.9,   // threshold: при ярком Hemisphere 3.0 порог ниже 0.9 заставил бы
             // светиться целые склоны; 0.9 оставляет свечение грибам/зеркалам
    );
    this.composer.addPass(this.bloomPass);

    // Damage glitch теперь идёт ПОСЛЕ ssao+bloom: он искажает уже «освещённый»
    // кадр целиком, поэтому при ударе рвётся и свечение магии — это правильный VHS-лук.
    this.damageGlitchPass = new ShaderPass(DamageGlitchShader);
    this.damageGlitchPass.material.name = 'DamageGlitchPassMaterial';
    this.composer.addPass(this.damageGlitchPass);

    // CRT-LENS после глитча, но ДО палитры: фишай изгибает уже «рвущийся»
    // кадр, а dither-палитра остаётся самым последним ретро-штрихом.
    this.crtLensPass = new ShaderPass(CRLensShaderDef);
    this.crtLensPass.material.name = 'CRLensPassMaterial';
    this.composer.addPass(this.crtLensPass);
    this._crtBaseAberr = CRLensShaderDef.uniforms.uAberr.value;

    // Последний pass: Grimdark grading (linear) -> Linear -> sRGB, затем палитра + dithering.
    this.paletteDitherPass = new ShaderPass(PS1PaletteDitherShader);
    this.paletteDitherPass.material.name = 'PS1PaletteDitherPassMaterial';
    this.composer.addPass(this.paletteDitherPass);
  }

  /** Настройки графики из меню: CRT-линза (фишай/сканлайны) вкл/выкл. */
  setCRTLens(enabled) {
    if (this.crtLensPass) this.crtLensPass.enabled = !!enabled;
  }

  /**
   * Пресеты качества для слабых машин. low гасит SSAO и Bloom (самые жирные
   * проходы) и роняет внутреннее разрешение; high наоборот поднимает потолок.
   */
  setVisualQuality(mode) {
    const preset = {
      low: { div: 2.1, minH: 300, maxH: 540, ssao: false, bloom: false },
      medium: { div: 1.5, minH: 360, maxH: 720, ssao: true, bloom: true },
      high: { div: 1.2, minH: 540, maxH: 900, ssao: true, bloom: true },
    }[mode] ?? null;
    if (!preset) return;
    this._quality = preset;
    if (this.ssaoPass) this.ssaoPass.enabled = preset.ssao;
    if (this.bloomPass) this.bloomPass.enabled = preset.bloom;
    this.resize();
  }

  /**
   * Донастройка SSAOPass под PSX-эстетику. У SSAOPass нет публичных ручек
   * «intensity» и «disable blur», поэтому аккуратно патчим его внутренние
   * материалы ДО первой компиляции. Оба патча защищены проверками includes():
   * если в будущей версии three.js шейдеры перепишут, мы просто получим
   * стандартный SSAO + console.warn, а не сломанный рендер.
   */
  _tuneSSAOForPSX(ssaoPass) {
    // 1) ОТКЛЮЧАЕМ BLUR. Стандартный SSAOBlurShader усредняет 9 texel'ей —
    // на буфере 320x180 это превращает AO в мыло и убивает пиксельную резкость.
    // Заменяем blur на passthrough: AO остаётся сырым и зернистым, а его шум
    // дальше «поедается» Bayer-dithering'ом — выглядит как родная PS1-грязь.
    ssaoPass.blurMaterial.fragmentShader = /* glsl */`
      uniform sampler2D tDiffuse;
      varying vec2 vUv;

      void main() {
        gl_FragColor = texture2D(tDiffuse, vUv);
      }
    `;
    ssaoPass.blurMaterial.needsUpdate = true;

    // 2) ИНТЕНСИВНОСТЬ. Усиливаем затемнение через pow(): углы шахматного пола
    // и стыки стен становятся по-настоящему «грязными», при этом открытые
    // поверхности почти не темнеют (pow не трогает значения около 1.0).
    const occlusionLine = 'vec3( 1.0 - occlusion )';
    if (ssaoPass.ssaoMaterial.fragmentShader.includes(occlusionLine)) {
      ssaoPass.ssaoMaterial.defines.PSX_AO_POWER = '1.6';
      ssaoPass.ssaoMaterial.fragmentShader = ssaoPass.ssaoMaterial.fragmentShader.replace(
        occlusionLine,
        'vec3( pow( clamp( 1.0 - occlusion, 0.0, 1.0 ), PSX_AO_POWER ) )',
      );
      ssaoPass.ssaoMaterial.needsUpdate = true;
    } else {
      console.warn(
        '[Engine] SSAOShader изменился в этой версии three.js: intensity-патч пропущен, используется стандартная сила AO.',
      );
    }
  }

  _asVector(value) {
    if (Array.isArray(value)) {
      return { x: value[0], y: value[1], z: value[2] };
    }
    return value;
  }
}

/** Хелпер для мульти-материалов в сборщике «призраков» SSAO. */
function isTransparentMaterial(material) {
  return material.transparent === true;
}
