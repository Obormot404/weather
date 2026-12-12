import { WeatherMap } from './map.js';
import {
  coordinateLabel, describeWeather, fetchWeather, placeKey, readCoordinate, temperature,
} from './weather.js';

const storageKey = 'weather-places-v1';
const lastPlaceKey = 'weather-selection-v1';
const coordinatesForm = document.querySelector('#coordinates-form');
const searchMessage = document.querySelector('#search-message');
const featured = document.querySelector('#featured');
const results = document.querySelector('#results');
const placesList = document.querySelector('#places');
const weatherTemplate = document.querySelector('#weather-template');
const placeTemplate = document.querySelector('#place-template');
const places = new Map();
const pending = new Set();

let selectedId;
const map = new WeatherMap(document.querySelector('#map'), selectPlace);

function showMessage(text = '', isError = false) {
  searchMessage.textContent = text;
  searchMessage.dataset.error = String(isError);
}

function setBusy(form, busy) {
  for (const button of form.querySelectorAll('button')) button.disabled = busy;
  form.setAttribute('aria-busy', String(busy));
}

function measure(value, unit, decimals = 0) {
  if (!Number.isFinite(value)) return '—';
  const rounded = value.toLocaleString('ru-RU', { maximumFractionDigits: decimals });
  return `${rounded} ${unit}`;
}

function renderFeatured(place) {
  if (!place) return;
  const content = weatherTemplate.content.cloneNode(true);
  const fields = Object.fromEntries([...content.querySelectorAll('[data-weather]')].map(node => [node.dataset.weather, node]));
  fields.name.textContent = place.name;
  const coordinates = coordinateLabel(place);
  fields.region.textContent = place.name === coordinates ? '' : coordinates;
  fields.region.hidden = !fields.region.textContent;
  fillWeather(fields, place.weather, place.failed);
  featured.replaceChildren(content);
}

function fillWeather(fields, weather, failed) {
  const appearance = weather ? describeWeather(weather) : { label: 'Обновляем погоду…', icon: 'cloud' };
  fields.time.textContent = localTime(weather);
  fields.temperature.textContent = temperature(weather?.temperature_2m);
  fields.condition.textContent = failed ? 'Погода недоступна' : appearance.label;
  fields.feels.textContent = `Ощущается как ${temperature(weather?.apparent_temperature)}`;
  fields.wind.textContent = measure(weather?.wind_speed_10m, 'м/с', 1);
  fields.humidity.textContent = measure(weather?.relative_humidity_2m, '%');
  fields.precipitation.textContent = measure(weather?.precipitation, 'мм', 1);
  fields.icon.dataset.icon = appearance.icon;
  fields.icon.dataset.night = String(weather?.is_day === 0);
}

function renderPlace(place) {
  const node = placeTemplate.content.firstElementChild.cloneNode(true);
  const id = placeKey(place);
  const select = node.querySelector('.place__select');
  const remove = node.querySelector('.place__remove');
  node.dataset.placeId = id;
  select.setAttribute('aria-pressed', String(id === selectedId));
  select.addEventListener('click', () => selectPlace(id, true));
  remove.setAttribute('aria-label', `Удалить: ${place.name}`);
  remove.addEventListener('click', () => removePlace(id));
  node.querySelector('.place__name').textContent = place.name;
  node.querySelector('.place__description').textContent = place.weather
    ? describeWeather(place.weather).label : place.failed ? 'Погода недоступна' : 'Обновляем…';
  node.querySelector('.place__temperature').textContent = temperature(place.weather?.temperature_2m);
  return node;
}

function render() {
  const items = [...places.values()];
  const selected = places.get(selectedId);
  results.hidden = !selected;
  document.querySelector('.workspace').classList.toggle('empty', !selected);
  if (!selected) return;
  renderFeatured(selected);
  placesList.replaceChildren(...items.map(renderPlace));
  map.showPlaces(items, selected);
}

