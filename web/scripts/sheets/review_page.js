// Review marks and comments for the Debug grid artifact page; gallery.py --artifact inlines this file.
// Storage: the artifact db, collection `reviews`, doc id `<round>__<culture>__<view>`,
// data { round, culture, view, status: 'ok' | 'fix' | null, comment, at }.
// Sync rules: one subscription per view key (each query stays far below the 1000-doc cap), opened once;
// snapshots patch tiles in place and never overwrite the focused textarea or a field the user typed and
// has not saved yet; comments save after 600 ms without typing (or on blur), one write in flight per doc.
(() => {
  const config = JSON.parse(document.getElementById('review-config').textContent);
  const ROUND = config.round;
  const DEBOUNCE = 600;
  const LABELS = { todo: 'à vérifier', ok: 'OK', fix: 'à corriger' };
  const form = document.querySelector('.filters');
  const filters = [...form.querySelectorAll('select')];
  const sections = [...document.querySelectorAll('main section')].map(section => ({ section, cards: [...section.querySelectorAll('figure')] }));
  const syncLine = document.querySelector('#sync');
  const countsLine = document.querySelector('#review-counts');
  const tiles = new Map();
  for (const card of document.querySelectorAll('figure[data-id]')) {
    const tile = { card, badge: card.querySelector('.badge'), ok: card.querySelector('input[name=ok]'), fix: card.querySelector('input[name=fix]'), text: card.querySelector('textarea') };
    tiles.set(card.dataset.id, tile);
    tile.ok.addEventListener('change', () => choose(card.dataset.id, tile.ok.checked ? 'ok' : null));
    tile.fix.addEventListener('change', () => choose(card.dataset.id, tile.fix.checked ? 'fix' : null));
    tile.text.addEventListener('input', () => edit(card.dataset.id, 'comment', tile.text.value, DEBOUNCE));
    tile.text.addEventListener('blur', () => timers.has(card.dataset.id) && flush(card.dataset.id));
  }

  // Page state lives in the hash (filters and the culture at the top), so a republish reload restores it.
  const state = new URLSearchParams(location.hash.slice(1));
  for (const filter of filters) {
    const value = state.get(filter.name);
    if ([...filter.options].some(option => option.value === value)) filter.value = value;
  }
  function saveState() {
    const next = new URLSearchParams();
    for (const { name, value } of filters) if (value) next.set(name, value);
    const top = sections.find(({ section }) => !section.hidden && section.getBoundingClientRect().bottom > 80);
    if (top && scrollY > 200) next.set('at', top.section.id);
    history.replaceState(null, '', `${location.pathname}${location.search}${next.size ? `#${next}` : ''}`);
  }
  function apply() {
    let images = 0;
    let cultures = 0;
    for (const { section, cards } of sections) {
      for (const card of cards) {
        card.hidden = filters.some(({ name, value }) => value && (name === 'culture' ? section : card).dataset[name] !== value);
        if (!card.hidden) images++;
      }
      section.hidden = cards.every(card => card.hidden);
      if (!section.hidden) cultures++;
    }
    document.querySelector('#result').textContent = `${images} ${images === 1 ? 'view' : 'views'} · ${cultures} ${cultures === 1 ? 'culture' : 'cultures'}`;
    document.querySelector('#empty').hidden = images > 0;
    saveState();
  }
  form.addEventListener('change', apply);
  form.addEventListener('submit', event => event.preventDefault());
  let scrollTimer = 0;
  addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(saveState, 400);
  });
  apply();
  const anchor = state.get('at') && document.getElementById(state.get('at'));
  if (anchor && !anchor.hidden) anchor.scrollIntoView();

  // Review state. `remote` is the last body seen from the db; `pending` holds the fields the user changed
  // that are not saved yet (the typed set); `writtenAt` drops snapshots older than this page's last write.
  const remote = new Map();
  const pending = new Map();
  const writtenAt = new Map();
  const timers = new Map();
  const inflight = new Set();
  const again = new Set();
  let db = null;
  let writable = false;
  const statusOf = value => (value === 'ok' || value === 'fix' ? value : null);
  const commentOf = value => (typeof value === 'string' ? value : '');

  function paint(id) {
    const tile = tiles.get(id);
    const body = remote.get(id);
    const typed = pending.get(id) || {};
    const status = 'status' in typed ? typed.status : statusOf(body?.status);
    const key = status || 'todo';
    tile.ok.checked = status === 'ok';
    tile.fix.checked = status === 'fix';
    tile.card.dataset.review = key;
    tile.badge.dataset.state = key;
    tile.badge.textContent = LABELS[key];
    if (!('comment' in typed) && document.activeElement !== tile.text) {
      const comment = commentOf(body?.comment);
      if (tile.text.value !== comment) tile.text.value = comment;
    }
  }
  function counts() {
    const total = { todo: 0, ok: 0, fix: 0 };
    for (const tile of tiles.values()) total[tile.card.dataset.review || 'todo']++;
    countsLine.textContent = `${total.todo} ${LABELS.todo} · ${total.ok} ${LABELS.ok} · ${total.fix} ${LABELS.fix}`;
  }
  function sync(text) {
    syncLine.textContent = text;
  }

  function choose(id, status) {
    edit(id, 'status', status, 0);
    paint(id);
    counts();
  }
  function edit(id, field, value, delay) {
    if (!writable) return;
    const typed = pending.get(id) || {};
    typed[field] = value;
    pending.set(id, typed);
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => flush(id), delay),
    );
  }
  async function flush(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    if (inflight.has(id)) {
      again.add(id);
      return;
    }
    const typed = pending.get(id);
    if (!typed || !writable) return;
    const sent = { ...typed };
    const at = Date.now();
    const [culture, view] = id.split('__');
    const ref = db.doc(`reviews/${ROUND}__${id}`);
    const body = remote.get(id);
    const full = { round: ROUND, culture, view, status: statusOf(body?.status), comment: commentOf(body?.comment), ...sent, at };
    inflight.add(id);
    writtenAt.set(id, at);
    sync('Saving…');
    let failed = false;
    try {
      if (body) {
        try {
          await ref.update({ ...sent, at });
        } catch (error) {
          // The doc vanished since the last snapshot: create it again.
          if (error?.code !== 'invalid_argument') throw error;
          await ref.set(full);
        }
      } else await ref.set(full);
      remote.set(id, { ...(body || full), ...sent, at });
      const now = pending.get(id);
      if (now) {
        for (const field of Object.keys(sent)) if (now[field] === sent[field]) delete now[field];
        if (!Object.keys(now).length) pending.delete(id);
      }
      sync('Saved');
    } catch (error) {
      failed = true;
      if (error?.code === 'invalid_argument' || error?.code === 'revoked') readOnly('Read only: reviews cannot be saved from this view.');
      else sync('Save failed; the next change retries.');
    } finally {
      inflight.delete(id);
      if (!failed && (again.delete(id) || pending.has(id)) && !timers.has(id)) flush(id);
    }
  }
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') for (const id of [...timers.keys()]) flush(id);
  });

  function readOnly(text) {
    writable = false;
    document.body.classList.add('read-only');
    for (const tile of tiles.values()) {
      tile.ok.disabled = tile.fix.disabled = true;
      tile.text.readOnly = true;
    }
    sync(text);
  }
  function patch(docId, body) {
    if (!docId.startsWith(`${ROUND}__`)) return;
    const id = docId.slice(ROUND.length + 2);
    if (!tiles.has(id)) return;
    const at = typeof body?.at === 'number' ? body.at : 0;
    // A stale echo (older than this page's own last write) must not undo it.
    if (body && at < (writtenAt.get(id) || 0)) return;
    if (body) remote.set(id, body);
    else remote.delete(id);
    paint(id);
  }

  for (const tile of tiles.values()) {
    tile.ok.disabled = tile.fix.disabled = true;
    tile.text.readOnly = true;
  }
  counts();
  sync('Connecting to the review store…');
  Promise.resolve(window.claude?.use?.('db'))
    .catch(() => null)
    .then(namespace => {
      if (!namespace) return readOnly('Read only: the review store is not available in this view.');
      db = namespace;
      let waiting = config.views.length;
      const ready = () => {
        if (writable || document.body.classList.contains('read-only')) return;
        writable = true;
        for (const tile of tiles.values()) {
          tile.ok.disabled = tile.fix.disabled = false;
          tile.text.readOnly = false;
        }
        apply();
        sync('Reviews synced');
      };
      // One query per view key: at most one doc per culture each, far below the 1000-doc limit.
      for (const view of config.views) {
        let first = true;
        db.collection('reviews')
          .where('round', '==', ROUND)
          .where('view', '==', view)
          .onSnapshot(
            snap => {
              for (const change of snap.docChanges()) patch(change.doc.id, change.type === 'removed' ? null : change.doc.data());
              counts();
              if (first) {
                first = false;
                if (--waiting === 0) ready();
              }
            },
            error => readOnly(`Read only: review sync stopped (${error?.code || 'error'}).`),
          );
      }
      setTimeout(() => waiting > 0 && readOnly('Read only: the review store did not answer.'), 15000);
    });
})();
