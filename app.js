const find = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const header = find('.site-header');
const progressBar = find('#scroll-progress');
const flightLayer = find('#flight-layer');
const phoneRail = find('.phone-rail');
const canvas = find('#orbit-canvas');
const ctx = canvas.getContext('2d');
const island = find('#island');
const capsule = find('.capsule');
const trigger = find('#island-trigger');
const panel = find('#island-panel');
const pages = find('.panel-pages');
const closeButton = find('#island-close');
const hint = find('#island-hint');
const motionButton = find('#motion-control');
const orbitTiles = all('[data-orbit-view]');
const panelTabs = all('.panel-nav [data-panel-view]');
const panelPages = all('[data-page]');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const mousePointer = matchMedia('(hover: hover)');
const phoneLayout = matchMedia('(max-width: 680px), (hover: none) and (pointer: coarse) and (max-width: 1024px) and (max-height: 500px)');
const stations = all('[data-flight]').map(section => {
  const [x, y, view] = section.dataset.flight.split(' ');
  return { section, x: Number(x), y: Number(y), view, offset: 0 };
});
const phoneStories = stations.map(({ section }) => ({
  port: section.querySelector('.phone-port'),
  preview: section.querySelector('.phone-peek'),
  copy: section.querySelector('.story-copy'),
  content: section.querySelector('.story-content')
}));
const capsuleModes = ['idle', 'media', 'downloads', 'idle', 'idle', 'idle'];
const orbitPhases = [3.52, 1.38, .08, 4.84];
const NS = 'http://www.w3.org/2000/svg';

let viewportWidth = 1;
let viewportHeight = 1;
let headerHeight = 0;
let phoneRoute;
let phoneAnimatedScroll;
let phoneFrameTime = 0;
let visiblePeek;
let capsuleClearance = 0;
let maxScroll = 1;
let pixelRatio = 1;
let landingY = .71;
let activeStage = 0;
let activePage = 'home';
let expanded = false;
let pinned = false;
let opener = null;
let hoverBlocked = false;
let closeTimer;
let outgoingFocus;
let animationFrame = 0;
let lastFrame = 0;
let orbitalPhase = 0;
let motionPaused = reducedMotion.matches;
let hoveredTile = null;

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
const mix = (a, b, t) => a + (b - a) * t;

function makeIcon(name) {
  const icon = document.createElementNS(NS, 'svg');
  const use = document.createElementNS(NS, 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  icon.append(use);
  return icon;
}

function selectPanelPage(page) {
  if (page === activePage) return;
  activePage = page;
  panel.dataset.view = page;
  for (const tab of panelTabs) tab.setAttribute('aria-pressed', String(tab.dataset.panelView === page));
  for (const content of panelPages) content.hidden = content.dataset.page !== page;
  pages.scrollTop = 0;
  nextFrame();
}

function updateHint() {
  hint.textContent = mousePointer.matches ? 'Наведите на остров' : 'Коснитесь острова';
}

function openIsland({ page, keepOpen = false, source = null, focus = false } = {}) {
  clearTimeout(closeTimer);
  if (page) selectPanelPage(page === 'current' ? stations[activeStage].view : page);
  expanded = true;
  pinned ||= keepOpen;
  if (source) opener = source;
  island.classList.add('is-open');
  trigger.setAttribute('aria-expanded', 'true');
  capsule.inert = true;
  panel.inert = false;
  renderPosition(window.scrollY);
  if (focus) focusPanelTab();
  nextFrame();
}

function focusPanelTab() {
  panelTabs.find(tab => tab.dataset.panelView === activePage)?.focus({ preventScroll: true });
}

function closeIsland({ restoreFocus = false } = {}) {
  clearTimeout(closeTimer);
  if (!expanded) return;
  expanded = false;
  pinned = false;
  island.classList.remove('is-open');
  capsule.inert = false;
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) (opener?.isConnected ? opener : trigger).focus({ preventScroll: true });
  panel.inert = true;
  opener = null;
  setSettings(false);
  nextFrame();
}

function hoverOpen(event) {
  if (event.pointerType !== 'mouse' || hoverBlocked) return;
  openIsland({ page: expanded ? undefined : 'current' });
}

