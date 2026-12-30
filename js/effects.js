import { LEVELS } from './defaults.js';

const PARTICLE_SETS = {
  hearts: ['💖', '💗', '✨', '💕', '🌸', '🎀'],
  confetti: ['🎉', '✨', '💛', '💖', '🌟', '🎟️'],
  sparkle: ['✨', '⭐', '💫', '💛', '💖']
};

export function launchCelebration(type = 'hearts', originEl = null) {
  const layer = document.getElementById('fxLayer');
  if (!layer) return;

  let startX = window.innerWidth / 2;
  let startY = window.innerHeight * 0.42;
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const rect = originEl.getBoundingClientRect();
    startX = rect.left + rect.width / 2;
    startY = rect.top + rect.height / 2;
  }

  const symbols = PARTICLE_SETS[type] || PARTICLE_SETS.hearts;
  const count = type === 'confetti' ? 22 : 16;

  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'fx-particle';
    el.textContent = symbols[i % symbols.length];
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 70 + Math.random() * 130;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 65;
    const rot = (Math.random() - 0.5) * 320;
    const dur = 0.95 + Math.random() * 0.55;

    el.style.left = `${startX}px`;
    el.style.top = `${startY}px`;
    el.style.setProperty('--dx', `${dx.toFixed(0)}px`);
    el.style.setProperty('--dy', `${dy.toFixed(0)}px`);
    el.style.setProperty('--rot', `${rot.toFixed(0)}deg`);
    el.style.setProperty('--dur', `${dur.toFixed(2)}s`);
    layer.appendChild(el);

    setTimeout(() => el.remove(), dur * 1000 + 80);
  }
}

export function showFloatingScore(text, originEl = null) {
  const layer = document.getElementById('fxLayer');
  if (!layer) return;

  let startX = window.innerWidth / 2;
  let startY = window.innerHeight * 0.36;
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const rect = originEl.getBoundingClientRect();
    startX = rect.left + rect.width / 2;
    startY = Math.max(90, rect.top);
  }

  const el = document.createElement('div');
  el.className = 'fx-score';
  el.textContent = text;
  el.style.left = `${startX}px`;
  el.style.top = `${startY}px`;
  layer.appendChild(el);

  setTimeout(() => el.remove(), 1400);
}

export function animateNumber(el, from, to, duration = 620) {
  if (!el) return;
  if (from === to) {
    el.textContent = String(to);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = Math.round(from + (to - from) * eased);
    el.textContent = String(current);
    if (progress < 1) {
      requestAnimationFrame(tick);
    }
  }
  requestAnimationFrame(tick);
}

export function showToast(message) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-8px)';
    toast.style.transition = 'opacity 0.25s, transform 0.25s';
    setTimeout(() => toast.remove(), 260);
  }, 2400);
}

export function getLevelInfo(totalEarned) {
  let current = LEVELS[0];
  let next = LEVELS[1] || null;
  for (let i = 0; i < LEVELS.length; i++) {
    if (totalEarned >= LEVELS[i].minPoints) {
      current = LEVELS[i];
      next = LEVELS[i + 1] || null;
    }
  }
  let percent = 100;
  let remaining = 0;
  if (next) {
    const span = next.minPoints - current.minPoints;
    const gained = totalEarned - current.minPoints;
    percent = Math.min(100, Math.max(0, Math.round((gained / span) * 100)));
    remaining = Math.max(0, next.minPoints - totalEarned);
  }
  return { current, next, percent, remaining };
}

