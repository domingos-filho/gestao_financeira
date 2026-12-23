import { cn } from "@/lib/utils";

export function BrandMark({ className, wordmark = true }: { className?: string; wordmark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <img src="/icons/mark.svg" alt="UniConta" width={36} height={36} className="h-9 w-9" />
      {wordmark && (
        <span aria-hidden className="text-lg font-extrabold tracking-tight">
          UniConta
        </span>
      )}
    </span>
  );
}
