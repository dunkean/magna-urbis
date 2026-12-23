/** The battlemap collection panel: prepare, receive pictures, open animated or stitched, find on the map, rename, delete. */
import './battlemap.css';
import { chooseAction, confirmAction } from '../actionDialog';
import { numberLocale, setText, translate } from '../i18n';
import { animatable, captureBattlemap, captureStill, mapIdentity, type CaptureHost } from './capture';
import { button, fileName, openDialog, saveFile } from './dom';
import { T } from './messages';
import { mountPainter } from './painter';
import { genAiEnabled } from './preference';
import { styledPrompt } from './prompt';
import type { BattlemapPicture } from './renderer';
import { framesOverlap, mergeScenes, type Frame } from './scene';
import { serviceStore } from './serviceStore';
import { browserStore, collectionOrder, indexedDbStorage, placePicture, sameMap, type BattlemapItem, type BattlemapStore } from './store';
import type { BattlemapViewer } from './viewer';

export interface BattlemapHost extends CaptureHost {
  /** Frames a rectangle of the map, seen straight down, and outlines it for a moment. */
  showFrame(frame: Frame): void;
  /** The older dialog of the Python service: local models, mosaics. */
  openLocalService(): void;
}
export interface OpenBattlemaps {
  prepare(): Promise<BattlemapItem | undefined>;
  addPicture(id: string, picture: Blob): Promise<BattlemapItem | undefined>;
  open(ids: readonly string[]): Promise<BattlemapViewer | undefined>;
  close(): void;
}

const THUMBNAIL = 480;
async function thumbnail(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image, { resizeWidth: THUMBNAIL, resizeQuality: 'high' }),
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.86 });
}
let browser: BattlemapStore | undefined;
/** Where new battlemaps go first: the service's folder when it runs, then this browser. Off, GenAI contacts no service. */
async function stores(): Promise<BattlemapStore[]> {
  browser ??= browserStore(indexedDbStorage(), thumbnail);
  const service = genAiEnabled() ? await serviceStore() : undefined;
  return service ? [service, browser] : [browser];
}
/** Frames meet when a hair's gap at most parts them. */
const TOUCH = 0.5;
/** Every frame is reached from the first through frames that touch or overlap. */
export function contiguous(frames: readonly Frame[]): boolean {
  const reached = new Set([0]);
  for (const i of reached) frames.forEach((frame, j) => framesOverlap(frames[i], frame, TOUCH) && reached.add(j));
  return reached.size === frames.length;
}

