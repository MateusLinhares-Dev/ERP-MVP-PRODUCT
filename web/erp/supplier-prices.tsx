import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  IMAGE_WIDTH,
  imageFileName,
  imageHtml,
  isRaw,
  materialList,
  supplierOptions,
} from '../modules/supplier-prices/domain/supplier-prices.js';
import type { PricedItem } from '../modules/supplier-prices/domain/supplier-prices.js';
import { SupplierPrices } from '../modules/supplier-prices/ui/SupplierPrices.js';
import type { SupplierPricesPort } from '../modules/supplier-prices/ui/SupplierPrices.js';
import '../modules/supplier-prices/ui/supplier-prices.css';

interface Capture {
  (element: HTMLElement, options: Record<string, unknown>): Promise<HTMLCanvasElement>;
}

interface LegacyPrices {
  erpSupplierPricesBridge?: {
    snapshot(): unknown;
    save(code: string, material: string, price: number | null): Promise<unknown>;
  };
  erpWhatsFormat?: (text: string) => string;
  showToast?: (message: string, kind?: string, ms?: number) => void;
  _avisarPopupBloqueado?: () => void;
  html2canvas?: Capture;
}

const ROOT = 'precos-forn-app';
const legacy = (): LegacyPrices => window as unknown as LegacyPrices;
const today = (): string => new Date().toLocaleDateString('pt-BR');

function notify(message: string, kind: 'success' | 'error' | 'info'): void {
  const toast = legacy().showToast;
  if (typeof toast === 'function') toast(message, kind, kind === 'error' ? 9000 : 4000);
  else window.alert(message);
}

async function shareImage(name: string, items: PricedItem[]): Promise<void> {
  const capture = legacy().html2canvas;
  if (typeof capture !== 'function') {
    notify('Gerador de imagem indisponível. Recarregue a página e tente novamente.', 'error');
    return;
  }
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:-9999px;top:0;width:${IMAGE_WIDTH}px;padding:16px 18px;box-sizing:border-box;background:#fff;font-family:Arial, sans-serif;color:#222`;
  box.innerHTML = imageHtml(name, items, today());
  document.body.appendChild(box);
  try {
    const canvas = await capture(box, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: IMAGE_WIDTH,
      windowWidth: IMAGE_WIDTH,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Não foi possível gerar a imagem.');
    const file = new File([blob], imageFileName(name), { type: 'image/png' });
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `Tabela de Preços – ${name}` });
      } catch {
        return;
      }
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      URL.revokeObjectURL(url);
      window.alert('✅ Imagem salva! Envie o arquivo via WhatsApp.');
    }
  } catch (error) {
    window.alert('Erro ao gerar imagem: ' + (error instanceof Error ? error.message : String(error)));
  } finally {
    box.remove();
  }
}

export function installSupplierPrices(): void {
  let root: { host: Element; root: Root } | null = null;

  function rootFor(): Root | null {
    const target = document.getElementById(ROOT);
    if (!target) return null;
    if (root && root.host === target) return root.root;
    target.replaceChildren();
    root = { host: target, root: createRoot(target) };
    return root.root;
  }

  const port: SupplierPricesPort = {
    save: async (code, material, price) => {
      const bridge = legacy().erpSupplierPricesBridge;
      if (!bridge) throw new Error('A tela antiga não carregou. Recarregue a página.');
      await bridge.save(code, material, price);
      render();
    },
    openWhatsapp: (text, phone) => {
      const format = legacy().erpWhatsFormat;
      const body = typeof format === 'function' ? format(text) : text;
      window.open(
        'https://wa.me/' + (phone ? '55' + phone : '') + '?text=' + encodeURIComponent(body),
        '_blank',
      );
    },
    askPhone: () => window.prompt('Número WhatsApp do fornecedor (com DDD, só números):'),
    print: (html) => {
      const win = window.open('', '_blank');
      if (!win) {
        const warn = legacy()._avisarPopupBloqueado;
        if (typeof warn === 'function') warn();
        return false;
      }
      win.document.write(html);
      win.document.close();
      return true;
    },
    shareImage,
    notify,
  };

  function render(): void {
    const bridge = legacy().erpSupplierPricesBridge;
    if (!bridge) return;
    const snapshot = bridge.snapshot();
    const raw = isRaw(snapshot) ? snapshot : {};
    const target = rootFor();
    if (!target) return;
    flushSync(() =>
      target.render(
        <StrictMode>
          <SupplierPrices
            suppliers={supplierOptions(raw.suppliers)}
            materials={materialList(raw.materials)}
            tables={isRaw(raw.tables) ? raw.tables : {}}
            today={today()}
            port={port}
          />
        </StrictMode>,
      ),
    );
  }

  Object.assign(window, { erpSupplierPricesView: { render } });
  document.addEventListener('erp:ready', render);
  render();
}
