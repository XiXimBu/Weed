const HOME = "/home";
const CHART_URL = `${HOME}/weed-detection`;
const LIVE_URL = `${HOME}/weed-detection/live`;
const CAMERA_START = `${HOME}/api/camera/start`;
const CAMERA_STOP = `${HOME}/api/camera/stop`;

const CHART_POLL_MS = 2000;
const LIVE_POLL_MS = 800;

const canvas = document.getElementById("weedCanvas");
const ctx = canvas?.getContext("2d");
const chartCanvas = document.getElementById("weedChart");
const tableBody = document.getElementById("weedTableBody");
const statCurrent = document.getElementById("statCurrent");
const statTotal = document.getElementById("statTotal");
const statTime = document.getElementById("statTime");
const placeholder = document.getElementById("weedCanvasPlaceholder");
const btnStartDemo = document.getElementById("btnStartDemo");
const btnStartRealtime = document.getElementById("btnStartRealtime");
const btnStop = document.getElementById("btnStopCamera");

let weedChart = null;
let frameVersion = -1;
let frameFetching = false;
let chartTimer = null;
let liveTimer = null;
let frameTimer = null;

function resizeCanvas() {
  if (!canvas?.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.width = Math.floor(rect.width);
  canvas.height = Math.floor(rect.height);
}

function initChart() {
  if (!chartCanvas || typeof Chart === "undefined") return;

  const ctx2d = chartCanvas.getContext('2d');
  
  // Tao gradient cho bieu do cot (Hien tai)
  const gradientCurrent = ctx2d.createLinearGradient(0, 0, 0, 300);
  gradientCurrent.addColorStop(0, 'rgba(76, 175, 80, 0.9)');
  gradientCurrent.addColorStop(1, 'rgba(76, 175, 80, 0.3)');

  // Tao gradient cho bieu do duong (Tong cong)
  const gradientTotal = ctx2d.createLinearGradient(0, 0, 0, 300);
  gradientTotal.addColorStop(0, 'rgba(244, 67, 54, 0.4)');
  gradientTotal.addColorStop(1, 'rgba(244, 67, 54, 0.0)');

  weedChart = new Chart(chartCanvas, {
    data: {
      labels: [],
      datasets: [
        {
          type: "bar",
          label: "Hien tai (Tren camera)",
          data: [],
          backgroundColor: gradientCurrent,
          borderColor: 'rgba(76, 175, 80, 1)',
          borderWidth: 1,
          borderRadius: 6,
          order: 2, // Ve phia sau
        },
        {
          type: "line",
          label: "Tong cong (Tich luy)",
          data: [],
          borderColor: 'rgba(244, 67, 54, 1)',
          backgroundColor: gradientTotal,
          borderWidth: 3,
          fill: true,
          tension: 0.4, // Lam cong duong line
          pointBackgroundColor: 'white',
          pointBorderColor: 'rgba(244, 67, 54, 1)',
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
          order: 1, // Ve len truoc
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 500, easing: 'easeOutQuart' },
      interaction: {
        mode: 'index',
        intersect: false, // Hover vao cot doc de xem ca 2 data
      },
      plugins: {
        legend: {
          position: 'top',
          labels: { usePointStyle: true, padding: 20, font: { weight: 'bold' } }
        },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,0.8)',
          padding: 12,
          cornerRadius: 8,
          titleFont: { size: 14 },
          bodyFont: { size: 13 },
        }
      },
      scales: {
        x: {
          grid: { display: false }, // An luoi doc cho thoang
        },
        y: { 
          beginAtZero: true, 
          ticks: { stepSize: 1 },
          grid: { color: 'rgba(200, 200, 200, 0.2)', borderDash: [5, 5] } // Luoi ngang net dut
        },
      },
    },
  });
}

function updateStats(current, total, detectedAt) {
  if (statCurrent) statCurrent.textContent = String(current ?? 0);
  if (statTotal) statTotal.textContent = String(total ?? 0);
  if (statTime && detectedAt) {
    statTime.textContent = new Date(detectedAt).toLocaleTimeString("vi-VN");
  }
}

