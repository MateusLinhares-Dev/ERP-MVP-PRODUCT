import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { Dialog } from '../../../shared/ui/Dialog.js';
import { useLatest } from '../../../shared/ui/use-latest.js';
import {
  DEFAULT_SERVICES,
  FIRST_SERVICE,
  PAYMENTS,
  STATUSES,
  brDate,
  counts,
  digits,
  isRaw,
  nameMatches,
  newAppointments,
  norm,
  partyNames,
  phoneFor,
  servicesFrom,
  situation,
  whatsappMessage,
  whatsappNumber,
  withoutDeleted,
} from '../domain/agenda.js';
import type { Appointment, Kind, NewAppointment, Service } from '../domain/agenda.js';
import { Chip, MonthCalendar, Timeline } from './AgendaBoard.js';

type Toast = 'success' | 'error' | 'info';
type ServiceChange = { action: 'add'; name: string } | { action: 'delete'; id: string };

export interface AgendaPort {
  create(items: NewAppointment[]): void;
  setStatus(id: string, status: string): void;
  remove(id: string): void;
  rememberPhone(id: string, phone: string): void;
  loadParties(kind: Kind): Promise<unknown[]>;
  loadServices(): Promise<unknown>;
  changeService(change: ServiceChange): Promise<unknown>;
  createCustomer(customer: Record<string, string>): Promise<unknown>;
  openWhatsapp(phone: string, message: string): void;
  askPhone(name: string): string | null;
  confirm(message: string): boolean;
  setWhatsMode(mode: 'app' | 'web'): void;
  notify(message: string, kind: Toast): void;
}

export interface AgendaProps {
  items: Appointment[];
  suppliers: unknown[];
  customers: unknown[];
  deletedSuppliers: string[];
  today: string;
  whatsMode: 'app' | 'web';
  port: AgendaPort;
}

type Remote = Record<Kind, unknown[]>;
type Open = null | { kind: 'new'; date: string; time: string } | { kind: 'detail'; id: string };

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function PartyPicker({
  names,
  value,
  onPick,
}: {
  names: string[];
  value: string;
  onPick(name: string): void;
}) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setQuery(value);
  }
  const matches = nameMatches(names, query);
  const choose = (name: string) => {
    onPick(name);
    setQuery(name);
    setOpen(false);
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(matches.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const pick = matches[active] ?? matches[0];
      if (open && pick) choose(pick);
    } else if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className="ag-picker">
      <input
        id="ag-party"
        autoComplete="off"
        placeholder="Buscar pelo nome, digite para filtrar…"
        aria-label="Cliente ou fornecedor da entrega"
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          setOpen(true);
          setActive(0);
          const exact = names.find((name) => norm(name) === norm(next));
          onPick(exact ?? '');
        }}
      />
      {open && (
        <div className="ag-picker-list" role="listbox">
          {matches.length ? (
            matches.map((name, i) => (
              <div
                key={name}
                role="option"
                aria-selected={name === value}
                className={'ag-picker-option' + (i === active ? ' active' : '')}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(name);
                }}
              >
                {name}
              </div>
            ))
          ) : (
            <div className="ag-picker-empty">Nenhum cadastro com esse nome.</div>
          )}
        </div>
      )}
    </div>
  );
}

