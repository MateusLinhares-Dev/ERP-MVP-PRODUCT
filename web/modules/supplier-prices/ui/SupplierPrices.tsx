import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  matchesSearch,
  parsePrice,
  priceMessage,
  priceText,
  pricedItems,
  printHtml,
  tableRows,
  whatsappNumber,
} from '../domain/supplier-prices.js';
import type { PricedItem, Raw, SupplierOption } from '../domain/supplier-prices.js';

export interface SupplierPricesPort {
  save(code: string, material: string, price: number | null): Promise<void>;
  openWhatsapp(text: string, phone: string): void;
  askPhone(): string | null;
  print(html: string): boolean;
  shareImage(supplierName: string, items: PricedItem[]): Promise<void>;
  notify(message: string, kind: 'success' | 'error' | 'info'): void;
}

interface Props {
  suppliers: SupplierOption[];
  materials: string[];
  tables: Raw;
  today: string;
  port: SupplierPricesPort;
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
}

interface Editing {
  material: string;
  active: boolean;
}

export function SupplierPrices({ suppliers, materials, tables, today, port }: Props) {
  const [code, setCode] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const [materialQuery, setMaterialQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Editing | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  const supplier = suppliers.find((item) => item.code === code) ?? null;
  const table = code ? tables[code] : undefined;
  const rows = useMemo(() => tableRows(materials, table), [materials, table]);
  const visible = useMemo(
    () => rows.filter((row) => matchesSearch(row.material, materialQuery)),
    [rows, materialQuery],
  );
  const priced = useMemo(() => pricedItems(table), [table]);
  const options = useMemo(
    () => (open ? suppliers.filter((item) => matchesSearch(item.name, query)) : []),
    [open, suppliers, query],
  );

  function choose(next: SupplierOption): void {
    setCode(next.code);
    setQuery('');
    setOpen(false);
    setCursor(-1);
    setDrafts({});
    setEditing(null);
  }

  function onComboKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setCursor((current) => Math.min(current + 1, options.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setCursor((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      const target = options[cursor >= 0 ? cursor : 0];
      if (target) {
        event.preventDefault();
        choose(target);
      }
    }
  }

  async function commit(material: string, stored: number | null): Promise<void> {
    const draft = drafts[material];
    if (draft === undefined || !supplier) return;
    const parsed = parsePrice(draft);
    const next = parsed != null && parsed > 0 ? parsed : null;
    const clear = () => setDrafts((current) => without(current, material));
    if (draft.trim() && parsed == null) {
      port.notify('Preço inválido para ' + material + '. Use números, por exemplo 12,50.', 'error');
      clear();
      return;
    }
    if (next === stored) {
      clear();
      return;
    }
    setSaving((current) => ({ ...current, [material]: true }));
    try {
      await port.save(supplier.code, material, next);
    } catch (error) {
      port.notify(
        'Preço de ' +
          material +
          ' não foi salvo: ' +
          (error instanceof Error ? error.message : String(error)),
        'error',
      );
    } finally {
      clear();
      setSaving((current) => without(current, material));
    }
  }

  function move(material: string, step: number): void {
    const index = visible.findIndex((row) => row.material === material);
    const target = visible[index + step];
    if (!target) return;
    const input = inputs.current.get(target.material);
    if (input) {
      input.focus();
      input.select();
    }
  }

  function onPriceKey(event: KeyboardEvent<HTMLInputElement>, material: string): void {
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(material, 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(material, -1);
    }
  }

  function needPrices(): boolean {
    if (!supplier) return false;
    if (priced.length) return true;
    port.notify('Nenhum preço definido para este fornecedor.', 'error');
    return false;
  }

  function sendWhatsapp(askPhone: boolean): void {
    if (!supplier || !needPrices()) return;
    let phone = '';
    if (askPhone) {
      phone = whatsappNumber(port.askPhone());
      if (!phone) return;
    }
    port.openWhatsapp(priceMessage(supplier.name, priced, today), phone);
  }

  function print(): void {
    if (!supplier || !needPrices()) return;
    port.print(printHtml(supplier.name, priced, today));
  }

  async function image(): Promise<void> {
    if (!supplier || !needPrices() || imageBusy) return;
    setImageBusy(true);
    try {
      await port.shareImage(supplier.name, priced);
    } finally {
      setImageBusy(false);
    }
  }

  const contextText = (() => {
    if (!editing || !supplier)
      return 'Clique em um preço ou use Tab, Enter, ↑ e ↓. A linha em edição ficará destacada.';
    const index = visible.findIndex((row) => row.material === editing.material);
    const row = rows.find((item) => item.material === editing.material);
    const draft = drafts[editing.material];
    const value = draft !== undefined ? parsePrice(draft) : (row?.price ?? null);
    const valueText =
      draft !== undefined && draft.trim() && value == null
        ? draft
        : value != null && value > 0
          ? 'R$ ' + priceText(value) + '/kg'
          : 'valor ainda não informado';
    const position = 'linha ' + String((index >= 0 ? index : 0) + 1) + ' de ' + String(visible.length || 1);
    return (
      (editing.active ? '✏️ EDITANDO' : '✓ Última edição') +
      ' • ' +
      position +
      ' • ' +
      editing.material +
      ' • ' +
      supplier.name +
      ' • ' +
      valueText
    );
  })();

  return (
    <div className="sp-root">
      <div className="tcard sp-select-card">
        <div className="tcard-hdr">
          <div className="tcard-title">Selecione o fornecedor para editar seus preços</div>
        </div>
        <div className="sp-select-row">
          <div className="sp-combo-wrap">
            <label className="sp-label" htmlFor="sp-supplier">
              FORNECEDOR
            </label>
            <div className={'sp-combo' + (open ? ' open' : '')}>
              <input
                id="sp-supplier"
                type="search"
                role="combobox"
                aria-expanded={open}
                aria-controls="sp-supplier-list"
                autoComplete="off"
                placeholder="🔍 Clique para listar ou digite para procurar fornecedor..."
                value={open ? query : (supplier?.name ?? '')}
                onFocus={() => {
                  setOpen(true);
                  setQuery('');
                  setCursor(-1);
                }}
                onBlur={() => setOpen(false)}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setOpen(true);
                  setCursor(-1);
                }}
                onKeyDown={onComboKey}
              />
              {open ? (
                <div id="sp-supplier-list" className="sp-combo-list" role="listbox">
                  <small className="sp-combo-count">{options.length} fornecedor(es)</small>
                  {options.length ? (
                    options.slice(0, 400).map((item, index) => (
                      <button
                        key={item.code}
                        type="button"
                        role="option"
                        aria-selected={item.code === code}
                        className={
                          (item.code === code ? 'selected' : '') + (index === cursor ? ' sp-cursor' : '')
                        }
                        onMouseDown={(event) => {
                          event.preventDefault();
                          choose(item);
                        }}
                      >
                        <span>{item.name}</span>
                        {item.code === code ? <b>✓ selecionado</b> : null}
                      </button>
                    ))
                  ) : (
                    <div className="sp-combo-empty">Nenhum cadastro encontrado.</div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
          {supplier && priced.length ? (
            <div className="sp-share">
              <button type="button" className="sp-wpp" onClick={() => sendWhatsapp(false)}>
                📱 WhatsApp
              </button>
              <button type="button" className="sp-number" onClick={() => sendWhatsapp(true)}>
                📞 Enviar Número
              </button>
              <button type="button" className="sp-print" onClick={print}>
                🖨️ PDF / Imprimir
              </button>
              <button type="button" className="sp-image" disabled={imageBusy} onClick={() => void image()}>
                {imageBusy ? '⏳ Gerando...' : '📷 Imagem WhatsApp'}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className="tcard">
        <div id="precos-forn-container">
          {!supplier ? (
            <p className="sp-empty">Selecione um fornecedor acima.</p>
          ) : (
            <>
              <div
                className={
                  'price-edit-context' + (editing ? (editing.active ? ' is-active' : ' has-last') : '')
                }
                role="status"
                aria-live="polite"
              >
                {contextText}
              </div>
              <input
                className="sp-material-search"
                type="search"
                placeholder="🔍 Buscar material..."
                value={materialQuery}
                onChange={(event) => setMaterialQuery(event.target.value)}
              />
              <table className="price-edit-table">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th className="sp-center">Preço R$/kg</th>
                    <th className="sp-center">Última Atualização</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const draft = drafts[row.material];
                    const active = editing?.active === true && editing.material === row.material;
                    return (
                      <tr
                        key={row.material}
                        className={'price-edit-row' + (active ? ' is-editing' : '')}
                        data-material={row.material}
                      >
                        <td className="price-edit-material">
                          <span className="price-edit-material-name">{row.material}</span>
                          <span className="price-edit-badge">EDITANDO</span>
                        </td>
                        <td className="sp-price-cell">
                          <input
                            ref={(element) => {
                              if (element) inputs.current.set(row.material, element);
                              else inputs.current.delete(row.material);
                            }}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            className="price-edit-input"
                            data-material={row.material}
                            placeholder="0,00"
                            aria-label={'Preço de compra de ' + row.material}
                            disabled={saving[row.material] === true}
                            value={draft !== undefined ? draft : priceText(row.price)}
                            onFocus={(event) => {
                              setEditing({ material: row.material, active: true });
                              event.currentTarget.select();
                            }}
                            onChange={(event) => {
                              const text = event.target.value;
                              setDrafts((current) => ({ ...current, [row.material]: text }));
                            }}
                            onBlur={() => {
                              setEditing({ material: row.material, active: false });
                              void commit(row.material, row.price);
                            }}
                            onKeyDown={(event) => onPriceKey(event, row.material)}
                          />
                        </td>
                        <td className="sp-center">
                          {saving[row.material] ? (
                            <span className="sp-saving">salvando…</span>
                          ) : row.date ? (
                            <span className="sp-date">📅 {row.date}</span>
                          ) : (
                            <span className="sp-nodate">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!visible.length ? (
                    <tr>
                      <td colSpan={3} className="sp-empty">
                        Nenhum material encontrado para a busca.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              <div className="sp-footer">
                ✅ Preços salvos automaticamente ao concluir a edição do campo. {priced.length} material(is)
                com preço definido para {supplier.name}. Datas atualizam a cada edição ou compra.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
