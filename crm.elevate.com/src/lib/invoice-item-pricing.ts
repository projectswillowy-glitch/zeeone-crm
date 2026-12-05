import type { InvoiceItem } from "../types/invoice";

export const ksebPriceTag = /KSEB\s*(?:Fee|Bill|Price):\s*₹?([\d,]+(?:\.\d+)?)/i;
export const systemPriceTag = /System Price:\s*₹?([\d,]+(?:\.\d+)?)/i;
export const grandTotalTag = /Grand\s*Total:\s*₹?([\d,]+(?:\.\d+)?)/i;
export const afterSubsidyTag = /After Subsidy:\s*₹?([\d,]+(?:\.\d+)?)/i;

export function readPriceTag(description: string, tag: RegExp): string {
  return description.match(tag)?.[1].replace(/,/g, '') ?? '';
}

export function parseKsebFee(description: string): number | null {
  const amount = readPriceTag(description, ksebPriceTag);
  return amount === '' ? null : Number(amount);
}

export function stripEditablePriceTags(description: string): string {
  return [systemPriceTag, ksebPriceTag, afterSubsidyTag].reduce(
    (text, tag) => text.replace(new RegExp(`(?:\\.\\s*|\\s+|^)${tag.source}(?:\\.(?=\\s*$))?`, 'gi'), ''),
    description,
  ).trim();
}

/**
 * Return a cleaned description: strips the embedded "KSEB Fee: ₹..." and
 * other pricing tags that are appended when a capacity is auto-filled,
 * so the Description column shows only the human-readable part.
 */
export function cleanDescription(description: string): string {
  return stripEditablePriceTags(description)
    .replace(/\.\s*Grand\s*Total:\s*₹?[\d,]+(?:\.\d+)?\.?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/\.$/, '')   // drop trailing period left after removal
    .trim();
}

export function getInvoiceItemBreakdown(
  item: Pick<InvoiceItem, "itemDescription" | "unitPrice" | "quantity" | "lineTotal" | "ksebBill" | "afterSubsidy">,
) {
  const systemPrice = Number(item.unitPrice || 0);
  const ksebPrice = item.ksebBill ?? parseKsebFee(item.itemDescription);
  const legacySubsidy = readPriceTag(item.itemDescription, afterSubsidyTag);
  const afterSubsidy = item.afterSubsidy == null
    ? (legacySubsidy === "" ? null : Number(legacySubsidy))
    : (Number(item.afterSubsidy) > 0 ? Number(item.afterSubsidy) : null);
  const quantity = item.quantity ?? 1;
  const lineTotal = Number(item.lineTotal ?? quantity * (systemPrice + Number(ksebPrice ?? 0)));
  return { systemPrice, ksebPrice, afterSubsidy, quantity, lineTotal };
}
