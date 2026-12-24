/** 一堆黏土球：會掉、會互相推擠、慢慢停下來。扭蛋機和電池罐共用。 */
export type Ball = { x: number; y: number; vx: number; vy: number; r: number; shape: string; turn: number; /** 還沒掉進來 */ wait?: number };
export type Box = (ball: Ball) => void;
/** 走一小步。wall 把跑出去的球推回來；回傳這一步最用力的一次碰撞，拿來配聲音。 */
export function tumble(balls: Ball[], step: number, wall: Box, pull = 1500, sway = 0) {
  let hit = 0;
  const parts = 3, dt = Math.min(.033, step) / parts;
  for (let n = 0; n < parts; n += 1) {
    for (const ball of balls) {
      if (ball.wait && (ball.wait -= dt) > 0) continue;
      ball.vy += pull * dt; ball.vx += sway * dt;
      ball.vx *= .996; ball.vy *= .996;
      ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.turn += ball.vx / ball.r * dt;
    }
    for (let i = 0; i < balls.length; i += 1) for (let j = i + 1; j < balls.length; j += 1) {
      const a = balls[i], b = balls[j];
      if (a.wait! > 0 || b.wait! > 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, near = a.r + b.r, far = Math.hypot(dx, dy) || .01;
      if (far >= near) continue;
      const nx = dx / far, ny = dy / far, push = (near - far) * .5, speed = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      if (speed < 0) { const kick = speed * .56; a.vx += kick * nx; a.vy += kick * ny; b.vx -= kick * nx; b.vy -= kick * ny; hit = Math.max(hit, -speed); }
    }
    for (const ball of balls) if (!(ball.wait! > 0)) wall(ball);
  }
  return hit;
}
/** 碰到面：n 是面朝裡的方向，deep 是卡進去多深。 */
export function bounce(ball: Ball, nx: number, ny: number, deep: number, spring = .24) {
  ball.x += nx * deep; ball.y += ny * deep;
  const speed = ball.vx * nx + ball.vy * ny;
  if (speed < 0) { ball.vx -= speed * (1 + spring) * nx; ball.vy -= speed * (1 + spring) * ny; ball.vx *= .97; }
}
export const moving = (balls: Ball[]) => balls.some(ball => ball.wait! > 0 || Math.hypot(ball.vx, ball.vy) > 14);