function startHoverClose() {
  hoverBlocked = false;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    if (!pinned && !panel.contains(document.activeElement)) closeIsland();
  }, 170);
}

trigger.addEventListener('pointerenter', hoverOpen);
find('.capsule-chevron').addEventListener('pointerenter', hoverOpen);
panel.addEventListener('pointerenter', () => clearTimeout(closeTimer));
island.addEventListener('pointerleave', event => {
  if (event.pointerType === 'mouse') startHoverClose();
});
island.addEventListener('focusout', () => {
  clearTimeout(outgoingFocus);
  outgoingFocus = setTimeout(() => {
    if (expanded && !pinned && !island.contains(document.activeElement) && !island.matches(':hover')) closeIsland();
  }, 0);
});

trigger.addEventListener('click', event => {
  openIsland({ page: 'current', keepOpen: true, source: trigger, focus: event.detail === 0 });
});
closeButton.addEventListener('click', () => {
  hoverBlocked = island.matches(':hover');
  closeIsland({ restoreFocus: true });
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && expanded) {
    hoverBlocked = island.matches(':hover');
    closeIsland({ restoreFocus: panel.contains(document.activeElement) });
  }
});
document.addEventListener('pointerdown', event => {
  if (expanded && !island.contains(event.target) && !event.target.closest('[data-open-view], [data-orbit-view]')) closeIsland();
});

for (const button of all('[data-open-view]')) {
  button.addEventListener('click', () => {
    openIsland({ page: button.dataset.openView, keepOpen: true, source: button.closest('.capsule') ? trigger : button, focus: true });
  });
}
for (const button of all('[data-panel-view]')) {
  button.addEventListener('click', () => {
    selectPanelPage(button.dataset.panelView);
    if (button.closest('[hidden]')) focusPanelTab();
  });
}
for (const tile of orbitTiles) {
  tile.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') hoveredTile = tile;
  });
  tile.addEventListener('pointerleave', () => {
    if (hoveredTile === tile) hoveredTile = null;
    nextFrame();
  });
  tile.addEventListener('focus', nextFrame);
  tile.addEventListener('blur', nextFrame);
  tile.addEventListener('click', () => {
    openIsland({ page: tile.dataset.orbitView, keepOpen: true, source: tile, focus: true });
  });
}

for (const link of all('a[href^="#"]')) {
  link.addEventListener('click', () => closeIsland());
}

const tracks = [
  { title: 'Weightless', source: 'Ambient Radio', position: '1:24', duration: '3:48', progress: 36.8 },
  { title: 'Soft Horizon', source: 'Ambient Radio', position: '0:28', duration: '4:02', progress: 11.6 },
  { title: 'Night Signals', source: 'Ambient Radio', position: '2:10', duration: '5:21', progress: 40.5 }
];
let trackIndex = 0;
let playing = true;
let focusActive = false;
let vpnOn = false;
let teamSelected = true;
const tasks = {
  team: [
    { title: 'Согласовать макет', detail: 'Сегодня, 16:00 · Лена', done: false },
    { title: 'Проверить материалы', detail: 'Завтра, 11:30 · Макс', done: false },
    { title: 'Собрать обратную связь', detail: 'Вся команда', done: true }
  ],
  personal: [
    { title: 'Разобрать загрузки', detail: 'Сегодня, 18:00', done: false },
    { title: 'Запланировать неделю', detail: 'Завтра, 10:00', done: false }
  ]
};

function paintMedia() {
  const track = tracks[trackIndex];
  for (const target of all('[data-track-title]')) target.textContent = track.title;
  for (const target of all('[data-track-source]')) target.textContent = track.source;
  for (const button of all('[data-action="play"]')) {
    button.setAttribute('aria-label', playing ? 'Поставить на паузу' : 'Продолжить воспроизведение');
    button.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  }
  find('#playing-status').textContent = playing ? 'СЕЙЧАС ИГРАЕТ' : 'НА ПАУЗЕ';
  find('#track-position').textContent = track.position;
  find('#track-duration').textContent = track.duration;
  for (const meter of all('[data-track-progress]')) meter.style.width = track.progress + '%';
}