export function getMascotMood({ todayCount, totalTasks, streak, pendingCount, role, daysToWeekend }) {
  if (role === 'gf') {
    if (pendingCount > 0) {
      return {
        mood: 'excited',
        speech: `男朋友交了 ${pendingCount} 份打卡作業等你批改喔！快去看看他拍了什麼 💌`
      };
    }
    return {
      mood: 'cozy',
      speech: '目前沒有待審核打卡～週末 Staycation 記得幫他蓋章核銷獎勵券喔 🎀'
    };
  }

  if (todayCount >= totalTasks && totalTasks > 0) {
    return {
      mood: 'star',
      speech: '今日任務全部大滿貫！你是最棒的滿分男友，快去看看想換哪張獎勵券 🎉'
    };
  }
  if (streak >= 3) {
    return {
      mood: 'happy',
      speech: `太厲害啦！已經連續打卡 ${streak} 天 🔥 週末 Staycation 獎勵券在向你招手！`
    };
  }
  if (todayCount > 0) {
    return {
      mood: 'happy',
      speech: `今天已完成 ${todayCount} 項打卡啦～再接再厲，距離週末 Staycation 還有 ${daysToWeekend} 天 ✨`
    };
  }
  if (daysToWeekend === 0) {
    return {
      mood: 'excited',
      speech: '週末 Staycation 到啦！快打開「我的票夾」享受你努力換來的獎勵券吧 🏨💖'
    };
  }
  return {
    mood: 'cozy',
    speech: `今天還沒打卡喔～說聲「我愛你」或分享生活照，先拿積分離獎勵券更近一步 💪`
  };
}

export function renderMascotSvg(mood = 'cozy') {
  const blushOpacity = mood === 'excited' || mood === 'star' ? '0.85' : '0.55';
  const mouthPath =
    mood === 'excited' || mood === 'star'
      ? 'M37 52 Q45 62 53 52 Z'
      : 'M38 53 Q45 59 52 53';
  const mouthFill = mood === 'excited' || mood === 'star' ? '#D46A7E' : 'none';
  const accessory =
    mood === 'star'
      ? '<text x="64" y="24" font-size="18">👑</text>'
      : mood === 'happy' || mood === 'excited'
      ? '<text x="65" y="25" font-size="16">💖</text>'
      : '<text x="66" y="25" font-size="15">✨</text>';

  return `
    <svg class="mascot-svg" viewBox="0 0 90 90" aria-label="可愛打卡小熊">
      <!-- Ears -->
      <circle cx="24" cy="26" r="12" fill="#D4A373" stroke="#745132" stroke-width="2.5"/>
      <circle cx="24" cy="26" r="6" fill="#F2B8C6"/>
      <circle cx="66" cy="26" r="12" fill="#D4A373" stroke="#745132" stroke-width="2.5"/>
      <circle cx="66" cy="26" r="6" fill="#F2B8C6"/>
      <!-- Face -->
      <circle cx="45" cy="48" r="28" fill="#E3B587" stroke="#745132" stroke-width="2.5"/>
      <!-- Snout -->
      <ellipse cx="45" cy="54" rx="13" ry="10" fill="#FFF7EE"/>
      <!-- Nose -->
      <ellipse cx="45" cy="49" rx="4.2" ry="3" fill="#542B35"/>
      <!-- Mouth -->
      <path d="${mouthPath}" fill="${mouthFill}" stroke="#542B35" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Eyes -->
      <g class="mascot-eye">
        <circle cx="34" cy="43" r="3.4" fill="#3B2329"/>
        <circle cx="35.2" cy="41.8" r="1.2" fill="#FFF"/>
      </g>
      <g class="mascot-eye">
        <circle cx="56" cy="43" r="3.4" fill="#3B2329"/>
        <circle cx="57.2" cy="41.8" r="1.2" fill="#FFF"/>
      </g>
      <!-- Blush -->
      <ellipse cx="27" cy="51" rx="5" ry="3" fill="#F28FA8" opacity="${blushOpacity}"/>
      <ellipse cx="63" cy="51" rx="5" ry="3" fill="#F28FA8" opacity="${blushOpacity}"/>
      <!-- Tiny heart bow -->
      <path d="M45 79 C45 79 38 74 38 70.5 C38 68.5 39.8 67 41.8 67 C43.2 67 44.3 67.8 45 68.9 C45.7 67.8 46.8 67 48.2 67 C50.2 67 52 68.5 52 70.5 C52 74 45 79 45 79 Z" fill="#F2B8C6" stroke="#6D3B47" stroke-width="1.5"/>
      ${accessory}
    </svg>
  `;
}
