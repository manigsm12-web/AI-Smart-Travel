import React, {useMemo, useState} from 'react';
import {jsPDF} from 'jspdf';
import {Download, Send, Loader2} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {BUDGET_LABELS, formatMoney} from '../lib/data';
import {computeGroupSettlements} from './GroupSplitView';
import type {
  AuthUser,
  BudgetCategories,
  GroupExpenseItem,
  HotelPlaceItem,
  ItineraryResponse,
  TripFormState,
} from '../types';

interface ReportViewProps {
  user: AuthUser | null;
  tripForm: TripFormState;
  budget: BudgetCategories;
  groupMembers: string[];
  groupExpenses: GroupExpenseItem[];
  selectedHotels: HotelPlaceItem[];
  itinerary: ItineraryResponse | null;
}

export function ReportView({
  user,
  tripForm,
  budget,
  groupMembers,
  groupExpenses,
  selectedHotels,
  itinerary,
}: ReportViewProps) {
  const [recipientEmail, setRecipientEmail] = useState(user?.email ?? '');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{kind: 'ok' | 'err'; text: string} | null>(null);

  const totalBudget = useMemo(
    () => Object.values(budget).reduce((acc, v) => acc + v, 0),
    [budget],
  );
  const perPerson = tripForm.travellers > 0 ? totalBudget / tripForm.travellers : totalBudget;
  const settlement = useMemo(
    () => computeGroupSettlements(groupMembers, groupExpenses),
    [groupMembers, groupExpenses],
  );
  const settlementLines = settlement.transfers.map(
    (t) => `${t.from} pays ${t.to}: ${formatMoney(t.amount, tripForm.currency)}`,
  );
  const itineraryText = itinerary
    ? itinerary.days
        .map(
          (d) =>
            `Day ${d.dayNumber} (${d.theme})\nMorning: ${d.morning}\nAfternoon: ${d.afternoon}\nEvening: ${d.evening}`,
        )
        .join('\n\n')
    : '';

  const handleDownloadPdf = () => {
    const doc = new jsPDF({unit: 'pt', format: 'a4'});
    let y = 48;
    const margin = 44;
    const maxW = 507;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(`AI Smart Travel Report: ${tripForm.destination || 'Trip Plan'}`, margin, y);
    y += 22;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${user?.name || 'Traveller'} | ${tripForm.origin} to ${tripForm.destination} | ${tripForm.departureDate} to ${tripForm.returnDate} | ${tripForm.travellers} traveller(s) | ${tripForm.category}`,
      margin,
      y,
      {maxWidth: maxW},
    );
    y += 26;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Estimated Budget Summary', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Total Estimated: ${formatMoney(totalBudget, tripForm.currency)}`, margin, y);
    y += 14;
    doc.text(`Per Person: ${formatMoney(perPerson, tripForm.currency)}`, margin, y);
    y += 14;
    doc.text(`Transport: ${tripForm.transport} | Stay: ${tripForm.accommodation}`, margin, y);
    y += 18;

    for (const item of BUDGET_LABELS) {
      doc.text(`${item.label}: ${formatMoney(budget[item.key], tripForm.currency)}`, margin + 8, y);
      y += 13;
    }

    if (selectedHotels.length > 0) {
      y += 12;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('Selected Hotels', margin, y);
      y += 15;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      for (const h of selectedHotels) {
        const line = `${h.name} (${h.rating ? `${h.rating.toFixed(1)}★` : 'Unrated'}) - ${h.address}`;
        const split = doc.splitTextToSize(line, maxW);
        doc.text(split, margin + 8, y);
        y += split.length * 13;
      }
    }

    if (settlementLines.length > 0) {
      y += 12;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('Group Expense Settlement', margin, y);
      y += 15;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      for (const line of settlementLines) {
        doc.text(line, margin + 8, y);
        y += 13;
      }
    }

    if (itinerary && y < 700) {
      y += 14;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('Itinerary Summary', margin, y);
      y += 15;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      for (const day of itinerary.days) {
        if (y > 760) {
          doc.addPage();
          y = 48;
        }
        const block = doc.splitTextToSize(
          `Day ${day.dayNumber} - ${day.theme}: Morning: ${day.morning} Afternoon: ${day.afternoon} Evening: ${day.evening}`,
          maxW,
        );
        doc.text(block, margin, y);
        y += block.length * 12 + 6;
      }
    }

    doc.save(`ai-smart-travel-report-${(tripForm.destination || 'trip').toLowerCase().replace(/\s+/g, '-')}.pdf`);
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const trimmed = recipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setStatusMsg({kind: 'err', text: 'Please enter a valid recipient email address.'});
      return;
    }
    setSending(true);
    try {
      const res = await apiFetch<{message: string}>('/api/reports/email', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail: trimmed,
          travellerName: user?.name || 'Traveller',
          destination: tripForm.destination || 'Planned Trip',
          departureDate: tripForm.departureDate,
          returnDate: tripForm.returnDate,
          travellers: tripForm.travellers,
          currency: tripForm.currency,
          totalBudget,
          perPerson,
          transport: tripForm.transport,
          breakdown: BUDGET_LABELS.map((b) => ({label: b.label, amount: budget[b.key]})),
          settlements: settlementLines,
          hotels: selectedHotels.map((h) => `${h.name} — ${h.address}`),
          itinerarySummary: itineraryText,
        }),
      });
      setStatusMsg({kind: 'ok', text: res.message});
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to send email report.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Email & PDF travel report</h2>
          <p className="mt-1 text-sm text-slate-600">
            Export a complete formatted PDF or email the summary via Resend or SendGrid.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadPdf}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" />
          Download PDF report
        </button>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        <form onSubmit={handleSendEmail} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h3 className="text-base font-semibold text-slate-900">Send by email</h3>
          <p className="text-xs text-slate-600">
            Includes trip dates, total and per-person budget breakdown, transport, hotel selections, settlement lines, and itinerary overview.
          </p>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="report-email">
              Recipient email
            </label>
            <input
              id="report-email"
              type="email"
              required
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {statusMsg && (
            <div
              role={statusMsg.kind === 'err' ? 'alert' : 'status'}
              className={`rounded-lg border px-3 py-2 text-xs ${
                statusMsg.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
          <button
            type="submit"
            disabled={sending}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? 'Sending report...' : 'Send report'}
          </button>
        </form>

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <h3 className="text-base font-semibold text-slate-900">Report preview</h3>
          <div className="mt-4 space-y-4 text-sm">
            <div className="border-b border-slate-100 pb-3">
              <div className="font-semibold text-slate-900">{tripForm.destination || 'Trip Plan'}</div>
              <div className="mt-0.5 text-xs text-slate-600">
                {tripForm.origin} to {tripForm.destination} · {tripForm.departureDate} to {tripForm.returnDate} ·{' '}
                {tripForm.travellers} {tripForm.category} traveller(s)
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-xs text-slate-500">Total estimated</span>
                <div className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatMoney(totalBudget, tripForm.currency)}
                </div>
              </div>
              <div>
                <span className="text-xs text-slate-500">Per person</span>
                <div className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatMoney(perPerson, tripForm.currency)}
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {BUDGET_LABELS.map((b) => (
                <div key={b.key} className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600">{b.label}</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {formatMoney(budget[b.key], tripForm.currency)}
                  </span>
                </div>
              ))}
            </div>

            {settlementLines.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <h4 className="text-xs font-semibold text-slate-900">Group settlements</h4>
                <ul className="mt-1 space-y-1 text-xs text-slate-600">
                  {settlementLines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