function selectPlace(id, restoreFocus = false) {
  if (!places.has(id)) return;
  if (id === selectedId) map.centerOn(places.get(id));
  selectedId = id;
  savePlaces();
  render();
  if (restoreFocus) placesList.querySelector(`[data-place-id="${id}"] .place__select`)?.focus();
}

function removePlace(id) {
  places.delete(id);
  if (selectedId === id) selectedId = places.keys().next().value;
  savePlaces();
  render();
  placesList.querySelector('.place__select')?.focus();
  if (!places.size) coordinatesForm.elements.latitude.focus();
}

function savePlaces() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...places.values()].map(({ name, region, latitude, longitude }) =>
      ({ name, region, latitude, longitude }))));
    localStorage.setItem(lastPlaceKey, selectedId ?? '');
  } catch {
    return;
  }
}

function loadPlaces() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    selectedId = localStorage.getItem(lastPlaceKey);
    return Array.isArray(saved) ? saved.filter(isSavedPlace) : [];
  } catch {
    return [];
  }
}

function isSavedPlace(place) {
  return typeof place?.name === 'string'
    && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90
    && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180;
}

async function restoreWeather(place) {
  const id = placeKey(place);
  try {
    const weather = await fetchWeather(place);
    if (places.get(id) !== place || pending.has(id)) return;
    place.weather = weather;
    render();
  } catch {
    if (places.get(id) !== place) return;
    place.failed = true;
    render();
    if (selectedId === id) {
      showMessage('Не удалось обновить погоду. Повтори запрос.', true);
    }
  }
}

async function addPlace(place) {
  const id = placeKey(place);
  if (pending.has(id)) return;
  pending.add(id);
  setBusy(coordinatesForm, true);
  showMessage('Загружаем погоду…');
  try {
    const weather = await fetchWeather(place);
    const previous = places.get(id);
    places.set(id, { ...(previous ?? place), weather, failed: false });
    selectPlace(id);
    showMessage();
  } catch (error) {
    showMessage(weatherError(error), true);
  } finally {
    pending.delete(id);
    setBusy(coordinatesForm, false);
  }
}

function weatherError(error) {
  if (error?.name === 'TimeoutError' || error instanceof TypeError) {
    return 'Не удалось связаться с сервисом. Проверь подключение и повтори запрос.';
  }
  return error?.message || 'Не удалось загрузить данные.';
}

function handleCoordinates(event) {
  event.preventDefault();
  const inputs = [coordinatesForm.elements.latitude, coordinatesForm.elements.longitude];
  const [latitude, longitude] = inputs.map((input, index) => {
    const value = readCoordinate(input.value, index === 0 ? 90 : 180);
    if (value === null) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    return value;
  });
  const invalid = inputs.find(input => input.getAttribute('aria-invalid') === 'true');
  if (invalid) {
    showMessage('Широта от −90 до 90, долгота от −180 до 180.', true);
    invalid.focus();
    return;
  }
  const point = { latitude, longitude };
  addPlace({ ...point, name: coordinateLabel(point), region: '' });
}

function bindSearch() {
  coordinatesForm.addEventListener('submit', handleCoordinates);
  for (const input of document.querySelectorAll('input')) {
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      showMessage();
    });
  }
}

function refreshClock() {
  const place = places.get(selectedId);
  const weather = place?.weather;
  const clock = featured.querySelector('[data-weather=time]');
  if (!clock) return;
  const time = localTime(weather);
  if (clock.textContent !== time) clock.textContent = time;
}

function localTime(weather) {
  if (!weather?.timezone) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: weather.timezone, hour: '2-digit', minute: '2-digit',
  }).format();
}

function init() {
  for (const place of loadPlaces()) places.set(placeKey(place), place);
  if (!places.has(selectedId)) selectedId = places.keys().next().value;
  bindSearch();
  render();
  for (const place of places.values()) restoreWeather(place);
  setInterval(refreshClock, 15_000);
}

init();
