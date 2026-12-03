import { cn } from "@/lib/cn";

type BadgeProps = {
  tone?: "neutral" | "success" | "warning";
  children: React.ReactNode;
};

export function Badge({ tone = "neutral", children }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        tone === "neutral" && "bg-gray-100 text-gray-700",
        tone === "success" && "bg-green-100 text-green-800",
        tone === "warning" && "bg-amber-100 text-amber-800"
      )}
    >
      {children}
    </span>
  );
}
