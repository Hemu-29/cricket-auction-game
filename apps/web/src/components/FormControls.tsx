import { useEffect, useId, useRef, useState } from 'react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  swatch?: string;
  logo?: string;
  badge?: string;
}

export function BroadcastSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  ariaLabel,
  compact = false,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`cselect ${open ? 'open' : ''} ${compact ? 'compact' : ''}`}
    >
      <button
        type="button"
        className="cselect-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cselect-val">
          {selected?.logo && <img src={selected.logo} alt="" className="cselect-logo" />}
          {!selected?.logo && selected?.swatch && (
            <span className="cselect-dot" style={{ background: selected.swatch }} />
          )}
          <span className="cselect-text">
            <strong>{selected ? selected.label : placeholder}</strong>
            {!compact && selected?.hint && <small>{selected.hint}</small>}
          </span>
        </span>
        {selected?.badge && <span className="cselect-badge">{selected.badge}</span>}
        <svg className="cselect-chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M5.5 7.75 10 12.25l4.5-4.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul id={listId} role="listbox" className="cselect-menu">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                className={`cselect-opt ${isSelected ? 'on' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="cselect-opt-main">
                  {opt.logo && <img src={opt.logo} alt="" className="cselect-logo" />}
                  {!opt.logo && opt.swatch && (
                    <span className="cselect-dot" style={{ background: opt.swatch }} />
                  )}
                  <span className="cselect-opt-copy">
                    <b>{opt.label}</b>
                    {opt.hint && <small>{opt.hint}</small>}
                  </span>
                </span>
                <span className="cselect-opt-end">
                  {opt.badge && <span className="cselect-badge">{opt.badge}</span>}
                  {isSelected && (
                    <svg className="cselect-check" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="m4.5 10.5 3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
