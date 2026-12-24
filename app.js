// ==================== STATE ====================
const GUEST_RUNNER_ID = 1; // id = 1 ของ สุภาวรรณ สิงห์ทอง
let currentRunnerId = GUEST_RUNNER_ID;
let authMode = 'login';
let selectedMode = 'outdoor';
let runInterval = null;
let isPaused = false;
let elapsedSeconds = 0;
let simulatedDistance = 0;
let lastCompletedRun = null;

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('today-date').textContent = new Date().toLocaleDateString('th-TH', {
    weekday: 'long', day: 'numeric', month: 'short', year: 'numeric'
  });

  // ตรวจสอบว่าเคยล็อกอินค้างไว้ในเครื่องหรือไม่
  const savedId = localStorage.getItem('pulserun_runner_id');
  if (savedId) {
    currentRunnerId = Number(savedId);
    navigateTo('home');
  }
});

// ==================== AUTH FUNCTIONS (ใช้ตาราง runners โดยตรง) ====================
function showAuthMessage(text, type = 'error') {
  const el = document.getElementById('auth-message');
  if (!el) {
    alert(text);
    return;
  }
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
  const msg = document.getElementById('auth-message');
  if (msg) msg.style.display = 'none';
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

    // เพิ่มสมาชิกใหม่ลงตาราง runners (id จะรันเป็น 2, 3, 4... อัตโนมัติ)
    const { data, error } = await db
      .from('runners')
      .insert([{ name, email, password, weekly_goal_km: 40, streak_days: 0 }])
      .select()
      .single();

    btn.disabled = false;
    btn.textContent = 'สมัครสมาชิก';

    if (error) {
      if (error.code === '23505') {
        showAuthMessage('อีเมลนี้ถูกใช้งานแล้ว กรุณาใช้อีเมลอื่นหรือเข้าสู่ระบบ', 'error');
      } else {
        showAuthMessage('สมัครไม่สำเร็จ: ' + error.message, 'error');
      }
      return;
    }

    currentRunnerId = data.id;
    localStorage.setItem('pulserun_runner_id', data.id);
    showAuthMessage('สมัครสมาชิกสำเร็จ! ยินดีต้อนรับคุณ ' + data.name, 'success');
    setTimeout(() => navigateTo('home'), 600);
  } else {
    // ตรวจสอบอีเมลและรหัสผ่านจากตาราง runners
    const { data, error } = await db
      .from('runners')
      .select('*')
      .eq('email', email)
      .eq('password', password)
      .maybeSingle();

    btn.disabled = false;
    btn.textContent = 'เข้าสู่ระบบ';

    if (error) {
      showAuthMessage('เกิดข้อผิดพลาด: ' + error.message, 'error');
      return;
    }

    if (!data) {
      showAuthMessage('อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'error');
      return;
    }

    currentRunnerId = data.id;
    localStorage.setItem('pulserun_runner_id', data.id);
    navigateTo('home');
  }
});

