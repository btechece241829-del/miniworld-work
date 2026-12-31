import { Check, Clock, X } from 'lucide-react';
import {
  MuseumTicket,
  formatCountdown,
  formatDurationLabel,
  getTicketMaxDurationSeconds,
} from '../types/campus';
import { TicketQRCode } from './TicketQRCode';

interface TicketPassModalProps {
  ticket: MuseumTicket;
  remainingSeconds?: number | null;
  onClose: () => void;
}

export function TicketPassModal({ ticket, remainingSeconds = null, onClose }: TicketPassModalProps) {
  const maxDuration = getTicketMaxDurationSeconds(ticket);
  const isLimited = maxDuration !== null;
  const showLiveCountdown = isLimited && remainingSeconds !== null && Boolean(ticket.enteredAt);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Digital Museum Ticket"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 sm:p-6"
    >
      <div className="w-full max-w-lg border border-[#F5F1E8]/18 bg-[#171512] text-[#F5F1E8]">
        <div className="flex items-center justify-between border-b border-[#F5F1E8]/12 px-6 py-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#D4A373]">
            Digital Admission Pass
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket pass"
            className="flex h-9 w-9 items-center justify-center border border-[#F5F1E8]/18 hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6">
          <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
            <div className="border border-[#F5F1E8]/18 bg-[#FAF7F2] p-2.5">
              <TicketQRCode value={ticket.id} size={136} />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="font-serif text-3xl leading-tight">{ticket.museumName}</h2>
              <p className="text-sm text-[#B3AA9C]">
                {ticket.tierName} · ${ticket.price}.00
              </p>
              <p className="inline-flex items-center gap-1.5 text-xs text-[#6EE7B7]">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {ticket.status === 'used' ? 'Redeemed at Security Gate' : 'Valid for Single Entry'}
              </p>
              {showLiveCountdown && (
                <p
                  className={`inline-flex items-center gap-1.5 font-mono text-xs tabular-nums ${
                    remainingSeconds <= 30
                      ? 'text-[#FCA5A5]'
                      : remainingSeconds <= 60
                        ? 'text-[#FCD34D]'
                        : 'text-[#D4A373]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Time Remaining: {formatCountdown(remainingSeconds)}
                </p>
              )}
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[#F5F1E8]/12 pt-5 text-xs">
            <div>
              <dt className="text-[#9E9486]">Ticket ID</dt>
              <dd className="mt-0.5 font-mono text-[#F5F1E8] tabular-nums">{ticket.id}</dd>
            </div>
            <div>
              <dt className="text-[#9E9486]">Holder</dt>
              <dd className="mt-0.5 text-[#F5F1E8]">{ticket.visitorName}</dd>
            </div>
            <div>
              <dt className="text-[#9E9486]">Validity</dt>
              <dd className="mt-0.5 text-[#F5F1E8]">{ticket.validFor}</dd>
            </div>
            <div>
              <dt className="text-[#9E9486]">Inside Duration</dt>
              <dd className="mt-0.5 text-[#D4A373]">
                {formatDurationLabel(maxDuration)}
                {isLimited && !ticket.enteredAt ? ' (starts on entry)' : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[#9E9486]">Purchase Status</dt>
              <dd className="mt-0.5 text-[#D4A373]">
                {ticket.status === 'used' ? 'Used (Entered)' : 'Paid · Unused'}
              </dd>
            </div>
            {showLiveCountdown && (
              <div>
                <dt className="text-[#9E9486]">Time Remaining</dt>
                <dd
                  className={`mt-0.5 font-mono tabular-nums ${
                    remainingSeconds <= 30
                      ? 'text-[#FCA5A5]'
                      : remainingSeconds <= 60
                        ? 'text-[#FCD34D]'
                        : 'text-[#F5F1E8]'
                  }`}
                >
                  {formatCountdown(remainingSeconds)}
                </dd>
              </div>
            )}
          </dl>

          <button
            type="button"
            onClick={onClose}
            className="mt-6 h-11 w-full bg-[#F5F1E8] text-sm font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer"
          >
            Return to Campus
          </button>
        </div>
      </div>
    </div>
  );
}
