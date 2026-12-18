import { useLayoutEffect, useRef } from 'react';
import {
  MONTHS,
  WEEKDAYS,
  addDays,
  blockLabel,
  calendar,
  situation,
  timeline,
  weekDays,
} from '../domain/agenda.js';
import type { Appointment } from '../domain/agenda.js';

export function Chip({ status, large }: { status: string; large?: boolean }) {
  const s = situation(status);
  return (
    <span
      className={'ag-chip' + (large ? ' large' : '')}
      style={{ background: s.background, color: s.color }}
    >
      {s.icon + ' ' + s.name}
    </span>
  );
}

export function Timeline({
  items,
  day,
  today,
  onDay,
  onNew,
  onOpen,
}: {
  items: Appointment[];
  day: string;
  today: string;
  onDay(day: string): void;
  onNew(time: string): void;
  onOpen(id: string): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef('');
  const view = timeline(items, day);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || view.first < 0 || shown.current === day) return;
    shown.current = day;
    const row = element.querySelectorAll<HTMLElement>('[data-slot]')[view.first];
    element.scrollTop = Math.max(0, (row?.offsetTop ?? 0) - 40);
  });
  const block = (item: Appointment) => {
    const s = situation(item.status);
    return (
      <button
        type="button"
        key={item.id}
        className={'ag-block' + (s.group === 'cancelado' ? ' canceled' : '')}
        data-agenda-item={item.id}
        title="Clique pra ver detalhes"
        style={{ background: s.block }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(item.id);
        }}
      >
        {blockLabel(item)}
      </button>
    );
  };
  return (
    <section className="card ag-card">
      <div className="ag-day-head">
        <b>🕐 Agenda do dia</b>
        <span className="ag-hint">Clique em um horário vazio para agendar</span>
        <button type="button" className="btn-edit" onClick={() => onDay(addDays(day, -1))}>
          ◀
        </button>
        <button type="button" className="btn-edit ag-today" onClick={() => onDay(today)}>
          HOJE
        </button>
        <button type="button" className="btn-edit" onClick={() => onDay(addDays(day, 1))}>
          ▶
        </button>
        <span className="ag-week">
          {weekDays(day).map((iso, i) => (
            <button
              type="button"
              key={iso}
              data-week-day={iso}
              className={'ag-week-day' + (iso === day ? ' active' : '') + (iso === today ? ' today' : '')}
              onClick={() => onDay(iso)}
            >
              {WEEKDAYS[i]}
              <br />
              {iso.slice(8) + '/' + iso.slice(5, 7)}
            </button>
          ))}
        </span>
      </div>
      <div className="ag-timeline" ref={box} data-day={day}>
        {view.untimed.length > 0 && (
          <div className="ag-slot untimed">
            <div className="ag-slot-label">sem hora</div>
            <div className="ag-slot-items">{view.untimed.map(block)}</div>
          </div>
        )}
        {view.slots.map((slot) => (
          <div className={'ag-slot' + (slot.label.endsWith(':00') ? ' hour' : '')} key={slot.label}>
            <div className="ag-slot-label">{slot.label}</div>
            <div
              className="ag-slot-items free"
              data-slot={slot.label}
              title={'Clique para agendar às ' + slot.label}
              onClick={() => onNew(slot.label)}
            >
              {slot.items.length ? slot.items.map(block) : <span className="ag-plus">＋ agendar</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function MonthCalendar({
  items,
  today,
  year,
  month,
  onMonth,
  onDay,
}: {
  items: Appointment[];
  today: string;
  year: number;
  month: number;
  onMonth(delta: number): void;
  onDay(day: string): void;
}) {
  const view = calendar(year, month, items);
  return (
    <section className="card ag-card">
      <div className="ag-cal-head">
        <b>📆 Calendário do mês</b>
        <button type="button" className="btn-edit" onClick={() => onMonth(-1)}>
          ◀
        </button>
        <b className="ag-cal-title">{MONTHS[month] + ' / ' + year}</b>
        <button type="button" className="btn-edit" onClick={() => onMonth(1)}>
          ▶
        </button>
        <span className="ag-hint">clique num dia pra ver a lista dele acima</span>
      </div>
      <div className="ag-cal-scroll">
        <div className="ag-cal">
          {WEEKDAYS.map((name) => (
            <div className="ag-cal-weekday" key={name}>
              {name}
            </div>
          ))}
          {Array.from({ length: view.offset }, (_, i) => (
            <div key={'empty' + i} />
          ))}
          {view.cells.map((cell) => (
            <button
              type="button"
              key={cell.iso}
              data-cal-day={cell.iso}
              className={'ag-cal-day' + (cell.iso === today ? ' today' : '')}
              onClick={() => onDay(cell.iso)}
            >
              <span className="ag-cal-number">{cell.day}</span>
              {cell.items.slice(0, 4).map((item) => {
                const s = situation(item.status);
                return (
                  <span
                    key={item.id}
                    className="ag-cal-item"
                    style={{ background: s.background, color: s.color }}
                  >
                    {(item.time ? item.time + ' ' : '') + item.name}
                  </span>
                );
              })}
              {cell.items.length > 4 && <span className="ag-cal-more">+{cell.items.length - 4} mais…</span>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
