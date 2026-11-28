// FILE: src/Springs.js
// П.4 «КАРТИНКА»: вторичное движение на пружинах.
//
// Полуявная интеграция демпфированной пружины (стабильна при любом delta
// главного цикла до 50 мс, взрываться не умеет). Одна пара (x, z) — для
// наклонов шляп, плащей, инерции рук. Импульс приходит снаружи (разворот,
// удар по земле, старт бега), дальше объект сам «дожимает» инерцию овершутом —
// тот самый живой отклик, который отличает анимацию на ключах от дешёвой.

export class Spring2 {
  /**
   * @param {number} stiffness жёсткость (больше → быстрее возврат к покою)
   * @param {number} damping   демпфирование (больше → меньше овершут)
   */
  constructor(stiffness = 110, damping = 10) {
    this.k = stiffness;
    this.d = damping;
    this.x = 0; this.z = 0;      // отклонение от покоя
    this.vx = 0; this.vz = 0;    // скорость отклонения
  }

  /** Внешний пинок (угловая скорость разворота, удар приземления...). */
  impulse(vx, vz = 0) {
    this.vx += vx;
    this.vz += vz;
  }

  /** Один шаг. Возвращает текущее отклонение [x, z] (без аллокаций — в this). */
  update(delta) {
    const dt = Math.min(delta, 0.05);
    const ax = -this.k * this.x - this.d * this.vx;
    const az = -this.k * this.z - this.d * this.vz;
    this.vx += ax * dt;
    this.vz += az * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    return this;
  }
}
