import type { ReactNode } from "react";

export type IconSwapProps = {
  stateKey: string | number;
  children: ReactNode;
  className?: string;
};

export default function IconSwap({ stateKey, children, className = "" }: IconSwapProps) {
  return (
    <span key={stateKey} className={`ui-motion-icon ${className}`.trim()} aria-hidden="true">
      {children}
    </span>
  );
}