function updateTable(records) {
  if (!tableBody) return;
  if (!records?.length) {
    tableBody.innerHTML =
      '<tr><td colspan="5" class="p-6 text-center text-on-surface-variant">Chua co du lieu</td></tr>';
    return;
  }

  tableBody.innerHTML = [...records]
    .reverse()
    .map((r) => {
      const t = new Date(r.detectedAt).toLocaleString("vi-VN");
      return `<tr class="border-b border-outline/5 hover:bg-surface-container-lowest/50 transition-colors">
        <td class="p-4 text-on-surface-variant">${t}</td>
        <td class="p-4">${r.currentWeeds}</td>
        <td class="p-4">${r.totalWeeds}</td>
        <td class="p-4"><span class="text-secondary font-medium">${Number(r.confidence).toFixed(2)}</span></td>
        <td class="p-4 text-on-surface-variant">${r.source || "-"}</td>
      </tr>`;
    })
    .join("");
}

function setCameraUi(running) {
  if (btnStartDemo) btnStartDemo.disabled = running;
  if (btnStartRealtime) btnStartRealtime.disabled = running;
  if (btnStop) btnStop.disabled = !running;
}

async function fetchChartData() {
  try {
    const res = await fetch(`${CHART_URL}?limit=30`);
    const json = await res.json();
    if (!json.success || !weedChart) return;

    weedChart.data.labels = json.chart.labels;
    weedChart.data.datasets[0].data = json.chart.currentWeeds;
    weedChart.data.datasets[1].data = json.chart.totalWeeds;
    weedChart.update("none");

    updateTable(json.records);
  } catch (err) {
    console.warn("Chart:", err);
  }
}

async function fetchLatestFrame() {
  if (!canvas || !ctx || frameFetching) return;
  frameFetching = true;

  try {
    const q = frameVersion >= 0 ? `frame=1&v=${frameVersion}` : "frame=1";
    const res = await fetch(`${LIVE_URL}?${q}`);

    if (res.status === 304) return;
    if (!res.ok) return;

    const newVer = Number(res.headers.get("X-Frame-Version") || 0);
    const blob = await res.blob();

    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob);
      resizeCanvas();
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
    } else {
      const img = new Image();
      img.onload = () => {
        resizeCanvas();
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(blob);
    }

    frameVersion = newVer;
    if (placeholder) placeholder.style.display = "none";

    updateStats(
      res.headers.get("X-Current-Weeds"),
      res.headers.get("X-Total-Weeds"),
      res.headers.get("X-Detected-At")
    );
  } catch (err) {
    console.warn("Frame:", err);
  } finally {
    frameFetching = false;
  }
}

function scheduleFrame() {
  fetchLatestFrame().finally(() => {
    frameTimer = window.setTimeout(scheduleFrame, 120);
  });
}

async function pollLive() {
  try {
    const res = await fetch(`${LIVE_URL}?data=json`);
    const json = await res.json();
    if (!json.success) return;

    if (json.metrics) {
      updateStats(
        json.metrics.currentWeeds,
        json.metrics.totalWeeds,
        json.metrics.detectedAt
      );
    }

    if (json.camera) setCameraUi(json.camera.running);
  } catch (err) {
    console.warn("Live:", err);
  }
}

async function startCamera(mode) {
  try {
    const res = await fetch(CAMERA_START, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const json = await res.json();
    if (json.success) {
      setCameraUi(true);
      frameVersion = -1;
      if (placeholder) {
        placeholder.textContent = "Dang khoi dong camera...";
        placeholder.style.display = "flex";
      }
    } else {
      alert(json.message || "Loi khoi dong camera");
    }
  } catch {
    alert("Khong ket noi duoc server");
  }
}

async function stopCamera() {
  try {
    const res = await fetch(CAMERA_STOP, { method: "POST" });
    const json = await res.json();
    if (json.success) setCameraUi(false);
  } catch (err) {
    console.warn("Stop camera:", err);
  }
}

function startPolling() {
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);
  initChart();
  setCameraUi(false);
  fetchChartData();
  chartTimer = setInterval(fetchChartData, CHART_POLL_MS);
  liveTimer = setInterval(pollLive, LIVE_POLL_MS);
  scheduleFrame();
}

function stopPolling() {
  if (chartTimer) clearInterval(chartTimer);
  if (liveTimer) clearInterval(liveTimer);
  if (frameTimer) clearTimeout(frameTimer);
}

btnStartDemo?.addEventListener("click", () => startCamera("demo"));
btnStartRealtime?.addEventListener("click", () => startCamera("realtime"));
btnStop?.addEventListener("click", stopCamera);
window.addEventListener("beforeunload", stopPolling);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startPolling);
} else {
  startPolling();
}
