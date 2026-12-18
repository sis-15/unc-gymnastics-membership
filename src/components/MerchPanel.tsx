import { useState, type FormEvent } from 'react';
import {
  getActiveFlagTone,
  SEMANTIC_TONE_CLASSES,
} from '../config/statusStyles';
import type { StoreItemInput } from '../lib/membershipApi';
import type { StoreItem, StoreItemCategory } from '../types/database';
import { ExternalLinkIcon } from './ExternalLinkIcon';

interface MerchPanelProps {
  storeItems: StoreItem[];
  onCreateStoreItem: (input: StoreItemInput) => Promise<void>;
  onUpdateStoreItem: (
    itemId: string,
    input: Partial<StoreItemInput>,
  ) => Promise<void>;
  onDeleteStoreItem: (itemId: string) => Promise<void>;
}

interface StoreItemDraft {
  title: string;
  category: StoreItemCategory;
  dueflow_url: string;
  dueflow_listing_id: string;
  order_deadline: string;
  is_active: boolean;
}

export function MerchPanel({
  storeItems,
  onCreateStoreItem,
  onUpdateStoreItem,
  onDeleteStoreItem,
}: MerchPanelProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Add item form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<StoreItemCategory>('merch');
  const [dueflowUrl, setDueflowUrl] = useState('');
  const [listingId, setListingId] = useState('');
  const [orderDeadline, setOrderDeadline] = useState('');
  const [isActive, setIsActive] = useState(true);

  // Inline editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StoreItemDraft | null>(null);

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    setErrorMessage(null);
    try {
      await fn();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Operation failed.',
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction('create-item', async () => {
      await onCreateStoreItem({
        title,
        category,
        dueflow_url: dueflowUrl,
        dueflow_listing_id: listingId || null,
        order_deadline: orderDeadline || null,
        is_active: isActive,
        sort_order: storeItems.length,
      });
      setTitle('');
      setCategory('merch');
      setDueflowUrl('');
      setListingId('');
      setOrderDeadline('');
      setIsActive(true);
    });
  }

  function startEdit(item: StoreItem) {
    setEditingId(item.id);
    setDraft({
      title: item.title,
      category: item.category,
      dueflow_url: item.dueflow_url,
      dueflow_listing_id: item.dueflow_listing_id ?? '',
      order_deadline: item.order_deadline ?? '',
      is_active: item.is_active,
    });
    setErrorMessage(null);
  }

  async function handleSave(itemId: string) {
    if (!draft) {
      return;
    }
    await runAction(`save-item-${itemId}`, async () => {
      await onUpdateStoreItem(itemId, {
        title: draft.title,
        category: draft.category,
        dueflow_url: draft.dueflow_url,
        dueflow_listing_id: draft.dueflow_listing_id || null,
        order_deadline: draft.order_deadline || null,
        is_active: draft.is_active,
      });
      setEditingId(null);
      setDraft(null);
    });
  }

  async function handleToggleActive(item: StoreItem) {
    await runAction(`toggle-item-${item.id}`, async () => {
      await onUpdateStoreItem(item.id, { is_active: !item.is_active });
    });
  }

  async function handleDelete(item: StoreItem) {
    const confirmed = window.confirm(`Delete "${item.title}"?`);
    if (!confirmed) {
      return;
    }
    await runAction(`delete-item-${item.id}`, async () => {
      await onDeleteStoreItem(item.id);
    });
  }

  return (
    <div className="terms-links-stack">
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      <section className="subsection-flat">
        <div className="subsection-header">
          <h3>Merch &amp; Leotards</h3>
          <p className="muted">
            DueFlow Store drops shown on the public page when active. Pricing,
            sizing, and images are managed in DueFlow.
          </p>
        </div>

        {storeItems.length === 0 ? (
          <p className="empty-state">
            No merch or leotard drops added yet. The public Merch &amp; Leotards
            section stays hidden until at least one item is active.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="members-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>DueFlow URL</th>
                  <th>Deadline</th>
                  <th>Status</th>
                  <th className="th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {storeItems.map((item) => {
                  const isEditing = editingId === item.id && draft;

                  return (
                    <tr key={item.id}>
                      <td>
                        {isEditing ? (
                          <div className="inline-stack-inputs">
                            <input
                              type="text"
                              className="table-input"
                              aria-label={`Title for ${item.title}`}
                              value={draft.title}
                              onChange={(e) =>
                                setDraft({ ...draft, title: e.target.value })
                              }
                              required
                            />
                            <input
                              type="text"
                              className="table-input table-input-sm"
                              aria-label={`Listing ID for ${item.title}`}
                              value={draft.dueflow_listing_id}
                              placeholder="Listing ID (optional)"
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  dueflow_listing_id: e.target.value,
                                })
                              }
                            />
                          </div>
                        ) : (
                          <div>
                            <strong className="member-name">
                              {item.title}
                            </strong>
                            {item.dueflow_listing_id && (
                              <div className="member-email">
                                {item.dueflow_listing_id}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <select
                            aria-label={`Category for ${item.title}`}
                            className="dues-select"
                            value={draft.category}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                category: e.target.value as StoreItemCategory,
                              })
                            }
                          >
                            <option value="merch">merch</option>
                            <option value="leotard">leotard</option>
                          </select>
                        ) : (
                          <span className="tag-mono">{item.category}</span>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <input
                            type="url"
                            className="table-input table-input-url"
                            aria-label={`DueFlow URL for ${item.title}`}
                            value={draft.dueflow_url}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                dueflow_url: e.target.value,
                              })
                            }
                            required
                          />
                        ) : (
                          <a
                            href={item.dueflow_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="checkout-url-link"
                            title={item.dueflow_url}
                          >
                            <span className="checkout-url-text">
                              {item.dueflow_url}
                            </span>
                            <ExternalLinkIcon />
                          </a>
                        )}
                      </td>

                      <td className="tabular-cell">
                        {isEditing ? (
                          <input
                            type="date"
                            className="date-input"
                            aria-label={`Order deadline for ${item.title}`}
                            value={draft.order_deadline}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                order_deadline: e.target.value,
                              })
                            }
                          />
                        ) : (
                          item.order_deadline ?? '—'
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <label className="inline-checkbox">
                            <input
                              type="checkbox"
                              checked={draft.is_active}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  is_active: e.target.checked,
                                })
                              }
                            />
                            <span>Active</span>
                          </label>
                        ) : (
                          <span
                            className={`status-pill ${
                              SEMANTIC_TONE_CLASSES[
                                getActiveFlagTone(item.is_active)
                              ]
                            }`}
                          >
                            <span className="status-dot" aria-hidden="true" />
                            {item.is_active ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>

                      <td className="td-actions">
                        <div className="row-actions">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-primary"
                                disabled={busyKey === `save-item-${item.id}`}
                                onClick={() => handleSave(item.id)}
                              >
                                {busyKey === `save-item-${item.id}`
                                  ? 'Saving…'
                                  : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `save-item-${item.id}`}
                                onClick={() => {
                                  setEditingId(null);
                                  setDraft(null);
                                }}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn-ghost"
                                onClick={() => startEdit(item)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `toggle-item-${item.id}`}
                                onClick={() => handleToggleActive(item)}
                              >
                                {item.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-danger"
                                disabled={busyKey === `delete-item-${item.id}`}
                                onClick={() => handleDelete(item)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form className="inline-add-block" onSubmit={handleCreate}>
          <h4>Add Merch / Leotard Drop</h4>
          <div className="compact-link-grid">
            <label className="field">
              <span>Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Spring 2027 Team Leotard"
                required
              />
            </label>
            <label className="field">
              <span>Category</span>
              <select
                className="form-select"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as StoreItemCategory)
                }
              >
                <option value="merch">merch</option>
                <option value="leotard">leotard</option>
              </select>
            </label>
            <label className="field field-wide">
              <span>DueFlow Store URL</span>
              <input
                type="url"
                value={dueflowUrl}
                onChange={(e) => setDueflowUrl(e.target.value)}
                placeholder="https://club-gymnastics...dueflow.co/shop/..."
                required
              />
            </label>
            <label className="field">
              <span>Order Deadline</span>
              <input
                type="date"
                value={orderDeadline}
                onChange={(e) => setOrderDeadline(e.target.value)}
              />
            </label>
            <label className="field">
              <span>DueFlow Listing ID (optional)</span>
              <input
                type="text"
                value={listingId}
                onChange={(e) => setListingId(e.target.value)}
                placeholder="lst_..."
              />
            </label>
          </div>
          <div className="import-actions">
            <label className="inline-checkbox">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Active</span>
            </label>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={busyKey === 'create-item'}
            >
              {busyKey === 'create-item' ? 'Adding…' : '+ Add Item'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
