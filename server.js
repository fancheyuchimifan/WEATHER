const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");

function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;

  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();

const PORT = Number(process.env.PORT) || 7777;
const AMAP_BASE = "https://restapi.amap.com";
const STATIC_FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/favicon.svg": ["favicon.svg", "image/svg+xml; charset=utf-8"],
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function getApiKey(req) {
  const browserKey = req.headers["x-amap-key"];
  return String(browserKey || process.env.AMAP_KEY || "").trim();
}

async function amapRequest(endpoint, params, apiKey) {
  const url = new URL(endpoint, AMAP_BASE);
  Object.entries({ ...params, key: apiKey, output: "JSON" }).forEach(
    ([key, value]) => url.searchParams.set(key, value)
  );

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`高德服务暂时不可用（HTTP ${response.status}）`);
    }
    const data = await response.json();
    if (data.status !== "1") {
      const error = new Error(data.info || "高德 API 请求失败");
      error.code = data.infocode;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("高德服务响应超时，请稍后再试");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function chooseBestGeocode(geocodes, query) {
  const normalized = query.replace(/[省市区县\s]/g, "");
  return (
    geocodes.find((item) => {
      const formatted = String(item.formatted_address || "").replace(
        /[省市区县\s]/g,
        ""
      );
      return formatted.endsWith(normalized);
    }) ||
    geocodes.find((item) => ["市", "区县", "省"].includes(item.level)) ||
    geocodes[0]
  );
}

async function resolveCity(search, apiKey) {
  if (/^\d{6}$/.test(search)) {
    return { adcode: search, formattedAddress: search };
  }

  const data = await amapRequest(
    "/v3/geocode/geo",
    { address: search },
    apiKey
  );
  if (!Array.isArray(data.geocodes) || data.geocodes.length === 0) {
    const error = new Error(`没有找到“${search}”，请试试完整的城市或区县名称`);
    error.code = "CITY_NOT_FOUND";
    throw error;
  }

  const location = chooseBestGeocode(data.geocodes, search);
  return {
    adcode: location.adcode,
    formattedAddress: location.formatted_address,
    province: location.province,
    city: Array.isArray(location.city) ? "" : location.city,
    district: Array.isArray(location.district) ? "" : location.district,
    location: location.location,
  };
}

async function resolveLocation(location, apiKey) {
  if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(location)) {
    const error = new Error("定位坐标格式无效");
    error.code = "INVALID_LOCATION";
    throw error;
  }

  const data = await amapRequest(
    "/v3/geocode/regeo",
    { location, extensions: "base", radius: "1000" },
    apiKey
  );
  const component = data.regeocode?.addressComponent;
  if (!component?.adcode) {
    const error = new Error("暂时无法识别你所在的城市");
    error.code = "LOCATION_NOT_FOUND";
    throw error;
  }

  return {
    adcode: component.adcode,
    formattedAddress: data.regeocode.formatted_address,
    province: component.province,
    city: Array.isArray(component.city) ? "" : component.city,
    district: Array.isArray(component.district) ? "" : component.district,
    location,
  };
}

async function handleWeather(req, res, url) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    return sendJson(res, 401, {
      error: "请先配置高德 Web 服务 API Key",
      code: "AMAP_KEY_REQUIRED",
    });
  }

  const city = String(url.searchParams.get("city") || "").trim();
  const location = String(url.searchParams.get("location") || "").trim();
  if (!city && !location) {
    return sendJson(res, 400, {
      error: "请输入要查询的城市",
      code: "CITY_REQUIRED",
    });
  }
  if (city.length > 50) {
    return sendJson(res, 400, {
      error: "城市名称过长",
      code: "INVALID_CITY",
    });
  }

  try {
    const resolved = location
      ? await resolveLocation(location, apiKey)
      : await resolveCity(city, apiKey);
    const [liveResult, forecastResult] = await Promise.all([
      amapRequest(
        "/v3/weather/weatherInfo",
        { city: resolved.adcode, extensions: "base" },
        apiKey
      ),
      amapRequest(
        "/v3/weather/weatherInfo",
        { city: resolved.adcode, extensions: "all" },
        apiKey
      ),
    ]);

    const live = liveResult.lives?.[0];
    const forecast = forecastResult.forecasts?.[0];
    if (!live && !forecast) {
      throw new Error("该地区暂时没有可用的天气数据");
    }

    sendJson(res, 200, {
      resolved,
      live: live || null,
      forecast: forecast || null,
      source: "高德开放平台",
    });
  } catch (error) {
    const knownClientError = [
      "10001",
      "10002",
      "10003",
      "10004",
      "10005",
      "10006",
      "10007",
      "10008",
      "10009",
      "10010",
      "10012",
      "10013",
      "10014",
      "10019",
      "10020",
      "10021",
    ].includes(String(error.code));

    sendJson(res, knownClientError ? 400 : 502, {
      error: error.message || "天气查询失败，请稍后再试",
      code: error.code || "WEATHER_REQUEST_FAILED",
    });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/api/config") {
    return sendJson(res, 200, {
      hasServerKey: Boolean(process.env.AMAP_KEY),
      port: PORT,
    });
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/weather") {
    return handleWeather(req, res, url);
  }

  if (req.method === "GET" && STATIC_FILES[url.pathname]) {
    const [fileName, contentType] = STATIC_FILES[url.pathname];
    const filePath = path.join(PUBLIC_DIR, fileName);
    try {
      const content = fs.readFileSync(filePath);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "no-cache",
      });
      return res.end(content);
    } catch {
      return sendJson(res, 404, { error: "页面资源不存在" });
    }
  }

  sendJson(res, 404, { error: "Not Found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`天气应用已启动：http://localhost:${PORT}`);
});