const settingsButton = find('[data-action="settings"]');
const settings = find('#island-settings');
function setSettings(open) {
  settings.hidden = !open;
  settingsButton.setAttribute('aria-expanded', String(open));
}

const taskTabs = all('[data-task-tab]');
const taskPages = all('[data-task-page]');
function selectTaskTab(selected) {
  for (const tab of taskTabs) tab.setAttribute('aria-pressed', String(tab.dataset.taskTab === selected));
  for (const content of taskPages) content.hidden = content.dataset.taskPage !== selected;
}
for (const tab of taskTabs) tab.addEventListener('click', () => selectTaskTab(tab.dataset.taskTab));

function showTasks() {
  const space = teamSelected ? 'Команда · Студия' : 'Личное';
  find('#space-label').textContent = space;
  find('[data-peek-space]').textContent = space;
  for (const tab of taskTabs) tab.hidden = !teamSelected && ['chat', 'members'].includes(tab.dataset.taskTab);
  find('.task-heading .native-caption').hidden = !teamSelected;
  const list = find('#task-list');
  const currentTasks = tasks[teamSelected ? 'team' : 'personal'];
  const entries = currentTasks.map(task => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const check = document.createElement('span');
    const copy = document.createElement('span');
    const title = document.createElement('strong');
    const detail = document.createElement('small');
    title.textContent = task.title;
    detail.textContent = task.detail;
    copy.append(title, detail);
    check.className = 'task-check';
    check.append(makeIcon('check'));
    button.type = 'button';
    button.className = 'native-card list-row task-toggle';
    button.setAttribute('aria-pressed', String(task.done));
    button.append(check, copy);
    button.addEventListener('click', () => {
      task.done = !task.done;
      button.setAttribute('aria-pressed', String(task.done));
      showTaskPreview(currentTasks);
    });
    item.append(button);
    return item;
  });
  list.replaceChildren(...entries);
  showTaskPreview(currentTasks);
  selectTaskTab('list');
}

function showTaskPreview(currentTasks) {
  const task = currentTasks.find(entry => !entry.done) ?? currentTasks[0];
  find('[data-peek-task]').textContent = task.title;
  find('[data-peek-task-detail]').textContent = task.detail;
  find('.peek-task').dataset.done = String(task.done);
}

const periods = {
  day: { label: 'Сегодня', total: '2 ч 48 мин', bars: [15, 28, 36, 66, 52, 89, 70, 26, 62, 47, 78, 28], apps: ['1 ч 24 мин', '56 мин'] },
  week: { label: 'Последние 7 дней', total: '19 ч 36 мин', bars: [31, 81, 59, 74, 95, 56, 42], apps: ['9 ч 47 мин', '6 ч 32 мин'] }
};
const periodButtons = all('[data-period]');
function showPeriod(period) {
  const data = periods[period];
  for (const button of periodButtons) button.setAttribute('aria-pressed', String(button.dataset.period === period));
  find('#time-period-label').textContent = data.label;
  find('#time-total').textContent = data.total;
  all('.screen-list small').forEach((element, index) => { element.textContent = data.apps[index]; });
  const bars = data.bars.map(height => {
    const bar = document.createElement('i');
    bar.style.setProperty('--bar-height', height + '%');
    return bar;
  });
  find('#chart-bars').replaceChildren(...bars);
  find('[data-peek-time]').textContent = data.total;
  find('[data-peek-period]').textContent = data.label;
  find('.peek-bars').replaceChildren(...bars.slice(-7).map(bar => bar.cloneNode()));
}
for (const button of periodButtons) button.addEventListener('click', () => showPeriod(button.dataset.period));

