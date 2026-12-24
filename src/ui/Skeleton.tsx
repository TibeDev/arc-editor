import type { HTMLAttributes } from "react";

export type SkeletonProps = HTMLAttributes<HTMLSpanElement> & {
  width?: string;
  height?: string;
};

export default function Skeleton({ width, height, className = "", style, ...props }: SkeletonProps) {
  return (
    <span
      {...props}
      className={`ui-skeleton ${className}`.trim()}
      style={{ ...style, width, height }}
      aria-hidden="true"
    />
  );
}
