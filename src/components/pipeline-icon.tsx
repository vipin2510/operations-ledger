import { Building2, Trees, GraduationCap, type LucideIcon } from "lucide-react";

const ICON_MAP: Record<string, LucideIcon> = {
  building: Building2,
  tree: Trees,
  cap: GraduationCap,
};

export function PipelineIcon({ icon, className }: { icon: string; className?: string }) {
  const I = ICON_MAP[icon] || Building2;
  return <I className={className} />;
}
