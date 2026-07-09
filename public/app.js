const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const state = {
  apiKey: localStorage.getItem("amap-weather-key") || "",
  hasServerKey: false,
  lastCity: localStorage.getItem("weather-last-city") || "杭州",
  toastTimer: null,
};

const elements = {
  searchForm: $("#searchForm"),
  cityInput: $("#cityInput"),
  searchButton: $(".search-button"),
  locationButton: $("#locationButton"),
  settingsButton: $("#settingsButton"),
  settingsModal: $("#settingsModal"),
  closeModal: $("#closeModal"),
  apiKeyInput: $("#apiKeyInput"),
  toggleKey: $("#toggleKey"),
  clearKey: $("#clearKey"),
  saveKey: $("#saveKey"),
  statusCard: $("#statusCard"),
  statusIcon: $("#statusIcon"),
  statusTitle: $("#statusTitle"),
  statusMessage: $("#statusMessage"),
  statusAction: $("#statusAction"),
  toast: $("#toast"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function weatherEmoji(weather = "") {
  if (/雷/.test(weather)) return "⛈️";
  if (/雪|冰雹/.test(weather)) return "🌨️";
  if (/雨/.test(weather)) return "🌧️";
  if (/雾|霾|沙|尘/.test(weather)) return "🌫️";
  if (/阴/.test(weather)) return "☁️";
  if (/云/.test(weather)) return "⛅";
  if (/晴/.test(weather)) return "☀️";
  return "🌤️";
}

function comfortText(temperature, humidity) {
  const temp = Number(temperature);
  const humid = Number(humidity);
  if (!Number.isFinite(temp)) return "体感未知";
  if (temp >= 35) return "注意防暑";
  if (temp <= 5) return "注意保暖";
  if (humid >= 85) return "略感潮湿";
  if (humid <= 30) return "注意补水";
  if (temp >= 18 && temp <= 27) return "体感舒适";
  return temp > 27 ? "微热" : "微凉";
}

function showToast(message, isError = false) {
  clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", isError);
  elements.toast.classList.add("visible");
  state.toastTimer = setTimeout(
    () => elements.toast.classList.remove("visible"),
    3200
  );
}

function showStatus(title, message, type = "warning") {
  elements.statusCard.hidden = false;
  elements.statusTitle.textContent = title;
  elements.statusMessage.textContent = message;
  elements.statusIcon.textContent = type === "error" ? "×" : "!";
}

function hideStatus() {
  elements.statusCard.hidden = true;
}

function openSettings() {
  elements.apiKeyInput.value = state.apiKey;
  elements.settingsModal.hidden = false;
  requestAnimationFrame(() => elements.apiKeyInput.focus());
}

function closeSettings() {
  elements.settingsModal.hidden = true;
}

function requestHeaders() {
  return state.apiKey ? { "x-amap-key": state.apiKey } : {};
}

function formatReportTime(value) {
  if (!value) return "更新时间未知";
  return `高德发布 · ${value.replace(/^\d{4}-/, "").replace("-", "月").replace(" ", "日 ")}`;
}

function renderChart(casts) {
  const values = casts.map((day) => Number(day.daytemp));
  if (!values.length || values.some((value) => !Number.isFinite(value))) {
    $("#trendChart").innerHTML = "";
    return;
  }

  const width = 520;
  const height = 67;
  const paddingX = 55;
  const min = Math.min(...values) - 2;
  const max = Math.max(...values) + 2;
  const range = Math.max(1, max - min);
  const points = values.map((value, index) => ({
    x:
      paddingX +
      index * ((width - paddingX * 2) / Math.max(1, values.length - 1)),
    y: 48 - ((value - min) / range) * 31,
    value,
  }));

  const linePath = points
    .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`)
    .join(" ");
  const areaPath = `${linePath} L ${points.at(-1).x} 58 L ${points[0].x} 58 Z`;
  const dots = points
    .map(
      (point) => `
        <circle class="chart-dot" cx="${point.x}" cy="${point.y}" r="3.2"></circle>
        <text class="chart-label" x="${point.x}" y="${point.y - 9}">${point.value}°</text>
      `
    )
    .join("");

  $("#trendChart").innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="未来白天气温趋势">
      <defs>
        <linearGradient id="temperatureFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef8f53" stop-opacity=".18" />
          <stop offset="100%" stop-color="#ef8f53" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path class="chart-area" d="${areaPath}"></path>
      <path class="chart-line" d="${linePath}"></path>
      ${dots}
    </svg>
  `;
}

function renderWeather(data) {
  const live = data.live || {};
  const casts = (data.forecast?.casts || []).slice(0, 4);
  const today = casts[0] || {};
  const cityLabel =
    data.resolved.district ||
    live.city ||
    data.forecast?.city ||
    data.resolved.city ||
    "当前城市";
  const province = live.province || data.forecast?.province || data.resolved.province || "";

  $("#cityName").textContent = cityLabel;
  $("#provinceName").textContent = province;
  $("#reportTime").textContent = formatReportTime(
    live.reporttime || data.forecast?.reporttime
  );
  $("#temperature").textContent = live.temperature ?? "--";
  $("#condition").textContent = live.weather || today.dayweather || "天气未知";
  $("#temperatureRange").textContent = `最高 ${today.daytemp ?? "--"}° · 最低 ${
    today.nighttemp ?? "--"
  }°`;
  $("#humidity").textContent = `${live.humidity ?? "--"}%`;
  $("#wind").textContent = `${live.winddirection || "--"}风 ${live.windpower || "--"}级`;
  $("#comfort").textContent = comfortText(live.temperature, live.humidity);

  const art = $("#weatherArt");
  art.classList.toggle("rainy", /雨|雪/.test(live.weather || ""));
  art.classList.toggle("night", /夜/.test(live.weather || ""));

  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  $("#forecastList").innerHTML = casts
    .map((cast, index) => {
      const date = new Date(`${cast.date}T12:00:00`);
      const label = index === 0 ? "今天" : weekdays[date.getDay()];
      const dateLabel = Number.isNaN(date.getTime())
        ? cast.date
        : `${date.getMonth() + 1}月${date.getDate()}日`;
      const summary =
        cast.dayweather === cast.nightweather
          ? cast.dayweather
          : `${cast.dayweather}转${cast.nightweather}`;
      return `
        <div class="forecast-day">
          <span class="weekday">${escapeHtml(label)}</span>
          <span class="date">${escapeHtml(dateLabel)}</span>
          <span class="weather-symbol" aria-label="${escapeHtml(summary)}">${weatherEmoji(
            cast.dayweather
          )}</span>
          <span class="summary" title="${escapeHtml(summary)}">${escapeHtml(summary)}</span>
          <span class="temperatures">${escapeHtml(cast.daytemp)}° <em>${escapeHtml(
            cast.nighttemp
          )}°</em></span>
        </div>
      `;
    })
    .join("");

  renderChart(casts);
  hideStatus();
}

async function fetchWeather(params, displayName) {
  if (!state.hasServerKey && !state.apiKey) {
    showStatus(
      "还差最后一步",
      "配置高德 Web 服务 API Key 后，即可查询实时天气。"
    );
    openSettings();
    return;
  }

  document.body.classList.add("loading");
  elements.searchButton.disabled = true;
  elements.searchButton.textContent = "查询中…";

  try {
    const query = new URLSearchParams(params);
    const response = await fetch(`/api/weather?${query}`, {
      headers: requestHeaders(),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "查询失败");
    renderWeather(data);
    if (displayName) {
      state.lastCity = displayName;
      localStorage.setItem("weather-last-city", displayName);
      elements.cityInput.value = displayName;
    }
    showToast(`已更新${displayName || "当前位置"}的天气`);
  } catch (error) {
    showStatus("天气暂时迷路了", error.message, "error");
    showToast(error.message, true);
  } finally {
    document.body.classList.remove("loading");
    elements.searchButton.disabled = false;
    elements.searchButton.textContent = "查看天气";
  }
}

elements.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const city = elements.cityInput.value.trim();
  if (!city) {
    showToast("先输入一个城市或区县吧", true);
    elements.cityInput.focus();
    return;
  }
  fetchWeather({ city }, city);
});

$$("[data-city]").forEach((button) => {
  button.addEventListener("click", () => {
    const city = button.dataset.city;
    elements.cityInput.value = city;
    fetchWeather({ city }, city);
  });
});

elements.locationButton.addEventListener("click", () => {
  if (!navigator.geolocation) {
    showToast("当前浏览器不支持定位", true);
    return;
  }
  showToast("正在读取你的位置…");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      fetchWeather(
        { location: `${coords.longitude},${coords.latitude}` },
        "当前位置"
      ),
    (error) => {
      const message =
        error.code === 1
          ? "需要允许位置权限才能查询当前位置"
          : "暂时无法获取位置，请直接搜索城市";
      showToast(message, true);
    },
    { enableHighAccuracy: true, timeout: 9000, maximumAge: 300000 }
  );
});

