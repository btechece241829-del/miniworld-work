import { ShieldAlert, ShieldCheck, Ticket, X } from 'lucide-react';
import {
  MuseumTicket,
  ScanOutcome,
  formatDurationLabel,
  getTicketMaxDurationSeconds,
} from '../types/campus';
import { TicketQRCode } from './TicketQRCode';

interface TicketScannerModalProps {
  ticket: MuseumTicket | null;
  outcome: ScanOutcome;
  onScanNow: () => void;
  onClose: () => void;
}

export function TicketScannerModal({
  ticket,
  outcome,
  onScanNow,
  onClose,
}: TicketScannerModalProps) {
  const isApproved = outcome === 'approved';
  const isMissing = outcome === 'missing';
  const isUsed = outcome === 'already_used';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Entrance Ticket Verification"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/74 p-4 sm:p-6"
    >
      <div className="w-full max-w-lg border border-[#F5F1E8]/18 bg-[#171512] text-[#F5F1E8]">
        <div className="flex items-start justify-between gap-4 border-b border-[#F5F1E8]/12 px-6 py-5">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#D4A373]">
              Security Checkpoint · Digital Scanner
            </p>
            <h2 className="mt-1 font-serif text-3xl font-normal">
              {isApproved
                ? 'Entry Approved'
                : isMissing
                  ? 'Entry Denied'
                  : isUsed
                    ? 'Already Redeemed'
                    : 'Verify Admission Pass'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket scanner"
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#F5F1E8]/18 hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {ticket && outcome === 'idle' && (
            <>
              <div className="flex items-center gap-5 border border-[#F5F1E8]/14 bg-[#12100E] p-4">
                <div className="border border-[#F5F1E8]/16 bg-[#FAF7F2] p-2">
                  <TicketQRCode value={ticket.id} size={88} />
                </div>
                <div className="min-w-0">
                  <p className="font-mono text-xs text-[#D4A373] tabular-nums">{ticket.id}</p>
                  <p className="mt-1 font-serif text-xl">{ticket.tierName}</p>
                  <p className="mt-1 text-xs text-[#D4A373]">
                    Inside Duration:{' '}
                    {getTicketMaxDurationSeconds(ticket) === null
                      ? 'Unlimited'
                      : `${formatDurationLabel(getTicketMaxDurationSeconds(ticket))} max`}
                  </p>
                  <p className="mt-0.5 text-xs text-[#B3AA9C]">
                    Status: {ticket.status === 'used' ? 'Already Used (Single Entry)' : 'Valid · Ready to Scan'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onScanNow}
                className="inline-flex h-11 w-full items-center justify-center gap-2 bg-[#F5F1E8] text-sm font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer"
              >
                <Ticket className="h-4 w-4" aria-hidden="true" />
                Scan Digital Ticket
              </button>
            </>
          )}

          {!ticket && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
                <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-medium text-[#F5F1E8]">No Valid Ticket Found</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#FCA5A5]">
                    The entrance glass gates remain locked. Return south along the avenue to the Ticket Counter Pavilion to purchase an admission pass.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full border border-[#F5F1E8]/20 text-sm font-medium hover:bg-[#F5F1E8]/10 cursor-pointer"
              >
                Return to Plaza
              </button>
            </div>
          )}

          {isApproved && ticket && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 border border-[#34D399]/40 bg-[#34D399]/10 p-4 text-sm">
                <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5 text-[#34D399]" aria-hidden="true" />
                <div>
                  <p className="font-medium text-[#F5F1E8]">Entry Approved · Gates Opening</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#B8EBD4]">
                    Officer M. Reid verified pass <span className="font-mono">{ticket.id}</span> ({ticket.tierName}).{' '}
                    {getTicketMaxDurationSeconds(ticket) === null
                      ? 'You have unlimited time inside the museum.'
                      : `You have ${formatDurationLabel(getTicketMaxDurationSeconds(ticket))} inside starting once you step through the doors.`}{' '}
                    Please proceed into the Grand Atrium.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full bg-[#F5F1E8] text-sm font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer"
              >
                Close · Walk Through Gates
              </button>
            </div>
          )}

          {isUsed && ticket && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm">
                <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-[#EF4444]" aria-hidden="true" />
                <div>
                  <p className="font-medium text-[#F5F1E8]">Duplicate Entry Prevented</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#FCA5A5]">
                    Ticket <span className="font-mono">{ticket.id}</span> is a single-entry pass and was already scanned. You may continue inside if already admitted, or reset your visit from the menu.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full border border-[#F5F1E8]/20 text-sm font-medium hover:bg-[#F5F1E8]/10 cursor-pointer"
              >
                Close Scanner
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