async function handleForgotPassword(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  if (!email) {
    showAuthMessage('กรุณากรอกอีเมลในช่องด้านบนก่อนกดลืมรหัสผ่าน', 'error');
    return;
  }

  const { data } = await db
    .from('runners')
    .select('name, email')
    .eq('email', email)
    .maybeSingle();

  if (!data) {
    showAuthMessage('ไม่พบอีเมลนี้ในระบบ', 'error');
    return;
  }

  const newPass = prompt(`พบบัญชีของ "${data.name}"\nกรุณากรอกรหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร):`);
  if (!newPass || newPass.length < 6) {
    if (newPass !== null) showAuthMessage('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร', 'error');
    return;
  }

  const { error } = await db
    .from('runners')
    .update({ password: newPass })
    .eq('email', email);

  if (error) {
    showAuthMessage('เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + error.message, 'error');
    return;
  }
  showAuthMessage('เปลี่ยนรหัสผ่านใหม่สำเร็จแล้ว! สามารถเข้าสู่ระบบได้ทันที', 'success');
}

function enterAppAsGuest() {
  currentRunnerId = GUEST_RUNNER_ID;
  localStorage.setItem('pulserun_runner_id', GUEST_RUNNER_ID);
  navigateTo('home');
}

function logout() {
  localStorage.removeItem('pulserun_runner_id');
  currentRunnerId = GUEST_RUNNER_ID;
  const msg = document.getElementById('auth-message');
  if (msg) msg.style.display = 'none';
  navigateTo('login');
}

// ==================== NAVIGATION ====================
function navigateTo(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${pageId}`).classList.add('active');

  const bottomNav = document.getElementById('bottom-nav');
  bottomNav.style.display = (pageId === 'login' || pageId === 'run') ? 'none' : 'grid';

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.target === pageId);
  });

  if (pageId === 'home' || pageId === 'stats') {
    loadDashboardData();
  }
}

document.querySelectorAll('.mode-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMode = btn.dataset.mode;
  });
});

// ==================== READ & SYNC PROFILE + SESSIONS ====================
async function loadDashboardData() {
  try {
    // 1. ซิงค์ชื่อและข้อมูลนักวิ่งด้านบนหน้าหลัก
    const { data: runner } = await db
      .from('runners')
      .select('*')
      .eq('id', currentRunnerId)
      .maybeSingle();

    if (runner) {
      document.getElementById('runner-name').textContent = runner.name;
      document.getElementById('runner-avatar').textContent = runner.name.charAt(0).toUpperCase();
      document.getElementById('weekly-goal').textContent = runner.weekly_goal_km;
      document.getElementById('stat-streak').textContent = `${runner.streak_days} วัน`;
      const emailEl = document.getElementById('user-email-label');
      if (emailEl) emailEl.textContent = runner.email;
    } else {
      document.getElementById('runner-name').textContent = 'นักวิ่ง PulseRun';
      document.getElementById('runner-avatar').textContent = 'P';
    }

    // 2. ดึงประวัติการวิ่งของสมาชิกคนนี้
    const { data: sessions, error } = await db
      .from('run_sessions')
      .select('*')
      .eq('runner_id', currentRunnerId)
      .order('run_date', { ascending: false });

    if (error) throw error;
    document.getElementById('db-status-badge').textContent = 'Supabase เชื่อมต่อแล้ว';

    const goalKm = runner ? Number(runner.weekly_goal_km) : 40;
    const totalKm = (sessions || []).reduce((sum, s) => sum + Number(s.distance_km), 0);
    const totalCal = (sessions || []).reduce((sum, s) => sum + Number(s.calories), 0);
    const totalSec = (sessions || []).reduce((sum, s) => sum + Number(s.duration_seconds), 0);
    const longest = sessions && sessions.length > 0 ? Math.max(...sessions.map(s => Number(s.distance_km))) : 0;
    const pct = Math.min(100, Math.round((totalKm / goalKm) * 100));

    document.getElementById('weekly-current').textContent = totalKm.toFixed(1);
    document.getElementById('weekly-percent').textContent = `${pct}%`;
    document.getElementById('weekly-percent-text').textContent = `${pct}%`;
    document.getElementById('weekly-progress-fill').style.width = `${pct}%`;
    document.getElementById('stat-calories').textContent = totalCal.toLocaleString();

    document.getElementById('stats-total-km').textContent = `${totalKm.toFixed(1)} กม.`;
    document.getElementById('stats-total-count').textContent = `${(sessions || []).length} ครั้ง`;
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    document.getElementById('stats-total-time').textContent = `${hrs} ชม. ${mins} น.`;
    document.getElementById('pr-longest').textContent = `${longest.toFixed(1)} กม.`;

    const historyList = document.getElementById('history-list');
    if (sessions && sessions.length > 0) {
      const latest = sessions[0];
      document.getElementById('recent-title').textContent = latest.title;
      document.getElementById('recent-date').textContent = `${formatThaiDate(latest.run_date)} • ${formatDurationShort(latest.duration_seconds)}`;
      document.getElementById('recent-distance').textContent = `${Number(latest.distance_km).toFixed(2)} กม.`;
      document.getElementById('stat-avg-pace').textContent = latest.avg_pace;

      historyList.innerHTML = sessions.map(item => `
        <div class="history-item">
          <div>
            <strong>${item.title}</strong>
            <div class="muted-small">${formatThaiDate(item.run_date)} • Pace ${item.avg_pace}</div>
            <div class="item-actions">
              <button type="button" class="status-btn ${item.status === 'verified' ? 'verified' : ''}"
                onclick="toggleRunStatus(${item.id}, '${item.status}')">
                ${item.status === 'verified' ? '✓ ตรวจสอบแล้ว' : 'ยืนยันผลวิ่ง'}
              </button>
              <button type="button" class="delete-btn" onclick="deleteRun(${item.id})">ลบ</button>
            </div>
          </div>
          <div style="text-align:right;">
            <strong class="lime-text">${Number(item.distance_km).toFixed(2)} กม.</strong>
            <div class="muted-small">${item.calories} kcal</div>
          </div>
        </div>
      `).join('');
    } else {
      document.getElementById('recent-title').textContent = 'ยังไม่มีประวัติการวิ่ง';
      document.getElementById('recent-date').textContent = 'กดเริ่มวิ่งเลยเพื่อบันทึกข้อมูลแรก';
      document.getElementById('recent-distance').textContent = '0.00 กม.';
      document.getElementById('stat-avg-pace').textContent = '-';
      historyList.innerHTML = `<div class="card muted-small" style="text-align:center;">ยังไม่มีรายการวิ่ง กดเมนู "วิ่ง" เพื่อเริ่มบันทึกได้เลย</div>`;
    }
  } catch (err) {
    console.error('Supabase error:', err);
    document.getElementById('db-status-badge').textContent = 'เชื่อมต่อไม่ได้';
  }
}

// ==================== UPDATE & DELETE ====================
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

// ==================== LIVE RUN & CREATE ====================
function startLiveRun() {
  clearInterval(runInterval);
  elapsedSeconds = 0;
  simulatedDistance = 0;
  isPaused = false;
  const modeNames = { outdoor: 'กำลังวิ่งกลางแจ้ง', treadmill: 'กำลังวิ่งลู่วิ่ง', trail: 'กำลังวิ่งเทรล' };
  document.getElementById('live-mode-label').textContent = modeNames[selectedMode];
  document.getElementById('btn-pause-run').textContent = 'พัก';
  navigateTo('run');

  runInterval = setInterval(() => {
    if (isPaused) return;
    elapsedSeconds += 1;
    simulatedDistance += 0.01;
    document.getElementById('live-distance').textContent = simulatedDistance.toFixed(2);
    document.getElementById('live-timer').textContent = formatTimer(elapsedSeconds);
    document.getElementById('live-cal').textContent = Math.round(simulatedDistance * 70);
  }, 1000);
}

function togglePauseRun() {
  isPaused = !isPaused;
  document.getElementById('btn-pause-run').textContent = isPaused ? 'วิ่งต่อ' : 'พัก';
}

function finishRun() {
  clearInterval(runInterval);
  const dist = Math.max(0.5, Number(simulatedDistance.toFixed(2)));
  const dur = Math.max(60, elapsedSeconds);
  const cal = Math.round(dist * 70);

  lastCompletedRun = { distance_km: dist, duration_seconds: dur, avg_pace: '5:24', avg_hr: 156, calories: cal, mode: selectedMode };

  document.getElementById('summary-date').textContent = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  document.getElementById('sum-dist').textContent = `${dist.toFixed(2)} กม.`;
  document.getElementById('sum-time').textContent = formatDurationShort(dur);
  document.getElementById('sum-pace').textContent = '5:24';
  document.getElementById('splits-list').innerHTML = `
    <div class="split-row"><span>กม. 1</span><strong>5:34</strong></div>
    <div class="split-row split-fastest"><span>กม. 2 ★ เร็วสุด</span><strong>5:08</strong></div>
  `;
  navigateTo('summary');
}

async function saveRunToSupabase() {
  if (!lastCompletedRun) { navigateTo('home'); return; }
  const title = document.getElementById('summary-title-input').value.trim() || 'วิ่งประจำวัน';
  const btn = document.getElementById('btn-save-run');
  btn.textContent = 'กำลังบันทึก...';
  btn.disabled = true;

  const { data: insertedSession, error } = await db
    .from('run_sessions')
    .insert([{
      runner_id: currentRunnerId,
      title,
      mode: lastCompletedRun.mode,
      distance_km: lastCompletedRun.distance_km,
      duration_seconds: lastCompletedRun.duration_seconds,
      avg_pace: lastCompletedRun.avg_pace,
      avg_hr: lastCompletedRun.avg_hr,
      calories: lastCompletedRun.calories,
      status: 'completed'
    }])
    .select()
    .single();

  btn.textContent = 'บันทึกและกลับหน้าหลัก';
  btn.disabled = false;

  if (error) { alert('บันทึกไม่สำเร็จ: ' + error.message); return; }

  if (insertedSession) {
    await db.from('run_splits').insert([
      { session_id: insertedSession.id, km_number: 1, pace: '5:34', is_fastest: false },
      { session_id: insertedSession.id, km_number: 2, pace: '5:08', is_fastest: true }
    ]);
  }
  alert('บันทึกผลการวิ่งลง Supabase เรียบร้อยแล้ว!');
  navigateTo('home');
}

// ==================== HELPERS ====================
function formatTimer(sec) {
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}
function formatDurationShort(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} นาที`;
}
function formatThaiDate(isoString) {
  return new Date(isoString).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}