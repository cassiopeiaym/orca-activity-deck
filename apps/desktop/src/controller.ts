import { t } from './i18n.ts';
import { itemKey, orderedItems, validateWaitingNote } from '../../../packages/core/src/index.ts';
import type { ItemPort, Item, Bot, Status, MutationResult, Ref } from '../../../packages/core/src/index.ts';
export type Filter = { botId?: string; status?: Status };
export type ViewState = { bots: Bot[]; boardItems: Item[]; scopedItems: Item[]; items: Item[]; detail: Item | null; detailRef: Ref | null; loading: boolean; detailLoading: boolean; detailError: string; error: string; notice: string; refreshedAt: string | null; partial: boolean; pending: boolean };
function initialViewState(): ViewState {
  return {
    bots: [], boardItems: [], scopedItems: [], items: [], detail: null, detailRef: null, loading: false, detailLoading: false,
    detailError: '', error: '',
    notice: '', refreshedAt: null, partial: false, pending: false
  };
}

export class Controller {
  state: ViewState = initialViewState();
  filter: Filter = {};
  onChange: () => void = () => {};
  private itemsByBot = new Map<string, Item[]>();
  private syncingDetail?: ViewState;
  private generation = 0;
  private detailGeneration = 0;
  private locked = new Set<string>();
  constructor(public client: ItemPort) {}
  isLocked(item: Item): boolean { return this.locked.has(itemKey(item)); }
  private emit() { this.onChange(); }

  setStatusFilter(status: Status | undefined): void {
    this.setFilter({ ...this.filter, status });
  }

  setFilter(filter: Filter): void {
    this.filter = filter;
    this.applyFilter();
    this.emit();
  }

  private applyFilter(): void {
    const { botId, status } = this.filter;
    const boardItems = orderedItems([...this.itemsByBot.values()].flat());
    const scopedItems = botId ? boardItems.filter(item => item.botId === botId) : boardItems;
    this.state.boardItems = boardItems;
    this.state.scopedItems = scopedItems;
    this.state.items = status ? scopedItems.filter(item => item.status === status) : scopedItems;
  }

  async sync(): Promise<void> {
    const state = this.state;
    if (state.loading || state.pending) return;
    const board = this.refresh();
    const detail = state.detailRef;
    if (!detail || state.detailLoading || this.syncingDetail === state) return board;
    this.syncingDetail = state;
    const openItem = this.select(detail.botId, detail.itemUid, true).catch(() => {}).finally(() => {
      if (this.syncingDetail === state) this.syncingDetail = undefined;
    });
    await Promise.all([board, openItem]);
  }

  async refresh(): Promise<void> {
    const ticket = ++this.generation;
    this.state.loading = true; this.emit();
    try {
      const bots = await this.client.listBots();
      if (ticket !== this.generation) return;
      const results = await Promise.allSettled(bots.map(async bot => {
        const items: Item[] = [];
        let cursor: string | undefined;
        let limited = false;
        const seen = new Set<string>();
        while (true) {
          const page = await this.client.listItems({ botId: bot.id, cursor });
          items.push(...page.items);
          limited ||= page.limited;
          if (!page.nextCursor || ticket !== this.generation) return { items, limited };
          if (seen.has(page.nextCursor)) throw Error('Repeated cursor');
          seen.add(page.nextCursor); cursor = page.nextCursor;
        }
      }));
      if (ticket !== this.generation) return;
      const errors = results.filter(x => x.status === 'rejected').map(x => String(x.reason));
      if (errors.length === results.length && results.length) throw Error(errors.join('; '));
      this.state.bots = bots;
      this.itemsByBot = new Map(bots.map(({ id }, i) => {
        const previous = this.itemsByBot.get(id) ?? [];
        const result = results[i];
        if (result.status === 'rejected') return [id, previous];
        const byUid = new Map(previous.map(item => [item.itemUid, item]));
        return [id, result.value.items.map(item => {
          const cached = byUid.get(item.itemUid);
          return cached && cached.version > item.version ? cached : item;
        })];
      }));
      this.applyFilter();
      this.state.refreshedAt = new Date().toISOString();
      this.state.partial = errors.length > 0 || results.some(x => x.status === 'fulfilled' && x.value.limited);
      this.state.error = errors.length ? t('notice.partial', { error: errors.join('; ') }) : '';
    } catch (e) {
      if (ticket === this.generation) this.state.error = String(e);
    } finally {
      if (ticket === this.generation) { this.state.loading = false; this.emit(); }
    }
  }
  resetConnection(): void {
    ++this.generation;
    ++this.detailGeneration;
    this.filter = {};
    this.itemsByBot.clear();
    this.state = initialViewState();
    this.emit();
  }
  clearSelection(): void {
    ++this.detailGeneration;
    this.state.detail = this.state.detailRef = null;
    this.state.detailError = '';
    this.state.detailLoading = false;
    this.emit();
  }
  private updateCard(item: Item): void {
    const items = this.itemsByBot.get(item.botId) ?? [];
    const previous = items.find(entry => entry.itemUid === item.itemUid);
    if (previous && (previous.version > item.version ||
        (previous.version === item.version && previous.status === item.status && previous.updatedAt === item.updatedAt))) return;
    this.itemsByBot.set(item.botId, previous
      ? items.map(entry => entry === previous ? item : entry)
      : [...items, item]);
    this.applyFilter();
  }

