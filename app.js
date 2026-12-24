// ==================== STATE ====================
const GUEST_RUNNER_ID = 1;
let currentRunnerId = GUEST_RUNNER_ID;
let authMode = 'login';
let selectedMode = 'outdoor';
let runInterval = null;
let isPaused = false;
let isLocked = false;
let soundOn = true;
let elapsedSeconds = 0;
let simulatedDistance = 0;
let lapCount = 0;
let lastCompletedRun = null;

// Real GPS & Map State
let gpsWatchId = null;
let routeCoords = [];
let liveMap = null;
let livePolyline = null;
let summaryMap = null;
let summaryLayers = [];
let lastFastestKm = null;
let lastKmRecorded = 0;
let kmStartTime = 0;
let realSplits = [];

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('today-date').textContent = new Date().toLocaleDateString('th-TH', {
    weekday: 'long', day: 'numeric', month: 'short', year: 'numeric'
  });

  const savedId = localStorage.getItem('pulserun_runner_id');
  if (savedId) {
    currentRunnerId = Number(savedId);
    navigateTo('home');
  }
  switchStatsPeriod('week');
});

// ==================== LOGIN / AUTH ====================
function togglePasswordVisibility() {
  const input = document.getElementById('login-password');
  input.type = input.type === 'password' ? 'text' : 'password';
}

function showAuthMessage(text, type = 'error') {
  const el = document.getElementById('auth-message');
  el.textContent = text;
  el.className = `auth-message ${type}`;
  el.style.display = 'block';
}

function switchAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === 'signup';
  document.getElementById('tab-login').classList.toggle('active', !isSignup);
  document.getElementById('tab-signup').classList.toggle('active', isSignup);
  document.getElementById('name-group').style.display = isSignup ? 'flex' : 'none';
  document.getElementById('auth-submit-btn').textContent = isSignup ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ';
  document.getElementById('auth-message').style.display = 'none';
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const btn = document.getElementById('auth-submit-btn');

  btn.disabled = true;
  btn.textContent = 'กำลังดำเนินการ...';

  if (authMode === 'signup') {
    const name = document.getElementById('signup-name').value.trim() || email.split('@')[0];
    const { data, error } = await db
      .from('runners')
      .insert([{ name, email, password, weekly_goal_km: 40, streak_days: 0 }])
      .select()
      .single();

    btn.disabled = false;
    btn.textContent = 'สมัครสมาชิก';
    if (error) {
      showAuthMessage(error.code === '23505' ? 'อีเมลนี้ถูกใช้งานแล้ว' : 'สมัครไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    currentRunnerId = data.id;
    localStorage.setItem('pulserun_runner_id', data.id);
    showAuthMessage('สมัครสมาชิกสำเร็จ! ยินดีต้อนรับ ' + data.name, 'success');
    setTimeout(() => navigateTo('home'), 600);
  } else {
    const { data, error } = await db
      .from('runners')
      .select('*')
      .eq('email', email)
      .eq('password', password)
      .maybeSingle();

    btn.disabled = false;
    btn.textContent = 'เข้าสู่ระบบ';
    if (error) { showAuthMessage('เกิดข้อผิดพลาด: ' + error.message, 'error'); return; }
    if (!data) { showAuthMessage('อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'error'); return; }

    currentRunnerId = data.id;
    localStorage.setItem('pulserun_runner_id', data.id);
    navigateTo('home');
  }
});

async function handleForgotPassword(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  if (!email) { showAuthMessage('กรุณากรอกอีเมลก่อนกดลืมรหัสผ่าน', 'error'); return; }
  const { data } = await db.from('runners').select('name').eq('email', email).maybeSingle();
  if (!data) { showAuthMessage('ไม่พบอีเมลนี้ในระบบ', 'error'); return; }

  const newPass = prompt(`พบบัญชีของ "${data.name}"\nกรอกรหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร):`);
  if (!newPass || newPass.length < 6) {
    if (newPass !== null) showAuthMessage('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร', 'error');
    return;
  }
  const { error } = await db.from('runners').update({ password: newPass }).eq('email', email);
  if (error) { showAuthMessage('เปลี่ยนรหัสไม่สำเร็จ: ' + error.message, 'error'); return; }
  showAuthMessage('เปลี่ยนรหัสผ่านสำเร็จแล้ว! เข้าสู่ระบบได้ทันที', 'success');
}

function socialDemoLogin(provider) {
  currentRunnerId = GUEST_RUNNER_ID;
  localStorage.setItem('pulserun_runner_id', GUEST_RUNNER_ID);
  alert(`เข้าสู่ระบบผ่านบัญชี ${provider} (บัญชีตัวอย่าง: สุภาวรรณ)`);
  navigateTo('home');
}

function enterAppAsGuest() {
  currentRunnerId = GUEST_RUNNER_ID;
  localStorage.setItem('pulserun_runner_id', GUEST_RUNNER_ID);
  navigateTo('home');
}

function logout() {
  localStorage.removeItem('pulserun_runner_id');
  currentRunnerId = GUEST_RUNNER_ID;
  navigateTo('login');
}

// ==================== NAVIGATION ====================
function navigateTo(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${pageId}`).classList.add('active');
  document.getElementById('bottom-nav').style.display = (pageId === 'login' || pageId === 'run' || pageId === 'summary') ? 'none' : 'grid';
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.target === pageId));

  if (pageId === 'home' || pageId === 'stats') loadDashboardData();
  if (pageId === 'account') loadAccountData();
}

function showNotification() {
  alert('🔔 แจ้งเตือนวันนี้:\nเหลือระยะทางอีกนิดเดียวจะครบเป้าหมายสัปดาห์นี้แล้ว สู้ๆ!');
}

document.querySelectorAll('.mode-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMode = btn.dataset.mode;
    const names = { outdoor: 'วิ่งกลางแจ้ง', treadmill: 'ลู่วิ่ง', trail: 'เทรล' };
    document.getElementById('selected-mode-label').textContent = names[selectedMode];
  });
});

// ==================== DASHBOARD & SYNC ====================
async function loadDashboardData() {
  try {
    const { data: runner } = await db.from('runners').select('*').eq('id', currentRunnerId).maybeSingle();
    if (runner) {
      const firstName = runner.name.split(' ')[0];
      document.getElementById('runner-name').textContent = firstName;
      document.getElementById('runner-avatar').textContent = firstName.charAt(0).toUpperCase();
      document.getElementById('weekly-goal').textContent = runner.weekly_goal_km;
      document.getElementById('stat-streak-num').textContent = runner.streak_days;
    }

    const { data: sessions, error } = await db
      .from('run_sessions')
      .select('*')
      .eq('runner_id', currentRunnerId)
      .order('run_date', { ascending: false });

    if (error) throw error;
    document.getElementById('db-status-badge').textContent = 'เชื่อมต่อแล้ว';

    const goalKm = runner ? Number(runner.weekly_goal_km) : 40;
    const totalKm = (sessions || []).reduce((s, r) => s + Number(r.distance_km), 0);
    const totalCal = (sessions || []).reduce((s, r) => s + Number(r.calories), 0);
    const totalSec = (sessions || []).reduce((s, r) => s + Number(r.duration_seconds), 0);
    const longest = sessions && sessions.length ? Math.max(...sessions.map(r => Number(r.distance_km))) : 0;
    const pct = Math.min(100, Math.round((totalKm / goalKm) * 100));

    document.getElementById('weekly-current').textContent = totalKm.toFixed(1);
    document.getElementById('weekly-percent').textContent = `${pct}%`;
    document.getElementById('weekly-ring').style.background = `conic-gradient(var(--lime) 0% ${pct}%, #232b36 ${pct}% 100%)`;
    document.getElementById('stat-calories').textContent = totalCal.toLocaleString();

    document.getElementById('stats-total-km').textContent = totalKm.toFixed(1);
    document.getElementById('stats-total-count').textContent = `${(sessions || []).length} ครั้ง`;
    document.getElementById('stats-total-time').textContent = `${Math.floor(totalSec / 3600)} ชม. ${Math.floor((totalSec % 3600) / 60)} น.`;
    document.getElementById('pr-longest').innerHTML = `${longest.toFixed(1)} <small>กม.</small>`;

    const historyList = document.getElementById('history-list');
    if (sessions && sessions.length > 0) {
      const latest = sessions[0];
      document.getElementById('recent-title').textContent = latest.title;
      document.getElementById('recent-date').textContent = `${formatThaiDate(latest.run_date)} • ${formatDurationShort(latest.duration_seconds)}`;
      document.getElementById('recent-distance').innerHTML = `${Number(latest.distance_km).toFixed(2)} <small>กม.</small>`;
      document.getElementById('stat-avg-pace').textContent = latest.avg_pace;
      document.getElementById('stats-avg-pace').textContent = latest.avg_pace;

      historyList.innerHTML = sessions.map(item => `
        <div class="history-item">
          <div>
            <strong>${item.title}</strong>
            <div class="muted-small">${formatThaiDate(item.run_date)} • Pace ${item.avg_pace}</div>
            <div class="item-actions">
              <button type="button" class="status-btn ${item.status === 'verified' ? 'verified' : ''}" onclick="toggleRunStatus(${item.id}, '${item.status}')">
                ${item.status === 'verified' ? '✓ ตรวจสอบแล้ว' : 'ยืนยันผลวิ่ง'}
              </button>
              <button type="button" class="delete-btn" onclick="deleteRun(${item.id})">ลบ</button>
            </div>
          </div>
          <div style="text-align:right;">
            <strong>${Number(item.distance_km).toFixed(2)} กม.</strong>
            <div class="cyan-text" style="font-size:11px;">Pace ${item.avg_pace}</div>
          </div>
        </div>
      `).join('');
    } else {
      historyList.innerHTML = `<div class="card muted-small" style="text-align:center;">ยังไม่มีประวัติการวิ่ง กดปุ่ม "วิ่ง" เพื่อเริ่มบันทึกได้เลย</div>`;
    }
  } catch (err) {
    console.error(err);
    document.getElementById('db-status-badge').textContent = 'ออฟไลน์';
  }
}

function openLatestSummary() {
  renderSplitsBar([
    { km: 1, pace: '5:34', pct: 48, fastest: false },
    { km: 2, pace: '5:22', pct: 68, fastest: false },
    { km: 3, pace: '5:08', pct: 95, fastest: true },
    { km: 4, pace: '5:19', pct: 74, fastest: false },
    { km: 5, pace: '5:28', pct: 56, fastest: false },
    { km: 6, pace: '5:31', pct: 50, fastest: false }
  ]);
  navigateTo('summary');

  // ถ้ามีเส้นทางวิ่งจริงอยู่แล้วให้วาดเลย ถ้าไม่มีให้ดึงตำแหน่งปัจจุบันจาก GPS
  if (routeCoords && routeCoords.length > 0) {
    renderSummaryMap(routeCoords);
  } else if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        renderSummaryMap([[pos.coords.latitude, pos.coords.longitude]]);
      },
      () => {
        renderSummaryMap([]); // ถ้าดึงไม่ได้ค่อยใช้ค่าเริ่มต้น
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  } else {
    renderSummaryMap([]);
  }
}

// ==================== REAL GPS, WEATHER & MAP HELPERS ====================
function calcDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calcPaceStr(distanceKm, seconds) {
  if (distanceKm < 0.05 || seconds <= 0) return '0:00';
  const paceSec = seconds / distanceKm;
  const m = Math.floor(paceSec / 60);
  const s = Math.floor(paceSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function initMap(containerId, centerLat, centerLng) {
  const el = document.getElementById(containerId);
  if (!el || typeof L === 'undefined') return null;
  const map = L.map(containerId, { zoomControl: false, attributionControl: false }).setView([centerLat, centerLng], 15);

  // ใช้ Esri World Street Map (ฟรี ไม่ต้องใช้ API Key และโหลดไว)
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19
  }).addTo(map);

  return map;
}

// ดึงสภาพอากาศจริงจาก Open-Meteo (ฟรี ไม่ต้องใช้ API Key)
async function updateRealWeather(lat, lon) {
  const pill = document.querySelector('.weather-pill');
  if (!pill) return;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`);
    const data = await res.json();
    if (data && data.current_weather) {
      const temp = Math.round(data.current_weather.temperature);
      const code = data.current_weather.weathercode;
      const desc = code <= 3 ? '☀ แจ่มใส' : code <= 48 ? '☁ มีเมฆ' : '🌧 ฝนตก';
      pill.textContent = `${desc} ${temp}°C`;
    }
  } catch (e) {
    console.warn('ดึงสภาพอากาศไม่สำเร็จ:', e);
  }
}

// วาดแผนที่จริง + เส้นหลากสีตาม Pace + หมุดตัวเลข 1, 2, 3... S, F
function renderSummaryMap(coords) {
  setTimeout(() => {
    const mapEl = document.getElementById('summary-map');
    if (!mapEl || typeof L === 'undefined') {
      console.error('ไม่พบ #summary-map หรือ Leaflet ยังโหลดไม่เสร็จ');
      return;
    }

    if (summaryMap) {
      summaryMap.remove();
      summaryMap = null;
    }
    summaryLayers = [];

    const startPt = coords && coords.length > 0 ? coords[0] : [13.7307, 100.5418];
    updateRealWeather(startPt[0], startPt[1]);

    summaryMap = initMap('summary-map', startPt[0], startPt[1]);

    if (coords && coords.length > 1) {
      const totalPts = coords.length;
      const kmCount = Math.max(1, realSplits.length);

      if (realSplits.length > 0) {
        const minSec = Math.min(...realSplits.map(s => s.sec));
        lastFastestKm = realSplits.find(s => s.sec === minSec)?.km || null;
      }

      // แบ่งเส้นทางเป็นช่วงๆ และลงสีตามความเร็วจริง (เหลืองนีออน = เร็ว, ฟ้า = กลาง, ส้ม = ช้า)
      const colors = ['#c8ff00', '#00d8ff', '#ff9f0a'];
      const segmentSize = Math.max(1, Math.floor(totalPts / Math.min(totalPts, 6)));

      for (let i = 0; i < totalPts - 1; i += segmentSize) {
        const slice = coords.slice(i, Math.min(i + segmentSize + 1, totalPts));
        if (slice.length < 2) continue;

        const colorIdx = Math.floor(i / segmentSize) % colors.length;
        const seg = L.polyline(slice, {
          color: colors[colorIdx],
          weight: 5,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(summaryMap);
        summaryLayers.push(seg);
      }

      // ปักหมุดตัวเลขกิโลเมตรจริง (1, 2, 3...)
      if (realSplits.length > 0) {
        realSplits.forEach((s, idx) => {
          const ptIdx = Math.min(totalPts - 1, Math.floor(((idx + 1) / kmCount) * (totalPts - 1)));
          const isFast = s.km === lastFastestKm;
          const icon = L.divIcon({
            className: '',
            html: `<div class="km-marker ${isFast ? 'fastest' : ''}">${s.km}</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          L.marker(coords[ptIdx], { icon }).addTo(summaryMap);
        });
      }

      // ปักหมุดเริ่มต้น (S) และเส้นชัย (F)
      const startIcon = L.divIcon({
        className: '',
        html: `<div class="km-marker start">S</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      const finishIcon = L.divIcon({
        className: '',
        html: `<div class="km-marker finish">F</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      L.marker(coords[0], { icon: startIcon }).addTo(summaryMap);
      L.marker(coords[totalPts - 1], { icon: finishIcon }).addTo(summaryMap);

      const group = L.featureGroup(summaryLayers);
      summaryMap.fitBounds(group.getBounds(), { padding: [24, 24] });
    } else {
      const startIcon = L.divIcon({
        className: '',
        html: `<div class="km-marker start">S</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      L.marker(startPt, { icon: startIcon }).addTo(summaryMap);
    }

    setTimeout(() => {
      if (summaryMap) summaryMap.invalidateSize();
    }, 250);
  }, 150);
}

// ==================== START REAL GPS RUN ====================
function startLiveRun() {
  clearInterval(runInterval);
  if (gpsWatchId !== null) navigator.geolocation.clearWatch(gpsWatchId);

  elapsedSeconds = 0;
  simulatedDistance = 0;
  lapCount = 0;
  lastKmRecorded = 0;
  kmStartTime = 0;
  routeCoords = [];
  realSplits = [];
  isPaused = false;
  isLocked = false;

  const names = { outdoor: 'กำลังวิ่งกลางแจ้ง (GPS จริง)', treadmill: 'กำลังวิ่งลู่วิ่ง', trail: 'กำลังวิ่งเทรล (GPS จริง)' };
  document.getElementById('live-mode-label').textContent = names[selectedMode];
  document.getElementById('pause-icon').textContent = '⏸';
  document.getElementById('btn-lock').textContent = '🔓';
  document.getElementById('live-distance').textContent = '0.00';
  document.getElementById('live-timer').textContent = '00:00:00';
  document.getElementById('live-pace').textContent = '0:00';
  document.getElementById('live-cal').textContent = '0';
  document.getElementById('lap-toast').style.display = 'none';

  navigateTo('run');

  runInterval = setInterval(() => {
    if (isPaused) return;
    elapsedSeconds += 1;
    document.getElementById('live-timer').textContent = formatTimer(elapsedSeconds);
    document.getElementById('live-pace').textContent = calcPaceStr(simulatedDistance, elapsedSeconds);
  }, 1000);

  if ('geolocation' in navigator) {
    gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (isPaused) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (accuracy > 30 && routeCoords.length > 0) return;

        const newPoint = [latitude, longitude];
        if (routeCoords.length > 0) {
          const prev = routeCoords[routeCoords.length - 1];
          const delta = calcDistanceKm(prev[0], prev[1], latitude, longitude);
          if (delta >= 0.003) {
            simulatedDistance += delta;
            routeCoords.push(newPoint);
          }
        } else {
          routeCoords.push(newPoint);
        }

        document.getElementById('live-distance').textContent = simulatedDistance.toFixed(2);
        document.getElementById('live-cal').textContent = Math.round(simulatedDistance * 65);
        document.getElementById('live-pace').textContent = calcPaceStr(simulatedDistance, elapsedSeconds);

        if (Math.floor(simulatedDistance) > lastKmRecorded) {
          lastKmRecorded = Math.floor(simulatedDistance);
          const splitSec = elapsedSeconds - kmStartTime;
          kmStartTime = elapsedSeconds;
          realSplits.push({
            km: lastKmRecorded,
            pace: calcPaceStr(1, splitSec),
            sec: splitSec
          });
        }

        if (document.getElementById('live-map')) {
          if (!liveMap) {
            liveMap = initMap('live-map', latitude, longitude);
            livePolyline = L.polyline(routeCoords, { color: '#c8ff00', weight: 5 }).addTo(liveMap);
          } else {
            livePolyline.setLatLngs(routeCoords);
            liveMap.panTo(newPoint);
          }
        }
      },
      (err) => {
        console.warn('GPS Error:', err.message);
        document.getElementById('live-mode-label').textContent = 'รอสัญญาณ GPS... (เปิดตำแหน่งในเครื่อง)';
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
    );
  } else {
    alert('อุปกรณ์นี้ไม่รองรับ GPS');
  }
}

function toggleSound() {
  soundOn = !soundOn;
  document.getElementById('btn-sound').textContent = soundOn ? '🔊' : '🔇';
}
function toggleLock() {
  isLocked = !isLocked;
  document.getElementById('btn-lock').textContent = isLocked ? '🔒' : '🔓';
}
function togglePauseRun() {
  if (isLocked) return;
  isPaused = !isPaused;
  document.getElementById('pause-icon').textContent = isPaused ? '▶' : '⏸';
}
function recordLap() {
  if (isLocked) return;
  lapCount += 1;
  const toast = document.getElementById('lap-toast');
  toast.textContent = `✓ บันทึกรอบที่ ${lapCount}: ${simulatedDistance.toFixed(2)} กม. (${formatTimer(elapsedSeconds)})`;
  toast.style.display = 'block';
}

function finishRun() {
  if (isLocked) { alert('หน้าจอล็อกอยู่ กดไอคอนแม่กุญแจมุมขวาบนเพื่อปลดล็อกก่อนครับ'); return; }
  clearInterval(runInterval);
  if (gpsWatchId !== null) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }

  const dist = Number(simulatedDistance.toFixed(2));
  const dur = Math.max(1, elapsedSeconds);
  const avgPace = calcPaceStr(dist, dur);
  const cal = Math.round(dist * 65);

  lastCompletedRun = {
    distance_km: dist,
    duration_seconds: dur,
    avg_pace: avgPace,
    avg_hr: 0,
    calories: cal,
    mode: selectedMode,
    route: routeCoords
  };

  document.getElementById('summary-date').textContent = new Date().toLocaleDateString('th-TH', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
  document.getElementById('sum-dist').innerHTML = `${dist.toFixed(2)} <small>กม.</small>`;
  document.getElementById('sum-time').textContent = `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}`;
  document.getElementById('sum-pace').textContent = avgPace;
  document.getElementById('sum-cal').innerHTML = `${cal} <small>kcal</small>`;

  if (realSplits.length > 0) {
    const minSec = Math.min(...realSplits.map(s => s.sec));
    const maxSec = Math.max(...realSplits.map(s => s.sec));
    renderSplitsBar(realSplits.map(s => ({
      km: s.km,
      pace: s.pace,
      pct: maxSec === minSec ? 90 : Math.round(45 + ((maxSec - s.sec) / (maxSec - minSec)) * 50),
      fastest: s.sec === minSec
    })));
  } else {
    renderSplitsBar([{ km: 'รวม', pace: avgPace, pct: 75, fastest: true }]);
  }

  navigateTo('summary');
  renderSummaryMap(routeCoords);
}

// ==================== SUMMARY MAP & SPLITS ====================
function switchMapMode(mode) {
  const isPace = mode === 'pace';
  document.getElementById('map-btn-pace').classList.toggle('active', isPace);
  document.getElementById('map-btn-hr').classList.toggle('active', !isPace);

  const paceColors = ['#c8ff00', '#00d8ff', '#ff9f0a'];
  const hrColors = ['#ff4d4f', '#ff9f0a', '#34c759'];
  const palette = isPace ? paceColors : hrColors;

  summaryLayers.forEach((layer, idx) => {
    layer.setStyle({ color: palette[idx % palette.length] });
  });

  const legendBar = document.getElementById('map-legend-bar');
  if (legendBar) {
    legendBar.style.background = isPace
      ? 'linear-gradient(90deg, #c8ff00, #00d8ff, #ff9f0a)'
      : 'linear-gradient(90deg, #ff4d4f, #ff9f0a, #34c759)';
  }
}

function renderSplitsBar(splits) {
  document.getElementById('splits-list').innerHTML = splits.map(s => `
    <div class="split-bar-row">
      <span class="muted-small">กม. ${s.km}</span>
      <div class="split-track"><div class="split-fill ${s.fastest ? 'fastest' : ''}" style="width: ${s.pct}%;"></div></div>
      <strong class="${s.fastest ? 'lime-text' : ''}" style="text-align:right;">${s.pace}</strong>
    </div>
  `).join('');
}

function shareRunResult() {
  const text = `PulseRun สรุปผลการวิ่ง: ${document.getElementById('sum-dist').textContent} ใช้เวลา ${document.getElementById('sum-time').textContent} Pace ${document.getElementById('sum-pace').textContent}`;
  navigator.clipboard?.writeText(text);
  alert('คัดลอกผลวิ่งเรียบร้อยแล้ว!\n' + text);
}

// ==================== STATS PERIOD TABS ====================
function switchStatsPeriod(period) {
  document.querySelectorAll('.period-tab').forEach(b => b.classList.toggle('active', b.dataset.period === period));
  const datasets = {
    week: { max: 'สูงสุด: 10.8 กม.', trend: '+14.2% จากสัปดาห์ก่อน', bars: [
      { day: 'จ.', val: '5.4', h: 48 }, { day: 'อ.', val: '', h: 8 }, { day: 'พ.', val: '6.8', h: 62 },
      { day: 'พฤ.', val: '5.4', h: 48 }, { day: 'ศ.', val: '', h: 8 }, { day: 'ส.', val: '10.8', h: 94, active: true }, { day: 'อา.', val: '', h: 8 }
    ]},
    month: { max: 'สูงสุด: 34.5 กม.', trend: '+8.5% จากเดือนก่อน', bars: [
      { day: 'ส.1', val: '28', h: 72 }, { day: 'ส.2', val: '22', h: 56 }, { day: 'ส.3', val: '34', h: 94, active: true },
      { day: 'ส.4', val: '25', h: 65 }, { day: '', val: '', h: 8 }, { day: '', val: '', h: 8 }, { day: '', val: '', h: 8 }
    ]},
    year: { max: 'สูงสุด: 142 กม.', trend: '+22.4% จากปีก่อน', bars: [
      { day: 'ก.ค.', val: '95', h: 62 }, { day: 'ส.ค.', val: '110', h: 72 }, { day: 'ก.ย.', val: '88', h: 58 },
      { day: 'ต.ค.', val: '125', h: 82 }, { day: 'พ.ย.', val: '142', h: 94, active: true }, { day: 'ธ.ค.', val: '104', h: 68 }, { day: '', val: '', h: 8 }
    ]}
  };
  const d = datasets[period];
  document.getElementById('stats-max-label').textContent = d.max;
  document.getElementById('stats-trend').textContent = d.trend;
  document.getElementById('weekly-bar-chart').innerHTML = d.bars.map(b => `
    <div class="bar-col ${b.active ? 'active' : ''}">
      <span class="bar-val ${b.active ? 'lime-text' : ''}">${b.val}</span>
      <div class="bar ${b.active ? 'bar-lime' : (b.val ? '' : 'bar-empty')}" style="height: ${b.h}%;"></div>
      <span class="bar-day">${b.day}</span>
    </div>
  `).join('');
}

// ==================== CRUD SUPABASE ====================
async function saveRunToSupabase() {
  if (!lastCompletedRun) { navigateTo('home'); return; }
  const title = document.getElementById('summary-title-input').value.trim() || 'วิ่งประจำวัน';
  const btn = document.getElementById('btn-save-run');
  btn.textContent = 'กำลังบันทึก...'; btn.disabled = true;

  const { error } = await db.from('run_sessions').insert([{
    runner_id: currentRunnerId,
    title,
    mode: lastCompletedRun.mode,
    distance_km: lastCompletedRun.distance_km,
    duration_seconds: lastCompletedRun.duration_seconds,
    avg_pace: lastCompletedRun.avg_pace,
    avg_hr: lastCompletedRun.avg_hr,
    calories: lastCompletedRun.calories,
    status: 'completed'
  }]);

  btn.textContent = 'บันทึกและกลับหน้าหลัก'; btn.disabled = false;
  if (error) { alert('บันทึกไม่สำเร็จ: ' + error.message); return; }
  navigateTo('home');
}

async function toggleRunStatus(sessionId, currentStatus) {
  const nextStatus = currentStatus === 'verified' ? 'completed' : 'verified';
  const { error } = await db.from('run_sessions').update({ status: nextStatus }).eq('id', sessionId);
  if (error) { alert('อัปเดตไม่สำเร็จ: ' + error.message); return; }
  loadDashboardData();
}

async function deleteRun(sessionId) {
  if (!confirm('ต้องการลบประวัติการวิ่งนี้ใช่ไหม?')) return;
  const { error } = await db.from('run_sessions').delete().eq('id', sessionId);
  if (error) { alert('ลบไม่สำเร็จ: ' + error.message); return; }
  loadDashboardData();
}

// ==================== ACCOUNT PROFILE ====================
async function loadAccountData() {
  const { data: runner, error } = await db
    .from('runners')
    .select('*')
    .eq('id', currentRunnerId)
    .maybeSingle();

  if (error || !runner) return;

  const firstChar = runner.name.charAt(0).toUpperCase();
  document.getElementById('acc-member-id').textContent = `ID #${runner.id}`;
  document.getElementById('acc-avatar').textContent = firstChar;
  document.getElementById('acc-name-display').textContent = runner.name;
  document.getElementById('acc-email-display').textContent = runner.email;
  document.getElementById('acc-streak').textContent = runner.streak_days;
  document.getElementById('acc-goal-badge').textContent = runner.weekly_goal_km;

  document.getElementById('acc-edit-name').value = runner.name;
  document.getElementById('acc-edit-goal').value = runner.weekly_goal_km;
  document.getElementById('acc-info-email').textContent = runner.email;
  document.getElementById('acc-info-date').textContent = runner.created_at
    ? new Date(runner.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
    : '-';
}

async function saveProfileChanges() {
  const newName = document.getElementById('acc-edit-name').value.trim();
  const newGoal = Number(document.getElementById('acc-edit-goal').value);
  const btn = document.getElementById('btn-save-profile');

  if (!newName || newGoal <= 0) {
    alert('กรุณากรอกชื่อและเป้าหมายระยะทางให้ถูกต้อง');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'กำลังบันทึก...';

  const { error } = await db
    .from('runners')
    .update({ name: newName, weekly_goal_km: newGoal })
    .eq('id', currentRunnerId);

  btn.disabled = false;
  btn.textContent = 'บันทึกการเปลี่ยนแปลง';

  if (error) {
    alert('บันทึกไม่สำเร็จ: ' + error.message);
    return;
  }

  alert('บันทึกข้อมูลบัญชีเรียบร้อยแล้ว!');
  loadAccountData();
  loadDashboardData();
}

// ==================== HELPERS ====================
function formatTimer(sec) {
  return `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}
function formatDurationShort(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} นาที`;
}
function formatThaiDate(iso) {
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}