const actions = {
  play() {
    playing = !playing;
    paintMedia();
  },
  previous() {
    trackIndex = (trackIndex + tracks.length - 1) % tracks.length;
    paintMedia();
  },
  next() {
    trackIndex = (trackIndex + 1) % tracks.length;
    paintMedia();
  },
  mic() { toggleVoice('mic'); },
  headphones() { toggleVoice('headphones'); },
  focus(button) {
    focusActive = !focusActive;
    button.setAttribute('aria-pressed', String(focusActive));
    find('#focus-label').textContent = focusActive ? '24:59 · В работе' : '25 минут';
  },
  vpn(button) {
    vpnOn = !vpnOn;
    button.setAttribute('aria-pressed', String(vpnOn));
    const label = vpnOn ? 'VPN подключён · демо' : 'VPN выключен';
    find('#vpn-lamp').classList.toggle('is-on', vpnOn);
    find('#vpn-state').textContent = label;
    find('#home-vpn-status').textContent = label;
    find('#vpn-power-label').textContent = vpnOn ? 'Выключить' : 'Включить';
  },
  settings() { setSettings(settings.hidden); },
  space() {
    teamSelected = !teamSelected;
    showTasks();
  }
};

function toggleVoice(control) {
  const buttons = all('[data-action="' + control + '"]');
  const selection = buttons[0].getAttribute('aria-pressed') === 'true' ? 'false' : 'true';
  for (const button of buttons) button.setAttribute('aria-pressed', selection);
}
for (const button of all('[data-action]')) {
  button.addEventListener('click', () => actions[button.dataset.action](button));
}

function measureFlight() {
  viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  viewportHeight = window.innerHeight;
  headerHeight = header.offsetHeight;
  maxScroll = Math.max(1, document.documentElement.scrollHeight - viewportHeight);
  const phone = phoneLayout.matches;
  if (phone) {
    measurePhoneRoute(window.scrollY);
    island.style.setProperty('--panel-room', Math.max(160, viewportHeight - phoneRoute.safeTop - 24) + 'px');
    nextFrame();
    return;
  }
  phoneRoute = undefined;
  phoneAnimatedScroll = undefined;
  const maxCapsuleWidth = parseFloat(getComputedStyle(island).getPropertyValue('--capsule-large')) || 354;
  capsuleClearance = Math.min(viewportWidth / 2, maxCapsuleWidth / 2 + 12);
  pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewportWidth * pixelRatio);
  canvas.height = Math.round(viewportHeight * pixelRatio);
  const clearance = Math.min(viewportHeight * .18, 145);
  const heroBottom = find('.hero-copy').getBoundingClientRect().bottom + window.scrollY;
  landingY = Math.max(stations[0].y, Math.min((heroBottom + 64) / viewportHeight, .88));
  for (const [index, station] of stations.entries()) {
    station.offset = index === 0 ? 0 :
      clamp(station.section.getBoundingClientRect().top + window.scrollY - clearance, 0, maxScroll);
  }
  island.style.setProperty('--panel-room', Math.max(160, viewportHeight - headerHeight - 24) + 'px');
  nextFrame();
}

function measurePhoneRoute(scrollY) {
  const rail = phoneRail.getBoundingClientRect();
  const safeTop = parseFloat(getComputedStyle(phoneRail).paddingTop) || 0;
  const regions = phoneStories.map(({ port, preview, copy, content }, index) => {
    const bounds = port.getBoundingClientRect();
    return {
      content,
      preview,
      sectionTop: stations[index].section.getBoundingClientRect().top + scrollY,
      copyTop: copy.getBoundingClientRect().top + scrollY,
      top: bounds.top + scrollY,
      bottom: bounds.bottom + scrollY,
      left: bounds.left,
      right: bounds.right
    };
  });
  const halfHeight = capsule.offsetHeight / 2;
  const firstPort = regions[0];
  // Keep the lane steady when a phone's address bar changes the height while scrolling.
  const keepRailY = phoneRoute?.viewportWidth === viewportWidth && (scrollY > 0 || phoneRoute.viewportHeight !== viewportHeight);
  const railY = clamp(keepRailY ? phoneRoute.railY : (firstPort.top + firstPort.bottom) / 2, safeTop + halfHeight + 9,
    keepRailY ? viewportHeight - halfHeight - 12 :
    Math.min(viewportHeight * .70, viewportHeight - halfHeight - 12));
  phoneRoute = {
    railX: rail.left + rail.width / 2,
    railY,
    viewportWidth,
    viewportHeight,
    safeTop,
    halfHeight,
    regions
  };
}

function easeInOut(value) {
  return value * value * (3 - 2 * value);
}