export async function openCollection(host: BattlemapHost): Promise<OpenBattlemaps> {
  const urls: string[] = [];
  const { dialog, body, tell } = openDialog('battlemap-collection', T.title, () => urls.forEach(url => URL.revokeObjectURL(url)));
  const selected = new Set<string>();
  const homes = await stores();
  let held: { item: BattlemapItem; store: BattlemapStore }[] = [];

  const intro = document.createElement('p'),
    bar = document.createElement('div'),
    lists = document.createElement('div');
  intro.className = 'hint';
  setText(intro, T.intro);
  bar.className = 'battlemap-actions';
  lists.style.display = 'contents';
  const guarded = async <R>(work: () => Promise<R>): Promise<R | undefined> => {
    try {
      return await work();
    } catch (error) {
      tell(error instanceof Error ? error.message : String(error), true);
      return undefined;
    }
  };

  async function prepare(): Promise<BattlemapItem | undefined> {
    prepareButton.disabled = true;
    setText(prepareButton, T.preparing);
    const item = await guarded(async () => homes[0].create(await captureBattlemap(host)));
    prepareButton.disabled = false;
    setText(prepareButton, T.prepare);
    if (item) {
      tell(translate(T.prepared));
      await refresh();
    }
    return item;
  }
  const prepareButton = button(T.prepare, () => void prepare(), 'primary'),
    stitched = button(T.openSelected, () => void open([...selected])),
    where = document.createElement('span');
  stitched.disabled = true;
  where.className = 'hint';
  setText(where, homes[0].home === 'service' ? T.onDisk : T.inBrowser);
  bar.append(prepareButton, stitched, where);

  const painter = mountPainter({
    tell: (message, error) => dialog.open && tell(message, error),
    open: () => dialog.open,
    async run(paint, style, wishes) {
      const alive = animatable(host),
        store = alive ? homes[0] : homes[homes.length - 1],
        draft = await (alive ? captureBattlemap(host) : captureStill(host));
      draft.prompt = styledPrompt(draft.prompt, style, wishes);
      const item = await store.create(draft);
      await refresh();
      await painted(item, store, await paint(draft.source, draft.prompt));
    },
  });
  /** The picture joins its battlemap and opens, animated when the view allows it. */
  async function painted(item: BattlemapItem, store: BattlemapStore, picture: Blob): Promise<void> {
    const placed = await placePicture(store, item, picture);
    if (!dialog.open) return;
    tell(translate(T.paintDone));
    await refresh();
    await open([placed.item.id]);
  }
  const service = button(T.localService, () => {
    dialog.close();
    host.openLocalService();
  });
  service.className = 'quiet small';
  service.id = 'illustration-service';
  painter.element.querySelector('form')!.append(service);
  body.append(painter.element, intro, bar, lists);

  const find = (id: string) => {
    const entry = held.find(e => e.item.id === id);
    if (!entry) throw new Error('This battlemap is no longer in the collection.');
    return entry;
  };
  const addPicture = (id: string, picture: Blob): Promise<BattlemapItem | undefined> =>
    guarded(async () => {
      const { item, store } = find(id),
        bitmap = await createImageBitmap(picture).catch(() => {
          throw new Error(translate(T.notImage));
        }),
        ratio = bitmap.width / bitmap.height / (item.frame.width / item.frame.height);
      bitmap.close();
      if (Math.abs(ratio - 1) > 0.12) throw new Error(translate(T.wrongRatio));
      const placed = await placePicture(store, item, picture);
      tell(translate(placed.added ? T.added : T.already));
      await refresh();
      return placed.item;
    });
  const open = (ids: readonly string[]): Promise<BattlemapViewer | undefined> =>
    guarded(async () => {
      const entries = ids.map(find).filter(e => e.item.pictureHash);
      if (entries.length === 1 && entries[0].item.still) return void (await openStill(entries[0].item, entries[0].store));
      if (!entries.length || !contiguous(entries.map(e => e.item.frame)) || entries.some(e => !sameMap(e.item.map, entries[0].item.map))) throw new Error(translate(T.apart));
      const { openViewer } = await import('./viewer');
      const parts = await Promise.all(
        entries.map(async ({ item, store }) => {
          const [picture, scene] = await Promise.all([store.image(item.id, 'picture'), store.scene(item.id)]);
          if (!picture || !scene) throw new Error('This battlemap lost its picture or its scene.');
          return { picture: { image: await createImageBitmap(picture), frame: item.frame } satisfies BattlemapPicture, scene };
        }),
      );
      return openViewer(
        entries.map(e => e.item.name).join(' + '),
        parts.map(p => p.picture),
        mergeScenes(parts.map(p => p.scene)),
      );
    });

  async function openStill(item: BattlemapItem, store: BattlemapStore): Promise<void> {
    const picture = await store.image(item.id, 'picture');
    if (!picture) throw new Error('This battlemap lost its picture or its scene.');
    const url = URL.createObjectURL(picture),
      shown = openDialog('battlemap-still', T.title, () => URL.revokeObjectURL(url)),
      heading = shown.dialog.querySelector('h2')!,
      image = document.createElement('img'),
      hint = document.createElement('p');
    heading.removeAttribute('data-i18n');
    heading.textContent = image.alt = item.name;
    image.src = url;
    hint.className = 'hint';
    setText(hint, T.stillHint);
    shown.body.append(
      image,
      hint,
      button(T.exportPicture, () => saveFile(picture, `${fileName(item.name)}.png`)),
    );
  }
  async function rename(item: BattlemapItem, store: BattlemapStore): Promise<void> {
    const field = document.createElement('input');
    field.value = item.name;
    field.maxLength = 120;
    field.setAttribute('aria-label', translate(T.rename));
    const { value } = await chooseAction({ id: 'battlemap-rename', title: T.rename, message: item.place ?? '', content: field, choices: [{ value: 'save', label: 'Save', primary: true }], accept: () => !!field.value.trim() });
    if (value !== 'save') return;
    await store.rename(item.id, field.value.trim());
    await refresh();
  }
  async function remove(item: BattlemapItem, store: BattlemapStore): Promise<void> {
    if (!(await confirmAction(T.removeHelp, { id: 'battlemap-remove', title: T.removeTitle, confirmLabel: T.remove, danger: true }))) return;
    await store.remove(item.id);
    selected.delete(item.id);
    await refresh();
  }

  function card(item: BattlemapItem, store: BattlemapStore): HTMLElement {
    const element = document.createElement('article'),
      image = document.createElement('img'),
      facts = document.createElement('div'),
      name = document.createElement('strong'),
      detail = document.createElement('span'),
      actions = document.createElement('div'),
      ready = !!item.pictureHash,
      act = (text: string, work: () => Promise<unknown>): void => void actions.append(button(text, () => void guarded(work)));
    element.className = `battlemap-card${ready ? '' : ' is-prepared'}`;
    element.dataset.battlemap = item.id;
    image.alt = item.name;
    void store.image(item.id, 'thumbnail').then(blob => {
      if (!blob || !dialog.open) return;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      image.src = url;
    });
    name.textContent = item.name;
    detail.className = 'hint';
    const metres = `${Math.round(item.frame.width)} × ${Math.round(item.frame.height)} m`,
      date = new Date(item.createdAt).toLocaleString(numberLocale(), { dateStyle: 'medium', timeStyle: 'short' });
    detail.textContent = [item.place, item.still ? translate(T.stillPicture) : metres, date].filter(Boolean).join(' · ');
    actions.className = 'battlemap-actions';
    facts.append(name, detail);
    if (ready) {
      const pick = document.createElement('label'),
        box = document.createElement('input'),
        text = document.createElement('span');
      pick.className = 'checkline';
      box.type = 'checkbox';
      box.checked = selected.has(item.id);
      box.onchange = () => {
        if (box.checked) selected.add(item.id);
        else selected.delete(item.id);
        stitched.disabled = selected.size < 2;
      };
      setText(text, T.select);
      pick.append(box, text);
      if (!item.still) facts.append(pick);
      act(item.still ? T.openStill : T.open, () => open([item.id]));
      act(T.exportPicture, async () => {
        const picture = await store.image(item.id, 'picture');
        if (picture) saveFile(picture, `${fileName(item.name)}.${picture.type.split('/')[1] || 'png'}`);
      });
    } else {
      const waiting = document.createElement('span');
      waiting.className = 'hint';
      setText(waiting, T.waiting);
      facts.append(waiting);
      act(T.paintThis, () =>
        painter.start(async (paint, style, wishes) => {
          const source = await store.image(item.id, 'source');
          if (!source) throw new Error('This battlemap kept no capture to place a picture on.');
          await painted(item, store, await paint(source, styledPrompt(item.prompt, style, wishes)));
        }),
      );
    }
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.hidden = true;
    file.onchange = () => {
      if (file.files?.[0]) void addPicture(item.id, file.files[0]);
    };
    actions.append(button(T.addPicture, () => file.click()));
    act(T.source, async () => {
      const source = await store.image(item.id, 'source');
      if (source) saveFile(source, `${fileName(item.name)}-source.png`);
    });
    act(T.copyPrompt, async () => {
      await navigator.clipboard.writeText(item.prompt);
      tell(translate(T.promptCopied));
    });
    if (!item.still)
      act(T.showOnMap, async () => {
        const world = host.getWorld();
        if (!world || !sameMap(mapIdentity(world), item.map)) throw new Error(translate(T.otherMap));
        dialog.close();
        host.showFrame(item.frame);
      });
    act(T.rename, () => rename(item, store));
    act(T.remove, () => remove(item, store));
    facts.append(actions, file);
    element.append(image, facts);
    // A picture dropped on the capture lands on its frame.
    element.ondragover = event => {
      event.preventDefault();
      element.classList.add('is-target');
    };
    element.ondragleave = () => element.classList.remove('is-target');
    element.ondrop = event => {
      event.preventDefault();
      element.classList.remove('is-target');
      const dropped = event.dataTransfer?.files[0];
      if (dropped) void addPicture(item.id, dropped);
    };
    return element;
  }

  async function refresh(): Promise<void> {
    const world = host.getWorld(),
      map = world && mapIdentity(world),
      all = (await Promise.all(homes.map(async store => (await store.list()).map(item => ({ item, store }))))).flat(),
      storeOf = new Map(all.map(e => [e.item, e.store]));
    held = collectionOrder(
      all.map(e => e.item),
      map,
    ).map(item => ({ item, store: storeOf.get(item)! }));
    lists.replaceChildren();
    if (!held.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      setText(empty, T.empty);
      lists.append(empty);
    }
    for (const here of [true, false]) {
      const group = held.filter(e => (!!map && sameMap(e.item.map, map)) === here);
      if (!group.length) continue;
      const title = document.createElement('h3'),
        cards = document.createElement('div');
      setText(title, here ? T.thisMap : T.otherMaps);
      cards.className = 'battlemap-cards';
      cards.append(...group.map(e => card(e.item, e.store)));
      lists.append(title, cards);
    }
  }
  await guarded(refresh);
  return { prepare, addPicture, open, close: () => dialog.close() };
}
