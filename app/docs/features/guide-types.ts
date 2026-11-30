import type { ModulePath } from "@/lib/dashboard/model";

export type FeatureGuide = {
  id: string;
  route: "/app" | `/app/${Exclude<ModulePath, "">}`;
  name: string;
  status: string;
  purpose: string;
  steps: string[];
  note?: string;
};