function easeHorizontalFlight(progress) {
  const ramp = .18;
  const edge = Math.min(progress, 1 - progress);
  const distance = edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2;
  const eased = distance / (1 - ramp);
  return progress > .5 ? 1 - eased : eased;
}

function followPhoneScroll(scrollY, timestamp) {
  const elapsed = clamp(timestamp - phoneFrameTime, 1, 34);
  phoneFrameTime = timestamp;
  if (phoneAnimatedScroll === undefined || reducedMotion.matches || document.hidden) {
    phoneAnimatedScroll = scrollY;
    return false;
  }

  const follow = 1 - Math.exp(-elapsed / 118);
  phoneAnimatedScroll = clamp(mix(phoneAnimatedScroll, scrollY, follow), scrollY - 34, scrollY + 34);
  if (Math.abs(phoneAnimatedScroll - scrollY) > .25) return true;
  phoneAnimatedScroll = scrollY;
  return false;
}

function renderPhoneRoute(scrollY) {
  const { regions, railX, railY: cy, halfHeight } = phoneRoute;
  const motionY = phoneAnimatedScroll ?? scrollY;
  // Use the live scroll position for clearance so the capsule can immediately retreat sideways.
  const worldY = scrollY + cy;
  let stage = 0;
  while (stage + 1 < regions.length && worldY >= regions[stage + 1].sectionTop) stage++;
  const region = regions[stage];

  // The capsule can widen only above the preview. Between stages it fits in the side lane.
  const freeDepth = Math.min(worldY - region.top, region.bottom - worldY) - halfHeight - 8;
  const dockingDepth = clamp((region.bottom - region.top) / 2 - halfHeight - 8, 1, 46);
  const docking = easeHorizontalFlight(clamp(freeDepth / dockingDepth, 0, 1));
  const fullWidth = clamp(region.right - region.left - 24, 46, 252);
  const anchor = mix(region.left, region.right, stations[stage].x);
  const destinationX = clamp(anchor, region.left + fullWidth / 2 + 12, region.right - fullWidth / 2 - 12);
  const width = mix(46, fullWidth, docking);
  const cx = mix(railX, destinationX, docking);
  const iconTravel = easeInOut(clamp((width - 52) / 137, 0, 1));
  const capsuleDetails = easeInOut(clamp((width - 186) / 49, 0, 1));
  island.style.setProperty('--phone-capsule-width', width + 'px');
  island.style.setProperty('--phone-orbit-left', mix((width - 31) / 2, 8, iconTravel) + 'px');
  island.style.setProperty('--phone-capsule-detail', String(capsuleDetails));
  island.dataset.phoneCompact = String(width < 186);
  if (visiblePeek !== region.preview) visiblePeek?.style.removeProperty('--peek-open');
  visiblePeek = region.preview;
  visiblePeek.style.setProperty('--peek-open', String(docking));
  if (docking > 0) {
    visiblePeek.style.setProperty('--peek-lead-x', (cx - region.left - 11) + 'px');
    visiblePeek.style.setProperty('--peek-lead-height', Math.max(0, region.bottom - worldY - halfHeight + 5) + 'px');
  }

  for (const item of regions) {
    const screenTop = item.copyTop - motionY;
    const arrival = reducedMotion.matches ? 1 : clamp((viewportHeight * .96 - screenTop) / (viewportHeight * .71), 0, 1);
    if (item.arrival === arrival) continue;
    item.arrival = arrival;
    const progress = easeInOut(arrival);
    const detail = easeInOut(clamp((arrival - .12) / .88, 0, 1));
    item.content.style.setProperty('--phone-copy-depth', (-620 * (1 - progress)) + 'px');
    item.content.style.setProperty('--phone-copy-drop', (30 * (1 - progress)) + 'px');
    item.content.style.setProperty('--phone-copy-pitch', (-18 * (1 - progress)) + 'deg');
    item.content.style.setProperty('--phone-copy-opacity', String(.09 + .91 * progress));
    item.content.style.setProperty('--phone-detail-opacity', String(.22 + .78 * detail));
    item.content.style.setProperty('--phone-detail-drop', (10 * (1 - detail)) + 'px');
  }
  return { cx, cy, stage };
}

