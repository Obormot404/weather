const forecastEndpoint = 'https://api.open-meteo.com/v1/forecast';
const weatherFields = [
  'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day',
  'precipitation', 'weather_code', 'wind_speed_10m',
];

const weatherTypes = [
  [[0], 'Ясно', 'sun'],
  [[1, 2], 'Переменная облачность', 'partly'],
  [[3], 'Пасмурно', 'cloud'],
  [[45, 48], 'Туман', 'fog'],
  [[51, 53, 55], 'Морось', 'rain'],
  [[56, 57, 66, 67], 'Ледяной дождь', 'rain'],
  [[61, 63, 65], 'Дождь', 'rain'],
  [[71, 73, 75, 77], 'Снег', 'snow'],
  [[80, 81, 82], 'Ливень', 'rain'],
  [[85, 86], 'Снегопад', 'snow'],
  [[95], 'Гроза', 'storm'],
  [[96, 99], 'Гроза с градом', 'storm'],
];

async function requestJson(endpoint, parameters) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(parameters);
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Сервис погоды временно недоступен.');
  return response.json();
}

export async function fetchWeather({ latitude, longitude }) {
  const data = await requestJson(forecastEndpoint, {
    latitude, longitude, current: weatherFields.join(','), timezone: 'auto',
    wind_speed_unit: 'ms',
  });

  if (!Number.isFinite(data.current?.temperature_2m)) {
    throw new Error('Для этой точки сейчас нет данных.');
  }

  return { ...data.current, timezone: data.timezone };
}

export function describeWeather(weather) {
  const [, label, baseIcon] = weatherTypes.find(([codes]) => codes.includes(weather.weather_code))
    ?? [[], 'Нет данных об облачности', 'cloud'];
  const isNight = weather.is_day === 0;
  let icon = baseIcon;
  if (isNight && baseIcon === 'sun') icon = 'moon';
  if (isNight && baseIcon === 'partly') icon = 'partly-night';

  return { label, icon };
}

export function readCoordinate(value, limit) {
  const normalized = value.trim().replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Math.abs(number) <= limit ? number : null;
}

export function placeKey({ latitude, longitude }) {
  return `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
}

export function temperature(value) {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : ''}${rounded}°`;
}

export function coordinateLabel({ latitude, longitude }) {
  const format = (number, positive, negative) =>
    `${Math.abs(number).toFixed(3).replace('.', ',')}° ${number < 0 ? negative : positive}`;
  return `${format(latitude, 'с. ш.', 'ю. ш.')} · ${format(longitude, 'в. д.', 'з. д.')}`;
}
