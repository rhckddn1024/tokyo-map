/* 장소 표시를 한 장의 그림으로 그린다. 표시마다 화면 요소를 만들지 않아서 많아도 느려지지 않는다.
   list의 한 줄: { g: [위도, 경도], c: 종류, k: 이름, mark: [색, 글자] 또는 없음, low: 작게 그릴지 } */
window.Pins = L.Renderer.extend({
  options: { padding: 0.35, pane: 'pins' },
  initialize(options) { L.Renderer.prototype.initialize.call(this, options); this._layers = {}; this.list = []; this.stations = []; this.keep = []; this.hits = []; this.hidden = null; },
  _initContainer() { this._container = document.createElement('canvas'); this._ctx = this._container.getContext('2d'); },
  _destroyContainer() { cancelAnimationFrame(this._frame); this._container.remove(); delete this._container; delete this._ctx; },
  _onZoomEnd() { this._update(); },
  _updatePaths() {},
  _update() {
    if (this._map._animatingZoom && this._bounds) return;
    L.Renderer.prototype._update.call(this);
    const size = this._bounds.getSize(), dpr = Math.min(devicePixelRatio || 1, 2), box = this._container;
    L.DomUtil.setPosition(box, this._bounds.min);
    if (box.width !== size.x * dpr || box.height !== size.y * dpr) { box.width = size.x * dpr; box.height = size.y * dpr; box.style.width = `${size.x}px`; box.style.height = `${size.y}px`; }
    this.draw();
  },
  show(list) { this.list = list; this.later(); },
  later() { if (this._frame || !this._container) return; this._frame = requestAnimationFrame(() => { this._frame = 0; if (this._container) this.draw(); }); },
  recolor() { this._color = null; this._art = null; this.later(); },
  color(name) { this._style ??= getComputedStyle(document.documentElement); this._color ??= {}; return this._color[name] ??= this._style.getPropertyValue(`--${name}`).trim() || '#888'; },
  path(name) { this._path ??= {}; return this._path[name] ??= new Path2D(document.querySelector(`#i-${name} path`)?.getAttribute('d') ?? ''); },
  // 같은 모양은 한 번만 그려 두고 찍어 낸다
  art(pin, size) {
    const key = `${pin.mark ?? pin.c}/${size}`;
    this._art ??= new Map();
    if (this._art.has(key)) return this._art.get(key);
    const dpr = Math.min(devicePixelRatio || 1, 2), box = document.createElement('canvas'), full = size + 6;
    box.width = box.height = full * dpr;
    const c = box.getContext('2d'); c.scale(dpr, dpr); c.translate(full / 2, full / 2);
    const edge = size >= 24 ? 2 : size >= 14 ? 1.5 : 1;
    if (size >= 18) { c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = 3 * dpr; c.shadowOffsetY = dpr; }
    c.beginPath(); c.arc(0, 0, size / 2, 0, 7); c.fillStyle = this.color('panel'); c.fill(); c.shadowColor = 'transparent';
    c.beginPath(); c.arc(0, 0, size / 2 - edge, 0, 7); c.fillStyle = pin.mark ? pin.mark[0] : this.color(pin.c); c.fill();
    if (size >= 18) {
      if (pin.mark) { c.fillStyle = '#fff'; c.font = `800 ${(pin.mark[1].length > 1 ? 11 : 15) * size / 28}px "Pretendard Variable",Pretendard,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(pin.mark[1], 0, .5); }
      else { const s = size * .56 / 24; c.scale(s, s); c.translate(-12, -12); c.strokeStyle = this.color('pinink'); c.lineWidth = 2.1; c.lineCap = c.lineJoin = 'round'; c.stroke(this.path(pin.c)); }
    }
    const made = { box, full };
    this._art.set(key, made);
    return made;
  },
  width(text, font) { this._width ??= new Map(); const key = font + text; let w = this._width.get(key); if (w === undefined) { if (this._width.size > 6000) this._width.clear(); this._width.set(key, w = this._ctx.measureText(text).width); } return w; },
  draw() {
    const map = this._map, c = this._ctx, z = map.getZoom(), dpr = Math.min(devicePixelRatio || 1, 2), { x: w, y: h } = this._bounds.getSize();
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const from = map.containerPointToLatLng(map.layerPointToContainerPoint(this._bounds.min)), to = map.containerPointToLatLng(map.layerPointToContainerPoint(this._bounds.max));
    const n = 256 * 2 ** z, world = (la, lo) => { const s = Math.sin(la * Math.PI / 180); return [(lo + 180) / 360 * n, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; }, [ox, oy] = world(from.lat, from.lng);
    const at = g => { const p = world(g[0], g[1]); return [p[0] - ox, p[1] - oy]; };
    const inside = g => g[0] < from.lat && g[0] > to.lat && g[1] > from.lng && g[1] < to.lng;
    // 겹침을 빨리 보려고 자리를 32px 칸으로 나눠 기억한다
    const CELL = 32, seats = new Map();
    const cells = (a, fn) => { for (let i = Math.floor(a[0] / CELL); i <= Math.floor(a[2] / CELL); i++) for (let j = Math.floor(a[1] / CELL); j <= Math.floor(a[3] / CELL); j++) if (fn(i * 4096 + j)) return true; return false; };
    const busy = a => cells(a, k => seats.get(k)?.some(t => a[2] > t[0] && a[0] < t[2] && a[3] > t[1] && a[1] < t[3]));
    const sit = a => { cells(a, k => { const q = seats.get(k); if (q) q.push(a); else seats.set(k, [a]); }); };
    for (const g of this.keep) { const [x, y] = at(g); sit([x - 42, y - 22, x + 42, y + 40]); }
    if (this.hidden) { const [x, y] = at(this.hidden.g), half = Math.max(22, this.hidden.k.length * 7); sit([x - 20, y - 22, x + 20, y + 20]); sit([x - half, y + 20, x + half, y + 42]); }
    const text = (t, x, y, font, color) => { c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3.5; c.strokeStyle = this.color('halo'); c.strokeText(t, x, y); c.fillStyle = color; c.fillText(t, x, y); };
    const main = z >= 16 ? 28 : z >= 13 ? 16 : 10, small = z >= 17 ? 22 : z >= 16 ? 18 : 9;
    this.hits = []; const named = [];
    for (const pin of this.list) {
      if (pin === this.hidden || !inside(pin.g)) continue;
      const size = pin.low ? small : main, [x, y] = at(pin.g), r = size / 2, box = [x - r, y - r, x + r, y + r];
      // 전체 지도의 작은 표시는 자리가 없으면 더 확대했을 때 보여 준다
      if (pin.low && busy(box)) continue;
      sit(pin.low ? box : [x - r + 1, y - r + 1, x + r - 1, y + r - 1]);
      this.hits.push([x, y, pin, size]); if (z >= 16) named.push([x, y, pin, size]);
    }
    const thin = '500 12px "Pretendard Variable",Pretendard,sans-serif', thick = '600 13px "Pretendard Variable",Pretendard,sans-serif';
    c.font = thin;
    for (const [name, la, lo, first] of this.stations) {
      if (z < first || !inside([la, lo])) continue;
      const [x, y] = at([la, lo]), half = this.width(name, thin) / 2 + 8, box = [x - half, y - 8, x + half, y + 8];
      if (busy(box)) continue;
      sit(box); text(name, x + 5, y, thin, this.color('sub')); c.fillStyle = this.color('rail'); c.fillRect(x - half + 2, y - 3.5, 7, 7);
    }
    for (const [x, y, pin, size] of this.hits.reverse()) { const art = this.art(pin, size); c.drawImage(art.box, x - art.full / 2, y - art.full / 2, art.full, art.full); }
    for (const [x, y, pin, size] of named) {
      const font = pin.low ? thin : thick; c.font = font;
      const name = pin.k.length > 16 ? pin.k.slice(0, 15) + '…' : pin.k, half = this.width(name, font) / 2 + 3, top = y + size / 2 + 1, box = [x - half, top, x + half, top + 16];
      if (busy(box)) continue;
      sit(box); text(name, x, top + 8, font, this.color('ink'));
    }
  },
  // 누른 자리에서 가장 가까운 표시
  find(point) {
    if (!this._bounds) return null;
    const p = this._map.containerPointToLayerPoint(point).subtract(this._bounds.min);
    let best = null, far = 20;
    for (const [x, y, pin, size] of this.hits) { const d = Math.max(0, Math.hypot(x - p.x, y - p.y) - size / 2); if (d < far - (pin.low ? 0 : 2)) { far = d; best = pin; } }
    return best;
  },
});
