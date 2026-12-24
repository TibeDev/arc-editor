const categoryFor = (shot) => {
  if (shot.id.startsWith('gallery')) return 'Primitives';
  if (shot.id.startsWith('app-')) return 'App shell';
  if (shot.id.startsWith('settings-')) return 'Settings';
  if (shot.id.startsWith('agents-')) return 'Agents';
  if (shot.id.startsWith('github') || shot.id.startsWith('issues') || shot.id.startsWith('plugins')) return 'Panels';
  if (shot.id.startsWith('build') || shot.id.startsWith('run-debug') || shot.id.startsWith('debug')) return 'Build & Debug';
  if (shot.id.startsWith('remote')) return 'Remote';
  return 'Other';
};

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const setActive = (screenId, markerIndex, active) => {
  const card = document.getElementById(`screen-${screenId}`);
  if (!card) return;
  for (const el of card.querySelectorAll(`[data-marker="${markerIndex}"]`)) {
    el.classList.toggle('is-active', active);
  }
};

const bindCard = (card) => {
  const id = card.id.replace(/^screen-/, '');
  const controls = card.querySelectorAll('.marker, .marker-item');
  controls.forEach((control) => {
    const index = control.dataset.marker;
    const on = () => setActive(id, index, true);
    const off = () => setActive(id, index, false);
    control.addEventListener('mouseenter', on);
    control.addEventListener('mouseleave', off);
    control.addEventListener('focus', on);
    control.addEventListener('blur', off);
    control.addEventListener('click', () => {
      controls.forEach((other) => other.classList.remove('is-active'));
      for (const el of card.querySelectorAll(`[data-marker="${index}"]`)) el.classList.add('is-active');
    });
  });
};

(() => {
  const shots = window.MOTION_SHOTS || [];
  const screensEl = document.getElementById('screens');
  const filtersEl = document.getElementById('filters');
  const statsEl = document.getElementById('stats');
  const countEl = document.getElementById('result-count');
  const categories = [...new Set(shots.map(categoryFor))];

  const totalMarkers = shots.reduce((sum, shot) => sum + shot.markers.length, 0);
  statsEl.innerHTML = `
    <span class="stat"><strong>${shots.length}</strong> screens</span>
    <span class="stat"><strong>${totalMarkers}</strong> marked hotspots</span>
    <span class="stat"><strong>${new Set(shots.flatMap(s => s.markers.map(m => m.recipe))).size}</strong> recipe labels</span>
    <span class="stat"><strong>branch</strong> feature/motion-design-system</span>
  `;

  screensEl.innerHTML = shots.map((shot) => {
    const category = categoryFor(shot);
    const ratio = `${shot.viewport.width} / ${shot.viewport.height}`;
    const markers = shot.markers.map((marker, index) => {
      const n = index + 1;
      const style = `left:${marker.x}%;top:${marker.y}%;width:${marker.w}%;height:${marker.h}%;`;
      return `<button type="button" class="marker" style="${style}" data-screen="${escapeHtml(shot.id)}" data-marker="${index}" aria-label="Hotspot ${n}: ${escapeHtml(marker.title)}" title="${escapeHtml(marker.title)}"><span class="marker-num">${n}</span></button>`;
    }).join('');
    const list = shot.markers.map((marker, index) => {
      const n = index + 1;
      return `<li><button type="button" class="marker-item" data-screen="${escapeHtml(shot.id)}" data-marker="${index}">
        <span class="item-num">${n}</span>
        <span>
          <span class="item-title">${escapeHtml(marker.title)}</span>
          <span class="item-desc">${escapeHtml(marker.desc)}</span>
          <span class="item-recipe">${escapeHtml(marker.recipe)}</span>
        </span>
      </button></li>`;
    }).join('');
    return `<article class="screen" id="screen-${escapeHtml(shot.id)}" data-category="${escapeHtml(category)}">
      <header class="screen-head">
        <div>
          <p class="screen-kicker">${escapeHtml(category)} · ${escapeHtml(shot.url)}</p>
          <h3>${escapeHtml(shot.title)}</h3>
          <p class="screen-sub">${escapeHtml(shot.subtitle)}</p>
        </div>
        <span class="marker-count">${shot.markers.length} hotspots</span>
      </header>
      <div class="screen-body">
        <div class="shot-pane">
          <div class="shot-stage" style="aspect-ratio:${ratio};">
            <img src="${escapeHtml(shot.image)}" width="${shot.viewport.width}" height="${shot.viewport.height}" loading="lazy" alt="Screenshot: ${escapeHtml(shot.title)}">
            <div class="marker-layer">${markers}</div>
          </div>
        </div>
        <div class="desc-pane">
          <h4>What changed here</h4>
          <ul class="marker-list">${list}</ul>
        </div>
      </div>
    </article>`;
  }).join('');

  filtersEl.innerHTML = ['All', ...categories].map((category) => {
    const count = category === 'All' ? shots.length : shots.filter(s => categoryFor(s) === category).length;
    return `<button type="button" class="filter" data-category="${escapeHtml(category)}" aria-pressed="${category === 'All'}">${escapeHtml(category)} · ${count}</button>`;
  }).join('');

  const applyFilter = (category) => {
    for (const button of filtersEl.querySelectorAll('.filter')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    for (const card of screensEl.querySelectorAll('.screen')) {
      card.hidden = category !== 'All' && card.dataset.category !== category;
    }
    const visible = [...screensEl.querySelectorAll('.screen')].filter(card => !card.hidden);
    const visibleMarkers = visible.reduce((sum, card) => sum + card.querySelectorAll('.marker').length, 0);
    countEl.textContent = `${visible.length} screens · ${visibleMarkers} marked hotspots`;
  };
  filtersEl.addEventListener('click', (event) => {
    const button = event.target.closest('.filter');
    if (!button) return;
    applyFilter(button.dataset.category);
  });
  applyFilter('All');

  screensEl.querySelectorAll('.screen').forEach(bindCard);
})();
