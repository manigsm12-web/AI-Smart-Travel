import React, {useMemo, useState} from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import {Download, Plus, Trash2, X} from 'lucide-react';
import {addDaysIso} from '../lib/data';
import type {CalendarActivity, TripFormState} from '../types';

interface CalendarViewProps {
  tripForm: TripFormState;
  events: CalendarActivity[];
  onEventsChange: (events: CalendarActivity[]) => void;
}

const TYPE_COLORS: Record<CalendarActivity['type'], string> = {
  activity: '#1D4ED8',
  'check-in': '#0F766E',
  'check-out': '#B45309',
  reminder: '#475569',
  transit: '#0369A1',
};

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

export function CalendarView({tripForm, events, onEventsChange}: CalendarViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(tripForm.departureDate);
  const [startTime, setStartTime] = useState('10:00');
  const [type, setType] = useState<CalendarActivity['type']>('activity');
  const [location, setLocation] = useState(tripForm.destination);
  const [notes, setNotes] = useState('');

  const calendarEvents = useMemo(() => {
    const tripSpan =
      tripForm.departureDate && tripForm.returnDate
        ? [
            {
              id: 'trip-span-bg',
              title: `Trip: ${tripForm.destination || 'Planned trip'}`,
              start: tripForm.departureDate,
              end: addDaysIso(tripForm.returnDate, 1),
              display: 'background' as const,
              backgroundColor: 'rgba(29, 78, 216, 0.08)',
            },
          ]
        : [];

    const mapped = events.map((ev) => ({
      id: ev.id,
      title: ev.startTime ? `${ev.startTime} ${ev.title}` : ev.title,
      start: ev.date,
      backgroundColor: TYPE_COLORS[ev.type] ?? '#1D4ED8',
      borderColor: TYPE_COLORS[ev.type] ?? '#1D4ED8',
      extendedProps: ev,
    }));

    return [...tripSpan, ...mapped];
  }, [events, tripForm.departureDate, tripForm.returnDate, tripForm.destination]);

  const resetForm = (nextDate?: string) => {
    setEditingId(null);
    setTitle('');
    setDate(nextDate || tripForm.departureDate);
    setStartTime('10:00');
    setType('activity');
    setLocation(tripForm.destination);
    setNotes('');
  };

  const handleDateClick = (arg: {dateStr: string}) => {
    resetForm(arg.dateStr);
  };

  const handleEventClick = (arg: {event: {id: string}}) => {
    const found = events.find((e) => e.id === arg.event.id);
    if (!found) return;
    setEditingId(found.id);
    setTitle(found.title);
    setDate(found.date);
    setStartTime(found.startTime || '');
    setType(found.type);
    setLocation(found.location || '');
    setNotes(found.notes || '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) return;
    if (editingId) {
      onEventsChange(
        events.map((ev) =>
          ev.id === editingId
            ? {...ev, title: title.trim(), date, startTime, type, location: location.trim(), notes: notes.trim()}
            : ev,
        ),
      );
    } else {
      onEventsChange([
        ...events,
        {
          id: `cal-${Date.now()}`,
          title: title.trim(),
          date,
          startTime,
          type,
          location: location.trim(),
          notes: notes.trim(),
        },
      ]);
    }
    resetForm();
  };

  const handleDelete = (id: string) => {
    onEventsChange(events.filter((e) => e.id !== id));
    if (editingId === id) resetForm();
  };

  const handleExportIcs = () => {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//AI Smart Travel//EN',
      'CALSCALE:GREGORIAN',
    ];
    for (const ev of events) {
      const compactDate = ev.date.replace(/-/g, '');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@ai-smart-travel`,
        `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
        `DTSTART;VALUE=DATE:${compactDate}`,
        `SUMMARY:${escapeIcs(ev.title)}`,
        ev.location ? `LOCATION:${escapeIcs(ev.location)}` : '',
        ev.notes ? `DESCRIPTION:${escapeIcs(ev.notes)}` : '',
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.filter(Boolean).join('\r\n')], {type: 'text/calendar;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-smart-travel-${(tripForm.destination || 'trip').toLowerCase().replace(/\s+/g, '-')}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Travel calendar</h2>
          <p className="mt-1 text-sm text-slate-600">
            Click any date to schedule activities, check-in/out times, transit transfers, and reminders. Export `.ics` for Google Calendar sync.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportIcs}
          disabled={events.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export .ics (Google Calendar)
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <FullCalendar
            plugins={[dayGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            initialDate={tripForm.departureDate}
            events={calendarEvents}
            dateClick={handleDateClick}
            eventClick={handleEventClick}
            height="auto"
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'dayGridMonth,dayGridWeek',
            }}
          />
        </div>

        <div className="space-y-5 lg:col-span-4">
          <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingId ? 'Edit schedule item' : 'Add schedule item'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm()}
                  aria-label="Cancel editing"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Museum entry"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Time</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as CalendarActivity['type'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="activity">Activity</option>
                <option value="check-in">Hotel check-in</option>
                <option value="check-out">Hotel check-out</option>
                <option value="transit">Transit</option>
                <option value="reminder">Reminder</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Location</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E3A8A]"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingId ? 'Save changes' : 'Add to calendar'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => handleDelete(editingId)}
                  aria-label="Delete item"
                  className="rounded-lg border border-red-200 px-3 py-2 text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </form>

          <section className="max-h-[300px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">Complete schedule ({sortedEvents.length})</h3>
            {sortedEvents.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No activities scheduled yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 text-xs">
                {sortedEvents.map((ev) => (
                  <li key={ev.id} className="flex items-start justify-between gap-2 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(ev.id);
                        setTitle(ev.title);
                        setDate(ev.date);
                        setStartTime(ev.startTime || '');
                        setType(ev.type);
                        setLocation(ev.location || '');
                        setNotes(ev.notes || '');
                      }}
                      className="text-left"
                    >
                      <span className="font-mono text-[11px] text-slate-500">
                        {ev.date} {ev.startTime ? `· ${ev.startTime}` : ''}
                      </span>
                      <div className="font-medium text-slate-900 hover:text-[#1D4ED8]">{ev.title}</div>
                      <span className="text-[11px] text-slate-500 capitalize">{ev.type}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ev.id)}
                      aria-label={`Remove ${ev.title}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
