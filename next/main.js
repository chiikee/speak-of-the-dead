// Shown small under Start, so a stale cached copy can be spotted.
const APP_VERSION = 'v4-next';
$('app-version').textContent = APP_VERSION;

// --- EVENTS ---
$('btn-start').addEventListener('click', handleStartClick);
$('btn-restart').addEventListener('click', handleStartClick);
$('btn-main-menu').addEventListener('click', returnToMainMenu);

$('chk-keyboard-fallback').addEventListener('change', (e) => toggleKeyboardFallbackContainer(e.target.checked));

const typeInput = $('type-shooter-input');
const typeBtn = $('btn-type-shoot');

function handleTypeShoot() {
  const val = typeInput.value.trim();
  if (!val) return;
  typeInput.value = '';
  // Kana typed back to back (やばいやばい), then space-separated romaji (yabai yabai)
  const st = { pos: 0, shots: 0 };
  const ja = normJa(val);
  while (shootNextInStream(ja, st, true, false)) {}
  let hit = st.shots > 0;
  if (!hit) for (const tok of val.split(/\s+/)) if (tryShoot([tok], false)) hit = true;
  if (!hit && isGameRunning && !isPaused) {
    typeInput.classList.remove('input-miss');
    void typeInput.offsetWidth;
    typeInput.classList.add('input-miss');
  }
}
typeBtn.addEventListener('pointerdown', (e) => e.preventDefault()); // keep phone keyboard open
typeBtn.addEventListener('click', handleTypeShoot);
typeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); handleTypeShoot(); }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && isGameRunning && !isPaused) togglePause('user');
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('settings-modal').classList.contains('hidden')) return toggleSettings();
  if (!isGameRunning) return;
  if (!$('cheatsheet-modal').classList.contains('hidden')) toggleCheatSheet();
  else togglePause('user');
});

if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe($('game-area'));
window.addEventListener('resize', resizeCanvas);

// --- DEV MODE (?dev): silent testing without a mic ---
function findTargetAt(x, y) {
  const inBox = (b) => b && x >= b.tx - b.tw / 2 - 4 && x <= b.tx + b.tw / 2 + 4 &&
    y >= b.ty - b.th / 2 - 4 && y <= b.ty + b.th / 2 + 4;
  const inCircle = (c) => c && Math.hypot(x - c.x, y - c.y) <= c.r;
  // Pickups draw on top, so check them first; then nearest zombie first
  const ordered = [...zombies].sort((a, b) => (b.isFood ? 1 : 0) - (a.isFood ? 1 : 0) || a.z - b.z);
  return ordered.find((z) => inBox(z.lastBox) || (z.isFood && inCircle(z.lastIcon))) || null;
}

function setupDevMode() {
  if (!DEV_MODE) return;
  const badge = document.createElement('span');
  badge.className = 'dev-badge';
  badge.textContent = 'DEV';
  $('app-version').after(badge);
  $('mic-status-text').textContent = 'DEV mode (?dev): mic off — click any zombie or food label to fire.';
  $('mic-dot').className = 'w-3 h-3 shrink-0 rounded-full bg-yellow-500';

  const bar = document.createElement('div');
  bar.id = 'dev-bar';
  bar.className = 'dev-bar hidden';
  const addBtn = (label, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dev-btn';
    btn.textContent = label;
    btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(btn); });
    bar.appendChild(btn);
    return btn;
  };
  addBtn('CRIT', (btn) => {
    devCrit = !devCrit;
    btn.classList.toggle('dev-btn-active', devCrit);
    btn.setAttribute('aria-pressed', devCrit);
  });
  addBtn('HP 40', () => {
    if (!isGameRunning) return;
    playerHp = FOOD_LOW_HP;
    foodCooldown = 0;
    updateHUD();
  });
  addBtn('FOOD', () => {
    if (!isGameRunning) return;
    const bank = foodBank();
    zombies.push(new Food(bank[Math.floor(Math.random() * bank.length)]));
    foodCooldown = FOOD_COOLDOWN;
    soundEngine.playFoodSpawn();
    floatingTexts.push(new FloatingText('FOOD! SAY IT TO HEAL', W / 2, H * 0.3, '#4ade80'));
  });
  addBtn('BOSS', () => {
    if (!isGameRunning) return;
    const item = KANA_BANKS.BOSS_PHRASES[Math.floor(Math.random() * KANA_BANKS.BOSS_PHRASES.length)];
    zombies.push(new Zombie(item, true));
    soundEngine.playBossAlert();
    floatingTexts.push(new FloatingText('WARNING: BOSS APPROACHING!', W / 2, H * 0.3, '#c026d3'));
  });
  addBtn('RUSH', () => {
    if (!isGameRunning) return;
    triggerYabaiRush();
  });
  addBtn('-15 HP', () => {
    if (!isGameRunning || isPaused) return;
    playerHp -= 15;
    combo = 1;
    soundEngine.playDamage();
    triggerDamageFlash();
    if (playerHp <= 0) { playerHp = 0; updateHUD(); gameOver(); }
    else updateHUD();
  });
  $('game-area').appendChild(bar);

  canvas.addEventListener('pointerdown', (e) => {
    if (!isGameRunning || isPaused) return;
    const rect = canvas.getBoundingClientRect();
    const target = findTargetAt(e.clientX - rect.left, e.clientY - rect.top);
    if (!target) return;
    const crit = devCrit || e.shiftKey;
    micPeak = crit ? 1.0 : 0;
    updateSpeechBanner(`DEV: ${target.kana}${crit ? ' (CRIT)' : ''}`);
    executeShot(target, true);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!isGameRunning || isPaused) { canvas.style.cursor = 'default'; return; }
    const rect = canvas.getBoundingClientRect();
    canvas.style.cursor = findTargetAt(e.clientX - rect.left, e.clientY - rect.top) ? 'crosshair' : 'default';
  });
}

window.addEventListener('load', () => {
  setKanaMode('H_BASIC');
  setDifficulty('EASY');
  buildCharts();
  resizeCanvas();
  initSpeechRecognition();
  if (recognition) setEngine('browser');
  // Brave exposes the speech API but blocks the service behind it
  if (recognition && navigator.brave) {
    setEngine('local');
    $('mic-status-text').textContent = 'Brave blocks the browser speech service, so the built-in engine is selected.';
  }
  setupDevMode();
  render();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!isGameRunning) render(); });
});
