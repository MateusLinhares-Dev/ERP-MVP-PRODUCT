import * as ReactModule from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { filterVouchers, situationOf } from '../../web/modules/vouchers/domain/vouchers.ts';
import { VoucherList } from '../../web/modules/vouchers/ui/VoucherList.tsx';

globalThis.React ??= ReactModule;

export function installVoucherIsland(ctx, nodes) {
  const state = { query: '' };
  const current = () => {
    const snapshot = ctx.window.erpVoucherListBridge.snapshot();
    const raw = snapshot.filters || {};
    const filters = {
      mes: String(raw.mes || ''),
      ano: String(raw.ano || ''),
      dia: String(raw.dia || ''),
      situacao: situationOf(raw.situacao),
    };
    return { snapshot, visible: filterVouchers(snapshot.vouchers, snapshot.employees, filters, state.query) };
  };
  ctx.window.erpVoucherListView = { filtered: () => current().visible, query: () => state.query };
  ctx.renderVales = () => {
    const { snapshot, visible } = current();
    nodes.get('tb-vales').innerHTML = renderToStaticMarkup(
      createElement(VoucherList, {
        period: visible,
        employees: snapshot.employees,
        selected: new Set(snapshot.selected),
        port: {},
        onQuery() {},
      }),
    );
    ctx.window.erpVoucherListBridge.toolbar();
  };
  return {
    search(query) {
      state.query = query;
      ctx.renderVales();
    },
  };
}
