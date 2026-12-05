'use client';

import { afterSubsidyTag, cleanDescription, grandTotalTag, ksebPriceTag, parseKsebFee, readPriceTag, stripEditablePriceTags, systemPriceTag } from '@/lib/invoice-item-pricing';
import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Plus, Trash2, Save, X, Zap } from 'lucide-react';
import { addInvoiceItemRecord, updateInvoiceItemRecord, deleteInvoiceItemRecord } from '@/lib/api/invoice-api';
import { getInvoiceProductCatalog, RequiredCapacity } from '@/server/actions/invoice-catalog-actions';
import { toast } from 'sonner';
import { InvoiceItem } from '@/types/invoice';
import { formatCurrency } from '@/lib/utils';
import { Label } from '../ui/label';
import { Badge } from '@/components/ui/badge';

interface InvoiceItemsSectionProps {
  invoiceId: string;
  items: InvoiceItem[];
  onItemsChange: () => void;
}

interface NewItemForm {
  itemDescription: string;
  quantity: number;
  unitPrice: number;
}

interface EditingItem extends Omit<InvoiceItem, 'afterSubsidy'> {
  courseFee: string | null;
  ksebPrice: string;
  afterSubsidy: string;
  isEditing: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getSavedCourseFee(item: InvoiceItem): number | null {
  const savedFee = readPriceTag(item.itemDescription, systemPriceTag);
  if (savedFee !== '') return Number(savedFee);

  const packageTotal = readPriceTag(item.itemDescription, grandTotalTag);
  const ksebFee = parseKsebFee(item.itemDescription);
  if (packageTotal === '' || ksebFee === null || Number(packageTotal) < ksebFee) return null;
  return Number(packageTotal) - ksebFee;
}

function getEditedUnitPrice(item: EditingItem): number {
  const itemPrice = Number(item.unitPrice) || 0;
  const ksebPrice = Number(item.ksebPrice) || 0;
  return (Math.round(itemPrice * 10000) + Math.round(ksebPrice * 10000)) / 10000;
}

function formatAfterSubsidy(description: string): string {
  const amount = readPriceTag(description, afterSubsidyTag);
  return amount === '' ? '—' : formatCurrency(Number(amount));
}

// ── Component ─────────────────────────────────────────────────────────────────

export function InvoiceItemsSection({ invoiceId, items, onItemsChange }: InvoiceItemsSectionProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [capacities, setCapacities] = useState<RequiredCapacity[]>([]);
  const [newItem, setNewItem] = useState<NewItemForm>({
    itemDescription: '',
    quantity: 1,
    unitPrice: 0,
  });
  const [editingItems, setEditingItems] = useState<Record<string, EditingItem>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    getInvoiceProductCatalog()
      .then((res) => {
        if (!active) return;
        if (res.requiredCapacities) setCapacities(res.requiredCapacities);
      })
      .catch((err) => console.warn('Could not load required capacities:', err));
    return () => { active = false; };
  }, []);

  const handleAddItem = async () => {
    if (!newItem.itemDescription.trim() || newItem.quantity <= 0 || newItem.unitPrice < 0) {
      toast.error('Please fill in all required fields with valid values');
      return;
    }
    setIsSubmitting(true);
    try {
      await addInvoiceItemRecord(invoiceId, {
        itemDescription: newItem.itemDescription,
        quantity: newItem.quantity,
        unitPrice: newItem.unitPrice,
      });
      toast.success('Item added successfully');
      setNewItem({ itemDescription: '', quantity: 1, unitPrice: 0 });
      setShowAddForm(false);
      onItemsChange();
    } catch {
      toast.error('Failed to add item');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditItem = (item: InvoiceItem) => {
    const ksebVal = item.ksebBill !== undefined && item.ksebBill !== null ? String(item.ksebBill) : readPriceTag(item.itemDescription, ksebPriceTag);
    const subsidyVal = item.afterSubsidy !== undefined && item.afterSubsidy !== null ? String(item.afterSubsidy) : readPriceTag(item.itemDescription, afterSubsidyTag);
    const description = stripEditablePriceTags(item.itemDescription);
    setEditingItems((prev) => ({ ...prev, [item.id]: {
      ...item,
      itemDescription: description,
      courseFee: null,
      ksebPrice: ksebVal,
      afterSubsidy: subsidyVal,
      isEditing: true,
    } }));
  };

  const handleCancelEdit = (itemId: string) => {
    setEditingItems((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  const handleSaveEdit = async (itemId: string) => {
    const editingItem = editingItems[itemId];
    if (!editingItem) return;
    if (!editingItem.itemDescription.trim() || editingItem.quantity <= 0 || editingItem.unitPrice < 0) {
      toast.error('Please fill in all required fields with valid values');
      return;
    }
    const { ksebPrice, afterSubsidy } = editingItem;
    const validPrice = /^\d+(?:\.\d{1,4})?$/;
    if ([ksebPrice, afterSubsidy].some((price) => price !== '' && !validPrice.test(price))) {
      toast.error('Enter non-negative prices with up to four decimal places');
      return;
    }
    const description = editingItem.itemDescription.trim();
    const ksebNum = Number(ksebPrice) || 0;
    const subsidyNum = afterSubsidy && afterSubsidy.trim() !== '' ? Number(afterSubsidy) : null;
    const unitPriceNum = Number(editingItem.unitPrice) || 0;
    const lineTotalNum = (Number(editingItem.quantity) || 1) * (unitPriceNum + ksebNum);
    setIsSubmitting(true);
    try {
      await updateInvoiceItemRecord(itemId, {
        itemDescription: description,
        quantity: editingItem.quantity,
        unitPrice: unitPriceNum,
        ksebBill: ksebNum,
        afterSubsidy: subsidyNum,
        lineTotal: lineTotalNum,
      });
      toast.success('Item updated successfully');
      handleCancelEdit(itemId);
      onItemsChange();
    } catch {
      toast.error('Failed to update item');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    setIsSubmitting(true);
    try {
      await deleteInvoiceItemRecord(itemId);
      toast.success('Item deleted successfully');
      onItemsChange();
    } catch {
      toast.error('Failed to delete item');
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateEditingItem = (itemId: string, field: keyof EditingItem, value: string | number) => {
    setEditingItems((prev) => ({ ...prev, [itemId]: { ...prev[itemId], [field]: value } }));
  };

  // Derived values for the "add" form preview
  const newKsebFee   = parseKsebFee(newItem.itemDescription);
  const newLineTotal = (newItem.quantity || 0) * (newItem.unitPrice || 0);

  return (
    <Card>
      <CardHeader className="border-b bg-muted/20 px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Invoice Items</CardTitle>
            <CardDescription>Line items billed on this invoice</CardDescription>
          </div>
          <Button
            onClick={() => setShowAddForm(!showAddForm)}
            disabled={isSubmitting}
            size="sm"
            className="w-full sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" />
            Add Item
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {/* ── Add-item form ───────────────────────────────────────────── */}
        {showAddForm && (
          <div className="border-b bg-blue-50/40 dark:bg-blue-950/10 p-4 sm:p-5">
            <div className="flex items-center gap-2 mb-4">
              <div className="flex size-7 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900">
                <Plus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">New Line Item</p>
                <p className="text-xs text-muted-foreground">Fill in the details below</p>
              </div>
            </div>

            {/* Capacity quick-fill */}
            {capacities.length > 0 && (
              <div className="mb-4 rounded-lg border border-amber-200/70 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20 p-3 space-y-1.5">
                <Label className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                  <Zap className="size-3.5 fill-amber-500 text-amber-500" />
                  Quick-fill from Required Capacity
                  <span className="ml-auto text-[10px] font-normal text-muted-foreground">{capacities.length} configured</span>
                </Label>
                <select
                  aria-label="Quick-fill from Required Capacity"
                  value=""
                  onChange={(e) => {
                    const cap = capacities.find((c) => c.id === e.target.value);
                    if (cap) {
                      const grandTotal = cap.grandTotal || cap.courseFee + cap.admissionFee;
                      const brandStr   = cap.brand ? ` (${cap.brand})` : '';
                      const systemDescription = cap.description || `${cap.name} On-Grid Solar System${brandStr}`;
                      const desc = `${systemDescription.replace(/\.$/, '')}. System Price: ₹${cap.courseFee}. KSEB Fee: ₹${cap.admissionFee}.`;
                      setNewItem({ itemDescription: desc, quantity: 1, unitPrice: grandTotal });
                    }
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">⚡ Choose a configured capacity (optional)…</option>
                  {capacities.map((cap) => {
                    const grandTotal = cap.grandTotal || cap.courseFee + cap.admissionFee;
                    return (
                      <option key={cap.id} value={cap.id}>
                        {cap.name}{cap.brand ? ` (${cap.brand})` : ''} · ₹{grandTotal.toLocaleString('en-IN')}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Form fields */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              {/* Description */}
              <div className="sm:col-span-5 space-y-1.5">
                <Label className="text-xs font-medium">
                  Description <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  placeholder="Describe the product or service…"
                  value={newItem.itemDescription}
                  onChange={(e) => setNewItem((p) => ({ ...p, itemDescription: e.target.value }))}
                  className="min-h-[88px] resize-none text-sm"
                />
              </div>

              {/* Quantity */}
              <div className="sm:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium">
                  Quantity <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="number"
                  min="1"
                  value={newItem.quantity}
                  onChange={(e) => setNewItem((p) => ({ ...p, quantity: parseInt(e.target.value) || 0 }))}
                  className="text-center"
                />
              </div>

              {/* Item Price */}
              <div className="sm:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium">
                  Item Price <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newItem.unitPrice}
                  onChange={(e) => setNewItem((p) => ({ ...p, unitPrice: parseFloat(e.target.value) || 0 }))}
                  className="text-right"
                />
              </div>

              {/* KSEB Price — read-only, parsed from description */}
              <div className="sm:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                  <Zap className="size-3 text-amber-500" />
                  KSEB Price
                </Label>
                <div className="flex h-10 items-center justify-end rounded-md border border-dashed border-border bg-muted/40 px-3 text-sm font-medium tabular-nums">
                  {newKsebFee != null
                    ? <span className="text-amber-700 dark:text-amber-400">{formatCurrency(newKsebFee)}</span>
                    : <span className="text-muted-foreground/50 text-xs">—</span>
                  }
                </div>
                <p className="text-[10px] text-muted-foreground">Parsed from description</p>
              </div>

              {/* Grand Total */}
              <div className="sm:col-span-1 space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">Grand Total</Label>
                <div className="flex h-10 items-center justify-end rounded-md border border-border bg-muted/30 px-3 text-sm font-semibold tabular-nums">
                  {formatCurrency(newLineTotal)}
                </div>
              </div>
            </div>

            {/* Form actions */}
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setShowAddForm(false); setNewItem({ itemDescription: '', quantity: 1, unitPrice: 0 }); }}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleAddItem}
                disabled={isSubmitting || !newItem.itemDescription.trim() || newItem.quantity <= 0}
              >
                {isSubmitting ? (
                  <><div className="mr-2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />Adding…</>
                ) : (
                  <><Plus className="mr-1.5 h-3.5 w-3.5" />Add Item</>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ── Empty state ─────────────────────────────────────────────── */}
        {items.length === 0 && !showAddForm && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-sm text-muted-foreground">No items added yet.</p>
            <p className="text-xs text-muted-foreground">Click "Add Item" to get started.</p>
          </div>
        )}

        {/* ── Desktop table ───────────────────────────────────────────── */}
        {items.length > 0 && (
          <>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader className="bg-muted/20">
                  <TableRow>
                    <TableHead className="w-[24%]">Description</TableHead>
                    <TableHead className="w-[8%] text-center">Quantity</TableHead>
                    <TableHead className="w-[14%] text-right">Item Price</TableHead>
                    <TableHead className="w-[14%] text-right">
                      <span className="flex items-center justify-end gap-1">
                        <Zap className="size-3 text-amber-500" />
                        KSEB Price
                      </span>
                    </TableHead>
                    <TableHead className="w-[14%] text-right">After Subsidy</TableHead>
                    <TableHead className="w-[14%] text-right">Grand Total</TableHead>
                    <TableHead className="w-[12%] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const isEditing    = editingItems[item.id]?.isEditing;
                    const editItem     = editingItems[item.id];
                    const ksebFee      = item.ksebBill !== undefined && item.ksebBill !== null ? Number(item.ksebBill) : parseKsebFee(item.itemDescription);
                    const subsidyDisplay = item.afterSubsidy !== undefined && item.afterSubsidy !== null
                      ? (Number(item.afterSubsidy) > 0 ? formatCurrency(Number(item.afterSubsidy)) : '—')
                      : formatAfterSubsidy(item.itemDescription);
                    const cleanDesc    = cleanDescription(item.itemDescription);

                    return (
                      <TableRow key={item.id} className="align-top">
                        {/* Description */}
                        <TableCell className="py-3">
                          {isEditing ? (
                            <Textarea
                              value={editItem.itemDescription}
                              onChange={(e) => updateEditingItem(item.id, 'itemDescription', e.target.value)}
                              className="min-h-[72px] text-xs resize-none"
                            />
                          ) : (
                            <p className="whitespace-pre-wrap text-sm leading-snug">{cleanDesc}</p>
                          )}
                        </TableCell>

                        {/* Quantity */}
                        <TableCell className="py-3 text-center">
                          {isEditing ? (
                            <Input
                              type="number"
                              min="1"
                              value={editItem.quantity}
                              onChange={(e) => updateEditingItem(item.id, 'quantity', parseInt(e.target.value) || 1)}
                              className="w-16 mx-auto text-center text-xs"
                            />
                          ) : (
                            <span className="tabular-nums">{item.quantity}</span>
                          )}
                        </TableCell>

                        {/* Item Price */}
                        <TableCell className="py-3 text-right">
                          {isEditing ? (
                            <Input
                              type="number"
                              min="0"
                              step="0.0001"
                              aria-label="Item Price"
                              value={editItem.unitPrice}
                              onChange={(e) => updateEditingItem(item.id, 'unitPrice', Number(e.target.value))}
                              className="w-28 ml-auto text-right text-xs"
                            />
                          ) : (
                            <span className="tabular-nums text-sm font-medium">{formatCurrency(Number(item.unitPrice))}</span>
                          )}
                        </TableCell>

                        {/* KSEB Price */}
                        <TableCell className="py-3 text-right">
                          {isEditing ? (
                            <Input
                              aria-label="KSEB Price"
                              type="number"
                              min="0"
                              step="any"
                              value={editItem.ksebPrice}
                              onChange={(e) => updateEditingItem(item.id, 'ksebPrice', e.target.value)}
                              className="ml-auto w-28 text-right text-xs"
                            />
                          ) : ksebFee != null ? (
                            <span className="tabular-nums text-sm font-medium text-amber-700 dark:text-amber-400">
                              {formatCurrency(ksebFee)}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        <TableCell className="text-right tabular-nums">
                          {isEditing ? (
                            <Input
                              aria-label="After Subsidy"
                              type="number"
                              min="0"
                              step="any"
                              value={editItem.afterSubsidy}
                              onChange={(e) => updateEditingItem(item.id, 'afterSubsidy', e.target.value)}
                              className="ml-auto w-28 text-right text-xs"
                            />
                          ) : subsidyDisplay}
                        </TableCell>

                        {/* Grand Total */}
                        <TableCell className="py-3 text-right">
                          <span className="tabular-nums text-sm font-semibold">
                            {isEditing
                              ? formatCurrency((Number(editItem.quantity) || 1) * getEditedUnitPrice(editItem))
                              : formatCurrency(
                                  (Number(item.quantity) || 1) *
                                    ((Number(item.unitPrice) || 0) + (ksebFee ?? 0))
                                )}
                          </span>
                        </TableCell>

                        {/* Actions */}
                        <TableCell className="py-3 text-right">
                          {isEditing ? (
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" aria-label="Save" onClick={() => handleSaveEdit(item.id)} disabled={isSubmitting}>
                                <Save className="h-3.5 w-3.5" />
                              </Button>
                              <Button size="sm" variant="outline" aria-label="Cancel" onClick={() => handleCancelEdit(item.id)} disabled={isSubmitting}>
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" onClick={() => handleEditItem(item)} disabled={isSubmitting}>
                                Edit
                              </Button>
                              <Button size="sm" variant="outline" aria-label="Delete" onClick={() => handleDeleteItem(item.id)} disabled={isSubmitting} className="text-destructive hover:text-destructive">
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* ── Mobile cards ─────────────────────────────────────────── */}
            <div className="space-y-3 p-3 sm:p-4 md:hidden">
              {items.map((item) => {
                const isEditing   = editingItems[item.id]?.isEditing;
                const editItem    = editingItems[item.id];
                const ksebFee     = item.ksebBill !== undefined && item.ksebBill !== null ? Number(item.ksebBill) : parseKsebFee(item.itemDescription);
                const subsidyDisplay = item.afterSubsidy !== undefined && item.afterSubsidy !== null
                  ? (Number(item.afterSubsidy) > 0 ? formatCurrency(Number(item.afterSubsidy)) : '—')
                  : formatAfterSubsidy(item.itemDescription);
                const cleanDesc   = cleanDescription(item.itemDescription);

                return (
                  <article key={item.id} className="rounded-lg border bg-card shadow-xs">
                    {/* Card header: description + actions */}
                    <div className="flex items-start gap-3 border-b p-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Description</p>
                        {isEditing ? (
                          <Textarea
                            value={editItem.itemDescription}
                            onChange={(e) => updateEditingItem(item.id, 'itemDescription', e.target.value)}
                            className="min-h-[72px] text-xs resize-none"
                          />
                        ) : (
                          <p className="text-sm font-medium leading-snug whitespace-pre-wrap break-words">{cleanDesc}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        {isEditing ? (
                          <>
                            <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Save" onClick={() => handleSaveEdit(item.id)} disabled={isSubmitting}>
                              <Save className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Cancel" onClick={() => handleCancelEdit(item.id)} disabled={isSubmitting}>
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="outline" onClick={() => handleEditItem(item)} disabled={isSubmitting}>Edit</Button>
                            <Button size="icon" variant="outline" className="h-8 w-8 text-destructive hover:text-destructive" aria-label="Delete" onClick={() => handleDeleteItem(item.id)} disabled={isSubmitting}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Item values */}
                    <div className="grid grid-cols-2 gap-px bg-border">
                      {/* Quantity */}
                      <div className="bg-card p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Quantity</p>
                        {isEditing ? (
                          <Input type="number" min="1" value={editItem.quantity}
                            onChange={(e) => updateEditingItem(item.id, 'quantity', parseInt(e.target.value) || 1)}
                            className="h-8 text-sm text-center" />
                        ) : (
                          <p className="text-sm font-semibold tabular-nums">{item.quantity}</p>
                        )}
                      </div>

                      {/* Item Price */}
                      <div className="bg-card p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Item Price</p>
                        {isEditing ? (
                          <Input
                            type="number"
                            min="0"
                            step="0.0001"
                            aria-label="Item Price"
                            value={editItem.unitPrice}
                            onChange={(e) => updateEditingItem(item.id, 'unitPrice', Number(e.target.value))}
                            className="h-8 text-sm text-right"
                          />
                        ) : (
                          <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(item.unitPrice))}</p>
                        )}
                      </div>

                      {/* KSEB Price */}
                      <div className="bg-card p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
                          <Zap className="size-2.5 text-amber-500" /> KSEB Price
                        </p>
                        {isEditing ? (
                          <Input
                            aria-label="KSEB Price"
                            type="number"
                            min="0"
                            step="any"
                            value={editItem.ksebPrice}
                            onChange={(e) => updateEditingItem(item.id, 'ksebPrice', e.target.value)}
                            className="h-8 text-right text-sm"
                          />
                        ) : ksebFee != null ? (
                          <p className="text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatCurrency(ksebFee)}</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">—</p>
                        )}
                      </div>

                      <div className="bg-card p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">After Subsidy</p>
                        <p className="text-sm font-semibold tabular-nums">
                          {isEditing ? (
                            <Input
                              aria-label="After Subsidy"
                              type="number"
                              min="0"
                              step="any"
                              value={editItem.afterSubsidy}
                              onChange={(e) => updateEditingItem(item.id, 'afterSubsidy', e.target.value)}
                              className="h-8 text-right text-sm"
                            />
                          ) : subsidyDisplay}
                        </p>
                      </div>

                      {/* Grand Total */}
                      <div className="bg-card p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Grand Total</p>
                        <p className="text-sm font-bold tabular-nums">
                          {isEditing
                            ? formatCurrency((Number(editItem.quantity) || 1) * getEditedUnitPrice(editItem))
                            : formatCurrency(
                                (Number(item.quantity) || 1) *
                                  ((Number(item.unitPrice) || 0) + (ksebFee ?? 0))
                              )}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
