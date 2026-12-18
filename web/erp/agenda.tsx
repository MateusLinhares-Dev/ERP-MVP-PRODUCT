import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { appointments, isRaw, isoDay } from '../modules/agenda/domain/agenda.js';
import type { Kind, NewAppointment } from '../modules/agenda/domain/agenda.js';
import { Agenda } from '../modules/agenda/ui/Agenda.js';
import type { AgendaPort } from '../modules/agenda/ui/Agenda.js';
import '../modules/agenda/ui/agenda.css';

interface SessionUser {
  getIdToken(): Promise<string>;
}

interface LegacyAgenda {
  erpAgendaBridge?: {
    snapshot(): unknown;
    create(items: NewAppointment[]): unknown;
    setStatus(id: string, status: string): void;
    remove(id: string): void;
    rememberPhone(id: string, phone: string): void;
  };
  erpCustomerRequest?: (body: Record<string, unknown>) => Promise<unknown>;
  erpWhatsappMode?: () => string;
  erpSetWhatsappMode?: (mode: string) => string;
  showToast?: (message: string, kind?: string, ms?: number) => void;
  __businessRepository?: { read(collection: string): Promise<unknown> };
  __ERP_RTD_CLAIMS__?: { canCustomers?: boolean };
  firebase?: { auth?: () => { currentUser: SessionUser | null } };
  __fbRaw?: { auth?: { currentUser: SessionUser | null } };
}

const ROOT = 'agenda-app';
const legacy = (): LegacyAgenda => window as unknown as LegacyAgenda;
const rows = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : [];

function bridge() {
  const found = legacy().erpAgendaBridge;
  if (!found) throw new Error('A tela antiga não carregou. Recarregue a página.');
  return found;
}

function sessionUser(): SessionUser {
  let user: SessionUser | null = null;
  try {
    user = legacy().firebase?.auth?.().currentUser ?? null;
  } catch {
    user = null;
  }
  user = user ?? legacy().__fbRaw?.auth?.currentUser ?? null;
  if (!user) throw new Error('Sessão expirada. Entre novamente.');
  return user;
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await sessionUser().getIdToken();
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = isRaw(data) && typeof data.message === 'string' ? data.message : '';
    throw new Error(message || 'O servidor não respondeu (HTTP ' + response.status + ').');
  }
  return data;
}

async function loadParties(kind: Kind): Promise<unknown[]> {
  const claims = legacy().__ERP_RTD_CLAIMS__;
  if (kind === 'Cliente' && claims && claims.canCustomers !== true) {
    const data = await request('/api/master-data/customers', { method: 'GET' });
    if (!isRaw(data) || !Array.isArray(data.customers)) throw new Error('Lista de clientes indisponível.');
    return data.customers;
  }
  const repository = legacy().__businessRepository;
  if (!repository?.read) return [];
  return rows(await repository.read(kind === 'Cliente' ? 'clientes' : 'fornecedores'));
}

function notify(message: string, kind: 'success' | 'error' | 'info'): void {
  const toast = legacy().showToast;
  if (typeof toast === 'function') toast(message, kind, kind === 'error' ? 8000 : 4000);
  else window.alert(message);
}

export function installAgenda(): void {
  let root: { host: Element; root: Root } | null = null;

  function rootFor(): Root | null {
    const target = document.getElementById(ROOT);
    if (!target) return null;
    if (root && root.host === target) return root.root;
    target.replaceChildren();
    root = { host: target, root: createRoot(target) };
    return root.root;
  }

  const port: AgendaPort = {
    create: (items) => {
      bridge().create(items);
    },
    setStatus: (id, status) => bridge().setStatus(id, status),
    remove: (id) => bridge().remove(id),
    rememberPhone: (id, phone) => bridge().rememberPhone(id, phone),
    loadParties,
    loadServices: () => request('/api/agenda/services', { method: 'GET' }),
    changeService: (change) =>
      request('/api/agenda/services', { method: 'POST', body: JSON.stringify(change) }),
    createCustomer: async (customer) => {
      const send = legacy().erpCustomerRequest;
      if (typeof send !== 'function')
        throw new Error('Cadastro de clientes indisponível. Recarregue a página.');
      const result = await send({ action: 'create', source: 'agenda', customer });
      document.dispatchEvent(new CustomEvent('erp:catalog-updated', { detail: { type: 'clientes' } }));
      return result;
    },
    openWhatsapp: (phone, message) => {
      window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(message), '_blank');
    },
    askPhone: (name) =>
      window.prompt(
        `Informe o WhatsApp de ${name}:\n(o número fica guardado na agenda para os próximos lembretes)`,
        '47',
      ),
    confirm: (message) => window.confirm(message),
    setWhatsMode: (mode) => {
      const set = legacy().erpSetWhatsappMode;
      if (typeof set === 'function') set(mode);
      render();
    },
    notify,
  };

  function render(): void {
    const source = legacy().erpAgendaBridge;
    if (!source) return;
    const snapshot = source.snapshot();
    const raw = isRaw(snapshot) ? snapshot : {};
    const target = rootFor();
    if (!target) return;
    const mode = legacy().erpWhatsappMode;
    flushSync(() =>
      target.render(
        <StrictMode>
          <Agenda
            items={appointments(raw.items)}
            suppliers={rows(raw.suppliers)}
            customers={rows(raw.customers)}
            deletedSuppliers={rows(raw.deletedSuppliers).map(String)}
            today={isoDay(new Date())}
            whatsMode={typeof mode === 'function' && mode() === 'web' ? 'web' : 'app'}
            port={port}
          />
        </StrictMode>,
      ),
    );
  }

  Object.assign(window, { erpAgendaView: { render } });
  document.addEventListener('erp:ready', render);
  document.addEventListener('erp:whatsapp-mode', render);
  render();
}
