import type { ElementType, HTMLAttributes, PointerEvent } from 'react';

interface SpotlightCardProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
}

export function SpotlightCard({
  as: Component = 'div',
  className = '',
  onPointerMove,
  children,
  ...rest
}: SpotlightCardProps) {
  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    onPointerMove?.(event);
    if (document.documentElement.getAttribute('data-theme') !== 'aurora') {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty(
      '--mouse-x',
      `${event.clientX - rect.left}px`,
    );
    event.currentTarget.style.setProperty(
      '--mouse-y',
      `${event.clientY - rect.top}px`,
    );
  }

  return (
    <Component
      className={`spotlight-card ${className}`.trim()}
      onPointerMove={handlePointerMove}
      {...rest}
    >
      {children}
    </Component>
  );
}
