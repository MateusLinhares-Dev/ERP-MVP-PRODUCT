import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;

export interface SupplierOption {
  code: string;
  name: string;
}

export interface PriceRow {
  material: string;
  price: number | null;
  date: string;
}

export interface PricedItem {
  material: string;
  price: number;
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function parsePrice(text: unknown): number | null {
  let value = String(text ?? '')
    .trim()
    .replace(/[^0-9,.-]/g, '');
  if (!value) return null;
  if (value.includes(',')) value = value.replace(/\./g, '').replace(',', '.');
  else if ((value.match(/\./g) ?? []).length > 1) value = value.replace(/\./g, '');
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function priceText(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const positive = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export function supplierOptions(raw: unknown): SupplierOption[] {
  const seen = new Set<string>();
  const list: SupplierOption[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!isRaw(item)) continue;
    const code = String(item.cod ?? '').trim();
    const name = String(item.nome ?? '').trim();
    if (!code || !name || seen.has(code)) continue;
    seen.add(code);
    list.push({ code, name });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export function materialList(raw: unknown): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const name = String(item ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    list.push(name);
  }
  return list;
}

export function tableRows(materials: string[], table: unknown): PriceRow[] {
  const prices = isRaw(table) ? table : {};
  const dates = isRaw(prices._datas) ? prices._datas : {};
  return materials.map((material) => {
    const price = positive(prices[material]);
    return { material, price, date: price == null ? '' : String(dates[material] ?? '') };
  });
}

export function pricedItems(table: unknown): PricedItem[] {
  const prices = isRaw(table) ? table : {};
  return Object.entries(prices)
    .filter(([material]) => material !== '_datas')
    .map(([material, value]) => ({ material, price: positive(value) }))
    .filter((item): item is PricedItem => item.price != null)
    .sort((a, b) => a.material.localeCompare(b.material, 'pt-BR', { sensitivity: 'base', numeric: true }));
}

export function matchesSearch(text: string, query: string): boolean {
  const wanted = foldAccents(query).toLowerCase().trim();
  return !wanted || foldAccents(text).toLowerCase().includes(wanted);
}

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const LINE = '━━━━━━━━━━━━━━━━━━━━━━━━━';

export function priceMessage(supplierName: string, items: PricedItem[], today: string): string {
  return [
    '🏷️ *TABELA DE PREÇOS DE COMPRA*',
    LINE,
    `👤 *Fornecedor:* ${supplierName}`,
    `📅 *Emitida em:* ${today}`,
    LINE,
    ...items.map((item) => `▸ ${item.material}: *R$ ${priceText(item.price)}/kg*`),
    LINE,
    '_Preços sujeitos a alteração sem aviso prévio._',
  ].join('\n');
}

export function printHtml(supplierName: string, items: PricedItem[], today: string): string {
  const rows = items
    .map(
      (item, index) => `
    <tr style="${index % 2 === 0 ? 'background:#f9f9f9' : ''}">
      <td style="padding:8px 12px;border-bottom:1px solid #eee">${escapeHtml(item.material)}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;font-weight:700">R$ ${priceText(item.price)}/kg</td>
    </tr>`,
    )
    .join('');
  const name = escapeHtml(supplierName);
  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Tabela de Preços – ${name}</title>
    <style>body{font-family:Arial,sans-serif;max-width:600px;margin:30px auto;color:#222}
    table{width:100%;border-collapse:collapse}th{background:#1a3a2a;color:#fff;padding:8px 12px;text-align:left}
    .footer{margin-top:20px;font-size:11px;color:#666;text-align:center;border-top:1px solid #ccc;padding-top:10px}
    @media print{button{display:none}}</style></head><body>
    <div style="margin-bottom:16px;border-bottom:2px solid #1a3a2a;padding-bottom:10px">
      <strong style="font-size:16px">🏷️ TABELA DE PREÇOS DE COMPRA</strong><br>
      <span style="font-size:13px">Fornecedor: <b>${name}</b> &nbsp;|&nbsp; Emitida em: ${escapeHtml(today)}</span>
    </div>
    <table><thead><tr><th>Material</th><th style="text-align:right">Preço R$/kg</th></tr></thead>
    <tbody>${rows}</tbody></table>
    <div class="footer">Preços sujeitos a alteração sem aviso prévio.</div>
    <div style="text-align:center;margin-top:16px">
      <button onclick="window.print()" style="background:#1a3a2a;color:#fff;border:none;padding:9px 22px;border-radius:6px;font-size:13px;cursor:pointer">🖨️ Imprimir / Salvar PDF</button>
    </div>
  </body></html>`;
}

export const IMAGE_WIDTH = 430;

export function imageHtml(supplierName: string, items: PricedItem[], today: string): string {
  const rows = items
    .map(
      (item, index) => `
        <tr style="background:${index % 2 === 0 ? '#f7f8f7' : '#fff'}">
          <td style="padding:4px 8px;border-bottom:1px solid #e7ebe8;font-weight:800;vertical-align:middle">${escapeHtml(item.material)}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e7ebe8;text-align:left;font-weight:900;color:#1a3a2a;vertical-align:middle;white-space:nowrap">R$ ${priceText(item.price)}/kg</td>
        </tr>`,
    )
    .join('');
  return `
    <div style="margin-bottom:8px;border-bottom:2px solid #1a3a2a;padding-bottom:7px">
      <div style="font-size:14px;font-weight:900;color:#1a3a2a;line-height:1.15">🏷️ TABELA DE PREÇOS DE COMPRA</div>
      <div style="font-size:10.5px;color:#444;margin-top:3px;line-height:1.2">Fornecedor: <b>${escapeHtml(supplierName)}</b> · Emitida em: ${escapeHtml(today)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;line-height:1.1">
      <colgroup><col style="width:66%"><col style="width:34%"></colgroup>
      <thead>
        <tr style="background:#1a3a2a;color:#fff">
          <th style="padding:5px 8px;text-align:left;font-weight:900">Material</th>
          <th style="padding:5px 8px;text-align:left;font-weight:900">Preço R$/kg</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div style="margin-top:7px;font-size:9.5px;color:#777;text-align:center;line-height:1.15">
      <i>Preços sujeitos a alteração sem aviso prévio.</i>
    </div>`;
}

export const imageFileName = (supplierName: string): string =>
  `precos-${supplierName.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}.png`;

export function whatsappNumber(text: unknown): string {
  return String(text ?? '').replace(/\D/g, '');
}
