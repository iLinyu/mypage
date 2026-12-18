// GET /api/weather — 访客所在地的当前天气。
// 位置优先取 Cloudflare 边缘提供的 request.cf（按访客 IP 粗略定位，无需权限弹窗），
// 天气来自 Open-Meteo（免费、无需 API Key）。由同源边缘函数转发，浏览器不直连第三方。
import type { PagesFunction } from '@cloudflare/workers-types';

type WeatherIcon =
  | 'sun'
  | 'moon'
  | 'partly'
  | 'cloud'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'storm';

interface CfGeo {
  // Cloudflare 运行时的 latitude / longitude 是字符串（如 "22.3683"），也兼容数字
  latitude?: string | number;
  longitude?: string | number;
  city?: string;
  country?: string;
}

const toFinite = (value: unknown): number | null => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  return Number.isFinite(n) ? n : null;
};

/** 拿不到访客位置时退回上海 */
const DEFAULT_CITY = { latitude: 31.2304, longitude: 121.4737, city: '上海' };

/** WMO weather_code → 中文描述 + 图标 */
const WMO: Record<number, { text: string; icon: WeatherIcon }> = {
  0: { text: '晴', icon: 'sun' },
  1: { text: '晴间多云', icon: 'partly' },
  2: { text: '多云', icon: 'partly' },
  3: { text: '阴', icon: 'cloud' },
  45: { text: '雾', icon: 'fog' },
  48: { text: '雾凇', icon: 'fog' },
  51: { text: '毛毛雨', icon: 'rain' },
  53: { text: '毛毛雨', icon: 'rain' },
  55: { text: '毛毛雨', icon: 'rain' },
  56: { text: '冻毛毛雨', icon: 'rain' },
  57: { text: '冻毛毛雨', icon: 'rain' },
  61: { text: '小雨', icon: 'rain' },
  63: { text: '中雨', icon: 'rain' },
  65: { text: '大雨', icon: 'rain' },
  66: { text: '冻雨', icon: 'rain' },
  67: { text: '冻雨', icon: 'rain' },
  71: { text: '小雪', icon: 'snow' },
  73: { text: '中雪', icon: 'snow' },
  75: { text: '大雪', icon: 'snow' },
  77: { text: '米雪', icon: 'snow' },
  80: { text: '小阵雨', icon: 'rain' },
  81: { text: '阵雨', icon: 'rain' },
  82: { text: '强阵雨', icon: 'rain' },
  85: { text: '小阵雪', icon: 'snow' },
  86: { text: '大阵雪', icon: 'snow' },
  95: { text: '雷阵雨', icon: 'storm' },
  96: { text: '雷阵雨伴冰雹', icon: 'storm' },
  99: { text: '强雷阵雨伴冰雹', icon: 'storm' },
};

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(init?.headers ?? {}),
    },
  });

function describe(code: number, isDay: boolean): { text: string; icon: WeatherIcon } {
  const entry = WMO[code] ?? { text: '多云', icon: 'cloud' as WeatherIcon };
  if (code === 0 && !isDay) return { text: entry.text, icon: 'moon' };
  return entry;
}

export const onRequestGet: PagesFunction = async ({ request }) => {
  const url = new URL(request.url);
  const cf = (request as unknown as { cf?: CfGeo }).cf;

  let latitude = DEFAULT_CITY.latitude;
  let longitude = DEFAULT_CITY.longitude;
  let city: string = DEFAULT_CITY.city;
  let country = '';

  // 允许 ?lat=&lon=&city= 覆盖（测试或手动指定）；默认用 Cloudflare 按 IP 的定位
  const latParam = Number(url.searchParams.get('lat'));
  const lonParam = Number(url.searchParams.get('lon'));
  if (
    url.searchParams.has('lat') &&
    url.searchParams.has('lon') &&
    Number.isFinite(latParam) &&
    Number.isFinite(lonParam) &&
    Math.abs(latParam) <= 90 &&
    Math.abs(lonParam) <= 180
  ) {
    latitude = latParam;
    longitude = lonParam;
    city = (url.searchParams.get('city') ?? '').slice(0, 40);
  } else {
    const cfLat = toFinite(cf?.latitude);
    const cfLon = toFinite(cf?.longitude);
    // 只有拿到有效坐标才采用 cf 的城市名，否则整组回退到默认城市，避免「城市 A + 天气 B」错配
    if (
      cf &&
      cfLat !== null &&
      cfLon !== null &&
      Math.abs(cfLat) <= 90 &&
      Math.abs(cfLon) <= 180
    ) {
      latitude = cfLat;
      longitude = cfLon;
      city = cf.city || city;
      country = cf.country ?? '';
    }
  }

  try {
    const meteo = new URL('https://api.open-meteo.com/v1/forecast');
    meteo.searchParams.set('latitude', latitude.toFixed(2));
    meteo.searchParams.set('longitude', longitude.toFixed(2));
    meteo.searchParams.set(
      'current',
      'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code',
    );
    meteo.searchParams.set('timezone', 'auto');

    const res = await fetch(meteo.toString(), {
      headers: { 'User-Agent': 'lin-notes-weather' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return json({ ok: false, error: 'weather_upstream_error' }, { status: 502 });
    }

    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        is_day?: number;
        weather_code?: number;
      };
    };
    const current = data.current;
    if (
      !current ||
      typeof current.temperature_2m !== 'number' ||
      typeof current.weather_code !== 'number'
    ) {
      return json({ ok: false, error: 'weather_bad_response' }, { status: 502 });
    }

    const isDay = current.is_day !== 0;
    const { text, icon } = describe(current.weather_code, isDay);

    return json(
      {
        ok: true,
        city,
        country,
        temperature: Math.round(current.temperature_2m * 10) / 10,
        apparentTemperature:
          typeof current.apparent_temperature === 'number'
            ? Math.round(current.apparent_temperature * 10) / 10
            : null,
        humidity:
          typeof current.relative_humidity_2m === 'number'
            ? current.relative_humidity_2m
            : null,
        weatherCode: current.weather_code,
        description: text,
        icon,
        isDay,
      },
      // 每位访客的位置不同，只让浏览器缓存，不进 CDN 共享缓存
      { headers: { 'Cache-Control': 'private, max-age=600' } },
    );
  } catch {
    return json({ ok: false, error: 'weather_unavailable' }, { status: 502 });
  }
};