function ServicesPanel({
  services,
  port,
  onChange,
  onBack,
}: {
  services: Service[];
  port: AgendaPort;
  onChange(services: Service[], chosen?: string): void;
  onBack(): void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const run = async (change: ServiceChange, done: (data: unknown) => string) => {
    setBusy(true);
    try {
      const data = await port.changeService(change);
      const list = servicesFrom(data);
      onChange(
        list,
        change.action === 'add' ? change.name.toLocaleUpperCase('pt-BR').replace(/\s+/g, ' ') : undefined,
      );
      setMessage({ text: done(data), error: false });
    } catch (error) {
      setMessage({ text: errorText(error), error: true });
    } finally {
      setBusy(false);
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    if (clean.length < 3 || clean.length > 80) {
      setMessage({ text: 'Informe um serviço com 3 a 80 caracteres.', error: true });
      return;
    }
    void run({ action: 'add', name: clean }, (data) => {
      setName('');
      return isRaw(data) && data.changed
        ? 'Serviço cadastrado para os usuários da agenda.'
        : 'Este serviço já está cadastrado.';
    });
  };
  const remove = (service: Service) => {
    if (busy) return;
    if (
      !port.confirm(
        `Excluir "${service.name}" da lista de serviços? Agendamentos existentes não serão alterados.`,
      )
    )
      return;
    void run({ action: 'delete', id: service.id }, () => 'Serviço removido da lista.');
  };
  return (
    <div className="ag-panel" data-services-panel>
      <h4>Serviços da agenda</h4>
      <p className="ag-muted">Serviços disponíveis para todos os usuários com acesso à Agenda de Entregas.</p>
      <form className="ag-service-new" onSubmit={add}>
        <label htmlFor="ag-service-name">Novo serviço</label>
        <div>
          <input
            id="ag-service-name"
            maxLength={80}
            placeholder="Ex.: ENTREGA DE MATERIAL"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="btn-save" disabled={busy}>
            {busy ? 'Salvando...' : 'Adicionar'}
          </button>
        </div>
      </form>
      <p className="ag-muted">
        Excluir um serviço remove apenas esta opção da lista. Entregas antigas permanecem registradas.
      </p>
      <div className="ag-service-list">
        {services.length ? (
          services.map((service) => (
            <div className="ag-service-item" key={service.id}>
              <span>{service.name}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(service)}
                aria-label={'Excluir ' + service.name}
              >
                Excluir
              </button>
            </div>
          ))
        ) : (
          <p className="ag-muted">Sem serviços. Cadastre um para poder agendar.</p>
        )}
      </div>
      {message && (
        <p className={'ag-message' + (message.error ? ' error' : '')} role="status">
          {message.text}
        </p>
      )}
      <div className="ag-actions">
        <button type="button" className="ag-secondary" disabled={busy} onClick={onBack}>
          Voltar ao agendamento
        </button>
      </div>
    </div>
  );
}

function QuickCustomerPanel({
  known,
  port,
  onSaved,
  onBack,
}: {
  known: string[];
  port: AgendaPort;
  onSaved(name: string, customer: unknown): void;
  onBack(): void;
}) {
  const [form, setForm] = useState({ nome: '', tel: '', cpf: '', cnpj: '', email: '', cidade: '' });
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const field = (key: keyof typeof form, label: string, id?: string) => (
    <label>
      {label}
      <input
        id={id}
        autoFocus={key === 'nome'}
        inputMode={key === 'tel' ? 'tel' : undefined}
        value={form[key]}
        onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
      />
    </label>
  );
  const save = async () => {
    if (saving.current) return;
    const name = form.nome.trim();
    if (!name) {
      port.notify('Informe o nome do cliente.', 'error');
      return;
    }
    const existing = known.find((item) => item.trim().toUpperCase() === name.toUpperCase());
    if (existing) {
      onSaved(existing, null);
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      const result = await port.createCustomer({
        nome: name,
        tel: form.tel.trim(),
        cpf: form.cpf.trim(),
        cnpj: form.cnpj.trim(),
        email: form.email.trim(),
        cidade: form.cidade.trim(),
        status: 'Ativo',
      });
      const customer = isRaw(result) ? result.customer : null;
      const saved = isRaw(customer) && customer.nome ? String(customer.nome) : name.toUpperCase();
      onSaved(saved, customer);
    } catch (error) {
      port.notify('Cliente não cadastrado: ' + errorText(error), 'error');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="ag-panel" data-quick-customer>
      <h4>👤 Cadastro rápido de cliente</h4>
      <div className="ag-quick-fields">
        {field('nome', 'Nome / Razão Social *', 'ag-quick-name')}
        {field('tel', 'WhatsApp / Telefone')}
        <details>
          <summary>Mais campos</summary>
          <div className="ag-quick-more">
            {field('cpf', 'CPF')}
            {field('cnpj', 'CNPJ')}
            {field('email', 'E-mail')}
            {field('cidade', 'Cidade / UF')}
          </div>
        </details>
      </div>
      <div className="ag-actions">
        <button type="button" className="ag-secondary" disabled={busy} onClick={onBack}>
          Cancelar
        </button>
        <button type="button" className="btn-save" disabled={busy} onClick={() => void save()}>
          {busy ? 'Salvando...' : 'Salvar e selecionar'}
        </button>
      </div>
    </div>
  );
}

function NewDialog({
  date,
  time,
  suppliers,
  customers,
  remote,
  loadRemote,
  addRemote,
  port,
  onClose,
  onCreated,
}: {
  date: string;
  time: string;
  suppliers: unknown[];
  customers: unknown[];
  remote: Remote;
  loadRemote(kind: Kind): void;
  addRemote(kind: Kind, row: unknown): void;
  port: AgendaPort;
  onClose(): void;
  onCreated(date: string): void;
}) {
  const [form, setForm] = useState({
    date,
    time,
    kind: 'Fornecedor' as Kind,
    name: '',
    service: FIRST_SERVICE,
    payment: '',
    obs: '',
    status: 'Agendado',
    material: '',
    everyDays: '',
    months: '3',
  });
  const [services, setServices] = useState<Service[]>(DEFAULT_SERVICES);
  const [panel, setPanel] = useState<'form' | 'services' | 'quick'>('form');
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const names = useMemo(
    () =>
      form.kind === 'Cliente'
        ? partyNames([customers, remote.Cliente])
        : partyNames([suppliers, remote.Fornecedor]),
    [form.kind, customers, suppliers, remote],
  );
  useEffect(() => {
    let alive = true;
    port
      .loadServices()
      .then((data) => {
        if (!alive) return;
        const list = servicesFrom(data);
        setServices(list);
        setForm((current) =>
          list.some((s) => s.name === current.service)
            ? current
            : { ...current, service: list[0]?.name ?? '' },
        );
      })
      .catch((error: unknown) => {
        if (alive) port.notify('Serviços não sincronizados: ' + errorText(error), 'error');
      });
    return () => {
      alive = false;
    };
  }, [port]);
  useEffect(() => {
    loadRemote(form.kind);
  }, [form.kind, loadRemote]);
  const save = () => {
    if (!form.date) {
      port.notify('Escolha a data da entrega', 'error');
      return;
    }
    const name = names.find((item) => norm(item) === norm(form.name));
    if (!name) {
      port.notify('Selecione quem vem para a entrega', 'error');
      document.getElementById('ag-party')?.focus();
      return;
    }
    if (!form.service.trim()) {
      port.notify('Selecione ou cadastre um serviço antes de agendar.', 'error');
      return;
    }
    const list = newAppointments({
      ...form,
      name,
      everyDays: parseInt(form.everyDays, 10) || 0,
      months: parseInt(form.months, 10) || 3,
    });
    port.create(list);
    port.notify(
      list.length > 1
        ? `✅ ${list.length} entregas agendadas para ${name} (horário fixo ${form.time || 'sem hora'})`
        : `✅ Entrega agendada: ${name}`,
      'success',
    );
    onCreated(form.date);
  };
  return (
    <Dialog title="📅 Agendar entrega" onClose={onClose} className="ag-dialog">
      {panel === 'services' ? (
        <ServicesPanel
          services={services}
          port={port}
          onBack={() => setPanel('form')}
          onChange={(list, chosen) => {
            setServices(list);
            setForm((current) => ({
              ...current,
              service:
                chosen && list.some((s) => s.name === chosen)
                  ? chosen
                  : list.some((s) => s.name === current.service)
                    ? current.service
                    : (list[0]?.name ?? ''),
            }));
          }}
        />
      ) : panel === 'quick' ? (
        <QuickCustomerPanel
          known={partyNames([customers, remote.Cliente])}
          port={port}
          onBack={() => setPanel('form')}
          onSaved={(name, customer) => {
            if (customer) addRemote('Cliente', customer);
            setForm((current) => ({ ...current, kind: 'Cliente', name }));
            setPanel('form');
          }}
        />
      ) : (
        <div className="ag-form" data-new-appointment>
          <p className="ag-muted">{brDate(form.date) + (form.time ? ' às ' + form.time : '')}</p>
          <div className="ag-grid">
            <label>
              DATA
              <input
                type="date"
                id="ag-date"
                value={form.date}
                onChange={(e) => set('date', e.target.value)}
              />
            </label>
            <label>
              HORA
              <input
                type="time"
                id="ag-time"
                value={form.time}
                onChange={(e) => set('time', e.target.value)}
              />
            </label>
            <label>
              TIPO DE CADASTRO
              <select
                id="ag-kind"
                value={form.kind}
                onChange={(e) =>
                  setForm((c) => ({
                    ...c,
                    kind: e.target.value === 'Cliente' ? 'Cliente' : 'Fornecedor',
                    name: '',
                  }))
                }
              >
                <option>Fornecedor</option>
                <option>Cliente</option>
              </select>
            </label>
            <div className="ag-party">
              <span className="ag-label">CLIENTE / FORNECEDOR</span>
              <PartyPicker names={names} value={form.name} onPick={(name) => set('name', name)} />
              <small className="ag-muted">{names.length + ' cadastro(s) disponíveis para busca'}</small>
              <button type="button" className="ag-link" onClick={() => setPanel('quick')}>
                ＋ Cadastro rápido de cliente
              </button>
            </div>
          </div>
          <div className="ag-grid">
            <label className="ag-service">
              <span>
                SERVIÇO
                <button type="button" className="ag-link" onClick={() => setPanel('services')}>
                  Gerenciar
                </button>
              </span>
              <select id="ag-service" value={form.service} onChange={(e) => set('service', e.target.value)}>
                {services.map((service) => (
                  <option key={service.id} value={service.name}>
                    {service.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              FORMA DE PAGAMENTO
              <select id="ag-payment" value={form.payment} onChange={(e) => set('payment', e.target.value)}>
                <option value="">— Não informado —</option>
                {PAYMENTS.map((payment) => (
                  <option key={payment}>{payment}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            OBSERVAÇÃO
            <input
              id="ag-obs"
              placeholder="Placa, quantidade prevista..."
              value={form.obs}
              onChange={(e) => set('obs', e.target.value)}
            />
          </label>
          <label>
            STATUS
            <select id="ag-status" value={form.status} onChange={(e) => set('status', e.target.value)}>
              {STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <details className="ag-details">
            <summary>Mais detalhes do agendamento</summary>
            <label>
              MATERIAL / DETALHES
              <input
                id="ag-material"
                placeholder="Ex: cobre misto, latinha..."
                value={form.material}
                onChange={(e) => set('material', e.target.value)}
              />
            </label>
          </details>
          <details className="ag-details">
            <summary>🔁 Repetir agendamento</summary>
            <div className="ag-repeat">
              <label>
                Repetir a cada
                <span>
                  <input
                    type="number"
                    id="ag-every"
                    min="0"
                    step="1"
                    placeholder="0"
                    value={form.everyDays}
                    onChange={(e) => set('everyDays', e.target.value)}
                  />{' '}
                  dias
                </span>
              </label>
              <label>
                Durante
                <span>
                  <input
                    type="number"
                    id="ag-months"
                    min="1"
                    step="1"
                    value={form.months}
                    onChange={(e) => set('months', e.target.value)}
                  />{' '}
                  meses
                </span>
              </label>
            </div>
          </details>
          <div className="ag-actions">
            <button type="button" className="ag-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="btn-save" data-save-appointment onClick={save}>
              ➕ Agendar
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function DetailDialog({
  item,
  phone,
  port,
  onClose,
  onWhats,
}: {
  item: Appointment;
  phone: string;
  port: AgendaPort;
  onClose(): void;
  onWhats(): void;
}) {
  const waiting = situation(item.status).group === 'espera';
  const status = (next: string) => {
    port.setStatus(item.id, next);
    onClose();
  };
  const row = (icon: string, label: string, value: ReactNode) =>
    value ? (
      <div className="ag-row">
        <div className="ag-row-icon">{icon}</div>
        <div>
          <div className="ag-row-label">{label}</div>
          <div className="ag-row-value">{value}</div>
        </div>
      </div>
    ) : null;
  return (
    <Dialog title={item.name || 'Agendamento'} onClose={onClose} className="ag-dialog ag-detail">
      <div className="ag-detail-actions">
        <button type="button" className="ag-whats" onClick={onWhats}>
          📱
          <br />
          WHATS
        </button>
        {waiting ? (
          <>
            <button type="button" className="ag-arrived" onClick={() => status('Chegou')}>
              ✅
              <br />
              CHEGOU
            </button>
            <button type="button" className="ag-cancel" onClick={() => status('Cancelado')}>
              ✖
              <br />
              CANCELAR
            </button>
          </>
        ) : (
          <button type="button" className="ag-back" onClick={() => status('Agendado')}>
            ↩
            <br />
            VOLTAR
          </button>
        )}
        <button
          type="button"
          className="ag-delete"
          onClick={() => {
            if (!port.confirm('Excluir o agendamento de ' + (item.name || '?') + '?')) return;
            port.remove(item.id);
            onClose();
          }}
        >
          🗑
          <br />
          DELETAR
        </button>
      </div>
      {row(
        '🕐',
        'Data e horário',
        brDate(item.date) + (item.time ? ' às ' + item.time : ' (sem hora marcada)'),
      )}
      {row(
        '👤',
        item.kind,
        <>
          <b>{item.name}</b>
          {phone && (
            <>
              <br />
              <a href={'tel:' + phone}>{phone} 📞</a>
            </>
          )}
        </>,
      )}
      {row('🛠️', 'Serviço', item.service)}
      {row('📦', 'Material', item.material)}
      {row('💬', 'Observação', item.obs)}
      {row('💳', 'Forma de pagamento', item.payment)}
      {row('🏷️', 'Situação', <Chip status={item.status} large />)}
      {row('✍️', 'Agendado por', item.createdBy)}
      <div className="ag-actions center">
        <button type="button" className="ag-secondary" onClick={onClose}>
          FECHAR
        </button>
      </div>
    </Dialog>
  );
}

export function Agenda({
  items,
  suppliers,
  customers,
  deletedSuppliers,
  today,
  whatsMode,
  port,
}: AgendaProps) {
  const [day, setDay] = useState(today);
  const [view, setView] = useState(() => ({
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)) - 1,
  }));
  const [open, setOpen] = useState<Open>(null);
  const [remote, setRemote] = useState<Remote>({ Cliente: [], Fornecedor: [] });
  const loading = useRef<Record<Kind, boolean>>({ Cliente: false, Fornecedor: false });
  const latest = useLatest({ port, deleted: deletedSuppliers });
  const loadRemote = useCallback(
    (kind: Kind) => {
      if (loading.current[kind]) return;
      loading.current[kind] = true;
      latest.current.port
        .loadParties(kind)
        .then((rows) => {
          setRemote((current) => ({
            ...current,
            [kind]: kind === 'Fornecedor' ? withoutDeleted(rows, latest.current.deleted) : rows,
          }));
        })
        .catch(() => undefined)
        .finally(() => {
          loading.current[kind] = false;
        });
    },
    [latest],
  );
  const addRemote = (kind: Kind, row: unknown) =>
    setRemote((current) => ({ ...current, [kind]: [...current[kind], row] }));
  const allSuppliers = [...suppliers, ...remote.Fornecedor];
  const allCustomers = [...customers, ...remote.Cliente];
  const kpi = counts(items, today, day);
  const detail = open?.kind === 'detail' ? items.find((item) => item.id === open.id) : undefined;
  const sendWhats = (item: Appointment) => {
    let phone = phoneFor(item.name, item.kind, allSuppliers, allCustomers, items);
    if (!phone) {
      const typed = digits(port.askPhone(item.name) ?? '');
      if (!typed) return;
      if (typed.length < 10) {
        port.notify('Número incompleto: digite o DDD e o número do WhatsApp.', 'error');
        return;
      }
      port.rememberPhone(item.id, typed);
      phone = typed;
    }
    port.openWhatsapp(whatsappNumber(phone), whatsappMessage(item));
  };
  const openDetail = (id: string) => {
    const item = items.find((row) => row.id === id);
    if (item) loadRemote(item.kind);
    setOpen({ kind: 'detail', id });
  };
  return (
    <div className="ag-root">
      <div className="card ag-whats-mode" id="agd-whats-modo">
        <b>Abrir WhatsApp no:</b>
        {(['app', 'web'] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            data-whats-modo={mode}
            aria-pressed={whatsMode === mode}
            className={whatsMode === mode ? 'active' : ''}
            onClick={() => port.setWhatsMode(mode)}
          >
            {mode === 'app' ? 'Aplicativo do computador' : 'WhatsApp Web'}
          </button>
        ))}
        <span>
          Vale para todos os envios de WhatsApp deste computador. No WhatsApp Web, o sistema usa sempre a
          mesma aba.
        </span>
      </div>
      <div className="kpi-grid">
        <div className="kpi g">
          <div className="kpi-lbl">Agendadas Hoje</div>
          <div className="kpi-val" data-kpi="today">
            {kpi.today}
          </div>
          <div className="kpi-sub">entregas</div>
        </div>
        <div className="kpi o">
          <div className="kpi-lbl">Aguardando</div>
          <div className="kpi-val" data-kpi="waiting">
            {kpi.waiting}
          </div>
          <div className="kpi-sub">ainda não chegaram</div>
        </div>
        <div className="kpi b">
          <div className="kpi-lbl">Chegaram</div>
          <div className="kpi-val" data-kpi="arrived">
            {kpi.arrived}
          </div>
          <div className="kpi-sub">no dia escolhido</div>
        </div>
      </div>
      <Timeline
        items={items}
        day={day}
        today={today}
        onDay={setDay}
        onNew={(time) => {
          loadRemote('Fornecedor');
          setOpen({ kind: 'new', date: day, time });
        }}
        onOpen={openDetail}
      />
      <MonthCalendar
        items={items}
        today={today}
        year={view.year}
        month={view.month}
        onMonth={(delta) =>
          setView((current) => {
            const next = new Date(current.year, current.month + delta, 1);
            return { year: next.getFullYear(), month: next.getMonth() };
          })
        }
        onDay={setDay}
      />
      {open?.kind === 'new' && (
        <NewDialog
          date={open.date}
          time={open.time}
          suppliers={suppliers}
          customers={customers}
          remote={remote}
          loadRemote={loadRemote}
          addRemote={addRemote}
          port={port}
          onClose={() => setOpen(null)}
          onCreated={(date) => {
            setDay(date);
            setOpen(null);
          }}
        />
      )}
      {detail && (
        <DetailDialog
          item={detail}
          phone={phoneFor(detail.name, detail.kind, allSuppliers, allCustomers, items)}
          port={port}
          onClose={() => setOpen(null)}
          onWhats={() => sendWhats(detail)}
        />
      )}
    </div>
  );
}
