import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  PackageCheck,
  Plus,
  Printer,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  EventGroceryState,
  GroceryExtraAdjustment,
  GroceryItemStatus,
  MealItem,
  SmartConsolidatedGroceryItem,
} from '../types';
import {
  computeRemainingFromText,
  formatGroceryListText,
  formatSmartExtraDisplay,
  type ConsolidatedGroceryItem,
  type GroceryListResult,
} from '../groceryList';
import { getDishColorByName } from '../dishColors';

interface GroceryListViewProps {
  eventName: string;
  mealItems: MealItem[];
  listResult: GroceryListResult;
  groceryState?: EventGroceryState;
  dishColorMap: Map<string, string>;
  hasApiKey: boolean;
  consolidating: boolean;
  onSetStatus: (key: string, status: GroceryItemStatus) => void;
  onSetExtra: (key: string, extra: GroceryExtraAdjustment | null) => void;
  onSetOnHand: (key: string, amountText: string | null, autoMarkHave?: boolean) => void;
  onAddManualItem: (name: string, quantity?: string, note?: string) => void;
  onSetManualStatus: (id: string, status: GroceryItemStatus) => void;
  onSetManualOnHand: (id: string, amountText: string | null, autoMarkHave?: boolean) => void;
  onDeleteManualItem: (id: string) => void;
  onSmartConsolidate: () => void;
  onClearSmartSnapshot: () => void;
  onEditDish: (item: MealItem) => void;
  onNotify: (msg: string) => void;
}

