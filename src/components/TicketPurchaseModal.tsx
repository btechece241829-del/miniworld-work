import { useState } from 'react';
import { ArrowRight, Check, Ticket, X } from 'lucide-react';
import {
  MuseumTicket,
  TICKET_TIERS,
  TicketTierId,
  formatDurationLabel,
  getTicketMaxDurationSeconds,
} from '../types/campus';
import { TicketQRCode } from './TicketQRCode';

interface TicketPurchaseModalProps {
  museumName: string;
  defaultVisitorName?: string;
  existingTicket: MuseumTicket | null;
  onConfirmPurchase: (tierId: TicketTierId, visitorName: string) => MuseumTicket;
  onClose: () => void;
  onProceedToVehicle: () => void;
}

export function TicketPurchaseModal({
  museumName,
  defaultVisitorName = 'Gallery Guest',
  existingTicket,
  onConfirmPurchase,
  onClose,
  onProceedToVehicle,
}: TicketPurchaseModalProps) {
  const [selectedTier, setSelectedTier] = useState<TicketTierId>('general');
  const [visitorName, setVisitorName] = useState(defaultVisitorName || 'Gallery Guest');
  const [issuedTicket, setIssuedTicket] = useState<MuseumTicket | null>(
    existingTicket && existingTicket.status === 'valid' ? existingTicket : null
  );
  const [processing, setProcessing] = useState(false);

  const tier = TICKET_TIERS.find((t) => t.id === selectedTier) ?? TICKET_TIERS[0];

  const handlePurchase = () => {
    setProcessing(true);
    window.setTimeout(() => {
      const created = onConfirmPurchase(selectedTier, visitorName.trim() || 'Gallery Guest');
      setIssuedTicket(created);
      setProcessing(false);
    }, 360);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Museum Ticket Counter"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 sm:p-6"
    >
      <div className="w-full max-w-2xl border border-[#F5F1E8]/18 bg-[#171512] text-[#F5F1E8]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#F5F1E8]/12 px-6 py-5 sm:px-8">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#D4A373]">
              Ticket Pavilion · Simulated Checkout
            </p>
            <h2 className="mt-1 font-serif text-3xl font-normal tracking-tight">
              {issuedTicket ? 'Your Digital Admission Pass' : `Admission to ${museumName}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket counter"
            className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#F5F1E8]/18 hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        {!issuedTicket ? (
          <div className="p-6 sm:p-8">
            <div className="space-y-3">
              {TICKET_TIERS.map((opt) => {
                const active = opt.id === selectedTier;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedTier(opt.id)}
                    className={`flex w-full items-start justify-between gap-6 border p-4 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#D4A373] bg-[#D4A373]/10'
                        : 'border-[#F5F1E8]/14 hover:border-[#F5F1E8]/32'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-serif text-xl leading-tight text-[#F5F1E8]">{opt.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#B3AA9C]">{opt.summary}</p>
                      <p className="mt-2 font-mono text-[10px] text-[#9E9486]">{opt.includes}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-serif text-2xl tabular-nums text-[#D4A373]">
                        ${opt.price}
                      </p>
                      <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#B3AA9C]">
                        {formatDurationLabel(opt.maxDurationSeconds)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[#F5F1E8]/10 pt-5 sm:grid-cols-2">
              <label className="block text-xs text-[#B3AA9C]">
                Visitor Name on Pass
                <input
                  type="text"
                  maxLength={40}
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  className="mt-1.5 h-10 w-full border border-[#F5F1E8]/18 bg-[#12100E] px-3 text-sm text-[#F5F1E8] focus:border-[#D4A373] focus:outline-none"
                />
              </label>
              <div className="flex flex-col justify-end text-xs text-[#9E9486]">
                <p>No real payment card is requested or charged.</p>
                <p className="mt-1 text-[#F5F1E8]">
                  Total Due:{' '}
                  <span className="font-serif text-xl tabular-nums text-[#D4A373]">
                    ${tier.price}.00
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="h-11 border border-[#F5F1E8]/18 px-5 text-sm font-medium hover:bg-[#F5F1E8]/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePurchase}
                disabled={processing}
                className="inline-flex h-11 items-center gap-2 bg-[#F5F1E8] px-6 text-sm font-medium text-[#141311] transition-colors hover:bg-[#D4A373] disabled:opacity-60 cursor-pointer"
              >
                <Ticket className="h-4 w-4" aria-hidden="true" />
                {processing ? 'Issuing Pass...' : `Confirm Purchase · $${tier.price}`}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6 sm:p-8">
            <div className="flex flex-col gap-6 border border-[#D4A373]/45 bg-[#12100E] p-6 sm:flex-row sm:items-center">
              <div className="border border-[#F5F1E8]/18 bg-[#FAF7F2] p-2.5 self-start">
                <TicketQRCode value={issuedTicket.id} size={132} />
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-[#6EE7B7]">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {issuedTicket.status === 'used'
                      ? 'Verified & Redeemed at Gate'
                      : 'Confirmed · Single-Entry Pass Active'}
                  </span>
                </div>
                <p className="font-serif text-2xl leading-tight">{issuedTicket.museumName}</p>
                <p className="text-sm text-[#B3AA9C]">
                  {issuedTicket.tierName} · ${issuedTicket.price}.00
                </p>

                <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-[#F5F1E8]/12 pt-3 text-xs">
                  <div>
                    <dt className="text-[#9E9486]">Ticket ID</dt>
                    <dd className="mt-0.5 font-mono text-[#F5F1E8] tabular-nums">{issuedTicket.id}</dd>
                  </div>
                  <div>
                    <dt className="text-[#9E9486]">Visitor</dt>
                    <dd className="mt-0.5 text-[#F5F1E8] truncate">{issuedTicket.visitorName}</dd>
                  </div>
                  <div>
                    <dt className="text-[#9E9486]">Entry Validity</dt>
                    <dd className="mt-0.5 text-[#F5F1E8]">{issuedTicket.validFor}</dd>
                  </div>
                  <div>
                    <dt className="text-[#9E9486]">Inside Duration</dt>
                    <dd className="mt-0.5 font-medium text-[#D4A373]">
                      {formatDurationLabel(getTicketMaxDurationSeconds(issuedTicket))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9E9486]">Status</dt>
                    <dd className="mt-0.5 font-medium text-[#D4A373]">
                      {issuedTicket.status === 'used' ? 'Used (Admitted)' : 'Valid · Unused'}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-[#B3AA9C]">
                {issuedTicket.status === 'used'
                  ? 'Your ticket has already been verified by security at the entrance.'
                  : 'Your concierge is handing over your pass. Head east to the coupe and press E to drive.'}
              </p>
              <button
                type="button"
                onClick={onProceedToVehicle}
                className="inline-flex h-11 items-center gap-2 bg-[#F5F1E8] px-6 text-sm font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer"
              >
                {issuedTicket.status === 'used' ? 'Close' : 'Continue to Vehicle'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