  async select(botId: string, itemUid: string, background = false): Promise<Item> {
    const ref = { botId, itemUid };
    if (!this.state.detailRef || itemKey(this.state.detailRef) !== itemKey(ref)) {
      this.state.detail = null;
      this.state.notice = '';
    }
    this.state.detailRef = ref;
    const ticket = ++this.detailGeneration;
    if (!background) {
      this.state.detailLoading = true;
      this.state.detailError = '';
      this.emit();
    }
    try {
      const item = await this.client.getItem(ref);
      if (ticket === this.detailGeneration && (!background || !this.state.pending)) {
        this.updateCard(item);
        if (!background || JSON.stringify(this.state.detail) !== JSON.stringify(item)) this.state.detail = item;
        this.state.detailError = '';
      }
      return item;
    } catch (e) {
      if (ticket === this.detailGeneration && (!background || !this.state.pending)) this.state.detailError = String(e);
      throw e;
    } finally {
      if (ticket === this.detailGeneration) { this.state.detailLoading = false; this.emit(); }
    }
  }
  private async mutate(run: (item: Item) => Promise<MutationResult>, nextStatus?: Status): Promise<MutationResult> {
    const state = this.state;
    const snapshot = this.state.detail;
    if (!snapshot) throw Error('No selected Item');
    const selectionTicket = this.detailGeneration;
    const key = itemKey(snapshot);
    if (this.locked.has(key)) throw Error('Mutation pending');
    this.locked.add(key); this.state.pending = true; this.state.notice = ''; this.emit();
    let unresolved = false;
    let attempted = false;
    try {
      const latest = await this.client.getItem({ botId: snapshot.botId, itemUid: snapshot.itemUid });
      if (latest.version !== snapshot.version) {
        if (selectionTicket === this.detailGeneration) {
          this.state.detail = latest;
          this.updateCard(latest);
        }
        throw Error('Stale item version; review latest details');
      }
      attempted = true;
      let result = await run(latest);
      unresolved = result.kind === 'unknown';
      // Re-read even for confirmed results; unknown is never silently treated as success.
      try {
        const fresh = await this.client.getItem({ botId: snapshot.botId, itemUid: snapshot.itemUid });
        if (selectionTicket === this.detailGeneration) {
          this.state.detail = fresh;
        }
        if (this.state === state) {
          this.updateCard(fresh);
          this.emit();
        }
        if (nextStatus && fresh.status !== nextStatus) {
          unresolved = true;
          result = { kind: 'unknown', requestId: result.requestId };
        }
      }
      catch (e) { unresolved = true; this.state.notice = t('notice.readbackFailed', { error: String(e) }); return { kind: 'unknown', requestId: result.requestId }; }
      const success = snapshot.demo ? 'notice.demoConfirmed' : nextStatus ? 'notice.statusConfirmed' : 'notice.replyConfirmed';
      this.state.notice = result.kind === 'unknown'
        ? t('notice.unknown')
        : t(success);
      await this.refresh();
      return result;
    } catch (e) {
      if (attempted) unresolved = true;
      this.state.notice = String(e);
      throw e;
    } finally { if (!unresolved) this.locked.delete(key); this.state.pending = false; this.emit(); }
  }
  answer(choiceId: string): Promise<MutationResult> {
    const snapshot = this.state.detail;
    return this.mutate(async latest => {
      if (!snapshot?.question || !latest.question || latest.question.id !== snapshot.question.id || !latest.question.choices.some(x => x.id === choiceId)) throw Error('Stale question or choice');
      if (!latest.capabilities.submitChoice || latest.status !== 'needs_you') throw Error(t('detail.readOnlyPrompt'));
      return this.client.submitChoice({ botId: latest.botId, itemUid: latest.itemUid, questionId: latest.question.id, choiceId, expectedVersion: latest.version, requestId: crypto.randomUUID() });
    });
  }
  async changeStatus(nextStatus: Status, inputNote?: string): Promise<MutationResult> {
    const note = nextStatus === 'waiting' ? validateWaitingNote(inputNote) : undefined;
    return this.mutate(async latest => {
      if (!latest.allowedTransitions.includes(nextStatus)) throw Error('Stale transition');
      return this.client.changeItemStatus({
        botId: latest.botId, itemUid: latest.itemUid, nextStatus, expectedVersion: latest.version,
        requestId: crypto.randomUUID(), ...(note ? { note } : {})
      });
    }, nextStatus);
  }
}