function interpolateFlight(scrollY) {
  let index = 0;
  while (index + 1 < stations.length && scrollY >= stations[index + 1].offset) index++;
  const from = stations[index];
  const to = stations[Math.min(index + 1, stations.length - 1)];
  const fraction = clamp((scrollY - from.offset) / Math.max(1, to.offset - from.offset), 0, 1);
  const stage = index + (from !== to && fraction >= .57 ? 1 : 0);
  const smooth = easeInOut(fraction);
  return { stage, from, to, smooth };
}

function renderPosition(scrollY) {
  const phone = phoneLayout.matches;
  const position = phone ? renderPhoneRoute(scrollY) : desktopPosition(scrollY);
  const { cx, cy, stage } = position;
  if (stage !== activeStage) {
    activeStage = stage;
    flightLayer.dataset.stage = String(stage);
    island.dataset.capsule = capsuleModes[stage];
    if (!expanded || (!pinned && !panel.contains(document.activeElement))) selectPanelPage(stations[stage].view);
  }

  island.style.transform = 'translate3d(' + cx + 'px,' + cy + 'px,0)';

  if (expanded) {
    const panelMeasure = panel.offsetWidth;
    const panelHalfWidth = panelMeasure / 2;
    const panelHeight = panel.offsetHeight;
    const panelCX = phone ? viewportWidth / 2 : clamp(cx, panelHalfWidth + 10, viewportWidth - panelHalfWidth - 10);
    const minTop = phone ? phoneRoute.safeTop + 12 : headerHeight + 10;
    const maxTop = viewportHeight - panelHeight - 12;
    const top = phone ? clamp((viewportHeight - panelHeight) / 2, minTop, maxTop) : clamp(cy - 22, minTop, maxTop);
    panel.style.setProperty('--popover-x', (panelCX - cx) + 'px');
    panel.style.setProperty('--popover-y', (top - cy) + 'px');
    panel.style.setProperty('--transform-x', (panelHalfWidth + cx - panelCX) + 'px');
    panel.style.setProperty('--transform-y', clamp(cy - top, 0, panelHeight) + 'px');
  }
  return { cx, cy, roll: mix(-.36, -.53, Math.abs(cx / viewportWidth - .50) * 2) };
}

function desktopPosition(scrollY) {
  const { stage, from, to, smooth } = interpolateFlight(scrollY);
  const reduced = reducedMotion.matches;
  const stationX = station => clamp(station.x * viewportWidth, capsuleClearance, viewportWidth - capsuleClearance);
  const cx = reduced ? stationX(stations[stage]) : mix(stationX(from), stationX(to), smooth);
  const curve = reduced ? 0 : Math.sin(smooth * Math.PI) * (from.y > to.y ? -.055 : .065);
  const stationY = station => station === stations[0] ? landingY : station.y;
  const routeY = reduced ? stationY(stations[stage]) : mix(stationY(from), stationY(to), smooth) + curve;
  const cy = clamp(routeY * viewportHeight, headerHeight + 59, viewportHeight - 67);
  return { cx, cy, stage };
}

