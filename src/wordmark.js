// ---------------------------------------------------------------------------
// wordmark.js — the OpsForge badge on every picture OpsForge publishes
// ---------------------------------------------------------------------------
// The corner of a mod.io card is where OpsForge gets its only credit, so the
// same wordmark goes on a map's thumbnail, a scenario's picture and a player
// skin's, whether OpsForge drew the picture or somebody chose their own.
//
// Canvas 2D only, no three.js: the scenario forms import this and are tested
// headless.
// ---------------------------------------------------------------------------

/**
 * The top bar's own wordmark — "Ops" in the editor's body colour, "Forge" in
 * its accent gold, both in Barlow Condensed bold, matching `.brand` in
 * `index.html` — stamped bottom right of a picture `w` by `h`, in a drop
 * shadow dark enough to read over a bright picture and light enough not to
 * fight a dark one.
 */
export function drawWordmark(ctx, w, h) {
  const size = Math.round(h * 0.05);
  const pad = Math.round(h * 0.035);
  const font = (style) => `${style} ${size}px "Barlow Condensed","Arial Narrow",sans-serif`;

  ctx.font = font('700');
  const opsWidth = ctx.measureText('Ops').width;
  const forgeWidth = ctx.measureText('Forge').width;
  const x = w - pad - opsWidth - forgeWidth;
  const y = h - pad;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = size * 0.25;
  ctx.fillStyle = '#D6E3EB';
  ctx.fillText('Ops', x, y);
  ctx.fillStyle = '#E8C547';
  ctx.fillText('Forge', x + opsWidth, y);
  ctx.shadowBlur = 0;
}

/**
 * A copy of `source` (a canvas, image or bitmap) at `w` by `h` with the
 * wordmark on it, as a PNG blob. Used where the picture is a render somebody
 * else drew, such as the skin preview.
 */
export function wordmarkedBlob(source, w = 1280, h = 720) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, w, h);
  drawWordmark(ctx, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
