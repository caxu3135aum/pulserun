// ==================== SUPABASE CONFIG ====================
const SUPABASE_URL = 'https://tsugezvkqwaipywvbrdj.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_ngQHO7Ln1JffBrWc05hRSA_wH-o2xd_';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Default Runner (สุภาวรรณ ตามข้อมูลใน schema.sql)
let currentRunnerId = '11111111-1111-1111-1111-111111111111';
let selectedMode = 'outdoor';
let runInterval = null;
let isPaused = false;
let elapsedSeconds = 0;
let simulatedDistance = 0;
let lastCompletedRun = null;

// ==================== NAVIGATION ====================
function navigateTo(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${pageId}`).classList.add('active');

  const bottomNav = document.getElementById('bottom-nav');
  if (pageId === 'login' || pageId === 'run') {
    bottomNav.style.display = 'none';
  } else {
    bottomNav.style.display = 'grid';
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.target === pageId);
  });

  if (pageId === 'home' || pageId === 'stats') {
    loadDashboardData();
  }
}

function enterAppAsGuest() {
  navigateTo('home');
}

function logout() {
  navigateTo('login');
}

// ==================== AUTH SYSTEM (SUPABASE) ====================
let authMode = 'login';

function switchAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === 'signup';
  document.getElementById('tab-login').classList.toggle('active', !isSignup);
  document.getElementById('tab-signup').classList.toggle('active', isSignup);
  document.getElementById('name-group').style.display = isSignup ? 'flex' : 'none';
  document.getElementById('auth-submit-btn').textContent = isSignup ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ';
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const btn = document.getElementById('auth-submit-btn');

  btn.disabled = true;

  if (authMode === 'signup') {
    const name = document.getElementById('signup-name').value.trim() || email.split('@')[0];
    const { data, error } = await db.auth.signUp({ email, password });

    if (error) {
      alert('สมัครสมาชิกไม่สำเร็จ: ' + error.message);
      btn.disabled = false;
      return;
    }

    // สร้างข้อมูลนักวิ่งใหม่ในตาราง runners
    if (data.user) {
      const { error: insertErr } = await db.from('runners').insert([{
        id: data.user.id,
        name: name,
        email: email,
        weekly_goal_km: 40,
        streak_days: 0
      }]);
      if (!insertErr) currentRunnerId = data.user.id;
    }

    alert('สมัครสมาชิกเรียบร้อยแล้ว! กำลังเข้าสู่ระบบ');
    btn.disabled = false;
    navigateTo('home');
  } else {
    // โหมดเข้าสู่ระบบ
    const { data, error } = await db.auth.signInWithPassword({ email, password });

    if (error) {
      alert('เข้าสู่ระบบไม่สำเร็จ: ' + error.message + '\n(หากยังไม่มีบัญชี ให้กดแท็บ "สมัครสมาชิก" หรือใช้ "ทดลองใช้งาน")');
      btn.disabled = false;
      return;
    }

    if (data.user) {
      currentRunnerId = data.user.id;
    }
    btn.disabled = false;
    navigateTo('home');
  }
});

async function handleForgotPassword(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  if (!email) {
    alert('กรุณากรอกอีเมลในช่องด้านบนก่อนกดลืมรหัสผ่าน');
    return;
  }

  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.href
  });

  if (error) {
    alert('ส่งอีเมลรีเซ็ตรหัสผ่านไม่สำเร็จ: ' + error.message);
    return;
  }
  alert('ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ไปที่ ' + email + ' เรียบร้อยแล้ว');
}

// Mode Selection
document.querySelectorAll('.mode-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMode = btn.dataset.mode;
  });
});

// ==================== READ FROM SUPABASE ====================
async function loadDashboardData() {
  try {
    // 1. ดึงข้อมูลนักวิ่ง
    const { data: runner } = await db
      .from('runners')
      .select('*')
      .eq('id', currentRunnerId)
      .single();

    if (runner) {
      document.getElementById('runner-name').textContent = runner.name;
      document.getElementById('runner-avatar').textContent = runner.name.charAt(0);
      document.getElementById('weekly-goal').textContent = runner.weekly_goal_km;
      document.getElementById('stat-streak').textContent = `${runner.streak_days} วัน`;
    }

    // 2. ดึงประวัติการวิ่งทั้งหมดของนักวิ่ง
    const { data: sessions, error } = await db
      .from('run_sessions')
      .select('*')
      .eq('runner_id', currentRunnerId)
      .order('run_date', { ascending: false });

    if (error) throw error;
    document.getElementById('db-status-badge').textContent = 'Supabase เชื่อมต่อแล้ว';

    if (sessions && sessions.length > 0) {
      const totalKm = sessions.reduce((sum, s) => sum + Number(s.distance_km), 0);
      const totalCal = sessions.reduce((sum, s) => sum + Number(s.calories), 0);
      const totalSec = sessions.reduce((sum, s) => sum + Number(s.duration_seconds), 0);
      const longest = Math.max(...sessions.map(s => Number(s.distance_km)));
      const goalKm = runner ? Number(runner.weekly_goal_km) : 40;
      const pct = Math.min(100, Math.round((totalKm / goalKm) * 100));

      // อัปเดตหน้า Home
      document.getElementById('weekly-current').textContent = totalKm.toFixed(1);
      document.getElementById('weekly-percent').textContent = `${pct}%`;
      document.getElementById('weekly-percent-text').textContent = `${pct}%`;
      document.getElementById('weekly-progress-fill').style.width = `${pct}%`;
      document.getElementById('stat-calories').textContent = totalCal.toLocaleString();

      const latest = sessions[0];
      document.getElementById('recent-title').textContent = latest.title;
      document.getElementById('recent-date').textContent = `${formatThaiDate(latest.run_date)} • ${formatDurationShort(latest.duration_seconds)}`;
      document.getElementById('recent-distance').textContent = `${Number(latest.distance_km).toFixed(2)} กม.`;

      // อัปเดตหน้า Stats
      document.getElementById('stats-total-km').textContent = `${totalKm.toFixed(1)} กม.`;
      document.getElementById('stats-total-count').textContent = `${sessions.length} ครั้ง`;
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      document.getElementById('stats-total-time').textContent = `${hrs} ชม. ${mins} น.`;
      document.getElementById('pr-longest').textContent = `${longest.toFixed(1)} กม.`;

      // แสดงรายการประวัติ + ปุ่ม Update สถานะ
      const historyList = document.getElementById('history-list');
      historyList.innerHTML = sessions.map(item => `
        <div class="history-item">
          <div>
            <strong>${item.title}</strong>
            <div class="muted-small">${formatThaiDate(item.run_date)} • Pace ${item.avg_pace}</div>
            <button class="status-btn ${item.status === 'verified' ? 'verified' : ''}"
              onclick="toggleRunStatus('${item.id}', '${item.status}')">
              ${item.status === 'verified' ? '✓ ตรวจสอบแล้ว' : 'สถานะ: เสร็จสิ้น (กดเพื่อยืนยัน)'}
            </button>
          </div>
          <div style="text-align:right;">
            <strong class="lime-text">${Number(item.distance_km).toFixed(2)} กม.</strong>
            <div class="muted-small">${item.calories} kcal</div>
          </div>
        </div>
      `).join('');
    }
  } catch (err) {
    console.error('Supabase error:', err);
    document.getElementById('db-status-badge').textContent = 'ยังไม่ได้ตั้งค่า Key';
  }
}

// ==================== UPDATE STATUS IN SUPABASE ====================
async function toggleRunStatus(sessionId, currentStatus) {
  const nextStatus = currentStatus === 'verified' ? 'completed' : 'verified';
  const { error } = await db
    .from('run_sessions')
    .update({ status: nextStatus })
    .eq('id', sessionId);

  if (error) {
    alert('อัปเดตสถานะไม่สำเร็จ: ' + error.message);
    return;
  }
  loadDashboardData();
}

// ==================== LIVE RUN SIMULATION ====================
function startLiveRun() {
  clearInterval(runInterval);
  elapsedSeconds = 0;
  simulatedDistance = 0;
  isPaused = false;

  const modeNames = {
    outdoor: 'กำลังวิ่งกลางแจ้ง',
    treadmill: 'กำลังวิ่งลู่วิ่ง',
    trail: 'กำลังวิ่งเทรล'
  };
  document.getElementById('live-mode-label').textContent = modeNames[selectedMode];
  document.getElementById('btn-pause-run').textContent = 'พัก';
  navigateTo('run');

  runInterval = setInterval(() => {
    if (isPaused) return;
    elapsedSeconds += 1;
    // จำลองความเร็วให้ทดสอบได้ง่าย (ประมาณ 0.01 กม./วินาที ในโหมดเดโม)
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

  lastCompletedRun = {
    distance_km: dist,
    duration_seconds: dur,
    avg_pace: '5:24',
    avg_hr: 156,
    calories: cal,
    mode: selectedMode
  };

  document.getElementById('sum-dist').textContent = `${dist.toFixed(2)} กม.`;
  document.getElementById('sum-time').textContent = formatDurationShort(dur);
  document.getElementById('sum-pace').textContent = '5:24';
  document.getElementById('sum-cal').textContent = `${cal} kcal`;

  // สร้าง Splits ตัวอย่าง
  const splits = [
    { km: 1, pace: '5:34', fast: false },
    { km: 2, pace: '5:22', fast: false },
    { km: 3, pace: '5:08', fast: true }
  ];
  document.getElementById('splits-list').innerHTML = splits.map(s => `
    <div class="split-row ${s.fast ? 'split-fastest' : ''}">
      <span>กม. ${s.km} ${s.fast ? '★ เร็วสุด' : ''}</span>
      <strong>${s.pace}</strong>
    </div>
  `).join('');

  navigateTo('summary');
}

// ==================== CREATE IN SUPABASE ====================
async function saveRunToSupabase() {
  if (!lastCompletedRun) {
    navigateTo('home');
    return;
  }

  const title = document.getElementById('summary-title-input').value.trim() || 'วิ่งประจำวัน';
  const btn = document.getElementById('btn-save-run');
  btn.textContent = 'กำลังบันทึก...';
  btn.disabled = true;

  const { data: insertedSession, error } = await db
    .from('run_sessions')
    .insert([{
      runner_id: currentRunnerId,
      title: title,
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

  if (error) {
    alert('บันทึกไม่สำเร็จ: ' + error.message);
    return;
  }

  // บันทึก split ลงตารางที่ 3 ด้วย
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
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s} นาที`;
}

function formatThaiDate(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}