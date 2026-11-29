'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Pass, PassMain, PassStub, Perforation } from '@/components/ui/pass';
import { ChangeHotelModal } from './change-hotel-modal';
import { ChangeRoomModal } from './change-room-modal';
import type { Hotel, Stay, Room } from '@/lib/itinerary/types';
import { useMoney } from '@/components/providers/currency-provider';
import { Star, Hotel as HotelIcon, Bed } from 'lucide-react';
import { HotelPhoto } from '@/components/hotels/hotel-photo';
import { formatWeekdayDate } from '@/lib/utils';
import { stayFreeUntil } from '@/lib/itinerary/display';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { INDICATIVE_LABEL } from '@/lib/itinerary/display';

interface Props {
  cityCode: string;
  cityName: string;
  nights: number;
  stay: Stay;
  rooms?: Room[];
  nationality?: string;
  onChange: (h: Hotel) => void;
  onRemove?: () => void;
  onRoomChange?: (h: Hotel) => void;
}

export function StayCard({ cityCode, cityName, nights, stay, rooms, nationality, onChange, onRemove, onRoomChange }: Props) {
  const money = useMoney();
  const [open, setOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const h = stay.hotel;
  return (
    <>
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] inline-flex items-center gap-2"><Bed className="w-4 h-4 text-crimson-700" />{cityName} · {nights} night{nights !== 1 ? 's' : ''}</h3>
        {isLiveHotelId(h.id) ? <Pill variant="live">Live rate</Pill> : <Pill variant="warning" title="A sample price, not a live rate. Change the hotel before booking.">{INDICATIVE_LABEL}</Pill>}
      </div>
      <Pass>
        <PassMain className="flex gap-4 lg:gap-5">
          <div className="w-[120px] h-[120px] lg:w-[136px] lg:h-[136px] shrink-0 rounded-md overflow-hidden">
            <HotelPhoto thumb={h.thumb} allImages={h.allImages} hotelName={h.name} className="w-full h-full rounded-md" placeholder={<div className="w-full h-full rounded-md bg-ink text-white flex flex-col items-center justify-center gap-2"><span className="inline-flex items-center gap-0.5 text-amber-500">{Array.from({ length: h.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />)}</span><span className="font-mono text-[15px] font-bold tracking-[0.06em] tnum">{cityCode}</span></div>} />
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${h.stars} star`}>{Array.from({ length: h.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-700" />)}</span>
            <h4 className="mt-1 text-[16px] font-bold text-ink tracking-[-0.01em] leading-tight">{h.name}</h4>
            <p className="text-[12.5px] text-[rgb(var(--text-secondary))] truncate">{h.address}</p>
            {h.rating && (
              <p className="mt-1.5 flex items-center gap-2 text-[12.5px]">
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-ink text-white font-bold text-[11px] tnum">{h.rating.score}</span>
                <span className="text-[rgb(var(--text-secondary))]">{h.rating.label} · <span className="tnum">{h.rating.reviewCount}</span> ratings</span>
              </p>
            )}
            <div className="mt-3 grid grid-cols-2 2xl:grid-cols-4 gap-x-4 gap-y-3">
              <div className="min-w-0"><div className="label">Check-in</div><StayTime iso={stay.checkIn} /></div>
              <div className="min-w-0"><div className="label">Check-out</div><StayTime iso={stay.checkOut} /></div>
              <div className="min-w-0"><div className="label">Room</div><div className="mt-0.5 text-[13px] font-bold text-ink leading-snug line-clamp-2 break-words" title={h.room.name}>{h.room.name}</div></div>
              <div className="min-w-0"><div className="label">Board</div><div className="mt-0.5 text-[13px] font-bold text-ink leading-snug line-clamp-2 break-words" title={h.mealPlan}>{h.mealPlan}</div></div>
            </div>
            <p className={`mt-2 text-[12px] font-semibold ${h.refundable ? 'text-success-600' : 'text-[rgb(var(--text-secondary))]'}`}>{h.refundable ? (stayFreeUntil(h) ? `Free cancellation until ${stayFreeUntil(h)} (hotel time)` : 'Refundable rate (see the room\u2019s cancellation terms)') : 'Non-refundable rate'}</p>
          </div>
        </PassMain>
        <Perforation />
        <PassStub>
          <div className="label">{nights} night{nights !== 1 ? 's' : ''} × {money(h.pricePerNightPaise)}</div>
          <div className="money text-[24px] text-ink leading-none">{money(h.pricePerNightPaise * nights)}</div>
          <div className="text-[12px] text-[rgb(var(--text-secondary))] mb-1">{coverText(rooms)}</div>
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)} className="w-full">Change hotel</Button>
          <Button size="sm" variant="ghost" className="w-full" onClick={() => setRoomOpen(true)}>Change room</Button>
          {onRemove && <Button size="sm" variant="ghost" className="w-full" onClick={onRemove}>Remove hotel</Button>}
        </PassStub>
      </Pass>
      <ChangeRoomModal open={roomOpen} onClose={() => setRoomOpen(false)} hotel={h} nights={nights} checkIn={stay.checkIn} checkOut={stay.checkOut} rooms={rooms} nationality={nationality} onPick={onRoomChange ?? onChange} onChangeHotel={() => setOpen(true)} />
      <ChangeHotelModal
        open={open}
        onClose={() => setOpen(false)}
        cityCode={cityCode}
        cityName={cityName}
        currentHotelId={h.id}
        onPick={onChange}
        checkIn={stay.checkIn}
        checkOut={stay.checkOut}
        rooms={rooms}
        nationality={nationality}
      />
    </>
  );
}

// "SUN 03 JAN" on one line, "14:00" under it — never wraps mid-value. Times are stored as UTC wall-clock.
function StayTime({ iso }: { iso: string }) {
  const d = new Date(iso);
  const time = isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return (
    <div className="mt-0.5 font-mono text-[12.5px] font-bold text-ink tnum leading-snug">
      <div className="whitespace-nowrap">{formatWeekdayDate(iso)}</div>
      {time && <div className="text-[rgb(var(--text-secondary))] font-semibold">{time}</div>}
    </div>
  );
}

// What the stay price covers: "for 2 rooms · 4 adults, 1 child" (live prices are for all rooms together).
function coverText(rooms?: Room[]): string {
  if (!rooms?.length) return 'for the stay';
  const adults = rooms.reduce((n, r) => n + r.adults, 0);
  const kids = rooms.reduce((n, r) => n + (r.children ?? 0), 0);
  return `for ${rooms.length} room${rooms.length !== 1 ? 's' : ''} · ${adults} adult${adults !== 1 ? 's' : ''}${kids ? `, ${kids} child${kids !== 1 ? 'ren' : ''}` : ''}`;
}
