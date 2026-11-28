// FILE: src/world/geo.js
// ГЕОМЕТРИЧЕСКИЙ КИТ ОКРУЖЕНИЯ.
//
// Пропсы мира (грибы, скалы, деревья, шестерни...) рисуются InstancedMesh'ами:
// один материал + одна геометрия = один draw call на сотню экземпляров. Чтобы
// при этом модель была многоцветной и детальной, Geo сливает десятки
// примитивов в ОДНУ BufferGeometry с вертексными цветами:
//
//   - каждый примитив несёт свой цвет / вертикальный градиент;
//   - каждая грань получает лёгкий случайный сдвиг яркости («шум граней») —
//     дешёвая PS1-фактура без единой текстуры;
//   - jitter сдвигает вершины по хэшу позиции: совпадающие вершины соседних
//     граней двигаются одинаково, поэтому щелей нет, а форма становится
//     «рубленой», органической;
//   - итог — неиндексированная геометрия с плоскими нормалями (flat shading).
//
// Все размеры задаются в ЕДИНИЧНОМ пространстве пропса (опора в y = 0) — разброс
// размеров делают per-instance матрицы в Chunk.js.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

/** Быстрый детерминированный хэш тройки чисел -> 0..1. */
function hash3(x, y, z) {
  let h = Math.imul(Math.round(x * 1000) | 0, 73856093)
    ^ Math.imul(Math.round(y * 1000) | 0, 19349663)
    ^ Math.imul(Math.round(z * 1000) | 0, 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export class Geo {
  /** @param {number} seed — сид детерминированного rand() (варианты одинаковы всегда). */
  constructor(seed = 1) {
    this._seed = (seed >>> 0) || 1;
    this.parts = [];
  }

  rand() {
    this._seed = (this._seed * 1664525 + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  /** Случайное в диапазоне [a, b). */
  range(a, b) {
    return a + (b - a) * this.rand();
  }

  /**
   * Добавить готовую геометрию.
   * opts: color (hex | [низ, верх]), pos, rot, scale, jitter (м), noise (0..1),
   *       dark (затемнение снизу 0..1: «грунтовая тень» у опоры).
   */
  add(geometry, opts = {}) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    // Градиент считается по ЛОКАЛЬНОЙ высоте примитива (до трансформа).
    g.computeBoundingBox();
    const y0 = g.boundingBox.min.y;
    const y1 = g.boundingBox.max.y;
    const localY = new Float32Array(g.attributes.position.count);
    for (let i = 0; i < localY.length; i += 1) {
      const y = g.attributes.position.getY(i);
      localY[i] = y1 > y0 ? (y - y0) / (y1 - y0) : 0.5;
    }

    const { pos = null, rot = null, scale = null } = opts;
    _p.set(pos?.[0] ?? 0, pos?.[1] ?? 0, pos?.[2] ?? 0);
    _e.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0);
    _q.setFromEuler(_e);
    if (typeof scale === 'number') _s.setScalar(scale);
    else _s.set(scale?.[0] ?? 1, scale?.[1] ?? 1, scale?.[2] ?? 1);
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);

    this.parts.push({ g, opts, localY });
    return this;
  }

  // ---------------------------------------------------------------------------
  // Примитивы — тонкие обёртки над THREE-геометриями.
  // ---------------------------------------------------------------------------

  box(w, h, d, opts) { return this.add(new THREE.BoxGeometry(w, h, d), opts); }

  cyl(rTop, rBottom, h, seg, opts) {
    return this.add(new THREE.CylinderGeometry(
      rTop, rBottom, h, seg, opts?.hseg ?? 1, opts?.open ?? false, opts?.thetaStart ?? 0, opts?.thetaLength ?? Math.PI * 2,
    ), opts);
  }

  cone(r, h, seg, opts) { return this.add(new THREE.ConeGeometry(r, h, seg, opts?.hseg ?? 1, opts?.open ?? false), opts); }

  ico(r, detail, opts) { return this.add(new THREE.IcosahedronGeometry(r, detail), opts); }

  oct(r, opts) { return this.add(new THREE.OctahedronGeometry(r, 0), opts); }

  dodeca(r, opts) { return this.add(new THREE.DodecahedronGeometry(r, 0), opts); }

  torus(R, r, radial, tubular, arc, opts) {
    return this.add(new THREE.TorusGeometry(R, r, radial, tubular, arc), opts);
  }

  /** Купол/сфера (части): phi — вокруг Y, theta — от макушки вниз. */
  sphere(r, ws, hs, opts = {}) {
    return this.add(new THREE.SphereGeometry(
      r, ws, hs, opts.phiStart ?? 0, opts.phiLength ?? Math.PI * 2, opts.thetaStart ?? 0, opts.thetaLength ?? Math.PI,
    ), opts);
  }

  /** Тело вращения по профилю [[r, y], ...] снизу вверх. */
  lathe(profile, seg, opts) {
    const points = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
    return this.add(new THREE.LatheGeometry(points, seg), opts);
  }

  /**
   * Цилиндр МЕЖДУ двумя точками (ветви, корни, рёбра, стебли).
   * a, b — [x, y, z]; r0 — радиус у a, r1 — у b.
   */
  segment(a, b, r0, r1, sides = 5, opts = {}) {
    const ax = a[0]; const ay = a[1]; const az = a[2];
    _dir.set(b[0] - ax, b[1] - ay, b[2] - az);
    const length = _dir.length() || 0.0001;
    _dir.divideScalar(length);
    const geometry = new THREE.CylinderGeometry(r1, r0, length, sides, 1, opts.open ?? false);
    geometry.translate(0, length / 2, 0);
    _q.setFromUnitVectors(_up, _dir);
    _m.makeRotationFromQuaternion(_q);
    geometry.applyMatrix4(_m);
    geometry.translate(ax, ay, az);
    const { pos, rot, scale, ...rest } = opts; // трансформ уже применён
    return this.add(geometry, rest);
  }

  /**
   * Ломаная «труба» по точкам: цепочка segment'ов с плавно меняющимся
   * радиусом (кривые стволы, щупальца, хвосты корней).
   */
  path(points, r0, r1, sides = 5, opts = {}) {
    const n = points.length - 1;
    for (let i = 0; i < n; i += 1) {
      const ra = r0 + (r1 - r0) * (i / n);
      const rb = r0 + (r1 - r0) * ((i + 1) / n);
      // Лёгкий нахлёст радиуса закрывает щели на изломах.
      this.segment(points[i], points[i + 1], ra * 1.04, rb, sides, opts);
    }
    return this;
  }

  /** Плоский контур [[x, y], ...], выдавленный по Z на depth (центрирован). */
  extrude(points, depth, opts) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geometry.translate(0, 0, -depth / 2);
    return this.add(geometry, opts);
  }

  /** Присоединить готовый Geo (под-сборку) с трансформом. */
  merge(other, opts = {}) {
    const g = other.build();
    return this.add(g, { ...opts, keepColors: true });
  }

  // ---------------------------------------------------------------------------
  // Сборка
  // ---------------------------------------------------------------------------

  /** Слить всё в одну неиндексированную геометрию с цветами и плоскими нормалями. */
  build() {
    let total = 0;
    for (const part of this.parts) total += part.g.attributes.position.count;
    const position = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const color = new Float32Array(total * 3);
    let offset = 0;

    for (const { g, opts, localY } of this.parts) {
      const P = g.attributes.position;
      const U = g.attributes.uv;
      const count = P.count;
      const jitter = opts.jitter ?? 0;
      const noise = opts.noise ?? 0.1;
      const dark = opts.dark ?? 0;
      const keep = opts.keepColors && g.attributes.color;
      const col = opts.color ?? 0xffffff;
      const isGrad = Array.isArray(col);
      if (!isGrad) _c.setHex(col);

      for (let i = 0; i < count; i += 1) {
        let x = P.getX(i); let y = P.getY(i); let z = P.getZ(i);
        if (jitter > 0) {
          x += (hash3(x, y, z) - 0.5) * 2 * jitter;
          y += (hash3(y, z, x) - 0.5) * 2 * jitter;
          z += (hash3(z, x, y) - 0.5) * 2 * jitter;
        }
        position[(offset + i) * 3] = x;
        position[(offset + i) * 3 + 1] = y;
        position[(offset + i) * 3 + 2] = z;
        uv[(offset + i) * 2] = U.getX(i);
        uv[(offset + i) * 2 + 1] = U.getY(i);
      }

      // Цвет — по ТРЕУГОЛЬНИКАМ: одна грань = один тон (фасеточный PS1-шум).
      // colorFn(x, y, z, t) -> hex | null: «пятна» (лишайник, ржавчина, пепел),
      // считается в центре грани, поэтому пятно ложится целыми фасетками.
      const colorFn = opts.colorFn ?? null;
      for (let t = 0; t < count; t += 3) {
        const shade = 1 + (this.rand() - 0.5) * 2 * noise;
        let patch = null;
        if (colorFn) {
          const o = (offset + t) * 3;
          const cx = (position[o] + position[o + 3] + position[o + 6]) / 3;
          const cy = (position[o + 1] + position[o + 4] + position[o + 7]) / 3;
          const cz = (position[o + 2] + position[o + 5] + position[o + 8]) / 3;
          patch = colorFn(cx, cy, cz, (localY[t] + localY[t + 1] + localY[t + 2]) / 3, hash3(cx, cy, cz));
        }
        for (let k = 0; k < 3; k += 1) {
          const i = t + k;
          if (patch !== null && patch !== undefined) {
            _c2.setHex(patch);
          } else if (keep) {
            _c2.fromBufferAttribute(g.attributes.color, i);
          } else if (isGrad) {
            _c.setHex(col[0]);
            _c2.setHex(col[1]);
            _c2.lerpColors(_c, _c2, localY[i]);
          } else {
            _c2.copy(_c);
          }
          let f = keep ? 1 : shade;
          if (dark > 0) f *= 1 - dark * (1 - Math.min(1, localY[i] * 1.6));
          color[(offset + i) * 3] = _c2.r * f;
          color[(offset + i) * 3 + 1] = _c2.g * f;
          color[(offset + i) * 3 + 2] = _c2.b * f;
        }
      }
      offset += count;
      g.dispose();
    }
    this.parts.length = 0;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.computeVertexNormals(); // неиндексированная => нормали граней
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/** Смешать два hex-цвета (t = 0 -> a, 1 -> b). */
export { hash3 };

export function mixHex(a, b, t) {
  _c.setHex(a);
  _c2.setHex(b);
  _c.lerp(_c2, t);
  return _c.getHex();
}