function installPhoneScrolling() {
  const scrollMultiplier = .52;
  const canHandleTouch = 'PointerEvent' in window && window.CSS?.supports?.('touch-action', 'pan-x pinch-zoom');
  let listeners;
  let gesture;
  let momentumFrame = 0;
  let remainder = 0;
  let blockClickUntil = 0;

  function isPageTarget(target) {
    return !expanded && target instanceof Element &&
      target.closest('.site-header, #presentation, .site-footer, .capsule') &&
      !target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
  }

  function stopMomentum() {
    if (momentumFrame) cancelAnimationFrame(momentumFrame);
    momentumFrame = 0;
    remainder = 0;
  }

  function movePage(distance) {
    const amount = Math.trunc(distance + remainder);
    remainder += distance - amount;
    if (!amount) return true;
    const position = window.scrollY;
    const destination = clamp(position + amount, 0, maxScroll);
    if (destination === position) return false;
    window.scrollTo({ top: destination, behavior: 'instant' });
    return destination === position + amount;
  }

  function glide(velocity) {
    let previous = performance.now();
    function step(timestamp) {
      momentumFrame = 0;
      if (expanded || document.hidden) return;
      const elapsed = clamp(timestamp - previous, 1, 32);
      previous = timestamp;
      velocity *= Math.exp(-elapsed / 105);
      if (Math.abs(velocity) >= .035 && movePage(velocity * elapsed)) {
        momentumFrame = requestAnimationFrame(step);
      }
    }
    momentumFrame = requestAnimationFrame(step);
  }

  function startGesture(event) {
    stopMomentum();
    blockClickUntil = 0;
    gesture = null;
    if (event.pointerType === 'mouse' || !event.isPrimary || !isPageTarget(event.target)) return;
    gesture = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      dragging: false
    };
  }

  function dragPage(event) {
    if (gesture?.id !== event.pointerId || expanded) return;
    if (!gesture.dragging) {
      const x = Math.abs(event.clientX - gesture.startX);
      const y = Math.abs(event.clientY - gesture.startY);
      if (Math.max(x, y) < 6) return;
      if (x > y) {
        gesture = null;
        return;
      }
      gesture.dragging = true;
    }
    const distance = (gesture.lastY - event.clientY) * scrollMultiplier;
    movePage(distance);
    const velocity = distance / Math.max(8, event.timeStamp - gesture.lastTime);
    gesture.velocity = clamp(mix(gesture.velocity, velocity, .72), -.82, .82);
    gesture.lastY = event.clientY;
    gesture.lastTime = event.timeStamp;
  }

  function endGesture(event) {
    if (gesture?.id !== event.pointerId) return;
    const finished = gesture;
    gesture = null;
    if (!finished.dragging || event.type === 'pointercancel') return;
    blockClickUntil = performance.now() + 350;
    if (event.timeStamp - finished.lastTime <= 80) glide(finished.velocity);
  }

  function preventDragClick(event) {
    if (event.detail === 0 || performance.now() >= blockClickUntil) return;
    blockClickUntil = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function scrollWheel(event) {
    if (!event.cancelable || event.ctrlKey || event.shiftKey || !isPageTarget(event.target) || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (momentumFrame) stopMomentum();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    event.preventDefault();
    movePage(event.deltaY * unit * scrollMultiplier);
  }

  function updateListeners() {
    const enabled = phoneLayout.matches && !reducedMotion.matches;
    document.documentElement.classList.toggle('slow-phone-scroll', enabled && Boolean(canHandleTouch));
    if (!enabled) {
      listeners?.abort();
      listeners = null;
      gesture = null;
      blockClickUntil = 0;
      stopMomentum();
      return;
    }
    if (listeners) return;
    listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    window.addEventListener('wheel', scrollWheel, { ...options, passive: false });
    if (canHandleTouch) {
      window.addEventListener('pointerdown', startGesture, options);
      window.addEventListener('pointermove', dragPage, options);
      window.addEventListener('pointerup', endGesture, options);
      window.addEventListener('pointercancel', endGesture, options);
      window.addEventListener('click', preventDragClick, options);
    }
  }

  phoneLayout.addEventListener('change', updateListeners);
  reducedMotion.addEventListener('change', updateListeners);
  updateListeners();
}

function project(angle, cx, cy, radiusX, radiusY, roll) {
  const z = Math.sin(angle);
  const x = radiusX * Math.cos(angle);
  const y = radiusY * z;
  const perspective = 1 / (1 - z * .12);
  const cos = Math.cos(roll);
  const sin = Math.sin(roll);
  return {
    x: cx + (x * cos - y * sin) * perspective,
    y: cy + (x * sin + y * cos) * perspective,
    z,
    perspective
  };
}

function orbitLine(cx, cy, rx, ry, roll, ink, dash = []) {
  ctx.beginPath();
  for (let sample = 0; sample <= 80; sample++) {
    const vertex = project(sample / 80 * Math.PI * 2, cx, cy, rx, ry, roll);
    if (!sample) ctx.moveTo(vertex.x, vertex.y);
    else ctx.lineTo(vertex.x, vertex.y);
  }
  ctx.strokeStyle = ink;
  ctx.setLineDash(dash);
  ctx.stroke();
}

function drawOrbits(cx, cy, rx, ry, roll) {
  if (!ctx) return;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);
  ctx.lineWidth = 1;
  orbitLine(cx, cy, rx * 1.20, ry * 1.25, roll + .08, '#c5ee9b30', [3, 7]);
  orbitLine(cx, cy, rx * 1.02, ry * 1.16, roll + .62, '#a9caa927');
  orbitLine(cx, cy, rx, ry, roll, '#caecaa70');
  const point = project(orbitalPhase * -.7 + 5.15, cx, cy, rx * 1.02, ry * 1.16, roll + .62);
  ctx.beginPath();
  ctx.arc(point.x, point.y, 2.8, 0, 2 * Math.PI);
  ctx.fillStyle = '#c4f48aaa';
  ctx.fill();
}

