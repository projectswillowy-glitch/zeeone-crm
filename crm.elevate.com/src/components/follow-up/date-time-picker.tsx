'use client';

import { forwardRef, useState, type ComponentProps } from 'react';
import { format } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface FollowUpDateTimePickerProps extends Omit<ComponentProps<typeof Button>, 'value' | 'onChange'> {
  value?: Date;
  onChange: (date: Date) => void;
}

export const FollowUpDateTimePicker = forwardRef<HTMLButtonElement, FollowUpDateTimePickerProps>(
  function FollowUpDateTimePicker({ value, onChange, className, ...props }, ref) {
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState<'date' | 'time'>('date');
    const [draft, setDraft] = useState<Date | undefined>(value);

    const changeOpen = (nextOpen: boolean) => {
      if (nextOpen) {
        setStep('date');
        setDraft(value ? new Date(value) : undefined);
      }
      setOpen(nextOpen);
    };

    const selectDate = (date: Date | undefined) => {
      if (!date) return;
      const selected = new Date(date);
      const time = draft || new Date();
      selected.setHours(time.getHours(), time.getMinutes(), 0, 0);
      setDraft(selected);
      setStep('time');
    };

    const changeTime = (part: 'hour' | 'minute' | 'period', input: string) => {
      if (!draft) return;
      const selected = new Date(draft);
      if (part === 'hour') selected.setHours(Number(input) % 12 + (draft.getHours() >= 12 ? 12 : 0));
      if (part === 'minute') selected.setMinutes(Number(input));
      if (part === 'period') selected.setHours(draft.getHours() % 12 + (input === 'PM' ? 12 : 0));
      setDraft(selected);
    };

    const selectClass = 'h-11 w-full rounded-md border border-input bg-background px-2 text-base';

    const confirm = () => {
      if (!draft) return;
      onChange(draft);
      setOpen(false);
    };

    return (
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <Button {...props} ref={ref} type="button" variant="outline" className={cn('w-full justify-between text-left font-normal', !value && 'text-muted-foreground', className)}>
            {value ? format(value, 'MM/dd/yyyy hh:mm aa') : 'Select date and time'}
            <CalendarIcon className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={8} className="flex max-h-[min(var(--radix-popover-content-available-height),calc(100dvh-1rem))] w-[280px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0">
          <div className="shrink-0 border-b px-3 py-2 text-sm font-medium">
            {step === 'date' ? 'Select date' : 'Select time'}
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {step === 'date' ? (
              <Calendar mode="single" selected={draft} defaultMonth={draft} onSelect={selectDate} initialFocus />
            ) : draft && (
              <div className="space-y-4 p-3">
                <p className="text-sm text-muted-foreground">{format(draft, 'EEE, dd MMM yyyy')}</p>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1 text-xs">
                    <span>Hour</span>
                    <select aria-label="Hour" className={selectClass} value={draft.getHours() % 12 || 12} onChange={event => changeTime('hour', event.target.value)}>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map(hour => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span>Minute</span>
                    <select aria-label="Minute" className={selectClass} value={draft.getMinutes()} onChange={event => changeTime('minute', event.target.value)}>
                      {Array.from({ length: 60 }, (_, minute) => <option key={minute} value={minute}>{String(minute).padStart(2, '0')}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span>AM / PM</span>
                    <select aria-label="AM or PM" className={selectClass} value={draft.getHours() >= 12 ? 'PM' : 'AM'} onChange={event => changeTime('period', event.target.value)}>
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </label>
                </div>
              </div>
            )}
          </div>
          {step === 'time' && (
            <div className="flex shrink-0 justify-between gap-2 border-t bg-popover p-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setStep('date')}>Back to date</Button>
              <Button type="button" size="sm" disabled={!draft} onClick={confirm}>Done</Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    );
  },
);
