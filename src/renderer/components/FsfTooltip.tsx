import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

type Placement = 'top' | 'bottom' | 'left' | 'right';

interface FsfTooltipProps {
  title: string;
  badge?: string;
  content: React.ReactNode;
  placement?: Placement;
  children: React.ReactElement<Record<string, unknown>>;
}

let activeCloseFn: (() => void) | null = null;
let lastClosedAt = 0;

export const FsfTooltip: React.FC<FsfTooltipProps> = ({
  title,
  badge,
  content,
  placement = 'top',
  children
}) => {
  const tipId = useId();
  const popRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const hideNow = useCallback(() => {
    clearTimers();
    const el = popRef.current;
    if (el) {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Fallback if popover API unavailable in jsdom/test
      }
    }
    setOpen((prev) => {
      if (prev) lastClosedAt = Date.now();
      return false;
    });
    if (activeCloseFn === hideNow) {
      activeCloseFn = null;
    }
  }, [clearTimers]);

  const showNow = useCallback(() => {
    clearTimers();
    if (activeCloseFn && activeCloseFn !== hideNow) {
      activeCloseFn();
    }
    activeCloseFn = hideNow;
    setOpen(true);
  }, [clearTimers, hideNow]);

  const scheduleOpen = useCallback(
    (target: HTMLElement | null) => {
      triggerRef.current = target;
      clearTimers();
      const delay = Date.now() - lastClosedAt < 300 ? 0 : 140;
      if (delay === 0) {
        showNow();
      } else {
        openTimerRef.current = window.setTimeout(showNow, delay);
      }
    },
    [clearTimers, showNow]
  );

  const scheduleClose = useCallback(() => {
    clearTimers();
    closeTimerRef.current = window.setTimeout(hideNow, 110);
  }, [clearTimers, hideNow]);

  // Promote to browser Top Layer and clamp position within viewport without covering trigger
  useLayoutEffect(() => {
    const pop = popRef.current;
    const trigger = triggerRef.current;
    if (!open || !pop) return;

    try {
      if (!pop.matches(':popover-open')) {
        pop.showPopover();
      }
    } catch {
      // ignore if unsupported in test environment
    }

    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const tipRect = pop.getBoundingClientRect();
    const gap = 7;
    const pad = 8;

    let effPlacement = placement;
    if (placement === 'top' && rect.top - tipRect.height - gap < pad) {
      effPlacement = 'bottom';
    } else if (placement === 'bottom' && rect.bottom + tipRect.height + gap > window.innerHeight - pad) {
      effPlacement = 'top';
    } else if (placement === 'right' && rect.right + tipRect.width + gap > window.innerWidth - pad) {
      effPlacement = 'left';
    } else if (placement === 'left' && rect.left - tipRect.width - gap < pad) {
      effPlacement = 'right';
    }

    let top = 0;
    let left = 0;
    if (effPlacement === 'top') {
      top = rect.top - tipRect.height - gap;
      left = rect.left + rect.width / 2 - tipRect.width / 2;
    } else if (effPlacement === 'bottom') {
      top = rect.bottom + gap;
      left = rect.left + rect.width / 2 - tipRect.width / 2;
    } else if (effPlacement === 'right') {
      top = rect.top + rect.height / 2 - tipRect.height / 2;
      left = rect.right + gap;
    } else {
      top = rect.top + rect.height / 2 - tipRect.height / 2;
      left = rect.left - tipRect.width - gap;
    }

    left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, left));
    top = Math.max(pad, Math.min(window.innerHeight - tipRect.height - pad, top));

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideNow();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, hideNow]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (activeCloseFn === hideNow) {
        activeCloseFn = null;
      }
    };
  }, [clearTimers, hideNow]);

  const origProps = children.props;
  const existingDescribedBy = typeof origProps['aria-describedby'] === 'string' ? origProps['aria-describedby'] : undefined;

  const enhancedTrigger = React.cloneElement(children, {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (typeof origProps.onPointerEnter === 'function') {
        (origProps.onPointerEnter as (ev: React.PointerEvent<HTMLElement>) => void)(e);
      }
      scheduleOpen(e.currentTarget);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      if (typeof origProps.onPointerLeave === 'function') {
        (origProps.onPointerLeave as (ev: React.PointerEvent<HTMLElement>) => void)(e);
      }
      scheduleClose();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (typeof origProps.onFocus === 'function') {
        (origProps.onFocus as (ev: React.FocusEvent<HTMLElement>) => void)(e);
      }
      scheduleOpen(e.currentTarget);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (typeof origProps.onBlur === 'function') {
        (origProps.onBlur as (ev: React.FocusEvent<HTMLElement>) => void)(e);
      }
      scheduleClose();
    },
    'aria-describedby': open ? tipId : existingDescribedBy
  });

  return (
    <>
      {enhancedTrigger}
      <div
        ref={popRef}
        id={tipId}
        role="tooltip"
        {...({ popover: 'manual' } as Record<string, string>)}
        className="fsf-tooltip"
        onPointerEnter={clearTimers}
        onPointerLeave={scheduleClose}
      >
        <div className="fsf-tooltip-header">
          <span>{title}</span>
          {badge && <span className="fsf-tooltip-badge">{badge}</span>}
        </div>
        <div className="fsf-tooltip-body">{content}</div>
      </div>
    </>
  );
};

interface HelpTipProps {
  title: string;
  badge?: string;
  placement?: Placement;
  children: React.ReactNode;
}

export const HelpTip: React.FC<HelpTipProps> = ({ title, badge, placement = 'right', children }) => {
  return (
    <FsfTooltip title={title} badge={badge} placement={placement} content={children}>
      <button
        type="button"
        className="fsf-helptip-btn"
        aria-label={`Explain ${title}`}
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.focus();
        }}
      >
        ?
      </button>
    </FsfTooltip>
  );
};