function nextFrame() {
  if (!animationFrame) animationFrame = requestAnimationFrame(renderFlight);
}

function renderFlight(timestamp) {
  animationFrame = 0;
  const scrollY = window.scrollY;
  const phone = phoneLayout.matches;
  const phoneIsMoving = phone && followPhoneScroll(scrollY, timestamp);
  const { cx, cy, roll } = renderPosition(scrollY);
  progressBar.style.transform = 'scaleX(' + clamp(scrollY / maxScroll, 0, 1) + ')';
  flightLayer.dataset.positionReady = 'true';
  if (phone) {
    lastFrame = 0;
    if (phoneIsMoving) nextFrame();
    return;
  }
  const moveTiles = !motionPaused && !document.hidden && !expanded && !hoveredTile && !orbitTiles.includes(document.activeElement);
  if (moveTiles && lastFrame) orbitalPhase = (orbitalPhase + Math.min(40, timestamp - lastFrame) * .00023) % (2 * Math.PI);

  const desktop = viewportWidth > 680;
  const size = desktop ? clamp(viewportWidth * .055, 54, 76) : 46;
  const sideSpace = Math.min(cx, viewportWidth - cx);
  const verticalSpace = Math.min(cy - headerHeight, viewportHeight - cy);
  const rx = clamp(Math.min(viewportWidth * (desktop ? .19 : .37), sideSpace - size * .58), 44, 268);
  const ry = clamp(Math.min(rx * .45, verticalSpace - size * .56), 29, 108);
  for (const [index, tile] of orbitTiles.entries()) {
    const angle = orbitPhases[index] + orbitalPhase;
    const point = project(angle, cx, cy, rx, ry, roll);
    const px = clamp(point.x, size * .63, viewportWidth - size * .63);
    const py = clamp(point.y, headerHeight + size * .64, viewportHeight - size * .65);
    const scale = (.93 + point.z * .13) * point.perspective;
    tile.style.setProperty('--tile-size', size + 'px');
    tile.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0) translate(-50%,-50%) perspective(470px) rotateX(' + (12 - 17 * point.z) + 'deg) rotateY(' + (15 * Math.cos(angle)) + 'deg) rotateZ(' + (12 * Math.sin(angle) - 4) + 'deg) scale(' + scale + ')';
    tile.style.zIndex = point.z > .3 ? '7' : '4';
  }
  drawOrbits(cx, cy, rx, ry, roll);
  lastFrame = moveTiles ? timestamp : 0;
  if (moveTiles) nextFrame();
}

function pauseMotion(paused) {
  motionPaused = paused;
  motionButton.setAttribute('aria-pressed', String(paused));
  motionButton.setAttribute('aria-label', paused ? 'Возобновить вращение приложений' : 'Приостановить вращение приложений');
  motionButton.querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
  nextFrame();
}

motionButton.addEventListener('click', () => pauseMotion(!motionPaused));
reducedMotion.addEventListener('change', event => pauseMotion(event.matches));
mousePointer.addEventListener('change', updateHint);
phoneLayout.addEventListener('change', measureFlight);
window.addEventListener('scroll', nextFrame, { passive: true });
window.addEventListener('resize', measureFlight, { passive: true });
document.addEventListener('visibilitychange', nextFrame);
new ResizeObserver(measureFlight).observe(find('#presentation'));
document.fonts?.ready.then(measureFlight);

updateHint();
paintMedia();
showTasks();
showPeriod('day');
measureFlight();
pauseMotion(motionPaused);
installPhoneScrolling();
