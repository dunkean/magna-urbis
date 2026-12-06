(() => {
  const root = document.querySelector('[data-review-campaign]');
  const form = root.querySelector('.filters');
  const status = root.querySelector('#review-status');
  const cards = new Map();
  let collection;

  function button(label, handler) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', handler);
    return element;
  }

  function paint(card) {
    const { figure, review, comment, pending, fix, verified } = card;
    figure.dataset.review = review.fix ? 'fix' : review.verified ? 'verified' : 'pending';
    if (document.activeElement !== comment) comment.value = review.comment;
    pending.setAttribute('aria-pressed', String(!review.fix && !review.verified));
    fix.setAttribute('aria-pressed', String(review.fix));
    verified.setAttribute('aria-pressed', String(review.verified));
  }

  function refreshFilters() {
    form.dispatchEvent(new Event('change'));
  }

  function update(card, changes) {
    Object.assign(card.review, changes);
    card.dirty = true;
    paint(card);
    clearTimeout(card.timer);
    card.timer = setTimeout(() => save(card), 400);
  }

  async function save(card) {
    if (!collection || card.busy || !card.dirty) return;
    const review = { ...card.review };
    card.dirty = false;
    card.busy = true;
    card.saved.textContent = 'Enregistrement…';
    const at = new Date().toISOString();
    try {
      const doc = collection.doc(card.figure.dataset.shot);
      if (review.fix || review.verified || review.comment.trim()) {
        await doc.set({ ...review, view: card.figure.dataset.view, style: card.figure.dataset.style, at });
      } else {
        await doc.delete();
      }
      card.lastWrittenAt = at;
      card.saved.textContent = 'Enregistré';
    } catch (error) {
      card.dirty = true;
      card.saved.textContent = 'Échec de l’enregistrement';
      status.textContent = `La revue n’a pas été enregistrée (${error.code ?? 'connexion'}). Modifie un champ pour réessayer.`;
      return;
    } finally {
      card.busy = false;
    }
    if (card.dirty) save(card);
  }

  function addFields(figure) {
    const defaults = () => ({ fix: false, verified: false, comment: '' });
    const card = { figure, review: defaults(), defaults };
    const block = document.createElement('fieldset');
    block.className = 'review-fields';
    block.disabled = true;
    const legend = document.createElement('legend');
    legend.textContent = 'Revue';
    const controls = document.createElement('div');
    controls.className = 'review-buttons';
    const pending = button('À vérifier', () => {
      update(card, { fix: false, verified: false });
      refreshFilters();
    });
    const fix = button('À corriger', () => {
      update(card, { fix: !card.review.fix, verified: false });
      refreshFilters();
    });
    const verified = button('Vérifié', () => {
      update(card, { verified: !card.review.verified, fix: false });
      refreshFilters();
    });
    const label = document.createElement('label');
    label.textContent = 'Commentaire';
    const comment = document.createElement('textarea');
    comment.rows = 2;
    comment.addEventListener('input', () => {
      const firstRemark = !card.review.comment.trim() && comment.value.trim();
      update(card, { comment: comment.value, ...(firstRemark && { fix: true, verified: false }) });
    });
    comment.addEventListener('blur', () => {
      clearTimeout(card.timer);
      refreshFilters();
      save(card);
    });
    const clear = button('Effacer', () => {
      update(card, defaults());
      refreshFilters();
    });
    const saved = document.createElement('span');
    saved.setAttribute('role', 'status');
    controls.append(pending, fix, verified, clear);
    label.append(comment);
    block.append(legend, controls, label, saved);
    figure.querySelector('figcaption').append(block);
    Object.assign(card, { block, comment, pending, fix, verified, saved });
    paint(card);
    return card;
  }

  for (const figure of root.querySelectorAll('figure[data-shot]:has(img)')) cards.set(figure.dataset.shot, addFields(figure));
  refreshFilters();

  async function connect() {
    const key = 'magna-urbis-review:' + root.dataset.reviewCampaign;
    try {
      let records = JSON.parse(localStorage.getItem(key) || '{}');
      if (!records || typeof records !== 'object' || Array.isArray(records)) records = {};
      function loadRecord(card, record) {
        card.review = {
          fix: record?.fix === true,
          verified: record?.verified === true,
          comment: typeof record?.comment === 'string' ? record.comment : ''
        };
        paint(card);
      }
      collection = {
        doc(id) {
          return {
            async set(value) {
              const next = { ...records, [id]: value };
              localStorage.setItem(key, JSON.stringify(next));
              records = next;
            },
            async delete() {
              const next = { ...records };
              delete next[id];
              localStorage.setItem(key, JSON.stringify(next));
              records = next;
            }
          };
        }
      };
      for (const [id, card] of cards) {
        loadRecord(card, records[id]);
        card.block.disabled = false;
      }
      refreshFilters();
      status.textContent = 'Statuts et commentaires enregistrés dans ce navigateur. Exporte le JSON pour les transmettre ou les sauvegarder.';
      document.getElementById('export-review').addEventListener('click', async () => {
        for (const card of cards.values()) if (card.dirty) await save(card);
        const blob = new Blob([JSON.stringify({ campaign: root.dataset.reviewCampaign, records }, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = root.dataset.reviewCampaign + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      document.getElementById('import-review').addEventListener('change', async event => {
        const input = event.target;
        const file = input.files[0];
        if (!file) return;
        try {
          const incoming = JSON.parse(await file.text());
          if (incoming.campaign !== root.dataset.reviewCampaign || !incoming.records || typeof incoming.records !== 'object') {
            throw new Error('Choisis un export JSON de cette campagne.');
          }
          for (const card of cards.values()) if (card.dirty) await save(card);
          const next = { ...records };
          let count = 0;
          for (const [id, record] of Object.entries(incoming.records)) {
            if (!cards.has(id) || Object.hasOwn(next, id) || !record || typeof record !== 'object') continue;
            next[id] = { fix: record.fix === true, verified: record.verified === true, comment: typeof record.comment === 'string' ? record.comment : '' };
            count++;
          }
          localStorage.setItem(key, JSON.stringify(next));
          records = next;
          for (const [id, card] of cards) if (!card.dirty && document.activeElement !== card.comment) loadRecord(card, records[id]);
          refreshFilters();
          status.textContent = count + ' fiches importées. Les commentaires déjà présents sont conservés.';
        } catch (error) {
          status.textContent = 'Import impossible. ' + error.message;
        } finally {
          input.value = '';
        }
      });
    } catch (error) {
      status.textContent = 'Le stockage de ce navigateur est indisponible.';
    }
  }
  addEventListener('pagehide', () => {
    for (const card of cards.values()) if (card.dirty) save(card);
  });
  connect();
})();
