import { placeKey, temperature } from './weather.js';

const tileSize = 256;
const maximumLatitude = 85.05112878;
const minimumZoom = 0;
const maximumZoom = 16;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function wrap(value, width) {
  return ((value % width) + width) % width;
}

function worldSize(zoom) {
  return tileSize * 2 ** zoom;
}

function project({ latitude, longitude }, zoom) {
  const width = worldSize(zoom);
  const radians = clamp(latitude, -maximumLatitude, maximumLatitude) * Math.PI / 180;
  const x = (longitude + 180) * width / 360;
  const y = (1 - Math.asinh(Math.tan(radians)) / Math.PI) * width / 2;
  return { x, y };
}

function mapLink({ latitude, longitude }, zoom) {
  const params = new URLSearchParams({ mlat: latitude, mlon: longitude });
  return `https://www.openstreetmap.org/?${params}#map=${zoom}/${latitude}/${longitude}`;
}

export class WeatherMap {
  constructor(element, onSelect) {
    this.element = element;
    this.tiles = element.querySelector('.map__tiles');
    this.markers = element.querySelector('.map__markers');
    this.link = document.querySelector('#open-map');
    this.onSelect = onSelect;
    this.visibleTiles = new Map();
    this.markerButtons = new Map();
    this.overview = element.querySelector('.overview');
    this.overview.addEventListener('click', () => this.showAll());
    this.zoom = 10;
    this.places = [];
    new ResizeObserver(() => this.draw()).observe(element);
    this.bindControls();
  }

  showPlaces(places, selected) {
    this.places = places;
    this.overview.hidden = places.length < 2;
    const previous = this.selected;
    this.selected = selected;
    if (!this.center || previous !== selected) this.centerOn(selected);
    this.draw();
  }

  centerOn(place) {
    this.zoom = 10;
    this.center = project(place, this.zoom);
    this.link.href = mapLink(place, this.zoom);
  }

  showAll() {
    const points = this.places.map(place => project(place, 0));
    const xs = points.map(point => point.x).sort((a, b) => a - b);
    const ys = points.map(point => point.y);
    const gaps = xs.map((x, i) => (xs[i + 1] ?? xs[0] + tileSize) - x);
    const gap = Math.max(...gaps);
    const width = tileSize - gap;
    const height = Math.max(...ys) - Math.min(...ys);
    const scale = Math.min((this.element.clientWidth - 66) / width,
      (this.element.clientHeight - 140) / height);
    this.zoom = clamp(Math.floor(Math.log2(scale)), 0, maximumZoom);
    const x = xs[gaps.indexOf(gap)] - width / 2;
    const y = Math.min(...ys) + height / 2;
    this.center = { x: wrap(x, tileSize) * 2 ** this.zoom, y: y * 2 ** this.zoom };
    this.draw();
  }

  changeZoom(step) {
    if (!this.center) return;
    const zoom = clamp(this.zoom + step, minimumZoom, maximumZoom);
    const scale = 2 ** (zoom - this.zoom);
    this.center = { x: this.center.x * scale, y: this.center.y * scale };
    this.zoom = zoom;
    this.draw();
  }

  pan(x, y) {
    const width = worldSize(this.zoom);
    this.center = { x: wrap(this.center.x + x, width), y: clamp(this.center.y + y, 0, width - 1) };
    this.draw();
  }

  draw() {
    if (!this.center) return;
    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    if (!width || !height) return;
    const frame = {
      left: Math.floor(this.center.x - width / 2),
      top: Math.floor(this.center.y - height / 2),
      width,
      height,
    };
    this.drawTiles(frame);
    this.drawMarkers(frame);
  }

  drawTiles({ left, top, width, height }) {
    const count = 2 ** this.zoom;
    const visible = new Set();

    for (let y = Math.max(0, Math.floor(top / tileSize)); y < count && y * tileSize < top + height; y++) {
      for (let x = Math.floor(left / tileSize); x * tileSize < left + width; x++) {
        const key = `${this.zoom}/${x}/${y}`;
        visible.add(key);
        const image = this.visibleTiles.get(key) ?? this.addTile(key, wrap(x, count), y);
        image.style.transform = `translate(${x * tileSize - left}px, ${y * tileSize - top}px)`;
      }
    }

    for (const [key, image] of this.visibleTiles) {
      if (visible.has(key)) continue;
      image.remove();
      this.visibleTiles.delete(key);
    }
  }

  addTile(key, x, y) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.src = `https://tile.openstreetmap.org/${this.zoom}/${x}/${y}.png`;
    this.tiles.append(image);
    this.visibleTiles.set(key, image);
    return image;
  }

  drawMarkers({ left, top, width, height }) {
    const size = worldSize(this.zoom);
    const visible = new Set();
    for (const place of this.places) {
      const point = project(place, this.zoom);
      const dx = wrap(point.x - this.center.x + size / 2, size) - size / 2;
      const x = Math.round(this.center.x + dx - left);
      const y = Math.round(point.y - top);
      if (x < 0 || x > width || y < 0 || y > height) continue;
      const id = placeKey(place);
      const button = this.markerButtons.get(id) ?? this.addMarker(id);
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
      button.textContent = temperature(place.weather?.temperature_2m);
      button.title = place.name;
      button.setAttribute('aria-label', place.name);
      button.setAttribute('aria-pressed', String(place === this.selected));
      visible.add(id);
    }
    for (const [id, button] of this.markerButtons) {
      if (visible.has(id)) continue;
      button.remove();
      this.markerButtons.delete(id);
    }
  }

  addMarker(id) {
    const marker = document.createElement('button');
    marker.className = 'map__marker';
    marker.type = 'button';
    marker.addEventListener('click', () => this.onSelect(id));
    this.markers.append(marker);
    this.markerButtons.set(id, marker);
    return marker;
  }

  bindControls() {
    this.element.querySelectorAll('[data-zoom]').forEach(button => {
      button.addEventListener('click', () => this.changeZoom(Number(button.dataset.zoom)));
    });
    this.element.addEventListener('keydown', event => this.handleKey(event));
    this.element.addEventListener('pointerdown', event => this.startDrag(event));
    this.element.addEventListener('pointermove', event => this.moveDrag(event));
    this.element.addEventListener('pointerup', () => this.stopDrag());
    this.element.addEventListener('pointercancel', () => this.stopDrag());
    this.element.addEventListener('lostpointercapture', () => this.stopDrag());
  }

  handleKey(event) {
    if (event.target !== this.element || !this.center) return;
    const distances = { ArrowLeft: [-70, 0], ArrowRight: [70, 0], ArrowUp: [0, -70], ArrowDown: [0, 70] };
    const delta = distances[event.key];
    if (!delta) return;
    event.preventDefault();
    this.pan(...delta);
  }

  startDrag(event) {
    if (!this.center || event.button !== 0 || event.target.closest('button, a')) return;
    this.drag = { x: event.clientX, y: event.clientY };
    this.element.dataset.dragging = 'true';
    this.element.setPointerCapture(event.pointerId);
  }

  moveDrag(event) {
    if (!this.drag) return;
    this.pan(this.drag.x - event.clientX, this.drag.y - event.clientY);
    this.drag = { x: event.clientX, y: event.clientY };
  }

  stopDrag() {
    this.drag = null;
    delete this.element.dataset.dragging;
  }
}