export const GroceryListView: React.FC<GroceryListViewProps> = ({
  eventName,
  mealItems,
  listResult,
  groceryState,
  dishColorMap,
  hasApiKey,
  consolidating,
  onSetStatus,
  onSetExtra,
  onSetOnHand,
  onAddManualItem,
  onSetManualStatus,
  onSetManualOnHand,
  onDeleteManualItem,
  onSmartConsolidate,
  onClearSmartSnapshot,
  onEditDish,
  onNotify,
}) => {
  const [mode, setMode] = useState<'pantry' | 'shopping'>('pantry');
  const [manualName, setManualName] = useState('');
  const [manualQty, setManualQty] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [editingExtraKey, setEditingExtraKey] = useState<string | null>(null);
  const [extraAmountInput, setExtraAmountInput] = useState('');
  const [extraNoteInput, setExtraNoteInput] = useState('');
  const [editingOnHandKey, setEditingOnHandKey] = useState<string | null>(null);
  const [onHandInput, setOnHandInput] = useState('');
  const [copied, setCopied] = useState(false);

  const statuses = useMemo(() => groceryState?.statuses ?? {}, [groceryState?.statuses]);
  const extras = useMemo(() => groceryState?.extras ?? {}, [groceryState?.extras]);
  const onHandMap = useMemo(() => groceryState?.onHand ?? {}, [groceryState?.onHand]);
  const manualItems = useMemo(() => groceryState?.manualItems ?? [], [groceryState?.manualItems]);
  const smartSnapshot = groceryState?.smartSnapshot;
  const isSmartActive = Boolean(smartSnapshot && smartSnapshot.items.length > 0);
  const isSmartStale = isSmartActive && smartSnapshot!.sourceHash !== listResult.sourceHash;

  const counts = useMemo(() => {
    let need = 0;
    let have = 0;
    let bought = 0;
    const tally = (st: GroceryItemStatus) => {
      if (st === 'have') have += 1;
      else if (st === 'bought') bought += 1;
      else need += 1;
    };

    if (isSmartActive) {
      for (const item of smartSnapshot!.items) {
        tally(statuses[item.key] ?? 'need');
      }
    } else {
      for (const item of listResult.sharedItems) {
        tally(statuses[item.key] ?? 'need');
      }
      for (const sec of listResult.dishSections) {
        for (const item of sec.items) {
          tally(statuses[item.key] ?? 'need');
        }
      }
    }

    for (const m of manualItems) {
      tally(m.status);
    }

    return { need, have, bought, total: need + have + bought };
  }, [isSmartActive, smartSnapshot, listResult, statuses, manualItems]);

  const openExtraEditor = (key: string) => {
    const existing = extras[key];
    setEditingOnHandKey(null);
    setEditingExtraKey(key);
    setExtraAmountInput(existing?.amountText ?? '');
    setExtraNoteInput(existing?.note ?? '');
  };

  const saveExtraEditor = (key: string) => {
    const amount = extraAmountInput.trim();
    const note = extraNoteInput.trim();
    if (!amount) {
      onSetExtra(key, null);
    } else {
      onSetExtra(key, { amountText: amount, note: note || undefined });
    }
    setEditingExtraKey(null);
  };

  const openOnHandEditor = (key: string, currentOnHand?: string) => {
    setEditingExtraKey(null);
    setEditingOnHandKey(key);
    setOnHandInput(currentOnHand ?? '');
  };

  const saveOnHandEditor = (
    key: string,
    grossQtyText: string,
    isButter: boolean,
    isManual = false
  ) => {
    const amt = onHandInput.trim();
    if (!amt) {
      if (isManual) onSetManualOnHand(key, null, false);
      else onSetOnHand(key, null, false);
      setEditingOnHandKey(null);
      return;
    }
    const { coveredByOnHand } = computeRemainingFromText(grossQtyText, amt, isButter);
    if (isManual) onSetManualOnHand(key, amt, coveredByOnHand);
    else onSetOnHand(key, amt, coveredByOnHand);
    if (coveredByOnHand) {
      onNotify('Amount on hand covers the full total — marked as Have');
    }
    setEditingOnHandKey(null);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = manualName.trim();
    if (!trimmedName) return;
    onAddManualItem(trimmedName, manualQty.trim() || undefined, manualNote.trim() || undefined);
    setManualName('');
    setManualQty('');
    setManualNote('');
  };

  const handleCopy = async () => {
    const text = formatGroceryListText(eventName, listResult, groceryState, mode);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotify(`Copied ${mode === 'shopping' ? 'Shopping' : 'Pantry Check'} list to clipboard`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Could not copy automatically — try Print instead');
    }
  };

  const handlePrint = () => {
    const text = formatGroceryListText(eventName, listResult, groceryState, mode);
    const win = window.open('', '_blank', 'width=720,height=800');
    if (!win) {
      onNotify('Popup blocked — please allow popups to print the grocery list');
      return;
    }
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${eventName} — Grocery List</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; padding: 28px; color: #1f2421; line-height: 1.5; }
  pre { font-family: inherit; white-space: pre-wrap; font-size: 13px; margin: 0; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <pre>${escaped}</pre>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  const renderRow = (opts: {
    key: string;
    name: string;
    totalDisplay: string;
    grossTotalDisplay?: string;
    recipeTotalDisplay?: string;
    extra?: GroceryExtraAdjustment;
    onHandText?: string;
    isButter?: boolean;
    dishNames: string[];
    breakdownLabels: string[];
    isShared: boolean;
  }) => {
    const status: GroceryItemStatus = statuses[opts.key] ?? 'need';
    if (mode === 'shopping' && status === 'have') return null;

    const isEditingExtra = editingExtraKey === opts.key;
    const isEditingOnHand = editingOnHandKey === opts.key;
    const hasExtra = Boolean(opts.extra?.amountText?.trim());
    const hasPartialOnHand = Boolean(opts.onHandText?.trim()) && status !== 'have';
    const grossQty = opts.grossTotalDisplay ?? opts.totalDisplay;

    return (
      <div
        key={opts.key}
        className={`grocery-row ${status === 'have' ? 'is-have' : ''} ${
          status === 'bought' ? 'is-bought' : ''
        }`}
      >
        <div className="grocery-row-main">
          {mode === 'shopping' ? (
            <button
              type="button"
              className={`dish-step-check ${status === 'bought' ? 'checked' : ''}`}
              style={
                status === 'bought'
                  ? { background: 'var(--accent-sage)', borderColor: 'var(--accent-sage)' }
                  : undefined
              }
              aria-label={status === 'bought' ? `Uncheck ${opts.name}` : `Check off ${opts.name}`}
              onClick={() => onSetStatus(opts.key, status === 'bought' ? 'need' : 'bought')}
            >
              {status === 'bought' && <Check size={11} strokeWidth={3} />}
            </button>
          ) : (
            <button
              type="button"
              className={`grocery-have-btn ${status === 'have' ? 'active' : ''}`}
              onClick={() => onSetStatus(opts.key, status === 'have' ? 'need' : 'have')}
              title={
                status === 'have'
                  ? 'Marked as on-hand — click to need again'
                  : 'Mark as already on-hand in sufficient quantity'
              }
            >
              <PackageCheck size={12} />
              {status === 'have' ? 'Have' : 'Have?'}
            </button>
          )}

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <span
                className="grocery-item-name"
                style={{
                  textDecoration:
                    (mode === 'shopping' && status === 'bought') ||
                    (mode === 'pantry' && status === 'have')
                      ? 'line-through'
                      : undefined,
                }}
              >
                {opts.name}
              </span>
              <span
                className="grocery-qty mono"
                title={
                  hasPartialOnHand
                    ? `Total: ${grossQty} − Have: ${opts.onHandText} = Need: ${opts.totalDisplay}`
                    : undefined
                }
              >
                {opts.totalDisplay}
              </span>
              {hasPartialOnHand && (
                <span
                  className="pill"
                  style={{
                    background: 'var(--accent-sage-soft)',
                    color: 'var(--accent-sage)',
                    border: '1px solid rgba(47, 107, 79, 0.3)',
                    fontWeight: 600,
                  }}
                  title={`Total needed: ${grossQty} (already have ${opts.onHandText})`}
                >
                  Have {opts.onHandText}
                </span>
              )}
              {hasExtra && (
                <span
                  className="pill"
                  style={{
                    background: 'var(--accent-brass-soft)',
                    color: 'var(--accent-brass)',
                    border: '1px solid rgba(184, 134, 45, 0.35)',
                    fontWeight: 600,
                  }}
                  title={
                    opts.recipeTotalDisplay
                      ? `Recipe base: ${opts.recipeTotalDisplay} + extra: ${opts.extra!.amountText}`
                      : undefined
                  }
                >
                  + {opts.extra!.amountText}
                  {opts.extra!.note ? ` (${opts.extra!.note})` : ''}
                </span>
              )}
              {mode === 'pantry' && status === 'bought' && (
                <span className="pill" style={{ background: 'var(--accent-sage-soft)', color: 'var(--accent-sage)' }}>
                  Bought
                </span>
              )}
            </div>

            {opts.isShared && opts.dishNames.length > 0 && (
              <div className="grocery-breakdown">
                {opts.breakdownLabels.map((lbl, idx) => {
                  const dishName = opts.dishNames[idx] ?? opts.dishNames[0] ?? '';
                  const color = getDishColorByName(dishName, dishColorMap);
                  return (
                    <span
                      key={`${opts.key}-bd-${idx}`}
                      className="grocery-breakdown-chip"
                      title={lbl}
                    >
                      <span className="dish-badge-dot" style={{ background: color }} />
                      {lbl}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            {mode === 'pantry' && status !== 'have' && (
              <button
                type="button"
                className="btn btn-ghost grocery-partial-btn"
                onClick={() =>
                  isEditingOnHand
                    ? setEditingOnHandKey(null)
                    : openOnHandEditor(opts.key, opts.onHandText)
                }
                title="Enter a partial amount you already have on hand to reduce the quantity needed"
              >
                {hasPartialOnHand ? `Edit Have` : 'Have some'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '3px 7px', fontSize: '0.7rem', flexShrink: 0 }}
              onClick={() => (isEditingExtra ? setEditingExtraKey(null) : openExtraEditor(opts.key))}
              title={hasExtra ? 'Edit extra amount' : 'Add extra quantity for a side use (e.g. extra butter for the table)'}
            >
              {hasExtra ? 'Edit Extra' : '+ Extra'}
            </button>
          </div>
        </div>

        {isEditingOnHand && (
          <div className="grocery-onhand-editor">
            <input
              type="text"
              value={onHandInput}
              onChange={(e) => setOnHandInput(e.target.value)}
              placeholder={`Amount on hand (of ${grossQty})`}
              style={{ flex: '1 1 180px', padding: '4px 8px', fontSize: '0.76rem' }}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveOnHandEditor(opts.key, grossQty, Boolean(opts.isButter));
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingOnHandKey(null);
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '4px 9px', fontSize: '0.72rem' }}
              onClick={() => saveOnHandEditor(opts.key, grossQty, Boolean(opts.isButter))}
            >
              Save
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 9px', fontSize: '0.72rem' }}
              onClick={() => setEditingOnHandKey(null)}
            >
              Cancel
            </button>
            {opts.onHandText && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '4px 7px', fontSize: '0.72rem', color: 'var(--status-crimson)' }}
                onClick={() => {
                  onSetOnHand(opts.key, null, false);
                  setEditingOnHandKey(null);
                }}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {isEditingExtra && (
          <div className="grocery-extra-editor">
            <input
              type="text"
              value={extraAmountInput}
              onChange={(e) => setExtraAmountInput(e.target.value)}
              placeholder="Extra amount (e.g. 1 stick)"
              style={{ flex: '1 1 140px', padding: '4px 8px', fontSize: '0.76rem' }}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveExtraEditor(opts.key);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingExtraKey(null);
                }
              }}
            />
            <input
              type="text"
              value={extraNoteInput}
              onChange={(e) => setExtraNoteInput(e.target.value)}
              placeholder="Note (e.g. for the table)"
              style={{ flex: '1 1 150px', padding: '4px 8px', fontSize: '0.76rem' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveExtraEditor(opts.key);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingExtraKey(null);
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '4px 9px', fontSize: '0.72rem' }}
              onClick={() => saveExtraEditor(opts.key)}
            >
              Save
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 9px', fontSize: '0.72rem' }}
              onClick={() => setEditingExtraKey(null)}
            >
              Cancel
            </button>
            {hasExtra && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '4px 7px', fontSize: '0.72rem', color: 'var(--status-crimson)' }}
                onClick={() => {
                  onSetExtra(opts.key, null);
                  setEditingExtraKey(null);
                }}
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const smartShared = useMemo<SmartConsolidatedGroceryItem[]>(
    () => (isSmartActive ? smartSnapshot!.items.filter((i) => i.isShared) : []),
    [isSmartActive, smartSnapshot]
  );

  const smartByDish = useMemo(() => {
    if (!isSmartActive) return [];
    const grouped = new Map<string, SmartConsolidatedGroceryItem[]>();
    for (const item of smartSnapshot!.items) {
      if (item.isShared) continue;
      const dish = item.dishes[0] || 'Other';
      const arr = grouped.get(dish) ?? [];
      arr.push(item);
      grouped.set(dish, arr);
    }
    return Array.from(grouped.entries()).map(([dishName, items]) => ({ dishName, items }));
  }, [isSmartActive, smartSnapshot]);

  const visibleManualItems = manualItems.filter((m) =>
    mode === 'shopping' ? m.status !== 'have' : true
  );

  const visibleSharedLive: ConsolidatedGroceryItem[] = listResult.sharedItems.filter((i) =>
    mode === 'shopping' ? (statuses[i.key] ?? 'need') !== 'have' : true
  );

  const visibleSmartShared = smartShared.filter((i) =>
    mode === 'shopping' ? (statuses[i.key] ?? 'need') !== 'have' : true
  );

  return (
    <div className="grocery-view" role="region" aria-label="Grocery List">
      {/* Toolbar */}
      <div className="grocery-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.9rem' }}>
            <ShoppingCart size={16} color="var(--accent-sage)" />
            Grocery List
          </span>
          <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
            Need {counts.need} · Have {counts.have} · Bought {counts.bought}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="grocery-mode-toggle" role="tablist" aria-label="Grocery list mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'pantry'}
              className={`grocery-mode-btn ${mode === 'pantry' ? 'active' : ''}`}
              onClick={() => setMode('pantry')}
            >
              <PackageCheck size={12} /> Pantry Check
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'shopping'}
              className={`grocery-mode-btn ${mode === 'shopping' ? 'active' : ''}`}
              onClick={() => setMode('shopping')}
            >
              <ShoppingBag size={12} /> Shopping Mode
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '5px 10px', fontSize: '0.74rem' }}
            onClick={onSmartConsolidate}
            disabled={consolidating}
            title={
              hasApiKey
                ? 'Use Gemini to merge tricky phrasing and pull ingredients from dishes with raw notes only'
                : 'Add a Gemini API key in Settings to enable Smart Consolidate'
            }
          >
            <Sparkles size={13} color="var(--accent-sage)" />
            {consolidating ? 'Consolidating...' : 'Smart Consolidate'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '5px 9px', fontSize: '0.74rem' }}
            onClick={handleCopy}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '5px 9px', fontSize: '0.74rem' }}
            onClick={handlePrint}
          >
            <Printer size={13} /> Print
          </button>
        </div>
      </div>

      {/* Active Smart-Consolidate Banner */}
      {isSmartActive && (
        <div className={`grocery-smart-banner ${isSmartStale ? 'is-stale' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {isSmartStale ? (
              <AlertTriangle size={14} color="var(--accent-brass)" />
            ) : (
              <Sparkles size={14} color="var(--accent-sage)" />
            )}
            <span>
              <strong>Gemini Smart-Consolidated list</strong>
              {isSmartStale
                ? ' — recipes changed since last run.'
                : ' — combined across structured ingredients & dish notes.'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '3px 8px', fontSize: '0.72rem' }}
              disabled={consolidating}
              onClick={onSmartConsolidate}
            >
              Re-run
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '3px 8px', fontSize: '0.72rem' }}
              onClick={onClearSmartSnapshot}
            >
              <RotateCcw size={11} /> Revert to Live List
            </button>
          </div>
        </div>
      )}

      {/* Shopping Mode Hidden Pantry Notice */}
      {mode === 'shopping' && counts.have > 0 && (
        <div className="grocery-pantry-notice">
          <span>
            <PackageCheck size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            <strong>{counts.have}</strong> item{counts.have === 1 ? '' : 's'} marked on-hand in pantry (hidden).
          </span>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '2px 7px', fontSize: '0.72rem', color: 'var(--accent-sage)' }}
            onClick={() => setMode('pantry')}
          >
            Review in Pantry Check
          </button>
        </div>
      )}

      {/* Quick Add Manual Item Bar */}
      <form className="grocery-add-bar" onSubmit={handleAddManual}>
        <input
          type="text"
          value={manualName}
          onChange={(e) => setManualName(e.target.value)}
          placeholder="Add manual item (e.g., Parmesan cheese)..."
          style={{ flex: '2 1 180px', padding: '6px 9px', fontSize: '0.8rem' }}
          aria-label="Manual item name"
        />
        <input
          type="text"
          value={manualQty}
          onChange={(e) => setManualQty(e.target.value)}
          placeholder="Qty (e.g., 1 wedge)"
          style={{ flex: '1 1 110px', padding: '6px 9px', fontSize: '0.8rem' }}
          aria-label="Manual item quantity"
        />
        <input
          type="text"
          value={manualNote}
          onChange={(e) => setManualNote(e.target.value)}
          placeholder="Note (e.g., optional topping)"
          style={{ flex: '1.5 1 140px', padding: '6px 9px', fontSize: '0.8rem' }}
          aria-label="Manual item note"
        />
        <button
          type="submit"
          className="btn btn-primary"
          style={{ padding: '6px 12px', fontSize: '0.78rem', flexShrink: 0 }}
          disabled={!manualName.trim()}
        >
          <Plus size={13} /> Add
        </button>
      </form>

      {/* Empty state if no ingredients anywhere */}
      {counts.total === 0 && (
        <div className="prep-ahead-empty">
          <ShoppingCart size={28} color="var(--ink-muted)" />
          <div style={{ fontWeight: 600, fontSize: '0.95rem', marginTop: 6 }}>
            No ingredients found yet
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', maxWidth: 420 }}>
            Add ingredients to your dishes, run <strong>Smart Consolidate</strong> if your dishes
            have recipe notes, or add manual items above.
          </div>
        </div>
      )}

      {/* Shared Ingredients Section */}
      {(isSmartActive ? visibleSmartShared.length > 0 : visibleSharedLive.length > 0) && (
        <section className="grocery-section">
          <div className="grocery-section-header">
            <span>Shared Ingredients</span>
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              {isSmartActive ? visibleSmartShared.length : visibleSharedLive.length} combined
            </span>
          </div>
          <div className="grocery-list">
            {isSmartActive
              ? visibleSmartShared.map((item) => {
                  const gross = formatSmartExtraDisplay(item.displayQuantity, extras[item.key]);
                  const onHandText = onHandMap[item.key];
                  const isButter = item.name.toLowerCase().includes('butter');
                  const { remainingDisplay } = computeRemainingFromText(gross, onHandText, isButter);
                  return renderRow({
                    key: item.key,
                    name: item.name,
                    totalDisplay: remainingDisplay,
                    grossTotalDisplay: gross,
                    recipeTotalDisplay: item.displayQuantity,
                    extra: extras[item.key],
                    onHandText,
                    isButter,
                    dishNames: item.dishes,
                    breakdownLabels:
                      item.breakdown.length > 0 ? item.breakdown : item.dishes,
                    isShared: true,
                  });
                })
              : visibleSharedLive.map((item) =>
                  renderRow({
                    key: item.key,
                    name: item.name,
                    totalDisplay: item.totalDisplay,
                    grossTotalDisplay: item.grossTotalDisplay,
                    recipeTotalDisplay: item.recipeTotalDisplay,
                    extra: item.extra,
                    onHandText: item.onHandText,
                    isButter: item.canonicalKey === 'butter',
                    dishNames: item.breakdown.map((b) => b.dishName),
                    breakdownLabels: item.breakdown.map((b) => `${b.dishName}: ${b.rawLine}`),
                    isShared: true,
                  })
                )}
          </div>
        </section>
      )}

      {/* Manual / Extra Items Section */}
      {visibleManualItems.length > 0 && (
        <section className="grocery-section">
          <div className="grocery-section-header">
            <span>Manual / Extra Items</span>
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              {visibleManualItems.length}
            </span>
          </div>
          <div className="grocery-list">
            {visibleManualItems.map((m) => {
              const isButter = m.name.toLowerCase().includes('butter');
              const remInfo = m.quantity
                ? computeRemainingFromText(m.quantity, m.onHand, isButter)
                : null;
              const hasPartial = Boolean(m.onHand?.trim()) && m.status !== 'have';
              const isEditingManualOnHand = editingOnHandKey === `manual:${m.id}`;

              return (
                <div
                  key={m.id}
                  className={`grocery-row ${m.status === 'have' ? 'is-have' : ''} ${
                    m.status === 'bought' ? 'is-bought' : ''
                  }`}
                >
                  <div className="grocery-row-main">
                    {mode === 'shopping' ? (
                      <button
                        type="button"
                        className={`dish-step-check ${m.status === 'bought' ? 'checked' : ''}`}
                        style={
                          m.status === 'bought'
                            ? { background: 'var(--accent-sage)', borderColor: 'var(--accent-sage)' }
                            : undefined
                        }
                        aria-label={m.status === 'bought' ? `Uncheck ${m.name}` : `Check off ${m.name}`}
                        onClick={() => onSetManualStatus(m.id, m.status === 'bought' ? 'need' : 'bought')}
                      >
                        {m.status === 'bought' && <Check size={11} strokeWidth={3} />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`grocery-have-btn ${m.status === 'have' ? 'active' : ''}`}
                        onClick={() => onSetManualStatus(m.id, m.status === 'have' ? 'need' : 'have')}
                      >
                        <PackageCheck size={12} />
                        {m.status === 'have' ? 'Have' : 'Have?'}
                      </button>
                    )}

                    <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span
                        className="grocery-item-name"
                        style={{
                          textDecoration:
                            (mode === 'shopping' && m.status === 'bought') ||
                            (mode === 'pantry' && m.status === 'have')
                              ? 'line-through'
                              : undefined,
                        }}
                      >
                        {m.name}
                      </span>
                      {m.quantity && (
                        <span
                          className="grocery-qty mono"
                          title={
                            hasPartial && remInfo
                              ? `Total: ${m.quantity} − Have: ${m.onHand} = Need: ${remInfo.remainingDisplay}`
                              : undefined
                          }
                        >
                          {remInfo ? remInfo.remainingDisplay : m.quantity}
                        </span>
                      )}
                      {hasPartial && (
                        <span
                          className="pill"
                          style={{
                            background: 'var(--accent-sage-soft)',
                            color: 'var(--accent-sage)',
                            border: '1px solid rgba(47, 107, 79, 0.3)',
                            fontWeight: 600,
                          }}
                        >
                          Have {m.onHand}
                        </span>
                      )}
                      {m.note && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                          {m.note}
                        </span>
                      )}
                      {mode === 'pantry' && m.status === 'bought' && (
                        <span className="pill" style={{ background: 'var(--accent-sage-soft)', color: 'var(--accent-sage)' }}>
                          Bought
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                      {mode === 'pantry' && m.status !== 'have' && m.quantity && (
                        <button
                          type="button"
                          className="btn btn-ghost grocery-partial-btn"
                          onClick={() =>
                            isEditingManualOnHand
                              ? setEditingOnHandKey(null)
                              : openOnHandEditor(`manual:${m.id}`, m.onHand)
                          }
                        >
                          {hasPartial ? 'Edit Have' : 'Have some'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: '4px 6px', color: 'var(--ink-muted)', flexShrink: 0 }}
                        onClick={() => onDeleteManualItem(m.id)}
                        aria-label={`Remove ${m.name}`}
                        title="Remove manual item"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {isEditingManualOnHand && m.quantity && (
                    <div className="grocery-onhand-editor">
                      <input
                        type="text"
                        value={onHandInput}
                        onChange={(e) => setOnHandInput(e.target.value)}
                        placeholder={`Amount on hand (of ${m.quantity})`}
                        style={{ flex: '1 1 180px', padding: '4px 8px', fontSize: '0.76rem' }}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveOnHandEditor(m.id, m.quantity!, isButter, true);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingOnHandKey(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                        onClick={() => saveOnHandEditor(m.id, m.quantity!, isButter, true)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                        onClick={() => setEditingOnHandKey(null)}
                      >
                        Cancel
                      </button>
                      {m.onHand && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: '4px 7px', fontSize: '0.72rem', color: 'var(--status-crimson)' }}
                          onClick={() => {
                            onSetManualOnHand(m.id, null, false);
                            setEditingOnHandKey(null);
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Dish-Specific Ingredients Sections */}
      {isSmartActive
        ? smartByDish.map(({ dishName, items }) => {
            const visible = items.filter((i) =>
              mode === 'shopping' ? (statuses[i.key] ?? 'need') !== 'have' : true
            );
            if (visible.length === 0) return null;
            const dishColor = getDishColorByName(dishName, dishColorMap);
            return (
              <section key={`smart-dish-${dishName}`} className="grocery-section">
                <div className="grocery-section-header">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <span className="dish-badge-dot" style={{ background: dishColor }} />
                    {dishName}
                  </span>
                  <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                    {visible.length}
                  </span>
                </div>
                <div className="grocery-list">
                  {visible.map((item) => {
                    const gross = formatSmartExtraDisplay(item.displayQuantity, extras[item.key]);
                    const onHandText = onHandMap[item.key];
                    const isButter = item.name.toLowerCase().includes('butter');
                    const { remainingDisplay } = computeRemainingFromText(gross, onHandText, isButter);
                    return renderRow({
                      key: item.key,
                      name: item.name,
                      totalDisplay: remainingDisplay,
                      grossTotalDisplay: gross,
                      recipeTotalDisplay: item.displayQuantity,
                      extra: extras[item.key],
                      onHandText,
                      isButter,
                      dishNames: item.dishes,
                      breakdownLabels: item.breakdown,
                      isShared: false,
                    });
                  })}
                </div>
              </section>
            );
          })
        : listResult.dishSections.map((sec) => {
            const visible = sec.items.filter((i) =>
              mode === 'shopping' ? (statuses[i.key] ?? 'need') !== 'have' : true
            );
            if (visible.length === 0) return null;
            const dishColor = getDishColorByName(sec.dishName, dishColorMap);
            return (
              <section key={sec.dishId} className="grocery-section">
                <div className="grocery-section-header">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <span className="dish-badge-dot" style={{ background: dishColor }} />
                    {sec.dishName}
                    {Math.abs(sec.portionMultiplier - 1) > 1e-4 && (
                      <span className="pill mono" style={{ background: 'var(--bg-subtle)' }}>
                        {sec.portionMultiplier}x
                      </span>
                    )}
                  </span>
                  <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                    {visible.length}
                  </span>
                </div>
                <div className="grocery-list">
                  {visible.map((item) =>
                    renderRow({
                      key: item.key,
                      name: item.name,
                      totalDisplay: item.totalDisplay,
                      grossTotalDisplay: item.grossTotalDisplay,
                      recipeTotalDisplay: item.recipeTotalDisplay,
                      extra: item.extra,
                      onHandText: item.onHandText,
                      isButter: item.canonicalKey === 'butter',
                      dishNames: item.dishNames,
                      breakdownLabels: item.breakdown.map((b) => b.rawLine),
                      isShared: false,
                    })
                  )}
                </div>
              </section>
            );
          })}

      {/* Dishes Missing Structured Ingredients */}
      {listResult.dishesMissingIngredients.length > 0 && !isSmartActive && (
        <div className="grocery-missing-notice">
          <div style={{ fontWeight: 600, fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
            Dishes without saved ingredients ({listResult.dishesMissingIngredients.length})
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
            Add ingredients to include them automatically, or run <strong>Smart Consolidate</strong>{' '}
            to extract from dish notes.
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {listResult.dishesMissingIngredients.map((item) => {
              const targetItem = mealItems.find((m) => m.id === item.id) ?? item;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                  onClick={() => onEditDish(targetItem)}
                >
                  <Edit3 size={11} /> {item.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