elements.settingsButton.addEventListener("click", openSettings);
elements.statusAction.addEventListener("click", openSettings);
elements.closeModal.addEventListener("click", closeSettings);
elements.settingsModal.addEventListener("click", (event) => {
  if (event.target === elements.settingsModal) closeSettings();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.settingsModal.hidden) closeSettings();
});

elements.toggleKey.addEventListener("click", () => {
  const isPassword = elements.apiKeyInput.type === "password";
  elements.apiKeyInput.type = isPassword ? "text" : "password";
  elements.toggleKey.textContent = isPassword ? "隐藏" : "显示";
});

elements.clearKey.addEventListener("click", () => {
  state.apiKey = "";
  localStorage.removeItem("amap-weather-key");
  elements.apiKeyInput.value = "";
  showToast(
    state.hasServerKey ? "已清除浏览器中的 Key" : "本地 Key 已清除"
  );
});

elements.saveKey.addEventListener("click", () => {
  const key = elements.apiKeyInput.value.trim();
  if (!key && !state.hasServerKey) {
    showToast("请先粘贴高德 Web 服务 API Key", true);
    return;
  }
  state.apiKey = key;
  if (key) localStorage.setItem("amap-weather-key", key);
  else localStorage.removeItem("amap-weather-key");
  closeSettings();
  fetchWeather({ city: state.lastCity }, state.lastCity);
});

async function init() {
  elements.cityInput.value = state.lastCity;
  try {
    const response = await fetch("/api/config");
    const config = await response.json();
    state.hasServerKey = Boolean(config.hasServerKey);
  } catch {
    showStatus("本地服务未连接", "请确认 Node 服务已在 7777 端口启动。", "error");
    return;
  }

  if (state.hasServerKey || state.apiKey) {
    fetchWeather({ city: state.lastCity }, state.lastCity);
  } else {
    showStatus(
      "还差最后一步",
      "配置高德 Web 服务 API Key 后，即可查询实时天气。"
    );
  }
}

init();
